"""Loopback application and independent live telemetry channels."""
from contextlib import asynccontextmanager
from collections import deque
from concurrent.futures import ThreadPoolExecutor
import asyncio
import hmac
import json
import logging
import os
from pathlib import Path
import secrets
import sqlite3
from threading import Lock
from time import monotonic

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware
import numpy as np

from .evaluation import partitions
from .features import MouseInputProvider, augment
from .models import ARCHITECTURES, MODELS
from .schemas import ClassIn, Drawing, Id, Preview, Sample, SessionIn, Training, Unlock
from .store import Store, new_id, now
from .training import Settings, device_info, experiment, reload_model, telemetry
from .imu import IMUReader

LOG = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parents[1]
COOKIE = "ghostkey_admin"
SESSION_TTL = 8 * 3600


def private_key(path):
    address = path / "admin.key"
    try:
        descriptor = os.open(address, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        return address.read_text().strip()
    with os.fdopen(descriptor, "w") as file:
        key = secrets.token_urlsafe(24)
        file.write(key + "\n")
    return key


def create_app(data_dir=None):
    store = Store(data_dir or os.environ.get("GHOSTKEY_DATA_DIR", ROOT / "data"))
    key = os.environ.get("GHOSTKEY_ADMIN_KEY") or private_key(store.path)
    sessions = {}
    failures = deque()
    auth_rate = deque()
    lock = Lock()
    executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ghostkey-fit")
    channels = {name: set() for name in ("training", "admin", "imu")}
    job = {}
    active = {"value": None, "key": store.setting("active")}
    imu = IMUReader(os.environ.get("GHOSTKEY_IMU_PORT"))
    if active["key"]:
        try:
            run_id, model = active["key"].split("/")
            active["value"] = reload_model(store.path / "runs" / run_id / f"{model}.pt")
        except (OSError, ValueError, RuntimeError):
            LOG.exception("Stored model failed to load")
            active.update(value=None, key=None)

    @asynccontextmanager
    async def lifespan(_app):
        os.umask(0o077)
        imu.start()
        for run in store.records("experiments", 1000):
            if run["status"] == "running":
                store.put("experiments", {**run, "status": "failed", "error": "Process ended during training."})
        yield
        imu.stop()
        executor.shutdown(wait=True)

    app = FastAPI(title="GHOSTKEY local laboratory", docs_url=None, redoc_url=None,
                  openapi_url=None, lifespan=lifespan)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]"])

    def origin_ok(connection):
        origin = connection.headers.get("origin")
        host = connection.headers.get("host")
        return origin in (f"http://{host}", f"https://{host}") if origin else (
            connection.headers.get("sec-fetch-site", "") != "cross-site")

    @app.middleware("http")
    async def protected_defaults(request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS") and not origin_ok(request):
            return JSONResponse({"detail": "Cross-origin requests are disabled."}, status_code=403)
        if request.method in ("POST", "PUT", "PATCH"):
            try:
                length = int(request.headers.get("content-length", "-1"))
                if length < 0 or length > 1_600_000:
                    return JSONResponse({"detail": "Request body size is unavailable or exceeds the limit."},
                                        status_code=413)
            except ValueError:
                return JSONResponse({"detail": "Invalid request length."}, status_code=400)
        response = await call_next(request)
        response.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
                                 "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex",
                                 "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; "
                                 "style-src 'self' 'unsafe-inline'; connect-src 'self'; "
                                 "object-src 'none'; frame-ancestors 'none'; base-uri 'none'"})
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    def is_admin(connection):
        token = connection.cookies.get(COOKIE, "")
        return bool(token and sessions.get(token, 0) > monotonic())

    def require_admin(request):
        if not is_admin(request):
            raise HTTPException(401, "Unlock the administrator console to continue.")

    async def broadcast(channel, value):
        for queue in tuple(channels[channel]):
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(value)

    @app.websocket("/ws/{channel}")
    async def websocket(socket: WebSocket, channel: str):
        if channel == "wired-pointer" and origin_ok(socket):
            await wired_pointer_session(socket)
            return
        if channel == "terminal" and origin_ok(socket):
            await terminal_session(socket)
            return
        if channel not in channels or not origin_ok(socket) or (channel == "admin" and not is_admin(socket)):
            await socket.close(1008)
            return
        await socket.accept()
        queue = asyncio.Queue(maxsize=32)
        channels[channel].add(queue)
        try:
            if channel == "training" and job:
                await socket.send_json(dict(job))
            await socket.send_json({"type": "connected"})
            while True:
                if channel == "admin" and not is_admin(socket):
                    await socket.close(1008)
                    return
                if channel == "imu":
                    await socket.send_json({"type": "imu", **imu.status()})
                    await asyncio.sleep(.1)
                    continue
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=10)
                except TimeoutError:
                    payload = {"type": "heartbeat"}
                if channel == "admin" and not is_admin(socket):
                    await socket.close(1008)
                    return
                await socket.send_json(payload)
        except (WebSocketDisconnect, RuntimeError, OSError):
            pass
        finally:
            channels[channel].discard(queue)

    async def wired_pointer_session(socket):
        if not imu.port or imu.browser_pointer is not None:
            await socket.close(1008)
            return
        await socket.accept()
        loop = asyncio.get_running_loop()
        queue = asyncio.Queue(maxsize=128)

        def enqueue(report):
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(report)

        imu.browser_pointer = lambda report: loop.call_soon_threadsafe(enqueue, report)

        async def forward():
            while True:
                await socket.send_json(await queue.get())

        sender = asyncio.create_task(forward())
        receiver = asyncio.create_task(socket.receive())
        try:
            await asyncio.wait((sender, receiver), return_when=asyncio.FIRST_COMPLETED)
        finally:
            imu.browser_pointer = None
            sender.cancel()
            receiver.cancel()
            await asyncio.gather(sender, receiver, return_exceptions=True)

    @app.get("/api/status")
    def status():
        device = device_info()
        return {"device": device, "telemetry": telemetry(device["backend"]), "active": active["key"],
                "job": dict(job), "imu": imu.status(), "architectures": ARCHITECTURES}

    @app.get("/api/dataset")
    def dataset():
        return {"classes": store.list_classes(), "sessions": store.list_sessions(), "samples": store.samples()}

    @app.post("/api/classes", status_code=201)
    def add_class(item: ClassIn):
        if len(store.list_classes()) >= 24:
            raise HTTPException(400, "The laboratory supports up to 24 classes.")
        try:
            return store.add_class(item.name, item.role)
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "A class with that name already exists.") from exc

    @app.post("/api/sessions", status_code=201)
    def add_session(item: SessionIn):
        return store.add_session(item.name, item.kind)

    @app.post("/api/samples", status_code=201)
    def add_sample(item: Sample):
        classes = {c["id"]: c["role"] for c in store.list_classes()}
        if item.class_id not in classes or not any(s["id"] == item.session_id for s in store.list_sessions()):
            raise HTTPException(404, "Class or session not found.")
        if item.challenge and classes[item.class_id] != "invalid":
            raise HTTPException(422, "Record challenge samples under a class with the deny role.")
        if item.challenge == "volunteer" and not item.volunteer_consent:
            raise HTTPException(422, "Volunteer consent is required for this challenge.")
        points = item.raw()
        try:
            feature, stats = MouseInputProvider().transform(points)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        row = {"id": new_id(), "class_id": item.class_id, "session_id": item.session_id, "points": points,
               "features": feature.tolist(), "stats": stats, "pointer": item.pointer,
               "challenge": item.challenge, "created": now()}
        try:
            store.add_sample(row)
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "This exact stroke is already saved. Record a fresh original.") from exc
        return row

    def sample_or_404(sample_id):
        row = store.sample(sample_id)
        if row is None:
            raise HTTPException(404, "Recording not found.")
        return row

    @app.get("/api/samples/{sample_id}")
    def get_sample(sample_id: Id):
        return sample_or_404(sample_id)

    @app.delete("/api/samples/{sample_id}", status_code=204)
    def delete_sample(sample_id: Id):
        if not store.delete_sample(sample_id):
            raise HTTPException(404, "Recording not found.")
        return Response(status_code=204)

    @app.post("/api/samples/{sample_id}/augment")
    def preview(sample_id: Id, settings: Preview):
        row = sample_or_404(sample_id)
        rng = np.random.default_rng(settings.seed)
        return {"points": [augment(row["points"], rng, settings.rotation, settings.distortion)
                           for _ in range(3)]}

    @app.get("/api/runs")
    def runs():
        return [{k: v for k, v in run.items() if k != "result"} | {
            "recommended": run.get("result", {}).get("recommended"), "models": [
                {k: model[k] for k in ("model", "backend", "parameters", "bytes", "latency_ms", "validation")}
                for model in run.get("result", {}).get("models", [])]}
                for run in store.records("experiments")]

    def run_or_404(run_id):
        with store.connect() as db:
            row = db.execute("SELECT payload FROM experiments WHERE id=?", (run_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Experiment not found.")
        return json.loads(row[0])

    @app.get("/api/runs/{run_id}")
    def run_detail(run_id: Id):
        return run_or_404(run_id)

    @app.post("/api/runs", status_code=202)
    async def train(conf: Training):
        if job.get("status") == "running":
            raise HTTPException(409, "An experiment is already running.")
        samples, all_sessions, classes = await asyncio.to_thread(
            lambda: (store.samples(True), store.list_sessions(), store.list_classes()))
        selected = MODELS if conf.model == "all" else [conf.model]
        # Recheck after yielding to another request.
        if job.get("status") == "running":
            raise HTTPException(409, "An experiment is already running.")
        try:
            partitions(samples, all_sessions, classes, conf.seed)
            device = device_info(conf.device)["backend"] if conf.model != "dtw" else "cpu"
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        run = {"id": new_id(), "status": "running", "created": now(),
               "config": conf.model_dump(), "selected": selected, "backend": device}
        store.put("experiments", run)
        job.clear()
        job.update(type="job", **run, phase="queued")
        loop = asyncio.get_running_loop()
        await broadcast("training", dict(job))

        def update(progress):
            if progress.get("phase") == "fit":
                for metric in ("epoch", "epochs", "loss", "validation_loss", "accuracy", "validation_accuracy",
                               "lr", "elapsed", "samples_per_second", "parameters", "amp", "gpu_bytes",
                               "driver_bytes", "gpu_util", "rss_bytes"):
                    job.pop(metric, None)
            job.update(progress)
            asyncio.run_coroutine_threadsafe(broadcast("training", dict(job)), loop)

        def work():
            try:
                conf_data = conf.model_dump(exclude={"model"})
                result = experiment(run, samples, all_sessions, classes, store.path,
                                    Settings(**conf_data), update)
                run.update(status="complete", result=result)
                store.put("experiments", run)
                update({"status": "complete", "phase": "complete"})
            except Exception as exc:
                LOG.exception("Training failed for run %s", run["id"])
                explanation = str(exc) if isinstance(exc, ValueError) else (
                    "Training failed. See the local server log for details.")
                run.update(status="failed", error=explanation)
                store.put("experiments", run)
                update({"status": "failed", "phase": "failed", "error": explanation})

        executor.submit(work)
        return run

    def model_path(run_id, model):
        run = run_or_404(run_id)
        if run["status"] != "complete" or model not in run["selected"] or model not in MODELS:
            raise HTTPException(404, "Finished checkpoint not found.")
        path = store.path / "runs" / run_id / f"{model}.pt"
        if not path.is_file():
            raise HTTPException(404, "Checkpoint file is missing.")
        return path

    @app.get("/api/runs/{run_id}/models/{model}/export")
    def export(run_id: Id, model: str):
        return FileResponse(model_path(run_id, model), filename=f"ghostkey-{model}-{run_id[:8]}.pt",
                            media_type="application/octet-stream")

    @app.post("/api/runs/{run_id}/models/{model}/activate")
    def activate(run_id: Id, model: str):
        predictor = reload_model(model_path(run_id, model))
        with lock:
            active_key = store.setting("active", f"{run_id}/{model}")
            active.update(key=active_key, value=predictor)
        return {"active": active_key}

    async def authenticate(drawing: Drawing):
        with lock:
            tick = monotonic()
            while auth_rate and auth_rate[0] < tick - 15:
                auth_rate.popleft()
            if len(auth_rate) >= 40:
                raise HTTPException(429, "Wait briefly before trying another gesture.")
            auth_rate.append(tick)
            predictor, model = active["value"], active["key"]
        points = drawing.raw()
        result = {"granted": False, "prediction": None, "role": None, "scores": {}, "reason": "no_model"}
        try:
            if predictor:
                result = await asyncio.to_thread(predictor.authenticate, points)
                result["reason"] = "evaluated"
        except ValueError:
            result["reason"] = "unusable_drawing"
        event = {"id": new_id(), "created": now(), "model": model, "points": points,
                 "pointer": drawing.pointer, **result}
        event["distress"] = result["granted"] and result["role"] == "distress"
        await asyncio.to_thread(store.put, "events", event)
        await broadcast("admin", {"type": "authentication", "event": event})
        return {"granted": result["granted"]}

    app.post("/api/auth")(authenticate)

    async def terminal_session(socket):
        await socket.accept()
        try:
            while True:
                raw = await socket.receive_text()
                try:
                    if len(raw) > 1_600_000:
                        await socket.close(1009)
                        return
                    drawing = Drawing.model_validate_json(raw)
                    await socket.send_json(await authenticate(drawing))
                except ValidationError:
                    await socket.send_json({"granted": False, "error": "Gesture packet is invalid."})
                except HTTPException as exc:
                    await socket.send_json({"granted": False, "error": exc.detail})
        except (WebSocketDisconnect, RuntimeError, OSError, KeyError):
            return

    @app.get("/api/admin/session")
    def admin_session(request: Request):
        return {"authenticated": is_admin(request)}

    @app.post("/api/admin/session")
    def unlock(item: Unlock, response: Response):
        tick = monotonic()
        with lock:
            while failures and failures[0] < tick - 60:
                failures.popleft()
            if len(failures) >= 10:
                raise HTTPException(429, "Wait a minute before retrying.")
            if not hmac.compare_digest(item.key.encode(), key.encode()):
                failures.append(tick)
                raise HTTPException(401, "Administrator key is incorrect.")
            for existing in tuple(sessions):
                if sessions[existing] <= tick:
                    sessions.pop(existing)
            token = secrets.token_urlsafe(32)
            sessions[token] = tick + SESSION_TTL
        response.set_cookie(COOKIE, token, httponly=True, samesite="strict", max_age=SESSION_TTL)
        return {"authenticated": True}

    @app.delete("/api/admin/session", status_code=204)
    def sign_out(request: Request):
        sessions.pop(request.cookies.get(COOKIE, ""), None)
        response = Response(status_code=204)
        response.delete_cookie(COOKIE)
        return response

    @app.get("/api/admin/events")
    def events(request: Request):
        require_admin(request)
        return store.records("events")

    dist = ROOT / "frontend" / "dist"
    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{page:path}")
    def frontend(page: str):
        routes = {"", "workspace", "lab", "foundry", "observatory", "terminal", "admin", "twin", "hardware"}
        if page == "ghostkey.svg" and (dist / page).exists():
            return FileResponse(dist / page, media_type="image/svg+xml")
        if page not in routes:
            raise HTTPException(404, "Route not found.")
        if not (dist / "index.html").exists():
            return Response("Build the local frontend using npm run build inside frontend/.", status_code=503)
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    return app


app = create_app()
