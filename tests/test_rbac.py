import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api import (
    acknowledge_incident,
    approve_access_request,
    create_escalation_policy,
    create_on_call_schedule,
    create_profile,
    incident_visible_to_user,
    get_profile,
    list_profiles_by_team,
    list_profiles,
    list_teams,
    reject_access_request,
    team_is_in_department,
    update_user_role,
    update_user_scope,
)
from app.dependencies import role_grant_allowed
from app.models import EventOutbox, IncidentStatus, Team, User
from app.schemas import (
    AccessApprovalRequest,
    CreateEscalationPolicyRequest,
    CreateOnCallRequest,
    CreateProfileRequest,
    RegisterRequest,
    UpdateUserRoleRequest,
    UpdateUserScopeRequest,
)


def test_registration_cannot_select_an_elevated_role() -> None:
    request = RegisterRequest.model_validate(
        {
            "email": "new-hire@example.com",
            "password": "ValidPassword9!",
            "role": "SUPER_ADMIN",
        }
    )

    assert not hasattr(request, "role")


def test_access_approvers_cannot_grant_above_their_level() -> None:
    assert role_grant_allowed("TEAM_MANAGER", "TEAM_LEAD")
    assert not role_grant_allowed("TEAM_MANAGER", "DEPARTMENT_HEAD")
    assert role_grant_allowed("DEPARTMENT_HEAD", "TEAM_MANAGER")
    assert not role_grant_allowed("ENGINEER", "ENGINEER")


def test_incident_visibility_is_limited_to_team_and_department() -> None:
    incident = SimpleNamespace(
        team_name="Backend Team",
        department="Engineering",
        assigned_to_email="responder@example.com",
        reported_by_email="reporter@example.com",
    )

    assert incident_visible_to_user(
        incident,
        {"email": "other@example.com", "role": "ENGINEER", "team_name": "Backend Team"},
    )
    assert not incident_visible_to_user(
        incident,
        {"email": "other@example.com", "role": "ENGINEER", "team_name": "Android Team"},
    )
    assert incident_visible_to_user(
        incident,
        {
            "email": "head@example.com",
            "role": "DEPARTMENT_HEAD",
            "department": "Engineering",
        },
    )
    assert not incident_visible_to_user(
        incident,
        {
            "email": "head@example.com",
            "role": "DEPARTMENT_HEAD",
            "department": "Operations",
        },
    )


def test_engineer_can_claim_and_acknowledge_unassigned_team_incident() -> None:
    incident = SimpleNamespace(
        team_name="Backend Team",
        reported_by_email="reporter@example.com",
        assigned_to_email=None,
        status=IncidentStatus.OPEN,
        acknowledged_at=None,
    )

    class Session:
        def __init__(self) -> None:
            self.added: list[object] = []

        async def get(self, *_args, **_kwargs):
            return incident

        def add(self, instance: object) -> None:
            self.added.append(instance)

        async def commit(self) -> None:
            return None

        async def refresh(self, _instance: object) -> None:
            return None

    session = Session()
    actor = {
        "email": "engineer@example.com",
        "role": "ENGINEER",
        "team_name": "Backend Team",
    }

    result = asyncio.run(acknowledge_incident(1, None, session, actor))

    assert result.assigned_to_email == actor["email"]
    assert result.status == IncidentStatus.ACKNOWLEDGED
    assert any(
        isinstance(item, EventOutbox)
        and item.topic == "incident-acknowledged"
        and item.payload["acknowledgedByEmail"] == actor["email"]
        for item in session.added
    )


def test_engineer_cannot_acknowledge_another_engineers_incident() -> None:
    incident = SimpleNamespace(
        team_name="Backend Team",
        reported_by_email="reporter@example.com",
        assigned_to_email="responder@example.com",
        status=IncidentStatus.OPEN,
        acknowledged_at=None,
    )

    class Session:
        async def get(self, *_args, **_kwargs):
            return incident

    actor = {
        "email": "engineer@example.com",
        "role": "ENGINEER",
        "team_name": "Backend Team",
    }

    with pytest.raises(HTTPException) as error:
        asyncio.run(acknowledge_incident(1, None, Session(), actor))

    assert error.value.status_code == 403
    assert incident.status == IncidentStatus.OPEN


