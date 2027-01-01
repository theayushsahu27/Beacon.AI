from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.security import JWTError, decode_token

bearer_scheme = HTTPBearer(auto_error=False)
MANAGEMENT_ROLES = {
    "SUPER_ADMIN",
    "ADMIN",
    "DEPARTMENT_HEAD",
    "TEAM_MANAGER",
    "TEAM_LEAD",
}
ACCESS_APPROVER_ROLES = {
    "SUPER_ADMIN",
    "ADMIN",
    "DEPARTMENT_HEAD",
    "TEAM_MANAGER",
}
USER_DELETION_ROLES = {"SUPER_ADMIN", "ADMIN"}
GRANTABLE_ROLES = {
    "SUPER_ADMIN": {
        "SUPER_ADMIN",
        "DEPARTMENT_HEAD",
        "TEAM_MANAGER",
        "TEAM_LEAD",
        "ENGINEER",
        "AUDITOR",
        "ADMIN",
    },
    "ADMIN": {
        "DEPARTMENT_HEAD",
        "TEAM_MANAGER",
        "TEAM_LEAD",
        "ENGINEER",
        "AUDITOR",
        "ADMIN",
    },
    "DEPARTMENT_HEAD": {"TEAM_MANAGER", "TEAM_LEAD", "ENGINEER", "AUDITOR"},
    "TEAM_MANAGER": {"TEAM_LEAD", "ENGINEER", "AUDITOR"},
}
ROLE_RANK = {
    "SUPER_ADMIN": 6,
    "ADMIN": 5,
    "DEPARTMENT_HEAD": 4,
    "TEAM_MANAGER": 3,
    "TEAM_LEAD": 2,
    "ENGINEER": 1,
    "AUDITOR": 1,
}


def can_manage_target_role(actor_role: str, target_current_role: str) -> bool:
    if actor_role == "SUPER_ADMIN":
        return True
    return ROLE_RANK.get(actor_role, 0) > ROLE_RANK.get(target_current_role, 0)


def role_grant_allowed(actor_role: str, target_role: str) -> bool:
    return target_role in GRANTABLE_ROLES.get(actor_role, set())


def require_roles(*roles: str):
    allowed = frozenset(roles)

    async def dependency(
        user: dict[str, str] = Depends(get_current_user),
    ) -> dict[str, str]:
        if user["role"] not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your role does not permit this action",
            )
        return user

    return dependency


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> dict[str, str]:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired access token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized

    try:
        claims = decode_token(credentials.credentials)
    except JWTError as exc:
        raise unauthorized from exc

    email = claims.get("sub")
    if not isinstance(email, str) or claims.get("type") != "access":
        raise unauthorized

    role = claims.get("role")
    if not isinstance(role, str):
        raise unauthorized
    user = {"email": email, "role": role}
    department = claims.get("department")
    team_name = claims.get("teamName")
    if isinstance(department, str):
        user["department"] = department
    if isinstance(team_name, str):
        user["team_name"] = team_name
    return user
