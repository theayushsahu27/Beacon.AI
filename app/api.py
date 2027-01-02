from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.dependencies import (
    ACCESS_APPROVER_ROLES,
    MANAGEMENT_ROLES,
    USER_DELETION_ROLES,
    get_current_user,
    can_manage_target_role,
    role_grant_allowed,
    require_roles,
)
from app.models import (
    AccessRequest,
    AuditEvent,
    EscalationPolicy,
    EscalationPolicyLevel,
    EngineerProfile,
    EventOutbox,
    Incident,
    IncidentStatus,
    OnCallSchedule,
    Team,
    User,
    WorkspaceBranding,
)
from app.schemas import (
    AccessApprovalRequest,
    AccessRequestResponse,
    AuditEventResponse,
    AccessTokenResponse,
    ChangePasswordRequest,
    CreateEscalationPolicyRequest,
    CreateIncidentRequest,
    CreateOnCallRequest,
    CreateProfileRequest,
    CreateTeamRequest,
    DeleteUsersRequest,
    DeleteUsersResponse,
    EscalationPolicyResponse,
    IncidentResponse,
    LoginRequest,
    MessageResponse,
    OnCallResponse,
    ProfileResponse,
    ProfilePhotoResponse,
    WorkspaceBrandingResponse,
    RefreshRequest,
    RegisterRequest,
    TeamResponse,
    UpdateTeamRequest,
    UpdateProfilePhotoRequest,
    UpdateWorkspaceBrandingRequest,
    TokenResponse,
    UpdateUserRoleRequest,
    UpdateUserScopeRequest,
    UserResponse,
)
from app.security import (
    JWTError,
    create_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.config import settings

auth_router = APIRouter(prefix="/auth", tags=["authentication"])
PASSWORD_CHANGE_FAILURE_LIMIT = 5
PASSWORD_CHANGE_WINDOW_SECONDS = 15 * 60
LOGIN_ACCOUNT_FAILURE_LIMIT = 5
LOGIN_IP_FAILURE_LIMIT = 20
LOGIN_FAILURE_WINDOW_SECONDS = 15 * 60
REGISTER_IP_LIMIT = 10
REGISTER_WINDOW_SECONDS = 15 * 60
_DUMMY_PASSWORD_HASH = hash_password("dummy-timing-guard-9!")
teams_router = APIRouter(
    prefix="/teams",
    tags=["teams"],
    dependencies=[Depends(get_current_user)],
)
profiles_router = APIRouter(
    prefix="/profiles",
    tags=["profiles"],
    dependencies=[Depends(get_current_user)],
)
workspace_router = APIRouter(
    prefix="/workspace",
    tags=["workspace"],
    dependencies=[Depends(get_current_user)],
)
incidents_router = APIRouter(
    prefix="/incidents",
    tags=["incidents"],
    dependencies=[Depends(get_current_user)],
)
escalation_router = APIRouter(
    tags=["escalation"],
    dependencies=[Depends(get_current_user)],
)
audit_router = APIRouter(prefix="/audit", tags=["audit"])


def add_event(
    session: AsyncSession,
    topic: str,
    message_key: str,
    payload: dict,
) -> None:
    session.add(
        EventOutbox(
            topic=topic,
            message_key=message_key,
            payload=payload,
        )
    )


async def team_is_in_department(
    session: AsyncSession,
    team_name: str,
    department: str | None,
) -> bool:
    if not department:
        return False
    return (
        await session.scalar(
            text(
                """
                SELECT teams.id
                FROM users_service.teams AS teams
                JOIN users_service.engineer_profiles AS profiles
                  ON profiles.team_id = teams.id
                WHERE teams.name = :team_name
                  AND profiles.department = :department
                LIMIT 1
                """
            ).bindparams(team_name=team_name, department=department)
        )
        is not None
    )


def add_audit_event(
    session: AsyncSession,
    actor_email: str,
    action: str,
    resource_type: str,
    resource_id: str,
    details: dict | None = None,
) -> None:
    session.add(
        AuditEvent(
            actor_email=actor_email.lower(),
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            details=details or {},
        )
    )


async def current_team_name(
    session: AsyncSession,
    actor: dict[str, str],
) -> str | None:
    result = await session.execute(
        text(
            'SELECT team_name FROM "auth_service"."users" '
            "WHERE email = :email"
        ),
        {"email": actor["email"].lower()},
    )
    row = result.first()
    return row[0] if row is not None else actor.get("team_name")


@audit_router.get(
    "",
    response_model=list[AuditEventResponse],
)
async def list_audit_events(
    limit: int = Query(default=100, ge=1, le=500),
    session: AsyncSession = Depends(get_db),
    _: dict[str, str] = Depends(require_roles("SUPER_ADMIN", "ADMIN")),
) -> list[AuditEvent]:
    return list(
        (
            await session.scalars(
                select(AuditEvent)
                .order_by(AuditEvent.created_at.desc())
                .limit(limit)
            )
        ).all()
    )


def incident_visible_to_user(incident: Incident, actor: dict[str, str]) -> bool:
    role = actor["role"]
    email = actor["email"].lower()
    if role in {"SUPER_ADMIN", "ADMIN"}:
        return True
    if role == "DEPARTMENT_HEAD":
        department = actor.get("department")
        return incident.department == department if department else (
            incident.assigned_to_email == email or incident.reported_by_email == email
        )
    team_name = actor.get("team_name")
    if team_name:
        return incident.team_name == team_name or (
            incident.team_name is None
            and (
                incident.assigned_to_email == email
                or incident.reported_by_email == email
            )
        )
    return (
        incident.assigned_to_email == email
        or incident.reported_by_email == email
    )


@auth_router.post(
    "/register",
    response_model=AccessRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register(
    request: RegisterRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
) -> dict:
    forwarded_for = http_request.headers.get("x-forwarded-for", "")
    client_ip = (
        forwarded_for.split(",")[0].strip()
        if forwarded_for
        else (http_request.client.host if http_request.client is not None else "unknown")
    )
    redis = http_request.app.state.redis
    register_key = f"register-rate:ip:{client_ip}"
    attempts = await redis.incr(register_key)
    if attempts == 1:
        await redis.expire(register_key, REGISTER_WINDOW_SECONDS)
    if attempts > REGISTER_IP_LIMIT:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many registration attempts. Try again later.",
        )

    email = str(request.email).lower()
    existing = await session.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="User already exists")
    existing_request = await session.scalar(
        select(AccessRequest).where(
            AccessRequest.email == email,
            AccessRequest.status == "PENDING",
        )
    )
    if existing_request is not None:
        raise HTTPException(status_code=409, detail="An access request is already pending")

    access_request = AccessRequest(
        email=email,
        password_hash=hash_password(request.password),
        full_name=request.full_name,
        employee_id=request.employee_id,
        department=request.department,
        team_name=request.team_name,
    )
    session.add(access_request)
    try:
        await session.flush()
        add_audit_event(
            session,
            email,
            "ACCESS_REQUEST_SUBMITTED",
            "access_request",
            str(access_request.id),
            {"department": access_request.department, "teamName": access_request.team_name},
        )
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Unable to submit access request") from exc

    return {
        "requestId": access_request.id,
        "status": access_request.status,
        "message": "Access request submitted for approval",
    }


