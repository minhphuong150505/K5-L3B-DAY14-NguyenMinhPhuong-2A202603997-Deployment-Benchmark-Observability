"""
Kết nối Redis dùng chung cho rate limiter và cost guard.

App vẫn khởi động được khi Redis chưa sẵn sàng (không ping lúc import).
"""
from __future__ import annotations

import redis

from app import config


def _create_client() -> redis.Redis | None:
    url = config.settings.redis_url
    if not url:
        return None
    return redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=1.0,
        socket_timeout=1.0,
    )


r = _create_client()


def get_redis():
    return r


def redis_healthy() -> bool:
    client = get_redis()
    if client is None:
        return False
    try:
        return bool(client.ping())
    except Exception:
        return False


def close_redis() -> None:
    client = get_redis()
    if client is not None:
        try:
            client.close()
        except Exception:
            pass
