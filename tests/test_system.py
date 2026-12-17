import os
from time import monotonic

from fastapi.testclient import TestClient
import pytest
from ghostkey.server import create_app
from ghostkey.training import device_info, reload_model
from .fixtures import NAMES, stroke

KEY = "integration-test-secret"
ORIGIN = "http://127.0.0.1"
WS = "ws://127.0.0.1"


@pytest.fixture
def local(tmp_path, monkeypatch):
    monkeypatch.setenv("GHOSTKEY_ADMIN_KEY", KEY)
    with TestClient(create_app(tmp_path), base_url=ORIGIN) as client:
        yield client


def test_local_capture_pressure_delete_and_origin(local):
    assert len(local.get("/api/dataset").json()["classes"]) == 3
    points = [{**point, "p": .5} for point in stroke("normal")]
    sample = {"class_id": "normal", "session_id": "primary", "pointer": "mouse", "points": points}
    assert local.post("/api/samples", json=sample, headers={"origin": "https://example.com"}).status_code == 403
    response = local.post("/api/samples", json=sample)
    assert response.status_code == 201
    row = response.json()
    assert local.post("/api/samples", json=sample).status_code == 409
    assert all("p" not in point for point in row["points"])
    assert len(local.get("/api/samples/"+row["id"]).json()["features"]) == 64
    assert len(local.post("/api/samples/"+row["id"]+"/augment", json={}).json()["points"]) == 3
    assert local.delete("/api/samples/"+row["id"]).status_code == 204
    assert local.get("/api/samples/"+row["id"]).status_code == 404


def test_private_websocket_no_model_and_lock(local):
    from starlette.websockets import WebSocketDisconnect
    assert local.get("/api/admin/events").status_code == 401
    with pytest.raises(WebSocketDisconnect):
        with local.websocket_connect(WS+"/ws/admin", headers={"origin": ORIGIN}):
            pass
    assert local.post("/api/admin/session", json={"key": KEY}).status_code == 200
    with local.websocket_connect(WS+"/ws/admin", headers={"origin": ORIGIN}) as socket:
        assert socket.receive_json()["type"] == "connected"
        assert local.post("/api/auth", json={"points":stroke("normal")}).json() == {"granted":False}
        event = socket.receive_json()["event"]
        assert event["reason"] == "no_model" and not event["distress"]
        assert local.get("/api/admin/events").json()[0]["id"] == event["id"]
    assert local.delete("/api/admin/session").status_code == 204
    assert local.get("/api/admin/events").status_code == 401


def test_train_compare_calibrate_reload_and_distress(local, tmp_path):
    requested = os.getenv("GHOSTKEY_TEST_DEVICE", "cpu")
    assert device_info(requested)["backend"] == requested
    assert local.post("/api/runs", json={"epochs":2}).status_code == 422
    for kind in NAMES:
        for i in range(10):
            reply = local.post("/api/samples", json={"class_id":kind,"session_id":"primary","points":stroke(kind,i)})
            assert reply.status_code == 201, reply.text
    with local.websocket_connect(WS+"/ws/training", headers={"origin":ORIGIN}) as socket:
        assert socket.receive_json()["type"] == "connected"
        start = local.post("/api/runs", json={"model":"all","epochs":5,"augmentations":1,"restarts":2,
                                            "seed":9,"trials":int(os.getenv("GHOSTKEY_TEST_TRIALS","0")),
                                            "device":requested})
        assert start.status_code == 202, start.text
        job = start.json()
        steps = []
        deadline = monotonic() + 100
        while monotonic() < deadline:
            data = socket.receive_json()
            if data.get("phase") == "epoch":
                steps.append(data)
            if data.get("status") in ("complete","failed"):
                break
        assert data["status"] == "complete", local.get("/api/runs/"+job["id"]).json()
        assert {line["model"] for line in steps} == {"mlp","cnn","gru","transformer","siamese"}
        assert all(line["backend"] == requested and line["parameters"] > 0 for line in steps)
        assert {line["restart"] for line in steps} == {1, 2}
    result = local.get("/api/runs/"+job["id"]).json()["result"]
    split = result["split"]
    assert len(result["models"]) == 6
    assert not (set(split["test"]) & (set(split["train"]) | set(split["validation"])))
    assert split["augmented_train"] > 0
    assert all(model["metrics"]["n"] == len(split["test"]) for model in result["models"])
    assert all(len(model["restarts"]) == 2 and 1 <= model["selected_restart"] <= 2
               for model in result["models"] if model["model"] != "dtw")
    checkpoint = f"/api/runs/{job['id']}/models/dtw"
    downloaded = local.get(checkpoint+"/export")
    assert downloaded.status_code == 200
    target = tmp_path/"download.pt"
    target.write_bytes(downloaded.content)
    cpu_model = reload_model(target)
    assert cpu_model.authenticate(stroke("normal",1))["role"] == "normal"
    assert local.post(checkpoint+"/activate", json={}).status_code == 200
    assert local.post("/api/admin/session", json={"key":KEY}).status_code == 200
    with local.websocket_connect(WS+"/ws/admin", headers={"origin": ORIGIN}) as socket:
        assert socket.receive_json()["type"] == "connected"
        normal = local.post("/api/auth", json={"points":stroke("normal",1)}).json()
        n_event = socket.receive_json()["event"]
        with local.websocket_connect(WS+"/ws/terminal", headers={"origin": ORIGIN}) as terminal:
            terminal.send_json({"points":stroke("distress",1)})
            distress = terminal.receive_json()
        d_event = socket.receive_json()["event"]
        invalid = local.post("/api/auth", json={"points":stroke("invalid",1)}).json()
        assert normal == distress == {"granted":True}
        assert not n_event["distress"] and d_event["distress"]
        assert invalid == {"granted":False}