@auth_router.get(
    "/access-requests",
    response_model=list[AccessRequestResponse],
)
async def list_access_requests(
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles(*ACCESS_APPROVER_ROLES)),
) -> list[dict]:
    query = select(AccessRequest).where(AccessRequest.status == "PENDING")
    if actor["role"] == "TEAM_MANAGER":
        query = query.where(
            AccessRequest.team_name == actor.get("team_name", "")
        )
    elif actor["role"] == "DEPARTMENT_HEAD":
        query = query.where(
            AccessRequest.department == actor.get("department", "")
        )
    requests = await session.scalars(query.order_by(AccessRequest.requested_at))
    return [
        {
            "requestId": item.id,
            "status": item.status,
            "message": (
                f"{item.full_name} ({item.email}, {item.employee_id}) · "
                f"{item.department} / {item.team_name}"
            ),
        }
        for item in requests
    ]


@auth_router.post(
    "/access-requests/{request_id}/approve",
    response_model=AccessRequestResponse,
)
async def approve_access_request(
    request_id: int,
    body: AccessApprovalRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles(*ACCESS_APPROVER_ROLES)),
) -> dict:
    if not role_grant_allowed(actor["role"], body.role.value):
        raise HTTPException(
            status_code=403,
            detail="Your role cannot grant the requested permission level",
        )
    access_request = await session.get(AccessRequest, request_id, with_for_update=True)
    if access_request is None:
        raise HTTPException(status_code=404, detail="Access request not found")
    if access_request.status != "PENDING":
        raise HTTPException(status_code=409, detail="Access request is not pending")
    if (
        actor["role"] == "TEAM_MANAGER"
        and access_request.team_name != actor.get("team_name")
    ):
        raise HTTPException(status_code=403, detail="Request is outside your team")
    if (
        actor["role"] == "DEPARTMENT_HEAD"
        and access_request.department != actor.get("department")
    ):
        raise HTTPException(status_code=403, detail="Request is outside your department")
    existing = await session.scalar(
        select(User).where(User.email == access_request.email)
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="User already exists")

    user = User(
        email=access_request.email,
        password_hash=access_request.password_hash,
        role=body.role.value,
        department=access_request.department,
        team_name=access_request.team_name,
    )
    session.add(user)
    await session.flush()
    access_request.status = "APPROVED"
    access_request.assigned_role = body.role.value
    access_request.reviewed_by = actor["email"]
    access_request.reviewed_at = datetime.now(UTC)
    access_request.password_hash = ""
    add_event(
        session,
        "user-registered",
        user.email,
        {
            "email": user.email,
            "role": user.role,
            "fullName": access_request.full_name,
            "employeeId": access_request.employee_id,
            "department": access_request.department,
            "teamName": access_request.team_name,
            "registeredAt": user.created_at.isoformat(),
        },
    )
    add_audit_event(
        session,
        actor["email"],
        "ACCESS_REQUEST_APPROVED",
        "access_request",
        str(access_request.id),
        {"email": user.email, "role": user.role},
    )
    await session.commit()
    return {
        "requestId": access_request.id,
        "status": access_request.status,
        "message": "Access request approved",
    }


@auth_router.post(
    "/access-requests/{request_id}/reject",
    response_model=AccessRequestResponse,
)
async def reject_access_request(
    request_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles(*ACCESS_APPROVER_ROLES)),
) -> dict:
    access_request = await session.get(AccessRequest, request_id, with_for_update=True)
    if access_request is None:
        raise HTTPException(status_code=404, detail="Access request not found")
    if access_request.status != "PENDING":
        raise HTTPException(status_code=409, detail="Access request is not pending")
    if (
        actor["role"] == "TEAM_MANAGER"
        and access_request.team_name != actor.get("team_name")
    ):
        raise HTTPException(status_code=403, detail="Request is outside your team")
    if (
        actor["role"] == "DEPARTMENT_HEAD"
        and access_request.department != actor.get("department")
    ):
        raise HTTPException(status_code=403, detail="Request is outside your department")
    access_request.status = "REJECTED"
    access_request.reviewed_by = actor["email"]
    access_request.reviewed_at = datetime.now(UTC)
    access_request.password_hash = ""
    add_audit_event(
        session,
        actor["email"],
        "ACCESS_REQUEST_REJECTED",
        "access_request",
        str(access_request.id),
        {"email": access_request.email},
    )
    await session.commit()
    return {
        "requestId": access_request.id,
        "status": access_request.status,
        "message": "Access request rejected",
    }


@auth_router.get("/users", response_model=list[UserResponse])
async def list_users(
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles(*ACCESS_APPROVER_ROLES)),
) -> list[User]:
    query = select(User)
    if actor["role"] == "TEAM_MANAGER":
        team_name = actor.get("team_name")
        if not team_name:
            return []
        query = query.where(User.team_name == team_name)
    elif actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department:
            return []
        query = query.where(User.department == department)
    return list((await session.scalars(query.order_by(User.email))).all())


