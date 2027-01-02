import asyncio
from collections.abc import Mapping
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
import websockets
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from starlette.responses import Response
from fastapi.openapi.utils import get_openapi

from app.api import (
    audit_router,
    auth_router,
    escalation_router,
    incidents_router,
    profiles_router,
    teams_router,
    workspace_router,
)
from app.config import settings
from app.logging_config import configure_logging, request_id_var
from app.security import JWTError, decode_token
from app.sso import sso_router

configure_logging("gateway")

PUBLIC_PATHS = {
    "/auth/register",
    "/auth/login",
    "/auth/refresh",
    "/auth/sso/config",
    "/auth/sso/login",
    "/auth/sso/callback",
    "/auth/sso/exchange",
}
SERVICE_PREFIXES = (
    ("/auth", "auth-service"),
    ("/teams", "users-service"),
    ("/profiles", "users-service"),
    ("/workspace", "users-service"),
    ("/incidents", "incidents-service"),
    ("/escalation-policies", "escalation-service"),
    ("/on-call", "escalation-service"),
)
HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
}


def service_url(path: str) -> str:
    routes = (
        ("/auth", settings.auth_service_url),
        ("/teams", settings.users_service_url),
        ("/profiles", settings.users_service_url),
        ("/workspace", settings.users_service_url),
        ("/incidents", settings.incidents_service_url),
        ("/escalation-policies", settings.escalation_service_url),
        ("/on-call", settings.escalation_service_url),
    )
    for prefix, base_url in routes:
        if path == prefix or path.startswith(f"{prefix}/"):
            return base_url.rstrip("/")
    raise HTTPException(status_code=404, detail="Route not found")


def authenticate(headers, path: str) -> None:
    if path in PUBLIC_PATHS:
        return
    authorization = headers.get("authorization", "")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(
            status_code=401,
            detail="Bearer token required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        claims = decode_token(token)
    except JWTError as exc:
        raise HTTPException(
            status_code=401,
            detail="Invalid access token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    if claims.get("type") != "access":
        raise HTTPException(
            status_code=401,
            detail="Invalid access token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def upstream_headers(
    headers: Mapping[str, str],
    client_ip: str,
) -> dict[str, str]:
    forwarded = {
        key: value
        for key, value in headers.items()
        if key.lower() not in HOP_BY_HOP_HEADERS
        and key.lower() not in {"host", "content-length", "x-forwarded-for"}
    }
    raw_xff = headers.get("x-forwarded-for", "")
    if raw_xff and settings.trusted_proxy_count > 0:
        parts = [part.strip() for part in raw_xff.split(",") if part.strip()]
        if len(parts) >= settings.trusted_proxy_count:
            forwarded["x-forwarded-for"] = parts[-settings.trusted_proxy_count]
        elif parts:
            forwarded["x-forwarded-for"] = parts[0]
        else:
            forwarded["x-forwarded-for"] = client_ip
    else:
        forwarded["x-forwarded-for"] = client_ip
    return forwarded


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=httpx.Timeout(30.0))
    try:
        yield
    finally:
        await app.state.http.aclose()


_is_prod = settings.environment.lower() == "production"
app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Public API gateway for the ServiceNow microservices.",
    lifespan=lifespan,
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)


@app.middleware("http")
async def attach_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
    )
    if _is_prod:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