def test_approving_access_flushes_user_before_publishing_registration_event() -> None:
    access_request = SimpleNamespace(
        id=1,
        email="new-hire@example.com",
        password_hash="hashed-password",
        status="PENDING",
        department="Engineering",
        team_name="Backend Team",
        full_name="New Hire",
        employee_id="ENG-101",
        assigned_role=None,
        reviewed_by=None,
        reviewed_at=None,
    )

    class Session:
        def __init__(self) -> None:
            self.added: list[object] = []
            self.flushed = False

        async def get(self, *_args, **_kwargs):
            return access_request

        async def scalar(self, *_args, **_kwargs):
            return None

        def add(self, instance: object) -> None:
            self.added.append(instance)

        async def flush(self) -> None:
            user = next(item for item in self.added if isinstance(item, User))
            user.created_at = datetime.now(UTC)
            self.flushed = True

        async def commit(self) -> None:
            return None

    session = Session()

    async def approve():
        return await approve_access_request(
            1,
            AccessApprovalRequest.model_validate({"role": "ENGINEER"}),
            session,
            {"role": "SUPER_ADMIN", "email": "admin@example.com"},
        )

    result = asyncio.run(approve())
    registration_event = next(
        item
        for item in session.added
        if isinstance(item, EventOutbox) and item.topic == "user-registered"
    )

    assert session.flushed
    assert result["status"] == "APPROVED"
    assert datetime.fromisoformat(registration_event.payload["registeredAt"])


def test_team_and_directory_lists_use_current_membership_not_stale_token_scope() -> None:
    class Rows:
        def all(self) -> list:
            return []

    class Session:
        def __init__(self) -> None:
            self.queries = []

        async def execute(self, *_args, **_kwargs):
            return SimpleNamespace(first=lambda: ("Backend Team",))

        async def scalars(self, query):
            self.queries.append(query)
            return Rows()

    session = Session()
    actor = {
        "email": "engineer@example.com",
        "role": "ENGINEER",
        "team_name": "Old Team From Token",
    }

    async def load_views() -> None:
        await list_teams(session, actor)
        await list_profiles(session, actor)

    asyncio.run(load_views())

    assert len(session.queries) == 2
    assert all(
        "Backend Team" in query.compile().params.values()
        for query in session.queries
    )


def test_department_head_profile_list_is_limited_to_their_department() -> None:
    class Rows:
        def all(self) -> list:
            return []

    class Session:
        query = None

        async def scalars(self, query):
            self.query = query
            return Rows()

    session = Session()
    actor = {
        "email": "head@example.com",
        "role": "DEPARTMENT_HEAD",
        "department": "Engineering",
    }

    asyncio.run(list_profiles(session, actor))

    assert "Engineering" in session.query.compile().params.values()


def test_department_head_cannot_read_profile_from_another_department() -> None:
    profile = SimpleNamespace(
        email="employee@example.com",
        department="Operations",
        team_id=7,
    )

    class Session:
        async def scalar(self, _query):
            return profile

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            get_profile(
                profile.email,
                Session(),
                {
                    "email": "head@example.com",
                    "role": "DEPARTMENT_HEAD",
                    "department": "Engineering",
                },
            )
        )

    assert error.value.status_code == 404


def test_department_head_without_department_cannot_read_unscoped_profile() -> None:
    profile = SimpleNamespace(
        email="employee@example.com",
        department=None,
        team_id=None,
    )

    class Session:
        async def scalar(self, _query):
            return profile

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            get_profile(
                profile.email,
                Session(),
                {"email": "head@example.com", "role": "DEPARTMENT_HEAD"},
            )
        )

    assert error.value.status_code == 404


def test_department_head_cannot_list_profiles_for_another_department_team() -> None:
    class Session:
        async def get(self, _model, _team_id):
            return SimpleNamespace(name="Operations Team")

        async def scalar(self, _query):
            return None

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            list_profiles_by_team(
                7,
                Session(),
                {
                    "email": "head@example.com",
                    "role": "DEPARTMENT_HEAD",
                    "department": "Engineering",
                },
            )
        )

    assert error.value.status_code == 404


def test_department_head_team_profile_list_filters_profiles_by_department() -> None:
    class Rows:
        def all(self) -> list:
            return []

    class Session:
        profile_query = None

        async def get(self, _model, _team_id):
            return SimpleNamespace(name="Backend Team")

        async def scalar(self, _query):
            return 1

        async def scalars(self, query):
            self.profile_query = query
            return Rows()

    session = Session()
    asyncio.run(
        list_profiles_by_team(
            7,
            session,
            {
                "email": "head@example.com",
                "role": "DEPARTMENT_HEAD",
                "department": "Engineering",
            },
        )
    )

    assert "Engineering" in session.profile_query.compile().params.values()


def test_department_head_cannot_assign_user_to_another_department_team() -> None:
    user = SimpleNamespace(
        email="employee@example.com",
        department="Engineering",
        team_name="Backend Team",
    )

    class Session:
        calls = 0

        async def scalar(self, _query):
            self.calls += 1
            return user if self.calls == 1 else None

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            update_user_scope(
                user.email,
                UpdateUserScopeRequest.model_validate(
                    {"department": "Engineering", "teamName": "Operations Team"}
                ),
                None,
                Session(),
                {
                    "email": "head@example.com",
                    "role": "DEPARTMENT_HEAD",
                    "department": "Engineering",
                },
            )
        )

    assert error.value.status_code == 404
    assert user.team_name == "Backend Team"


