import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api import (
    LOGIN_ACCOUNT_FAILURE_LIMIT,
    LOGIN_FAILURE_WINDOW_SECONDS,
    LOGIN_IP_FAILURE_LIMIT,
    login,
)
from app.schemas import LoginRequest


class FakeRedis:
    def __init__(self) -> None:
        self.values: dict[str, str] = {}
        self.expiry: dict[str, int] = {}

    async def get(self, key: str) -> str | None:
        return self.values.get(key)

    async def incr(self, key: str) -> int:
        value = int(self.values.get(key, "0")) + 1
        self.values[key] = str(value)
        return value

    async def expire(self, key: str, seconds: int) -> None:
        self.expiry[key] = seconds

    async def delete(self, key: str) -> None:
        self.values.pop(key, None)
        self.expiry.pop(key, None)


class FakeSession:
    def __init__(self) -> None:
        self.lookups = 0

    async def scalar(self, _query: object) -> None:
        self.lookups += 1
        return None


def make_http_request(redis: FakeRedis, client_ip: str):
    return SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(redis=redis)),
        client=SimpleNamespace(host="127.0.0.1"),
        headers={"x-forwarded-for": client_ip},
    )


def test_login_limits_failed_attempts_per_account_and_client_ip() -> None:
    redis = FakeRedis()
    session = FakeSession()
    http_request = make_http_request(redis, "203.0.113.8")
    request = LoginRequest.model_validate(
        {"email": "person@example.com", "password": "WrongPassword9!"}
    )

    for _ in range(LOGIN_ACCOUNT_FAILURE_LIMIT):
        with pytest.raises(HTTPException) as error:
            asyncio.run(login(request, http_request, session))
        assert error.value.status_code == 401

    account_key = "login-failures:account:person@example.com"
    ip_key = "login-failures:ip:203.0.113.8"
    assert redis.values[account_key] == str(LOGIN_ACCOUNT_FAILURE_LIMIT)
    assert redis.values[ip_key] == str(LOGIN_ACCOUNT_FAILURE_LIMIT)
    assert redis.expiry[account_key] == LOGIN_FAILURE_WINDOW_SECONDS

    with pytest.raises(HTTPException) as error:
        asyncio.run(login(request, http_request, session))

    assert error.value.status_code == 429
    assert session.lookups == LOGIN_ACCOUNT_FAILURE_LIMIT


def test_login_ip_limit_applies_across_different_accounts() -> None:
    redis = FakeRedis()
    session = FakeSession()
    http_request = make_http_request(redis, "203.0.113.9")

    for index in range(LOGIN_IP_FAILURE_LIMIT):
        request = LoginRequest.model_validate(
            {
                "email": f"person{index}@example.com",
                "password": "WrongPassword9!",
            }
        )
        with pytest.raises(HTTPException) as error:
            asyncio.run(login(request, http_request, session))
        assert error.value.status_code == 401

    request = LoginRequest.model_validate(
        {"email": "another@example.com", "password": "WrongPassword9!"}
    )
    with pytest.raises(HTTPException) as error:
        asyncio.run(login(request, http_request, session))

    assert error.value.status_code == 429
    assert session.lookups == LOGIN_IP_FAILURE_LIMIT