@auth_router.delete("/users", response_model=DeleteUsersResponse)
async def delete_users(
    body: DeleteUsersRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles(*USER_DELETION_ROLES)),
) -> dict:
    users = list(
        (
            await session.scalars(
                select(User)
                .where(User.user_id.in_(body.user_ids))
                .order_by(User.user_id)
                .with_for_update()
            )
        ).all()
    )
    if len(users) != len(body.user_ids):
        raise HTTPException(status_code=404, detail="One or more users were not found")

    target_emails = {user.email.lower() for user in users}
    if actor["email"].lower() in target_emails:
        raise HTTPException(status_code=409, detail="You cannot delete your own account")
    if actor["role"] == "ADMIN" and any(user.role == "SUPER_ADMIN" for user in users):
        raise HTTPException(
            status_code=403,
            detail="Only a Super Admin can delete a Super Admin account",
        )

    target_admin_ids = {
        user.user_id for user in users if user.role in {"SUPER_ADMIN", "ADMIN"}
    }
    if target_admin_ids:
        administrators = list(
            (
                await session.scalars(
                    select(User.user_id)
                    .where(User.role.in_(("SUPER_ADMIN", "ADMIN")))
                    .order_by(User.user_id)
                    .with_for_update()
                )
            ).all()
        )
        if not set(administrators).difference(target_admin_ids):
            raise HTTPException(
                status_code=409,
                detail="At least one platform administrator must remain",
            )

    operational_assignment = text(
        """
        SELECT
            EXISTS (
                SELECT 1
                FROM "escalation_service"."escalation_policy_levels"
                WHERE lower(assignee_email) = :email
            )
            OR EXISTS (
                SELECT 1
                FROM "escalation_service"."on_call_schedules"
                WHERE lower(on_call_engineer_email) = :email
                  AND shift_end > :now
            )
            OR EXISTS (
                SELECT 1
                FROM "incidents_service"."incidents"
                WHERE lower(assigned_to_email) = :email
                  AND status <> 'RESOLVED'
            )
            OR EXISTS (
                SELECT 1
                FROM "escalation_service"."incident_assignments" AS assignment
                JOIN "incidents_service"."incidents" AS incident
                  ON incident.id = assignment.incident_id
                WHERE lower(assignment.assigned_to_email) = :email
                  AND incident.status <> 'RESOLVED'
            )
        """
    )
    for user in users:
        is_assigned = await session.scalar(
            operational_assignment,
            {"email": user.email.lower(), "now": datetime.now(UTC)},
        )
        if is_assigned:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"{user.email} is assigned to an escalation policy, an active "
                    "on-call shift, or an unresolved incident. Reassign them first."
                ),
            )

    for user in users:
        await http_request.app.state.redis.delete(f"refresh:{user.email}")
        session.add(
            EventOutbox(
                topic="user-deleted",
                message_key=user.email,
                payload={"email": user.email},
            )
        )
        add_audit_event(
            session,
            actor["email"],
            "USER_DELETED",
            "user",
            str(user.user_id),
            {"email": user.email, "role": user.role},
        )
        await session.delete(user)

    await session.commit()
    return {
        "deleted_user_ids": [user.user_id for user in users],
        "deleted_count": len(users),
    }


@auth_router.patch("/users/{email}/role", response_model=UserResponse)
async def update_user_role(
    email: str,
    body: UpdateUserRoleRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles(*ACCESS_APPROVER_ROLES)),
) -> User:
    user = await session.scalar(
        select(User).where(User.email == email.lower()).with_for_update()
    )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if (
        actor["role"] != "SUPER_ADMIN"
        and user.email.lower() == actor.get("email", "").lower()
    ):
        raise HTTPException(
            status_code=403,
            detail="You cannot change your own role",
        )
    if not can_manage_target_role(actor["role"], user.role):
        raise HTTPException(
            status_code=403,
            detail="You cannot modify a user with equal or higher privileges",
        )
    if (
        actor["role"] == "TEAM_MANAGER"
        and user.team_name != actor.get("team_name")
    ):
        raise HTTPException(status_code=404, detail="User not found")
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department or user.department != department:
            raise HTTPException(status_code=404, detail="User not found")
    if not role_grant_allowed(actor["role"], body.role.value):
        raise HTTPException(
            status_code=403,
            detail="Your role cannot grant the requested permission level",
        )
    if user.role in {"SUPER_ADMIN", "ADMIN"} and body.role.value not in {
        "SUPER_ADMIN",
        "ADMIN",
    }:
        administrators = await session.scalars(
            select(User.user_id)
            .where(User.role.in_(("SUPER_ADMIN", "ADMIN")))
            .with_for_update()
        )
        if len(list(administrators)) <= 1:
            raise HTTPException(
                status_code=409,
                detail="At least one platform administrator must remain",
            )
    previous_role = user.role
    user.role = body.role.value
    await http_request.app.state.redis.delete(f"refresh:{user.email}")
    add_event(
        session,
        "user-role-updated",
        user.email,
        {"email": user.email, "role": user.role},
    )
    add_audit_event(
        session,
        actor["email"],
        "USER_ROLE_UPDATED",
        "user",
        str(user.user_id),
        {"previousRole": previous_role, "role": user.role},
    )
    await session.commit()
    await session.refresh(user)
    return user


