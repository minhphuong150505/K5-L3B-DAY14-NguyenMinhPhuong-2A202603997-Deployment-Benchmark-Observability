"""Unit and API tests for Part 6 Production AI Agent (TDD)."""
import json
import logging
import os
import sys
import time
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


class FakeRedis:
    """In-memory fake Redis supporting sorted sets, floats, expiry and ping."""

    def __init__(self, healthy: bool = True):
        self.healthy = healthy
        self.zsets: dict[str, dict[str, float]] = {}
        self.kv: dict[str, str] = {}
        self.lists: dict[str, list[str]] = {}
        self.ttls: dict[str, int] = {}

    def ping(self) -> bool:
        if not self.healthy:
            raise ConnectionError("Redis unavailable")
        return True

    def zremrangebyscore(self, key: str, min_score: float, max_score: float) -> int:
        zset = self.zsets.setdefault(key, {})
        to_del = [m for m, s in zset.items() if min_score <= s <= max_score]
        for m in to_del:
            del zset[m]
        return len(to_del)

    def zcard(self, key: str) -> int:
        return len(self.zsets.get(key, {}))

    def zadd(self, key: str, mapping: dict[str, float]) -> int:
        zset = self.zsets.setdefault(key, {})
        zset.update(mapping)
        return len(mapping)

    def expire(self, key: str, seconds: int) -> bool:
        self.ttls[key] = seconds
        return True

    def get(self, key: str):
        return self.kv.get(key)

    def incrbyfloat(self, key: str, amount: float = 1.0) -> float:
        cur = float(self.kv.get(key, 0.0)) + float(amount)
        self.kv[key] = str(cur)
        return cur

    def lpush(self, key: str, *values: str) -> int:
        lst = self.lists.setdefault(key, [])
        for v in values:
            lst.insert(0, v)
        return len(lst)

    def ltrim(self, key: str, start: int, end: int) -> bool:
        lst = self.lists.get(key, [])
        self.lists[key] = lst[start : end + 1]
        return True

    def lrange(self, key: str, start: int, end: int) -> list[str]:
        lst = self.lists.get(key, [])
        if end < 0:
            end = len(lst) + end
        return lst[start : end + 1]

    def delete(self, *keys: str) -> int:
        removed = 0
        for k in keys:
            for store in (self.kv, self.zsets, self.lists):
                if k in store:
                    del store[k]
                    removed += 1
        return removed

    def pipeline(self):
        return _FakePipeline(self)

    def close(self):
        pass


class _FakePipeline:
    def __init__(self, fake: FakeRedis):
        self.fake = fake
        self.ops = []

    def zremrangebyscore(self, *args):
        self.ops.append(("zremrangebyscore", args))
        return self

    def zcard(self, *args):
        self.ops.append(("zcard", args))
        return self

    def zadd(self, *args):
        self.ops.append(("zadd", args))
        return self

    def lpush(self, *args):
        self.ops.append(("lpush", args))
        return self

    def ltrim(self, *args):
        self.ops.append(("ltrim", args))
        return self

    def expire(self, *args):
        self.ops.append(("expire", args))
        return self

    def execute(self):
        return [getattr(self.fake, name)(*args) for name, args in self.ops]


@pytest.fixture()
def env_setup(monkeypatch):
    monkeypatch.setenv("AGENT_API_KEY", "test-secret-key")
    monkeypatch.setenv("REDIS_URL", "redis://localhost:6379/0")
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "3")
    monkeypatch.setenv("DAILY_BUDGET_USD", "10.0")
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("PORT", "8000")


def test_settings_read_from_env(env_setup):
    from app.config import Settings

    s = Settings()
    assert s.agent_api_key == "test-secret-key"
    assert s.redis_url == "redis://localhost:6379/0"
    assert s.rate_limit_per_minute == 3
    assert s.daily_budget_usd == 10.0
    assert s.environment == "test"
    assert s.port == 8000


def test_health_and_ready_endpoints(env_setup, monkeypatch):
    import app.redis_client as rc
    from app.main import app

    fake = FakeRedis(healthy=True)
    monkeypatch.setattr(rc, "r", fake)

    client = TestClient(app)
    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["status"] == "ok"

    res_ready = client.get("/ready")
    assert res_ready.status_code == 200

    # When Redis goes down, /health stays 200 and /ready returns 503
    fake.healthy = False
    assert client.get("/health").status_code == 200
    assert client.get("/ready").status_code == 503


def test_auth_missing_and_wrong_key_returns_401(env_setup, monkeypatch):
    import app.config as cfg
    import app.redis_client as rc
    from app.main import app

    monkeypatch.setattr(cfg, "settings", cfg.Settings())
    monkeypatch.setattr(rc, "r", FakeRedis(healthy=True))
    client = TestClient(app)

    r_missing = client.post("/ask", json={"question": "Hello"})
    assert r_missing.status_code == 401

    r_wrong = client.post("/ask", headers={"X-API-Key": "wrong"}, json={"question": "Hello"})
    assert r_wrong.status_code == 401


