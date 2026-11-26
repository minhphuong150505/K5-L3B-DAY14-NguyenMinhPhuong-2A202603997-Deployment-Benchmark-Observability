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
