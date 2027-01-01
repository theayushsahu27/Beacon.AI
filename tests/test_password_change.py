import asyncio
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient

from app.api import auth_router, change_password
from app.database import get_db
from app.dependencies import get_current_user
from app.models import AuditEvent
from app.schemas import ChangePasswordRequest
from app.security import hash_password, verify_password
from services.auth.main import app as auth_service_app
from services.auth.main import redact_password_validation_input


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
    def __init__(self, user: SimpleNamespace) -> None:
        self.user = user
        self.added: list[object] = []
        self.committed = False

    async def scalar(self, _: object) -> SimpleNamespace:
        return self.user

    def add(self, instance: object) -> None:
        self.added.append(instance)

    async def commit(self) -> None:
        self.committed = True


def make_change_request(
    current_password: str = "CurrentPassword9!",
) -> ChangePasswordRequest:
    return ChangePasswordRequest.model_validate(
        {
            "currentPassword": current_password,
            "newPassword": "NewPassword9!",
            "confirmPassword": "NewPassword9!",
        }
    )


def make_dependencies():
    user = SimpleNamespace(
        user_id=42,
        email="person@example.com",
        password_hash=hash_password("CurrentPassword9!"),
    )
    redis = FakeRedis()
    session = FakeSession(user)
    http_request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(redis=redis))
    )
    actor = {"email": user.email, "role": "ENGINEER"}
    return user, redis, session, http_request, actor


def test_change_password_updates_hash_and_returns_no_password_data() -> None:
    user, redis, session, http_request, actor = make_dependencies()
    previous_hash = user.password_hash

    response = asyncio.run(
        change_password(
            make_change_request(),
            http_request,
            session,
            actor,
        )
    )

    assert response == {
        "message": "Your password has been changed successfully."
    }
    assert session.committed
    assert user.password_hash != previous_hash
    assert verify_password("NewPassword9!", user.password_hash)
    assert not verify_password("CurrentPassword9!", user.password_hash)
    assert "password-change-failures:person@example.com" not in redis.values
    audit_event = next(item for item in session.added if isinstance(item, AuditEvent))
    assert audit_event.action == "PASSWORD_CHANGED"
    assert audit_event.details == {}
    assert "NewPassword9!" not in repr(response)
    assert "NewPassword9!" not in repr(audit_event.details)


def test_change_password_rejects_an_incorrect_current_password() -> None:
    user, redis, session, http_request, actor = make_dependencies()
    previous_hash = user.password_hash

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            change_password(
                make_change_request("WrongPassword9!"),
                http_request,
                session,
                actor,
            )
        )

    assert error.value.status_code == 400
    assert error.value.detail == "Incorrect current password."
    assert user.password_hash == previous_hash
    assert not session.committed
    assert redis.values["password-change-failures:person@example.com"] == "1"
    assert redis.expiry["password-change-failures:person@example.com"] == 900


def test_change_password_limits_repeated_incorrect_password_attempts() -> None:
    _, _, session, http_request, actor = make_dependencies()

    for _ in range(5):
        with pytest.raises(HTTPException) as error:
            asyncio.run(
                change_password(
                    make_change_request("WrongPassword9!"),
                    http_request,
                    session,
                    actor,
                )
            )
        assert error.value.status_code == 400

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            change_password(
                make_change_request(),
                http_request,
                session,
                actor,
            )
        )

    assert error.value.status_code == 429


def test_password_validation_response_redacts_submitted_passwords() -> None:
    current_password = "CurrentPrivate9!"
    new_password = "NewPrivate9!"
    _, redis, session, _, actor = make_dependencies()
    test_app = FastAPI()
    test_app.include_router(auth_router)
    test_app.add_exception_handler(
        RequestValidationError,
        redact_password_validation_input,
    )
    test_app.state.redis = redis

    async def provide_session():
        return session

    async def provide_actor():
        return actor

    test_app.dependency_overrides[get_db] = provide_session
    test_app.dependency_overrides[get_current_user] = provide_actor

    with TestClient(test_app) as client:
        missing_confirmation_response = client.post(
            "/auth/change-password",
            json={
                "currentPassword": current_password,
                "newPassword": new_password,
            },
        )
        policy_error_response = client.post(
            "/auth/change-password",
            json={
                "currentPassword": current_password,
                "newPassword": "weakpassword9",
                "confirmPassword": "weakpassword9",
            },
        )

    missing_confirmation_payload = missing_confirmation_response.text
    policy_error_payload = policy_error_response.text

    assert missing_confirmation_response.status_code == 422
    assert "CurrentPrivate9!" not in missing_confirmation_payload
    assert "NewPrivate9!" not in missing_confirmation_payload
    assert "confirmPassword" in missing_confirmation_payload
    assert policy_error_response.status_code == 422
    assert "CurrentPrivate9!" not in policy_error_payload
    assert "weakpassword9" not in policy_error_payload
    assert "newPassword" in policy_error_payload
    assert (
        auth_service_app.exception_handlers[RequestValidationError]
        is redact_password_validation_input
    )