def test_ask_success_and_validation_error(env_setup, monkeypatch):
    import app.config as cfg
    import app.redis_client as rc
    from app.main import app

    monkeypatch.setattr(cfg, "settings", cfg.Settings())
    monkeypatch.setattr(rc, "r", FakeRedis(healthy=True))
    client = TestClient(app)

    r_ok = client.post(
        "/ask",
        headers={"X-API-Key": "test-secret-key"},
        json={"question": "What is docker?", "user_id": "u1"},
    )
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert "answer" in body

    r_bad = client.post(
        "/ask",
        headers={"X-API-Key": "test-secret-key"},
        json={"invalid": "payload"},
    )
    assert r_bad.status_code == 422


def test_rate_limit_returns_429_with_retry_after(env_setup, monkeypatch):
    import app.config as cfg
    import app.redis_client as rc
    from app.main import app

    monkeypatch.setattr(cfg, "settings", cfg.Settings())
    monkeypatch.setattr(rc, "r", FakeRedis(healthy=True))
    client = TestClient(app)

    headers = {"X-API-Key": "test-secret-key"}
    for i in range(3):
        resp = client.post("/ask", headers=headers, json={"question": f"Hi {i}"})
        assert resp.status_code == 200

    resp_429 = client.post("/ask", headers=headers, json={"question": "Hi 4"})
    assert resp_429.status_code == 429
    assert "retry-after" in {k.lower() for k in resp_429.headers}


def test_cost_guard_returns_402_when_budget_exceeded(env_setup, monkeypatch):
    import app.config as cfg
    import app.redis_client as rc
    from app.main import app

    monkeypatch.setenv("DAILY_BUDGET_USD", "0.000001")
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "100")
    monkeypatch.setattr(cfg, "settings", cfg.Settings())
    monkeypatch.setattr(rc, "r", FakeRedis(healthy=True))
    client = TestClient(app)

    headers = {"X-API-Key": "test-secret-key"}
    codes = [
        client.post("/ask", headers=headers, json={"question": "Explain deployment"}).status_code
        for _ in range(3)
    ]
    assert 402 in codes


def test_structured_json_logging(env_setup):
    from app.main import JsonFormatter

    formatter = JsonFormatter()
    rec = logging.LogRecord("app", logging.INFO, "main.py", 10, "hello", (), None)
    rendered = formatter.format(rec)
    parsed = json.loads(rendered)
    assert isinstance(parsed, dict)
    assert parsed["lvl"] == "INFO"
    assert "ts" in parsed


def test_admin_logs_stats_and_reset(env_setup, monkeypatch):
    import app.config as cfg
    import app.redis_client as rc
    from app.main import app

    monkeypatch.setattr(cfg, "settings", cfg.Settings())
    fake = FakeRedis(healthy=True)
    monkeypatch.setattr(rc, "r", fake)
    client = TestClient(app)

    # Admin endpoints require X-API-Key
    assert client.get("/admin/logs").status_code == 401
    assert client.get("/admin/stats").status_code == 401

    headers = {"X-API-Key": "test-secret-key"}
    # Trigger a 401 and a 200
    assert client.post("/ask", json={"question": "no auth"}).status_code == 401
    assert client.post("/ask", headers=headers, json={"question": "What is docker?", "user_id": "demo"}).status_code == 200

    # Fetch logs & filter
    r_logs = client.get("/admin/logs", headers=headers)
    assert r_logs.status_code == 200
    data = r_logs.json()
    assert data["total"] >= 2
    assert any(l.get("event") == "agent_ask" for l in data["logs"])

    r_401 = client.get("/admin/logs?status=401", headers=headers)
    assert r_401.status_code == 200
    assert all(l.get("status") == 401 for l in r_401.json()["logs"])

    # Fetch stats
    r_stats = client.get("/admin/stats", headers=headers)
    assert r_stats.status_code == 200
    stats = r_stats.json()
    assert stats["ready"] is True
    assert stats["rate_limit"]["used_in_window"] == 1
    assert stats["rate_limit"]["limit_per_minute"] == 3
    assert stats["budget"]["spent_usd"] > 0
    assert stats["summary"]["total_requests"] >= 2

    # Exhaust rate limit, then reset via /admin/reset-limits
    assert client.post("/ask", headers=headers, json={"question": "q2"}).status_code == 200
    assert client.post("/ask", headers=headers, json={"question": "q3"}).status_code == 200
    assert client.post("/ask", headers=headers, json={"question": "q4"}).status_code == 429

    r_reset = client.post("/admin/reset-limits", headers=headers, json={"reset_rate_limit": True, "reset_budget": False})
    assert r_reset.status_code == 200
    assert client.post("/ask", headers=headers, json={"question": "q5 after reset"}).status_code == 200

    # Clear logs
    r_clear = client.delete("/admin/logs", headers=headers)
    assert r_clear.status_code == 200
    assert client.get("/admin/logs", headers=headers).json()["total"] == 0