@auth_router.patch("/users/{email}/scope", response_model=UserResponse)
async def update_user_scope(
    email: str,
    body: UpdateUserScopeRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles("SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD")
    ),
) -> User:
    user = await session.scalar(
        select(User).where(User.email == email.lower()).with_for_update()
    )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if actor["role"] == "DEPARTMENT_HEAD":
        if user.email.lower() == actor.get("email", "").lower():
            raise HTTPException(
                status_code=403,
                detail="You cannot change your own scope",
            )
        department = actor.get("department")
        if (
            not department
            or user.department != department
            or body.department != department
        ):
            raise HTTPException(status_code=404, detail="User not found")
    if body.team_name:
        if actor["role"] == "DEPARTMENT_HEAD":
            team_is_allowed = await team_is_in_department(
                session,
                body.team_name,
                actor.get("department"),
            )
            if not team_is_allowed:
                raise HTTPException(status_code=404, detail="Team not found")
        else:
            team_exists = await session.execute(
                text(
                    'SELECT 1 FROM "users_service"."teams" WHERE name = :team_name'
                ),
                {"team_name": body.team_name},
            )
            if team_exists.first() is None:
                raise HTTPException(status_code=404, detail="Team not found")

    previous_scope = {
        "department": user.department,
        "teamName": user.team_name,
    }
    user.department = body.department
    user.team_name = body.team_name
    await http_request.app.state.redis.delete(f"refresh:{user.email}")
    add_event(
        session,
        "user-scope-updated",
        user.email,
        {
            "email": user.email,
            "department": user.department,
            "teamName": user.team_name,
        },
    )
    add_audit_event(
        session,
        actor["email"],
        "USER_SCOPE_UPDATED",
        "user",
        str(user.user_id),
        {
            "previous": previous_scope,
            "department": user.department,
            "teamName": user.team_name,
        },
    )
    await session.commit()
    await session.refresh(user)
    return user


@auth_router.post("/login", response_model=TokenResponse)
async def login(
    request: LoginRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
) -> dict:
    email = str(request.email).lower()
    forwarded_for = http_request.headers.get("x-forwarded-for", "")
    client_ip = forwarded_for.split(",", 1)[0].strip()
    if not client_ip:
        client_ip = getattr(
            getattr(http_request, "client", None),
            "host",
            "unknown",
        )
    redis = http_request.app.state.redis
    attempt_limits = (
        (f"login-failures:account:{email}", LOGIN_ACCOUNT_FAILURE_LIMIT),
        (f"login-failures:ip:{client_ip}", LOGIN_IP_FAILURE_LIMIT),
    )
    for attempt_key, attempt_limit in attempt_limits:
        failed_attempts = await redis.get(attempt_key)
        if failed_attempts is not None and int(failed_attempts) >= attempt_limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts. Try again later.",
            )

    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        verify_password(request.password, _DUMMY_PASSWORD_HASH)
        password_ok = False
    else:
        password_ok = verify_password(request.password, user.password_hash)
    if user is None or not password_ok:
        for attempt_key, _ in attempt_limits:
            await redis.incr(attempt_key)
            await redis.expire(attempt_key, LOGIN_FAILURE_WINDOW_SECONDS)
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    await redis.delete(attempt_limits[0][0])

    access_token = create_token(
        user.email,
        user.role,
        "access",
        timedelta(minutes=settings.access_token_minutes),
        user.department,
        user.team_name,
    )
    refresh_token = create_token(
        user.email,
        user.role,
        "refresh",
        timedelta(days=settings.refresh_token_days),
        user.department,
        user.team_name,
    )
    await redis.set(
        f"refresh:{user.email}",
        refresh_token,
        ex=settings.refresh_token_days * 24 * 60 * 60,
    )
    return {
        "userId": user.user_id,
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "role": user.role,
        "email": user.email,
    }


@auth_router.post("/change-password", response_model=MessageResponse)
async def change_password(
    request: ChangePasswordRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> dict[str, str]:
    email = actor["email"].lower()
    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
        )

    redis = http_request.app.state.redis
    attempt_key = f"password-change-failures:{email}"
    failed_attempts = await redis.get(attempt_key)
    if (
        failed_attempts is not None
        and int(failed_attempts) >= PASSWORD_CHANGE_FAILURE_LIMIT
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many password change attempts. Try again later.",
        )

    if not verify_password(request.current_password, user.password_hash):
        await redis.incr(attempt_key)
        await redis.expire(attempt_key, PASSWORD_CHANGE_WINDOW_SECONDS)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect current password.",
        )

    await redis.delete(attempt_key)
    await redis.delete(f"refresh:{email}")
    user.password_hash = hash_password(request.new_password)
    add_audit_event(
        session,
        email,
        "PASSWORD_CHANGED",
        "user",
        str(user.user_id),
    )
    await session.commit()
    return {"message": "Your password has been changed successfully."}


@auth_router.post("/refresh", response_model=AccessTokenResponse)
async def refresh(
    request: RefreshRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
) -> dict:
    try:
        claims = decode_token(request.refresh_token)
    except JWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid refresh token") from exc
    email = claims.get("sub")
    if not isinstance(email, str) or claims.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    stored_token = await http_request.app.state.redis.get(f"refresh:{email}")
    if stored_token != request.refresh_token:
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    token = create_token(
        user.email,
        user.role,
        "access",
        timedelta(minutes=settings.access_token_minutes),
        user.department,
        user.team_name,
    )
    return {"accessToken": token}


@auth_router.get("/logout", response_model=MessageResponse)
async def logout(
    http_request: Request,
    user: dict[str, str] = Depends(get_current_user),
) -> dict:
    await http_request.app.state.redis.delete(f"refresh:{user['email']}")
    return {"message": "User logged out successfully"}


@teams_router.post(
    "/create",
    response_model=TeamResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_team(
    request: CreateTeamRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles("SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD")
    ),
) -> Team:
    department = request.department
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department:
            raise HTTPException(
                status_code=403,
                detail="Your account must belong to a department to create teams",
            )
    team = Team(
        name=request.name,
        description=request.description,
        department=department,
    )
    session.add(team)
    try:
        await session.flush()
        add_audit_event(
            session, actor["email"], "TEAM_CREATED", "team", str(team.id),
            {"teamName": team.name},
        )
        await session.commit()
        await session.refresh(team)
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Team name already exists") from exc
    return team


