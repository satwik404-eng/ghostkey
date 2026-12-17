"""Local SQLite persistence. Every public method owns a short transaction."""
from contextlib import contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
import uuid

DEFAULT_CLASSES = (
    ("normal", "Normal authentication", "normal"),
    ("distress", "Silent distress", "distress"),
    ("invalid", "Invalid or unauthorised", "invalid"),
)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id():
    return uuid.uuid4().hex


def recording_signature(points):
    first_t = points[0]["t"]
    values = [[round(p["x"], 5), round(p["y"], 5), round(p["t"] - first_t, 5)] for p in points]
    return sha256(json.dumps(values, separators=(",", ":")).encode()).hexdigest()


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS classes(id TEXT PRIMARY KEY,name TEXT UNIQUE,role TEXT);
                CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,name TEXT,kind TEXT,created TEXT);
                CREATE TABLE IF NOT EXISTS samples(id TEXT PRIMARY KEY,class_id TEXT REFERENCES classes(id),
                    session_id TEXT REFERENCES sessions(id),points TEXT,features TEXT,stats TEXT,
                    pointer TEXT,challenge TEXT,created TEXT);
                CREATE TABLE IF NOT EXISTS sample_signatures(signature TEXT PRIMARY KEY,
                    sample_id TEXT UNIQUE REFERENCES samples(id) ON DELETE CASCADE);
                CREATE TABLE IF NOT EXISTS experiments(id TEXT PRIMARY KEY,payload TEXT);
                CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
                CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,payload TEXT);
            """)
            db.executemany("INSERT OR IGNORE INTO classes VALUES (?,?,?)", DEFAULT_CLASSES)
            db.execute("INSERT OR IGNORE INTO sessions VALUES (?,?,?,?)",
                       ("primary", "Session 01", "development", now()))

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path / "ghostkey.sqlite3", timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def list_classes(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute("SELECT * FROM classes ORDER BY rowid")]

    def list_sessions(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute("SELECT * FROM sessions ORDER BY rowid")]

    def add_class(self, name, role):
        item = {"id": new_id(), "name": name, "role": role}
        with self.connect() as db:
            db.execute("INSERT INTO classes VALUES (:id,:name,:role)", item)
        return item

    def add_session(self, name, kind):
        item = {"id": new_id(), "name": name, "kind": kind, "created": now()}
        with self.connect() as db:
            db.execute("INSERT INTO sessions VALUES (:id,:name,:kind,:created)", item)
        return item

    def add_sample(self, item):
        with self.connect() as db:
            db.execute("""INSERT INTO samples VALUES (:id,:class_id,:session_id,:points,:features,
                :stats,:pointer,:challenge,:created)""",
                       {**item, **{key: json.dumps(item[key]) for key in ("points", "features", "stats")}})
            db.execute("INSERT INTO sample_signatures VALUES (?,?)",
                       (recording_signature(item["points"]), item["id"]))

    def samples(self, full=False):
        fields = "*" if full else "id,class_id,session_id,stats,pointer,challenge,created"
        with self.connect() as db:
            rows = db.execute(f"SELECT {fields} FROM samples ORDER BY rowid DESC")
            return [self.decode_sample(row) for row in rows]

    def sample(self, sample_id):
        with self.connect() as db:
            row = db.execute("SELECT * FROM samples WHERE id=?", (sample_id,)).fetchone()
            return self.decode_sample(row) if row else None

    @staticmethod
    def decode_sample(row):
        return {k: json.loads(v) if k in ("points", "stats", "features") else v
                for k, v in dict(row).items()}

    def delete_sample(self, sample_id):
        with self.connect() as db:
            return bool(db.execute("DELETE FROM samples WHERE id=?", (sample_id,)).rowcount)

    def put(self, table, item):
        assert table in ("events", "experiments")
        with self.connect() as db:
            db.execute(f"INSERT INTO {table} VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                       (item["id"], json.dumps(item, allow_nan=False)))

    def records(self, table, limit=100):
        assert table in ("events", "experiments")
        with self.connect() as db:
            return [json.loads(row[0]) for row in db.execute(
                f"SELECT payload FROM {table} ORDER BY rowid DESC LIMIT ?", (limit,))]

    def setting(self, key, value=None):
        with self.connect() as db:
            if value is not None:
                db.execute("INSERT OR REPLACE INTO settings VALUES (?,?)", (key, value))
            row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            return row[0] if row else None
