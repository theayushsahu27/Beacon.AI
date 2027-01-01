import asyncio
from contextlib import asynccontextmanager

from aiokafka import AIOKafkaConsumer
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect

from app.config import settings
from app.events import consume_events
from app.logging_config import configure_logging, request_id_var
from app.notifications import NotificationConnections
from app.security import JWTError, decode_token

configure_logging("notifications")


@asynccontextmanager
async def lifespan(app: FastAPI):
    manager = NotificationConnections()
    app.state.notification_connections = manager
    app.state.redis = None

    consumer = AIOKafkaConsumer(
        "incident-assigned",
        bootstrap_servers=settings.kafka_bootstrap_servers,
        group_id="notifications-service",
        auto_offset_reset="earliest",
        enable_auto_commit=False,
    )
    await consumer.start()
    task = asyncio.create_task(
        consume_events(consumer, None, manager, None),
        name="notifications-kafka-consumer",
    )
    app.state.consumer_task = task
    app.state.consumer = consumer
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await consumer.stop()


app = FastAPI(title="Notifications Service", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def attach_request_id(request: Request, call_next):
    from uuid import uuid4

    request_id = request.headers.get("x-request-id") or str(uuid4())
    request.state.request_id = request_id
    token = request_id_var.set(request_id)
    try:
        response = await call_next(request)
        response.headers.setdefault("X-Request-ID", request_id)
        return response
    finally:
        request_id_var.reset(token)


@app.get("/health", tags=["operations"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready", tags=["operations"])
async def readiness() -> dict[str, str]:
    task = getattr(app.state, "consumer_task", None)
    if task is None or task.done():
        raise HTTPException(
            status_code=503,
            detail="Kafka consumer task is not running",
        )
    return {"status": "ready"}


@app.websocket("/ws-notifications/{email}")
async def websocket_notifications(websocket: WebSocket, email: str) -> None:
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=1008, reason="Authentication required")
        return
    try:
        claims = decode_token(token)
    except JWTError:
        await websocket.close(code=1008, reason="Invalid access token")
        return
    subject = claims.get("sub")
    if (
        not isinstance(subject, str)
        or claims.get("type") != "access"
        or subject.lower() != email.lower()
    ):
        await websocket.close(code=1008, reason="Invalid access token")
        return

    manager: NotificationConnections = app.state.notification_connections
    await manager.connect(email.lower(), websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(email.lower(), websocket)