@teams_router.get("/getAllTeams", response_model=list[TeamResponse])
async def list_teams(
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> list[Team]:
    query = select(Team)
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department:
            return []
        query = query.where(Team.department == department)
    elif actor["role"] not in {"SUPER_ADMIN", "ADMIN"}:
        team_name = await current_team_name(session, actor)
        if not team_name:
            return []
        query = query.where(Team.name == team_name)
    return list(
        (
            await session.scalars(query.order_by(Team.name).limit(limit).offset(offset))
        ).all()
    )


@teams_router.get("/{team_id}", response_model=TeamResponse)
async def get_team(
    team_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> Team:
    team = await session.get(Team, team_id)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department or team.department != department:
            raise HTTPException(status_code=404, detail="Team not found")
    elif (
        actor["role"] not in {"SUPER_ADMIN", "ADMIN"}
        and team.name != await current_team_name(session, actor)
    ):
        raise HTTPException(status_code=404, detail="Team not found")
    return team


@teams_router.patch("/{team_id}", response_model=TeamResponse)
async def update_team(
    team_id: int,
    request: UpdateTeamRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles(
            "SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD", "TEAM_MANAGER"
        )
    ),
) -> Team:
    team = await session.get(Team, team_id, with_for_update=True)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if actor["role"] == "TEAM_MANAGER" and team.name != actor.get("team_name"):
        raise HTTPException(status_code=403, detail="You may only manage your team")
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department or team.department != department:
            raise HTTPException(
                status_code=403,
                detail="You may only manage teams in your department",
            )

    previous_name = team.name
    team.name = request.name
    team.description = request.description
    if actor["role"] == "DEPARTMENT_HEAD":
        team.department = actor["department"]
    elif request.department is not None:
        team.department = request.department
    try:
        if previous_name != team.name:
            for table_ref in (
                '"auth_service"."users"',
                '"auth_service"."access_requests"',
                '"incidents_service"."incidents"',
                '"escalation_service"."escalation_policies"',
                '"escalation_service"."on_call_schedules"',
            ):
                await session.execute(
                    text(
                        f"UPDATE {table_ref} SET team_name = :new_name WHERE team_name = :old_name"
                    ),
                    {"new_name": team.name, "old_name": previous_name},
                )
        add_audit_event(
            session,
            actor["email"],
            "TEAM_UPDATED",
            "team",
            str(team.id),
            {"previousName": previous_name, "teamName": team.name},
        )
        await session.commit()
        await session.refresh(team)
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Team name already exists") from exc
    return team


@teams_router.delete("/{team_id}", response_model=MessageResponse)
async def delete_team(
    team_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles("SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD")
    ),
) -> dict[str, str]:
    team = await session.get(Team, team_id, with_for_update=True)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department or team.department != department:
            raise HTTPException(
                status_code=403,
                detail="You may only delete teams in your department",
            )

    if await session.scalar(
        select(EngineerProfile).where(EngineerProfile.team_id == team.id).limit(1)
    ):
        raise HTTPException(
            status_code=409,
            detail="Remove this team's members and operational references before deleting it",
        )
    for table_ref in (
        '"auth_service"."users"',
        '"auth_service"."access_requests"',
        '"incidents_service"."incidents"',
        '"escalation_service"."escalation_policies"',
        '"escalation_service"."on_call_schedules"',
    ):
        if await session.scalar(
            text(f"SELECT 1 FROM {table_ref} WHERE team_name = :team_name LIMIT 1"),
            {"team_name": team.name},
        ):
            raise HTTPException(
                status_code=409,
                detail="Remove this team's members and operational references before deleting it",
            )

    add_audit_event(
        session,
        actor["email"],
        "TEAM_DELETED",
        "team",
        str(team.id),
        {"teamName": team.name},
    )
    try:
        await session.delete(team)
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="This team is still referenced by operational data",
        ) from exc
    return {"message": "Team deleted"}


@profiles_router.post(
    "/create",
    response_model=ProfileResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_profile(
    request: CreateProfileRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles("SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD", "TEAM_MANAGER")
    ),
) -> EngineerProfile:
    if not role_grant_allowed(actor["role"], request.role.value):
        raise HTTPException(
            status_code=403,
            detail="Your role cannot assign the requested permission level",
        )
    team = (
        await session.get(Team, request.team_id)
        if request.team_id is not None
        else None
    )
    if request.team_id is not None and team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if actor["role"] == "TEAM_MANAGER":
        if team is None:
            raise HTTPException(
                status_code=403,
                detail="Team managers may only add profiles to their assigned team",
            )
        if team.name != actor.get("team_name"):
            raise HTTPException(status_code=403, detail="You may only manage your team's profiles")
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department or request.department != department:
            raise HTTPException(
                status_code=403,
                detail="You may only create profiles in your department",
            )
        if request.role.value == "TEAM_MANAGER" and team is None:
            raise HTTPException(
                status_code=403,
                detail="Team managers must be assigned to a team in your department",
            )
        if team is not None and not await team_is_in_department(
            session,
            team.name,
            department,
        ):
            raise HTTPException(
                status_code=403,
                detail="You may only add profiles to teams in your department",
            )
    email = str(request.email).lower()
    if await session.scalar(
        select(EngineerProfile).where(EngineerProfile.email == email)
    ):
        raise HTTPException(status_code=409, detail="Profile already exists")
    profile = EngineerProfile(
        email=email,
        full_name=request.full_name,
        employee_id=request.employee_id,
        department=request.department,
        phone_number=request.phone_number,
        role=request.role.value,
        team_id=request.team_id,
    )
    session.add(profile)
    try:
        await session.flush()
        add_audit_event(
            session,
            actor["email"],
            "PROFILE_CREATED",
            "profile",
            str(profile.id),
            {"email": profile.email, "teamId": profile.team_id},
        )
        await session.commit()
        await session.refresh(profile)
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(status_code=409, detail="Profile already exists") from exc
    return profile


