"""
Cost guard (tiêu chí 8) — cộng dồn chi phí LLM trong Redis và chặn khi vượt budget.
"""
from datetime import datetime, timezone

from fastapi import HTTPException

from app import config, redis_client

# Giá USD / 1K tokens (tham khảo gpt-4o-mini)
PRICE_INPUT_PER_1K = 0.00015
PRICE_OUTPUT_PER_1K = 0.0006


def _budget_key() -> str:
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return f"cost:daily:{day}"


def check_budget() -> None:
    """Gọi TRƯỚC khi gọi LLM. Hết budget → raise HTTPException(status_code=402)."""
    client = redis_client.get_redis()
    if client is None:
        raise HTTPException(status_code=503, detail="Cost guard backend unavailable")

    try:
        raw = client.get(_budget_key())
        spent = float(raw or 0.0)
    except Exception:
        raise HTTPException(status_code=503, detail="Cost guard backend unavailable")

    if spent >= config.settings.daily_budget_usd:
        raise HTTPException(
            status_code=402,
            detail="Daily budget exceeded",
        )


def record_cost(input_tokens: int, output_tokens: int) -> float:
    """Gọi SAU khi gọi LLM. Cộng chi phí của request vào tổng, trả về chi phí request."""
    cost = (
        (input_tokens / 1000.0) * PRICE_INPUT_PER_1K
        + (output_tokens / 1000.0) * PRICE_OUTPUT_PER_1K
    )
    client = redis_client.get_redis()
    if client is not None:
        try:
            key = _budget_key()
            client.incrbyfloat(key, cost)
            client.expire(key, 2 * 24 * 3600)
        except Exception:
            pass
    return cost
