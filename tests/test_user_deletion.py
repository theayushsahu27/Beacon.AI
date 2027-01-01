import asyncio
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import auth_router
from app.database import get_db
from app.dependencies import get_current_user
from app.events import _handle_user_deleted, _handle_user_registered
from app.models import AuditEvent, EventOutbox, User


class ScalarResults:
    def __init__(self, values):
        self.values = values

    def all(self):
        return self.values


class FakeRedis:
    def __init__(self):
        self.deleted_keys: list[str] = []

    async def delete(self, key: str) -> None:
        self.deleted_keys.append(key)


class FakeSession:
    def __init__(self, users, admins=None, assigned=False):
        self.users = users
        self.admins = admins or []
        self.assigned = assigned
        self.scalars_calls = 0
        self.added = []
        self.deleted = []
        self.committed = False

    async def scalars(self, _statement):
        self.scalars_calls += 1
        values = self.users if self.scalars_calls == 1 else self.admins
        return ScalarResults(values)

    async def scalar(self, _statement, _parameters=None):
        return self.assigned

    def add(self, value):
        self.added.append(value)

    async def delete(self, value):
        self.deleted.append(value)

    async def commit(self):
        self.committed = True


class ProfileSession:
    def __init__(self, scalar_values):
        self.scalar_values = list(scalar_values)
        self.deleted = []
        self.committed = False
        self.scalar_calls = 0

    async def scalar(self, _statement, _parameters=None):
        self.scalar_calls += 1
        return self.scalar_values.pop(0)

    async def delete(self, value):
        self.deleted.append(value)

    async def commit(self):
        self.committed = True


class SessionFactory:
    def __init__(self, session):
        self.session = session

    def __call__(self):
        return self

    async def __aenter__(self):
        return self.session

    async def __aexit__(self, *_args):
        return False


def create_client(session: FakeSession, actor: dict[str, str]):
    app = FastAPI()
    app.include_router(auth_router)
    app.state.redis = FakeRedis()

    async def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = lambda: actor
    return TestClient(app), app


def test_admin_can_bulk_delete_accounts_and_revoke_refresh_tokens() -> None:
    users = [
        User(user_id=3, email="first@example.com", role="ENGINEER"),
        User(user_id=5, email="second@example.com", role="AUDITOR"),
    ]
    session = FakeSession(users)
    actor = {"email": "admin@example.com", "role": "ADMIN"}
    client, app = create_client(session, actor)

    response = client.request("DELETE", "/auth/users", json={"userIds": [3, 5]})

    assert response.status_code == 200
    assert response.json() == {"deletedUserIds": [3, 5], "deletedCount": 2}
    assert session.deleted == users
    assert session.committed
    assert app.state.redis.deleted_keys == [
        "refresh:first@example.com",
        "refresh:second@example.com",
    ]
    assert sum(isinstance(item, EventOutbox) for item in session.added) == 2
    assert sum(
        isinstance(item, AuditEvent) and item.action == "USER_DELETED"
        for item in session.added
    ) == 2
    client.close()


def test_non_admin_cannot_delete_users() -> None:
    session = FakeSession([])
    client, _ = create_client(
        session,
        {"email": "manager@example.com", "role": "TEAM_MANAGER"},
    )

    response = client.request("DELETE", "/auth/users", json={"userIds": [1]})

    assert response.status_code == 403
    assert not session.deleted
    assert not session.committed
    client.close()


def test_admin_cannot_delete_themselves() -> None:
    user = User(user_id=1, email="admin@example.com", role="ADMIN")
    session = FakeSession([user], admins=[1])
    client, _ = create_client(
        session,
        {"email": "admin@example.com", "role": "ADMIN"},
    )

    response = client.request("DELETE", "/auth/users", json={"userIds": [1]})

    assert response.status_code == 409
    assert not session.deleted
    assert not session.committed
    client.close()


def test_last_platform_administrator_cannot_be_deleted() -> None:
    user = User(user_id=1, email="last-admin@example.com", role="ADMIN")
    session = FakeSession([user], admins=[1])
    client, _ = create_client(
        session,
        {"email": "other-admin@example.com", "role": "SUPER_ADMIN"},
    )

    response = client.request("DELETE", "/auth/users", json={"userIds": [1]})

    assert response.status_code == 409
    assert response.json()["detail"] == "At least one platform administrator must remain"
    assert not session.deleted
    assert not session.committed
    client.close()


def test_operationally_assigned_user_must_be_reassigned_before_deletion() -> None:
    user = User(user_id=7, email="responder@example.com", role="ENGINEER")
    session = FakeSession([user], assigned=True)
    client, _ = create_client(
        session,
        {"email": "admin@example.com", "role": "ADMIN"},
    )

    response = client.request("DELETE", "/auth/users", json={"userIds": [7]})

    assert response.status_code == 409
    assert "Reassign them first" in response.json()["detail"]
    assert not session.deleted
    assert not session.committed
    client.close()


def test_user_deleted_event_removes_the_directory_profile() -> None:
    profile = SimpleNamespace(email="responder@example.com")
    session = ProfileSession([profile])

    asyncio.run(
        _handle_user_deleted(
            {"email": "Responder@example.com"},
            SessionFactory(session),
        )
    )

    assert session.deleted == [profile]
    assert session.committed


def test_delayed_registration_event_does_not_restore_a_deleted_user_profile() -> None:
    session = ProfileSession([None])

    asyncio.run(
        _handle_user_registered(
            {
                "email": "deleted@example.com",
                "role": "ENGINEER",
                "fullName": "Deleted User",
            },
            SessionFactory(session),
        )
    )

    assert session.scalar_calls == 1
    assert not session.deleted
    assert not session.committed
