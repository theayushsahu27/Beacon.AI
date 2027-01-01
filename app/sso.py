import logging
import secrets
from collections.abc import Mapping
from datetime import timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from authlib.integrations.base_client.errors import OAuthError
from authlib.integrations.starlette_client import OAuth
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import add_audit_event
from app.config import settings
from app.database import get_db
from app.models import AccessRequest, User
from app.schemas import SsoCodeRequest
from app.security import create_token, hash_password

logger = logging.getLogger(__name__)
sso_router = APIRouter(prefix="/auth/sso", tags=["authentication"])
email_adapter = TypeAdapter(EmailStr)

oauth = OAuth()
oidc = None
if settings.sso_enabled:
    oidc = oauth.register(
        name="identity_provider",
        client_id=settings.sso_client_id,
        client_secret=settings.sso_client_secret,
        server_metadata_url=settings.sso_discovery_url,
        client_kwargs={"scope": "openid email profile"},
    )


def _frontend_redirect(**query: str) -> RedirectResponse:
    parts = urlsplit(settings.sso_frontend_callback_url or "")
    parameters = dict(parse_qsl(parts.query, keep_blank_values=True))
    parameters.update(query)
    target = urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(parameters), parts.fragment)
    )
    return RedirectResponse(target, status_code=status.HTTP_303_SEE_OTHER)


def _oidc_client():
    if not settings.sso_enabled or oidc is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Single Sign-On is not configured",
        )
    return oidc


@sso_router.get("/config")
async def sso_config() -> dict[str, str | bool]:
    return {
        "enabled": settings.sso_enabled,
        "providerName": settings.sso_provider_name,
    }


@sso_router.get("/login", include_in_schema=False)
async def sso_login(request: Request):
    client = _oidc_client()
    if settings.sso_redirect_uri is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Single Sign-On is not configured",
        )
    return await client.authorize_redirect(request, settings.sso_redirect_uri)


@sso_router.get("/callback", include_in_schema=False)
async def sso_callback(
    request: Request,
    session: AsyncSession = Depends(get_db),
):
    client = _oidc_client()
    try:
        token = await client.authorize_access_token(request)
    except OAuthError:
        request.session.clear()
        logger.warning("OIDC provider rejected the authentication callback")
        return _frontend_redirect(error="authentication_failed")

    request.session.clear()
    userinfo = token.get("userinfo")
    if (
        not isinstance(userinfo, Mapping)
        or userinfo.get("email_verified") is not True
        or not isinstance(userinfo.get("email"), str)
        or not isinstance(userinfo.get("sub"), str)
        or not userinfo.get("sub", "").strip()
    ):
        return _frontend_redirect(error="verified_email_required")

    try:
        email = str(email_adapter.validate_python(userinfo["email"])).lower()
    except ValidationError:
        return _frontend_redirect(error="verified_email_required")

    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        if not settings.sso_auto_provision:
            return _frontend_redirect(error="account_not_provisioned")
        pending = await session.scalar(
            select(AccessRequest).where(
                AccessRequest.email == email,
                AccessRequest.status == "PENDING",
            )
        )
        if pending is None:
            name = userinfo.get("name")
            full_name = name.strip() if isinstance(name, str) and name.strip() else email
            pending = AccessRequest(
                email=email,
                password_hash=hash_password(secrets.token_urlsafe(48)),
                full_name=full_name[:160],
                employee_id="UNASSIGNED",
                department="Engineering",
                team_name="Unassigned",
            )
            session.add(pending)
            await session.flush()
            add_audit_event(
                session,
                email,
                "ACCESS_REQUEST_SUBMITTED",
                "access_request",
                str(pending.id),
                {"source": "sso"},
            )
            await session.commit()
        return _frontend_redirect(error="access_pending")

    code = secrets.token_urlsafe(32)
    stored = await request.app.state.redis.set(
        f"sso:code:{code}",
        email,
        ex=120,
        nx=True,
    )
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to complete Single Sign-On",
        )
    return _frontend_redirect(code=code)


@sso_router.post("/exchange")
async def exchange_sso_code(
    request: SsoCodeRequest,
    http_request: Request,
    session: AsyncSession = Depends(get_db),
) -> dict:
    email = await http_request.app.state.redis.getdel(
        f"sso:code:{request.code}"
    )
    if email is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Single Sign-On code is invalid or expired",
        )

    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Single Sign-On account is no longer available",
        )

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
    await http_request.app.state.redis.set(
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
