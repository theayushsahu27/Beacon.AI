from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import workspace_router
from app.database import get_db
from app.dependencies import get_current_user
from app.models import WorkspaceBranding


class InMemorySession:
    def __init__(self) -> None:
        self.branding: WorkspaceBranding | None = None

    async def get(self, model, _identifier):
        return self.branding if model is WorkspaceBranding else None

    def add(self, instance: object) -> None:
        if isinstance(instance, WorkspaceBranding):
            self.branding = instance

    async def commit(self) -> None:
        return None


def create_client(role: str, session: InMemorySession) -> TestClient:
    app = FastAPI()
    app.include_router(workspace_router)
    app.dependency_overrides[get_current_user] = lambda: {
        "email": "admin@example.com",
        "role": role,
    }
    app.dependency_overrides[get_db] = lambda: session
    return TestClient(app)


def test_only_super_admin_can_update_workspace_branding() -> None:
    session = InMemorySession()
    with create_client("ADMIN", session) as client:
        response = client.put(
            "/workspace/branding",
            json={"companyName": "Northstar Labs", "companyLogo": None},
        )

    assert response.status_code == 403
    assert session.branding is None


def test_super_admin_can_save_and_read_workspace_branding() -> None:
    session = InMemorySession()
    with create_client("SUPER_ADMIN", session) as client:
        updated = client.put(
            "/workspace/branding",
            json={"companyName": "Northstar Labs", "companyLogo": None},
        )
        current = client.get("/workspace/branding")

    assert updated.status_code == 200
    assert updated.json() == {
        "companyName": "Northstar Labs",
        "companyLogo": None,
    }
    assert current.json() == updated.json()