def test_department_head_cannot_change_own_scope() -> None:
    user = SimpleNamespace(email="head@example.com", department="Engineering")

    class Session:
        async def scalar(self, _query):
            return user

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            update_user_scope(
                user.email,
                UpdateUserScopeRequest.model_validate(
                    {"department": "Engineering", "teamName": "Backend Team"}
                ),
                None,
                Session(),
                {
                    "email": "head@example.com",
                    "role": "DEPARTMENT_HEAD",
                    "department": "Engineering",
                },
            )
        )

    assert error.value.status_code == 403


def test_department_head_without_department_cannot_change_unscoped_user() -> None:
    user = SimpleNamespace(email="employee@example.com", department=None)

    class Session:
        async def scalar(self, _query):
            return user

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            update_user_scope(
                user.email,
                UpdateUserScopeRequest.model_validate(
                    {"department": None, "teamName": None}
                ),
                None,
                Session(),
                {"email": "head@example.com", "role": "DEPARTMENT_HEAD"},
            )
        )

    assert error.value.status_code == 404


def test_department_head_cannot_change_own_role() -> None:
    user = SimpleNamespace(email="head@example.com")

    class Session:
        async def scalar(self, _query):
            return user

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            update_user_role(
                user.email,
                UpdateUserRoleRequest.model_validate({"role": "ENGINEER"}),
                None,
                Session(),
                {
                    "email": "head@example.com",
                    "role": "DEPARTMENT_HEAD",
                    "department": "Engineering",
                },
            )
        )

    assert error.value.status_code == 403


@pytest.mark.parametrize(
    ("actor", "access_request"),
    [
        (
            {"email": "manager@example.com", "role": "TEAM_MANAGER", "team_name": "Backend"},
            SimpleNamespace(
                id=1,
                status="PENDING",
                team_name="Payments",
                department="Engineering",
                email="person@example.com",
            ),
        ),
        (
            {
                "email": "head@example.com",
                "role": "DEPARTMENT_HEAD",
                "department": "Operations",
            },
            SimpleNamespace(
                id=1,
                status="PENDING",
                team_name="Backend",
                department="Engineering",
                email="person@example.com",
            ),
        ),
    ],
)
def test_reject_access_request_enforces_actor_scope(actor, access_request) -> None:
    class Session:
        async def get(self, *_args, **_kwargs):
            return access_request

    with pytest.raises(HTTPException) as error:
        asyncio.run(reject_access_request(1, Session(), actor))

    assert error.value.status_code == 403
    assert access_request.status == "PENDING"


def test_department_head_cannot_create_profile_outside_department_team() -> None:
    class Session:
        async def get(self, model, _identifier):
            return SimpleNamespace(id=1, name="Backend") if model is Team else None

        async def scalar(self, _query):
            return None

    request = CreateProfileRequest.model_validate(
        {
            "email": "engineer@example.com",
            "fullName": "Engineer",
            "department": "Engineering",
            "role": "ENGINEER",
            "teamId": 1,
        }
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            create_profile(
                request,
                Session(),
                {"email": "head@example.com", "role": "DEPARTMENT_HEAD", "department": "Engineering"},
            )
        )

    assert error.value.status_code == 403


@pytest.mark.parametrize("operation", ["policy", "schedule"])
def test_department_head_cannot_manage_another_departments_team(operation: str) -> None:
    class Session:
        async def scalar(self, _query):
            return None

    actor = {
        "email": "head@example.com",
        "role": "DEPARTMENT_HEAD",
        "department": "Operations",
    }
    session = Session()
    if operation == "policy":
        request = CreateEscalationPolicyRequest.model_validate(
            {
                "serviceName": "payments",
                "teamName": "Backend",
                "levels": [{"assigneeEmail": "engineer@example.com", "timeoutMinutes": 5}],
            }
        )
        action = create_escalation_policy(request, session, actor)
    else:
        start = datetime.now(UTC)
        request = CreateOnCallRequest.model_validate(
            {
                "teamName": "Backend",
                "onCallEngineerEmail": "engineer@example.com",
                "shiftStart": start,
                "shiftEnd": start + timedelta(hours=1),
            }
        )
        action = create_on_call_schedule(request, session, actor)

    with pytest.raises(HTTPException) as error:
        asyncio.run(action)

    assert error.value.status_code == 403


def test_team_department_scope_check_fails_closed_without_department_membership() -> None:
    class Session:
        async def scalar(self, _query):
            return None

    assert not asyncio.run(team_is_in_department(Session(), "Backend", "Operations"))
    assert not asyncio.run(team_is_in_department(Session(), "Backend", None))


def test_team_department_scope_check_uses_users_service_membership() -> None:
    class Session:
        query = None

        async def scalar(self, query):
            self.query = query
            return 1

    session = Session()

    assert asyncio.run(
        team_is_in_department(session, "Backend", "Engineering")
    )
    assert "users_service.teams" in str(session.query)
    assert session.query.compile().params == {
        "team_name": "Backend",
        "department": "Engineering",
    }
