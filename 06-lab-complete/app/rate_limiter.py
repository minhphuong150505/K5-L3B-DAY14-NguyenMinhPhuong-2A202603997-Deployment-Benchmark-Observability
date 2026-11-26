"""
Rate limiting (tiêu chí 7) — sliding window 60 giây lưu trong Redis sorted set.
"""
import time
import uuid

from fastapi import HTTPException

from app import config, redis_client

WINDOW_SECONDS = 60


def check_rate_limit(key: str) -> None:
    client = redis_client.get_redis()
    if client is None:
        raise HTTPException(status_code=503, detail="Rate limiter backend unavailable")

    limit = config.settings.rate_limit_per_minute
    now = time.time()
    window_start = now - WINDOW_SECONDS
    redis_key = f"ratelimit:{key}"

    try:
        pipe = client.pipeline()
        pipe.zremrangebyscore(redis_key, 0, window_start)
        pipe.zcard(redis_key)
        _, current_count = pipe.execute()

        if current_count >= limit:
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded",
                headers={"Retry-After": str(WINDOW_SECONDS)},
            )

        member = f"{now}:{uuid.uuid4().hex}"
        pipe = client.pipeline()
        pipe.zadd(redis_key, {member: now})
        pipe.expire(redis_key, WINDOW_SECONDS + 5)
        pipe.execute()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="Rate limiter backend unavailable")


def get_rate_limit_usage(key: str) -> dict:
    limit = config.settings.rate_limit_per_minute
    client = redis_client.get_redis()
    if client is None:
        return {"limit_per_minute": limit, "used_in_window": 0, "remaining": limit, "window_seconds": WINDOW_SECONDS}
    now = time.time()
    redis_key = f"ratelimit:{key}"
    try:
        pipe = client.pipeline()
        pipe.zremrangebyscore(redis_key, 0, now - WINDOW_SECONDS)
        pipe.zcard(redis_key)
        _, used = pipe.execute()
        used_int = int(used or 0)
        return {
            "limit_per_minute": limit,
            "used_in_window": used_int,
            "remaining": max(0, limit - used_int),
            "window_seconds": WINDOW_SECONDS,
        }
    except Exception:
        return {"limit_per_minute": limit, "used_in_window": 0, "remaining": limit, "window_seconds": WINDOW_SECONDS}


def reset_rate_limit(key: str) -> bool:
    client = redis_client.get_redis()
    if client is None:
        return False
    try:
        client.delete(f"ratelimit:{key}")
        return True
    except Exception:
        return False