@profiles_router.get("/team/{team_id}", response_model=list[ProfileResponse])
async def list_profiles_by_team(
    team_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles(*MANAGEMENT_ROLES, "ENGINEER", "AUDITOR")
    ),
) -> list[EngineerProfile]:
    team = await session.get(Team, team_id)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if actor["role"] == "DEPARTMENT_HEAD" and not await team_is_in_department(
        session,
        team.name,
        actor.get("department"),
    ):
        raise HTTPException(status_code=404, detail="Team not found")
    if (
        actor["role"] not in {"SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD"}
        and team.name != await current_team_name(session, actor)
    ):
        raise HTTPException(status_code=404, detail="Team not found")
    query = select(EngineerProfile).where(EngineerProfile.team_id == team_id)
    if actor["role"] == "DEPARTMENT_HEAD":
        query = query.where(EngineerProfile.department == actor.get("department"))
    return list(
        (
            await session.scalars(
                query.order_by(EngineerProfile.full_name)
            )
        ).all()
    )


@profiles_router.get("/me/photo", response_model=ProfilePhotoResponse)
async def get_my_profile_photo(
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> ProfilePhotoResponse:
    profile = await session.scalar(
        select(EngineerProfile).where(
            EngineerProfile.email == actor["email"].lower()
        )
    )
    if profile is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    return ProfilePhotoResponse(profile_photo=profile.profile_photo)


@profiles_router.put("/me/photo", response_model=ProfilePhotoResponse)
async def update_my_profile_photo(
    request: UpdateProfilePhotoRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> ProfilePhotoResponse:
    profile = await session.scalar(
        select(EngineerProfile).where(
            EngineerProfile.email == actor["email"].lower()
        )
    )
    if profile is None:
        raise HTTPException(status_code=404, detail="Profile not found")

    profile.profile_photo = request.profile_photo
    add_audit_event(
        session,
        actor["email"],
        "PROFILE_PHOTO_UPDATED",
        "profile",
        str(profile.id),
        {"hasPhoto": request.profile_photo is not None},
    )
    await session.commit()
    return ProfilePhotoResponse(profile_photo=profile.profile_photo)


@workspace_router.get("/branding", response_model=WorkspaceBrandingResponse)
async def get_workspace_branding(
    session: AsyncSession = Depends(get_db),
) -> WorkspaceBrandingResponse:
    branding = await session.get(WorkspaceBranding, 1)
    if branding is None:
        return WorkspaceBrandingResponse(
            company_name=settings.default_company_name,
            company_logo=None,
        )
    return WorkspaceBrandingResponse.model_validate(branding)


@workspace_router.put(
    "/branding",
    response_model=WorkspaceBrandingResponse,
)
async def update_workspace_branding(
    request: UpdateWorkspaceBrandingRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(require_roles("SUPER_ADMIN")),
) -> WorkspaceBrandingResponse:
    stmt = (
        pg_insert(WorkspaceBranding)
        .values(
            id=1,
            company_name=request.company_name,
            company_logo=request.company_logo,
        )
        .on_conflict_do_update(
            index_elements=[WorkspaceBranding.id],
            set_={
                "company_name": request.company_name,
                "company_logo": request.company_logo,
            },
        )
    )
    await session.execute(stmt)

    add_audit_event(
        session,
        actor["email"],
        "WORKSPACE_BRANDING_UPDATED",
        "workspace",
        "1",
        {
            "companyName": request.company_name,
            "hasLogo": request.company_logo is not None,
        },
    )
    await session.commit()
    return WorkspaceBrandingResponse(
        company_name=request.company_name,
        company_logo=request.company_logo,
    )


@profiles_router.get("", response_model=list[ProfileResponse])
async def list_profiles(
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles(*MANAGEMENT_ROLES, "ENGINEER", "AUDITOR")
    ),
) -> list[EngineerProfile]:
    query = select(EngineerProfile).order_by(EngineerProfile.full_name)
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department:
            return []
        query = query.where(EngineerProfile.department == department)
    elif actor["role"] not in {"SUPER_ADMIN", "ADMIN"}:
        team_name = await current_team_name(session, actor)
        if not team_name:
            return []
        query = (
            select(EngineerProfile)
            .join(Team, EngineerProfile.team_id == Team.id)
            .where(Team.name == team_name)
            .order_by(EngineerProfile.full_name)
        )
    return list(
        (await session.scalars(query)).all()
    )


@profiles_router.get("/{email}", response_model=ProfileResponse)
async def get_profile(
    email: str,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> EngineerProfile:
    profile = await session.scalar(
        select(EngineerProfile).where(EngineerProfile.email == email.lower())
    )
    if profile is None:
        raise HTTPException(status_code=404, detail="Profile not found")
    if email.lower() != actor["email"].lower():
        if actor["role"] in {"SUPER_ADMIN", "ADMIN"}:
            return profile
        if actor["role"] == "DEPARTMENT_HEAD":
            department = actor.get("department")
            if not department or profile.department != department:
                raise HTTPException(status_code=404, detail="Profile not found")
            return profile
        profile_team = (
            await session.get(Team, profile.team_id) if profile.team_id is not None else None
        )
        if profile_team is None or profile_team.name != actor.get("team_name"):
            raise HTTPException(status_code=404, detail="Profile not found")
    return profile


@incidents_router.post(
    "/create",
    response_model=IncidentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_incident(
    request: CreateIncidentRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> Incident:
    if actor["role"] == "AUDITOR":
        raise HTTPException(status_code=403, detail="Auditors cannot create incidents")
    team_name = request.team_name or actor.get("team_name")
    if (
        actor["role"] not in {"SUPER_ADMIN", "ADMIN"}
        and actor.get("team_name")
        and team_name != actor["team_name"]
    ):
        raise HTTPException(status_code=403, detail="You may only report for your team")
    incident = Incident(
        title=request.title,
        description=request.description,
        severity=request.severity.value,
        service_name=request.service_name,
        team_name=team_name,
        department=actor.get("department"),
        reported_by_email=actor["email"].lower(),
    )
    session.add(incident)
    await session.flush()
    add_audit_event(
        session,
        actor["email"],
        "INCIDENT_CREATED",
        "incident",
        str(incident.id),
        {"severity": incident.severity, "serviceName": incident.service_name},
    )
    add_event(
        session,
        "incident-created",
        str(incident.id),
        {
            "incidentId": incident.id,
            "title": incident.title,
            "severity": incident.severity,
            "serviceName": incident.service_name,
            "teamName": incident.team_name,
            "department": incident.department,
            "reportedByEmail": incident.reported_by_email,
            "createdAt": incident.created_at.isoformat(),
        },
    )
    await session.commit()
    await session.refresh(incident)
    return incident


@incidents_router.post("/{incident_id}/acknowledge", response_model=IncidentResponse)
async def acknowledge_incident(
    incident_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles(
            "SUPER_ADMIN",
            "ADMIN",
            "DEPARTMENT_HEAD",
            "TEAM_MANAGER",
            "TEAM_LEAD",
            "ENGINEER",
        )
    ),
) -> Incident:
    incident = await session.get(Incident, incident_id, with_for_update=True)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    if not incident_visible_to_user(incident, actor):
        raise HTTPException(status_code=404, detail="Incident not found")
    if incident.status != IncidentStatus.OPEN:
        raise HTTPException(
            status_code=409,
            detail="Only OPEN incidents can be acknowledged",
        )
    if (
        actor["role"] == "ENGINEER"
        and incident.assigned_to_email not in (None, actor["email"].lower())
    ):
        raise HTTPException(
            status_code=403,
            detail="Engineers may only acknowledge unassigned incidents or incidents assigned to them",
        )
    incident.status = IncidentStatus.ACKNOWLEDGED
    incident.assigned_to_email = actor["email"].lower()
    incident.acknowledged_at = datetime.now(UTC)
    add_audit_event(
        session,
        actor["email"],
        "INCIDENT_ACKNOWLEDGED",
        "incident",
        str(incident_id),
        {"requestedActor": acknowledged_by_email},
    )
    add_event(
        session,
        "incident-acknowledged",
        str(incident_id),
        {
            "incidentId": incident_id,
            "acknowledgedByEmail": incident.assigned_to_email,
            "acknowledgedAt": incident.acknowledged_at.isoformat(),
        },
    )
    await session.commit()
    await session.refresh(incident)
    return incident


@incidents_router.post("/{incident_id}/resolve", response_model=IncidentResponse)
async def resolve_incident(
    incident_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles(
            "SUPER_ADMIN",
            "ADMIN",
            "DEPARTMENT_HEAD",
            "TEAM_MANAGER",
            "TEAM_LEAD",
            "ENGINEER",
        )
    ),
) -> Incident:
    incident = await session.get(Incident, incident_id, with_for_update=True)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    if not incident_visible_to_user(incident, actor):
        raise HTTPException(status_code=404, detail="Incident not found")
    if incident.status != IncidentStatus.ACKNOWLEDGED:
        raise HTTPException(
            status_code=409,
            detail="Only ACKNOWLEDGED incidents can be resolved",
        )
    if (
        actor["role"] == "ENGINEER"
        and incident.assigned_to_email != actor["email"].lower()
    ):
        raise HTTPException(
            status_code=403,
            detail="Engineers may only resolve incidents assigned to them",
        )
    incident.status = IncidentStatus.RESOLVED
    incident.resolved_at = datetime.now(UTC)
    add_audit_event(
        session,
        actor["email"],
        "INCIDENT_RESOLVED",
        "incident",
        str(incident_id),
    )
    await session.commit()
    await session.refresh(incident)
    return incident


@incidents_router.get("/assigned/{email}", response_model=list[IncidentResponse])
async def list_assigned_incidents(
    email: str,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> list[Incident]:
    if email.lower() != actor["email"].lower() and actor["role"] not in MANAGEMENT_ROLES:
        raise HTTPException(
            status_code=403,
            detail="You may only view incidents assigned to yourself",
        )
    incidents = (
        await session.scalars(
            select(Incident)
            .where(Incident.assigned_to_email == email.lower())
            .order_by(Incident.created_at.desc())
        )
    ).all()
    return [incident for incident in incidents if incident_visible_to_user(incident, actor)]


@incidents_router.get("", response_model=list[IncidentResponse])
async def list_incidents(
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> list[Incident]:
    query = select(Incident)
    email = actor["email"].lower()
    role = actor["role"]
    if role == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if department:
            query = query.where(
                (Incident.department == department)
                | (
                    (Incident.department.is_(None))
                    & (
                        (Incident.assigned_to_email == email)
                        | (Incident.reported_by_email == email)
                    )
                )
            )
        else:
            query = query.where(
                (Incident.assigned_to_email == email)
                | (Incident.reported_by_email == email)
            )
    elif role not in {"SUPER_ADMIN", "ADMIN"}:
        team_name = actor.get("team_name")
        if team_name:
            query = query.where(
                (Incident.team_name == team_name)
                | (
                    Incident.team_name.is_(None)
                    & (
                        (Incident.assigned_to_email == email)
                        | (Incident.reported_by_email == email)
                    )
                )
            )
        else:
            query = query.where(
                (Incident.assigned_to_email == email)
                | (Incident.reported_by_email == email)
            )
    return list(
        (
            await session.scalars(query.order_by(Incident.created_at.desc()))
        ).all()
    )


@incidents_router.get("/{incident_id}", response_model=IncidentResponse)
async def get_incident(
    incident_id: int,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> Incident:
    incident = await session.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    if not incident_visible_to_user(incident, actor):
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident


@escalation_router.post(
    "/escalation-policies",
    response_model=EscalationPolicyResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_escalation_policy(
    request: CreateEscalationPolicyRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles("SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD", "TEAM_MANAGER")
    ),
) -> EscalationPolicy:
    if actor["role"] == "TEAM_MANAGER" and request.team_name != actor.get("team_name"):
        raise HTTPException(status_code=403, detail="You may only manage your team's policies")
    if actor["role"] == "DEPARTMENT_HEAD" and not await team_is_in_department(
        session,
        request.team_name,
        actor.get("department"),
    ):
        raise HTTPException(
            status_code=403,
            detail="You may only manage policies for teams in your department",
        )
    service_name = request.service_name
    if await session.scalar(
        select(EscalationPolicy).where(
            EscalationPolicy.service_name == service_name
        )
    ):
        raise HTTPException(
            status_code=409,
            detail=f"Escalation policy already exists for service: {service_name}",
        )
    policy = EscalationPolicy(
        service_name=service_name,
        team_name=request.team_name,
        levels=[
            EscalationPolicyLevel(
                level_number=index,
                assignee_email=str(level.assignee_email).lower(),
                timeout_minutes=level.timeout_minutes,
            )
            for index, level in enumerate(request.levels, start=1)
        ],
    )
    session.add(policy)
    try:
        await session.flush()
        add_audit_event(
            session,
            actor["email"],
            "ESCALATION_POLICY_CREATED",
            "escalation_policy",
            str(policy.id),
            {"serviceName": policy.service_name, "teamName": policy.team_name},
        )
        await session.commit()
        await session.refresh(policy)
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="Escalation policy already exists for this service",
        ) from exc
    return policy


@escalation_router.get(
    "/escalation-policies",
    response_model=list[EscalationPolicyResponse],
)
async def list_escalation_policies(
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> list[EscalationPolicy]:
    query = select(EscalationPolicy).options(selectinload(EscalationPolicy.levels))
    if actor["role"] not in {"SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD"}:
        team_name = actor.get("team_name")
        if not team_name:
            return []
        query = query.where(EscalationPolicy.team_name == team_name)
    policies = list(
        (
            await session.scalars(
                query.order_by(EscalationPolicy.service_name).limit(limit).offset(offset)
            )
        ).all()
    )
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department:
            return []
        return [
            policy
            for policy in policies
            if await team_is_in_department(session, policy.team_name, department)
        ]
    return policies


@escalation_router.get(
    "/escalation-policies/{service_name}",
    response_model=EscalationPolicyResponse,
)
async def get_escalation_policy(
    service_name: str,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> EscalationPolicy:
    policy = await session.scalar(
        select(EscalationPolicy).where(
            EscalationPolicy.service_name == service_name
        )
    )
    if policy is None:
        raise HTTPException(status_code=404, detail="Escalation policy not found")
    if actor["role"] == "DEPARTMENT_HEAD":
        if not await team_is_in_department(
            session, policy.team_name, actor.get("department")
        ):
            raise HTTPException(status_code=404, detail="Escalation policy not found")
    elif (
        actor["role"] not in {"SUPER_ADMIN", "ADMIN"}
        and policy.team_name != actor.get("team_name")
    ):
        raise HTTPException(status_code=404, detail="Escalation policy not found")
    return policy


@escalation_router.post(
    "/on-call",
    response_model=OnCallResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_on_call_schedule(
    request: CreateOnCallRequest,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(
        require_roles("SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD", "TEAM_MANAGER")
    ),
) -> OnCallSchedule:
    if actor["role"] == "TEAM_MANAGER" and request.team_name != actor.get("team_name"):
        raise HTTPException(status_code=403, detail="You may only manage your team's schedule")
    if actor["role"] == "DEPARTMENT_HEAD" and not await team_is_in_department(
        session,
        request.team_name,
        actor.get("department"),
    ):
        raise HTTPException(
            status_code=403,
            detail="You may only manage schedules for teams in your department",
        )
    schedule = OnCallSchedule(
        team_name=request.team_name,
        on_call_engineer_email=str(request.on_call_engineer_email).lower(),
        shift_start=request.shift_start,
        shift_end=request.shift_end,
    )
    session.add(schedule)
    await session.flush()
    add_audit_event(
        session,
        actor["email"],
        "ON_CALL_SCHEDULE_CREATED",
        "on_call_schedule",
        str(schedule.id),
        {"teamName": schedule.team_name, "engineerEmail": schedule.on_call_engineer_email},
    )
    await session.commit()
    await session.refresh(schedule)
    return schedule


@escalation_router.get("/on-call", response_model=list[OnCallResponse])
async def list_current_on_call(
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> list[OnCallSchedule]:
    now = datetime.now(UTC)
    query = select(OnCallSchedule).where(
        OnCallSchedule.shift_start <= now,
        OnCallSchedule.shift_end > now,
    )
    if actor["role"] not in {"SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD"}:
        team_name = actor.get("team_name")
        if not team_name:
            return []
        query = query.where(OnCallSchedule.team_name == team_name)
    schedules = list(
        (
            await session.scalars(
                query.order_by(OnCallSchedule.team_name).limit(limit).offset(offset)
            )
        ).all()
    )
    if actor["role"] == "DEPARTMENT_HEAD":
        department = actor.get("department")
        if not department:
            return []
        return [
            schedule
            for schedule in schedules
            if await team_is_in_department(session, schedule.team_name, department)
        ]
    return schedules


@escalation_router.get("/on-call/{team_name}", response_model=OnCallResponse)
async def get_current_on_call(
    team_name: str,
    session: AsyncSession = Depends(get_db),
    actor: dict[str, str] = Depends(get_current_user),
) -> OnCallSchedule:
    if actor["role"] == "DEPARTMENT_HEAD":
        if not await team_is_in_department(
            session, team_name, actor.get("department")
        ):
            raise HTTPException(status_code=404, detail="On-call schedule not found")
    elif (
        actor["role"] not in {"SUPER_ADMIN", "ADMIN"}
        and team_name != actor.get("team_name")
    ):
        raise HTTPException(status_code=404, detail="On-call schedule not found")
    now = datetime.now(UTC)
    schedule = await session.scalar(
        select(OnCallSchedule)
        .where(
            OnCallSchedule.team_name == team_name,
            OnCallSchedule.shift_start <= now,
            OnCallSchedule.shift_end > now,
        )
        .order_by(OnCallSchedule.shift_start.desc())
    )
    if schedule is None:
        raise HTTPException(
            status_code=404,
            detail=f"No active on-call engineer found for team: {team_name}",
        )
    return schedule
