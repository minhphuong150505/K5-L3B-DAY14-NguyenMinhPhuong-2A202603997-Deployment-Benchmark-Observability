"""
Production AI Agent — Part 6 Final Project.
"""
from __future__ import annotations

import json
import logging
import os
import signal
import sys
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app import config, redis_client
from app.auth import verify_api_key
from app.cost_guard import check_budget, get_budget_usage, record_cost, reset_budget
from app.rate_limiter import check_rate_limit, get_rate_limit_usage, reset_rate_limit
from utils.mock_llm import ask as llm_ask

LOGS_REDIS_KEY = "logs:recent"
MAX_STORED_LOGS = 200


class JsonFormatter(logging.Formatter):
    """Mọi dòng log của app là một JSON object hợp lệ."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "lvl": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        extra = getattr(record, "extra_fields", None)
        if isinstance(extra, dict):
            payload.update(extra)
        if record.exc_info:
            payload["exc_type"] = record.exc_info[0].__name__ if record.exc_info[0] else "Error"
        return json.dumps(payload, ensure_ascii=False)


def _setup_logger() -> logging.Logger:
    app_logger = logging.getLogger("app")
    app_logger.setLevel(logging.INFO)
    app_logger.propagate = False
    if not app_logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(JsonFormatter())
        app_logger.addHandler(handler)
    return app_logger


logger = _setup_logger()
START_TIME = time.time()


def _store_log_in_redis(payload: dict) -> None:
    client = redis_client.get_redis()
    if client is None:
        return
    try:
        pipe = client.pipeline()
        pipe.lpush(LOGS_REDIS_KEY, json.dumps(payload, ensure_ascii=False))
        pipe.ltrim(LOGS_REDIS_KEY, 0, MAX_STORED_LOGS - 1)
        pipe.expire(LOGS_REDIS_KEY, 86400)
        pipe.execute()
    except Exception:
        pass


def log_event(event: str, level: int = logging.INFO, store: bool = True, **fields) -> None:
    extra = {"event": event, **fields}
    logger.log(level, event, extra={"extra_fields": extra})
    if store:
        record_payload = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "lvl": logging.getLevelName(level),
            "logger": "app",
            **extra,
        }
        _store_log_in_redis(record_payload)


# Đăng ký SIGTERM để ghi log JSON và gọi lại handler cũ của uvicorn
_previous_sigterm = signal.getsignal(signal.SIGTERM)


def _on_sigterm(signum, frame):
    log_event("sigterm_received", store=False, signal=signum)
    if callable(_previous_sigterm):
        _previous_sigterm(signum, frame)


if hasattr(signal, "SIGTERM"):
    signal.signal(signal.SIGTERM, _on_sigterm)


@asynccontextmanager
async def lifespan(app: FastAPI):
    log_event(
        "startup",
        environment=config.settings.environment,
        port=config.settings.port,
    )
    yield
    log_event("shutdown", store=False, environment=config.settings.environment)
    redis_client.close_redis()


app = FastAPI(title="Production AI Agent", version="1.0.0", lifespan=lifespan)

_allowed_origins = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    started = time.perf_counter()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        path = request.url.path
        should_store = not path.startswith("/admin/")
        lvl = logging.ERROR if status_code >= 500 else (logging.WARNING if status_code >= 400 else logging.INFO)
        log_event(
            "http_request",
            level=lvl,
            store=should_store,
            method=request.method,
            path=path,
            status=status_code,
            ms=elapsed_ms,
            environment=config.settings.environment,
        )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    log_event(
        "unhandled_error",
        level=logging.ERROR,
        path=request.url.path,
        error_type=type(exc).__name__,
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    user_id: str | None = Field(default=None, max_length=128)


class ResetLimitsRequest(BaseModel):
    reset_rate_limit: bool = True
    reset_budget: bool = False


def _read_recent_logs() -> list[dict]:
    client = redis_client.get_redis()
    if client is None:
        return []
    try:
        raw_items = client.lrange(LOGS_REDIS_KEY, 0, MAX_STORED_LOGS - 1)
    except Exception:
        return []
    parsed: list[dict] = []
    for item in raw_items:
        try:
            obj = json.loads(item)
            if isinstance(obj, dict):
                parsed.append(obj)
        except Exception:
            continue
    return parsed


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 2)


@app.get("/health")
def health():
    """Liveness probe — luôn trả 200 khi process còn chạy, kể cả khi mất Redis."""
    return {
        "status": "ok",
        "environment": config.settings.environment,
        "uptime_seconds": round(time.time() - START_TIME, 1),
    }


@app.get("/ready")
def ready():
    """Readiness probe — 200 khi Redis sẵn sàng, 503 khi mất kết nối Redis."""
    if not redis_client.redis_healthy():
        raise HTTPException(status_code=503, detail="Redis unavailable")
    return {"status": "ready", "redis": "ok"}


@app.post("/ask")
def ask(body: AskRequest, api_key: str = Depends(verify_api_key)):
    check_rate_limit(api_key)
    check_budget()

    started = time.perf_counter()
    answer = llm_ask(body.question)
    llm_ms = round((time.perf_counter() - started) * 1000, 2)
    input_tokens = max(1, len(body.question) // 4)
    output_tokens = max(1, len(answer) // 4)
    cost_usd = record_cost(input_tokens, output_tokens)

    log_event(
        "agent_ask",
        user_id=body.user_id or "anonymous",
        question_preview=body.question[:120],
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cost_usd=round(cost_usd, 8),
        ms=llm_ms,
    )

    return {
        "question": body.question,
        "answer": answer,
        "latency_ms": llm_ms,
        "usage": {
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "cost_usd": round(cost_usd, 8),
        },
    }


@app.get("/admin/logs")
def admin_logs(
    limit: int = Query(default=100, ge=1, le=200),
    level: str | None = None,
    event: str | None = None,
    status: int | None = None,
    q: str | None = None,
    _api_key: str = Depends(verify_api_key),
):
    """Lấy danh sách structured JSON logs gần nhất từ Redis kèm bộ lọc."""
    logs = _read_recent_logs()
    if level:
        lvl_up = level.upper()
        logs = [item for item in logs if str(item.get("lvl", "")).upper() == lvl_up]
    if event:
        logs = [item for item in logs if item.get("event") == event]
    if status is not None:
        logs = [item for item in logs if item.get("status") == status]
    if q:
        q_low = q.lower()
        logs = [item for item in logs if q_low in json.dumps(item, ensure_ascii=False).lower()]

    return {
        "total": len(logs),
        "logs": logs[:limit],
    }


@app.delete("/admin/logs")
def clear_admin_logs(_api_key: str = Depends(verify_api_key)):
    """Xoá bộ đệm logs trong Redis để bắt đầu phiên demo sạch."""
    client = redis_client.get_redis()
    if client is not None:
        try:
            client.delete(LOGS_REDIS_KEY)
        except Exception:
            pass
    return {"cleared": True}


@app.get("/admin/stats")
def admin_stats(api_key: str = Depends(verify_api_key)):
    """Tổng hợp sức khoẻ hệ thống, rate limit, cost guard và thống kê request từ Redis."""
    logs = _read_recent_logs()
    http_logs = [l for l in logs if l.get("event") == "http_request"]
    ask_logs = [l for l in logs if l.get("event") == "agent_ask"]

    status_counts = {"2xx": 0, "401": 0, "402": 0, "429": 0, "4xx_other": 0, "5xx": 0}
    latencies: list[float] = []
    for l in http_logs:
        st = int(l.get("status", 0) or 0)
        if 200 <= st < 300:
            status_counts["2xx"] += 1
        elif st == 401:
            status_counts["401"] += 1
        elif st == 402:
            status_counts["402"] += 1
        elif st == 429:
            status_counts["429"] += 1
        elif 400 <= st < 500:
            status_counts["4xx_other"] += 1
        elif st >= 500:
            status_counts["5xx"] += 1
        if isinstance(l.get("ms"), (int, float)):
            latencies.append(float(l["ms"]))

    total_reqs = len(http_logs)
    err_reqs = status_counts["401"] + status_counts["402"] + status_counts["429"] + status_counts["4xx_other"] + status_counts["5xx"]
    total_in = sum(int(l.get("input_tokens", 0) or 0) for l in ask_logs)
    total_out = sum(int(l.get("output_tokens", 0) or 0) for l in ask_logs)

    return {
        "health": "ok",
        "ready": redis_client.redis_healthy(),
        "environment": config.settings.environment,
        "uptime_seconds": round(time.time() - START_TIME, 1),
        "rate_limit": get_rate_limit_usage(api_key),
        "budget": get_budget_usage(),
        "summary": {
            "total_requests": total_reqs,
            "total_ask_calls": len(ask_logs),
            "status_counts": status_counts,
            "error_rate_pct": round((err_reqs / total_reqs) * 100, 2) if total_reqs else 0.0,
            "latency_ms": {
                "avg": round(sum(latencies) / len(latencies), 2) if latencies else 0.0,
                "p50": _percentile(latencies, 50),
                "p95": _percentile(latencies, 95),
                "max": round(max(latencies), 2) if latencies else 0.0,
            },
            "total_input_tokens": total_in,
            "total_output_tokens": total_out,
        },
        "recent_latencies": [
            {"ts": l.get("ts"), "ms": l.get("ms", 0), "status": l.get("status", 200), "path": l.get("path", "")}
            for l in reversed(http_logs[:30])
        ],
    }


@app.post("/admin/reset-limits")
def admin_reset_limits(body: ResetLimitsRequest, api_key: str = Depends(verify_api_key)):
    """Đặt lại rate limit / budget của key demo trong Redis."""
    res = {
        "rate_limit_reset": reset_rate_limit(api_key) if body.reset_rate_limit else False,
        "budget_reset": reset_budget() if body.reset_budget else False,
    }
    log_event("admin_reset_limits", **res)
    return res