@app.middleware("http")
async def attach_request_id(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or str(uuid4())
    request.state.request_id = request_id
    token = request_id_var.set(request_id)
    try:
        response = await call_next(request)
        response.headers.setdefault("X-Request-ID", request_id)
        return response
    finally:
        request_id_var.reset(token)
PUBLIC_ROUTERS = (
    audit_router,
    auth_router,
    sso_router,
    teams_router,
    profiles_router,
    workspace_router,
    incidents_router,
    escalation_router,
)


def gateway_openapi() -> dict:
    if app.openapi_schema is None:
        routes = [
            route
            for router in PUBLIC_ROUTERS
            for route in router.routes
        ]
        routes.extend(
            route
            for route in app.routes
            if getattr(route, "path", None) in {"/health", "/ready"}
        )
        app.openapi_schema = get_openapi(
            title=settings.app_name,
            version="1.0.0",
            description="Public API gateway for the ServiceNow microservices.",
            routes=routes,
        )
    return app.openapi_schema


app.openapi = gateway_openapi


@app.get("/audit", include_in_schema=False)
async def aggregate_audit_events(
    request: Request,
    response: Response,
    limit: int = Query(default=100, ge=1, le=500),
) -> list[dict]:
    authenticate(request.headers, "/audit")
    services = (
        ("auth", settings.auth_service_url.rstrip("/")),
        ("users", settings.users_service_url.rstrip("/")),
        ("incidents", settings.incidents_service_url.rstrip("/")),
        ("escalation", settings.escalation_service_url.rstrip("/")),
    )
    request_id = getattr(request.state, "request_id", None)
    forward_headers = {"authorization": request.headers.get("authorization", "")}
    if request_id:
        forward_headers["x-request-id"] = request_id

    results = await asyncio.gather(
        *(
            request.app.state.http.get(
                f"{base_url}/audit",
                params={"limit": limit},
                headers=forward_headers,
            )
            for _, base_url in services
        ),
        return_exceptions=True,
    )

    events: list[dict] = []
    degraded: list[str] = []
    for (service_name, _), service_response in zip(services, results, strict=True):
        if isinstance(service_response, BaseException):
            degraded.append(service_name)
            continue
        if service_response.status_code in {401, 403}:
            return Response(
                status_code=service_response.status_code,
                content=service_response.content,
                media_type=service_response.headers.get("content-type"),
            )
        if service_response.status_code != 200:
            degraded.append(service_name)
            continue
        events.extend(
            {**event, "service": service_name}
            for event in service_response.json()
        )
    if len(degraded) == len(services):
        raise HTTPException(
            status_code=503,
            detail="Audit services are unavailable",
        )
    if degraded:
        response.headers["X-Degraded-Services"] = ",".join(degraded)
    events.sort(key=lambda event: event["createdAt"], reverse=True)
    return events[:limit]


@app.get("/health", tags=["operations"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready", tags=["operations"])
async def readiness(request: Request) -> dict[str, str]:
    services = (
        ("auth-service", settings.auth_service_url.rstrip("/")),
        ("users-service", settings.users_service_url.rstrip("/")),
        ("incidents-service", settings.incidents_service_url.rstrip("/")),
        ("escalation-service", settings.escalation_service_url.rstrip("/")),
        ("notifications-service", settings.notifications_service_url.rstrip("/")),
    )
    results = await asyncio.gather(
        *(
            request.app.state.http.get(
                f"{base_url}/health",
                timeout=3.0,
            )
            for _, base_url in services
        ),
        return_exceptions=True,
    )
    unavailable = [
        service_name
        for (service_name, _), result in zip(services, results, strict=True)
        if isinstance(result, BaseException) or result.status_code != 200
    ]
    if unavailable:
        raise HTTPException(
            status_code=503,
            detail=f"Downstream services unavailable: {', '.join(unavailable)}",
        )
    return {"status": "ready"}


@app.api_route(
    "/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    include_in_schema=False,
)
async def proxy(path: str, request: Request):
    target_path = f"/{path}"
    authenticate(request.headers, target_path)
    forwarded_headers = upstream_headers(
        request.headers,
        request.client.host if request.client is not None else "unknown",
    )
    request_id = getattr(request.state, "request_id", None)
    if request_id:
        forwarded_headers["x-request-id"] = request_id
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            if int(content_length) > settings.max_request_body_bytes:
                raise HTTPException(
                    status_code=413,
                    detail="Request payload too large",
                )
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail="Invalid Content-Length header",
            )
    body = await request.body()
    if len(body) > settings.max_request_body_bytes:
        raise HTTPException(
            status_code=413,
            detail="Request payload too large",
        )
    try:
        response = await request.app.state.http.request(
            request.method,
            service_url(target_path) + target_path,
            params=request.query_params,
            content=body,
            headers=forwarded_headers,
        )
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=503,
            detail="The requested service is unavailable",
        ) from exc
    gateway_response = Response(
        status_code=response.status_code,
        content=response.content,
    )
    for key, value in response.headers.multi_items():
        if key.lower() not in HOP_BY_HOP_HEADERS and key.lower() not in {
            "content-length",
            "content-encoding",
        }:
            gateway_response.headers.append(key, value)
    return gateway_response


@app.websocket("/ws-notifications/{email}")
async def websocket_proxy(websocket: WebSocket, email: str) -> None:
    token = websocket.query_params.get("token", "")
    try:
        claims = decode_token(token)
        subject = claims.get("sub")
        if (
            not isinstance(subject, str)
            or subject.lower() != email.lower()
            or claims.get("type") != "access"
        ):
            raise HTTPException(status_code=401, detail="Invalid access token")
    except JWTError:
        await websocket.close(code=1008, reason="Invalid access token")
        return
    except HTTPException:
        await websocket.close(code=1008, reason="Invalid access token")
        return

    upstream_url = f"{settings.notifications_ws_url.rstrip('/')}/ws-notifications/{email}"
    try:
        async with websockets.connect(
            f"{upstream_url}?token={token}",
            open_timeout=10,
        ) as upstream:
            await websocket.accept()

            async def client_to_service() -> None:
                while True:
                    message = await websocket.receive()
                    if message["type"] == "websocket.disconnect":
                        break
                    data = message.get("text")
                    if data is None:
                        data = message.get("bytes")
                    if data is not None:
                        await upstream.send(data)

            async def service_to_client() -> None:
                async for message in upstream:
                    if isinstance(message, bytes):
                        await websocket.send_bytes(message)
                    else:
                        await websocket.send_text(message)

            tasks = {
                asyncio.create_task(client_to_service()),
                asyncio.create_task(service_to_client()),
            }
            try:
                done, pending = await asyncio.wait(
                    tasks,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                for task in pending:
                    task.cancel()
                await asyncio.gather(*done, *pending, return_exceptions=True)
            except WebSocketDisconnect:
                for task in tasks:
                    task.cancel()
    except Exception:
        try:
            await websocket.close(
                code=1011,
                reason="Notification service unavailable",
            )
        except Exception:
            pass
