from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse
from starlette.middleware.sessions import SessionMiddleware

from app.api import audit_router, auth_router
from app.config import settings
from app.service_runtime import create_service_app
from app.sso import sso_router

app = create_service_app(
    name="auth",
    schema="auth_service",
    tables=("users", "event_outbox", "access_requests", "audit_events"),
    routers=(auth_router, sso_router, audit_router),
    publish_events=True,
    uses_redis=True,
    schema_statements=(
        'ALTER TABLE "auth_service"."users" ADD COLUMN IF NOT EXISTS department VARCHAR(120)',
        'ALTER TABLE "auth_service"."users" ADD COLUMN IF NOT EXISTS team_name VARCHAR(120)',
    ),
)

if settings.sso_enabled:
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.sso_session_secret or settings.jwt_secret,
        session_cookie="beacon_oidc_session",
        max_age=600,
        same_site="lax",
        https_only=(settings.sso_redirect_uri or "").startswith("https://"),
    )


@app.exception_handler(RequestValidationError)
async def redact_password_validation_input(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    if not request.url.path.startswith("/auth/"):
        return await request_validation_exception_handler(request, exc)

    details = [
        {
            "loc": list(error.get("loc", ())),
            "msg": error.get("msg", "Invalid password change request."),
            "type": error.get("type", "value_error"),
        }
        for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": details})
