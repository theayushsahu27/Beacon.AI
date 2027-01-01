import asyncio
from contextlib import asynccontextmanager
from typing import Sequence
from uuid import uuid4

from aiokafka import AIOKafkaConsumer, AIOKafkaProducer
from fastapi import APIRouter, FastAPI, HTTPException, Request
from redis.asyncio import Redis
from sqlalchemy import select, text

from app.config import settings
from app.database import Base, create_database
from app.events import consume_events, dispatch_outbox, process_expired_timers
from app.logging_config import configure_logging, request_id_var
from app import models  # noqa: F401 - register every table with SQLAlchemy metadata
from app.models import Team


def create_service_app(
    *,
    name: str,
    schema: str,
    tables: Sequence[str],
    routers: Sequence[APIRouter] = (),
    kafka_topics: Sequence[str] = (),
    publish_events: bool = False,
    uses_redis: bool = False,
    handles_escalations: bool = False,
    schema_statements: Sequence[str] = (),
    initial_teams: Sequence[tuple[str, str]] = (),
) -> FastAPI:
    configure_logging(name)
    engine, session_factory = create_database(settings.database_url, schema)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if settings.should_auto_create_schema:
            async with engine.begin() as connection:
                await connection.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
                selected_tables = [Base.metadata.tables[table] for table in tables]
                await connection.run_sync(
                    lambda sync_connection: Base.metadata.create_all(
                        sync_connection,
                        tables=selected_tables,
                    )
                )
                for statement in schema_statements:
                    await connection.execute(text(statement))

        app.state.session_factory = session_factory
        if initial_teams:
            async with session_factory() as session:
                existing_names = set(
                    (await session.scalars(select(Team.name))).all()
                )
                session.add_all(
                    Team(name=name, description=description)
                    for name, description in initial_teams
                    if name not in existing_names
                )
                await session.commit()
        app.state.redis = (
            Redis.from_url(settings.redis_url, decode_responses=True)
            if uses_redis or handles_escalations
            else None
        )
        if app.state.redis is not None:
            await app.state.redis.ping()
        tasks: list[asyncio.Task] = []
        producer = None
        if publish_events:
            producer = AIOKafkaProducer(
                bootstrap_servers=settings.kafka_bootstrap_servers,
                client_id=f"{name}-service",
            )
            await producer.start()
            tasks.append(
                asyncio.create_task(
                    dispatch_outbox(producer, session_factory),
                    name=f"{name}-outbox",
                )
            )

        consumer = None
        if kafka_topics:
            consumer = AIOKafkaConsumer(
                *kafka_topics,
                bootstrap_servers=settings.kafka_bootstrap_servers,
                group_id=f"{name}-service",
                auto_offset_reset="earliest",
                enable_auto_commit=False,
            )
            await consumer.start()
            tasks.append(
                asyncio.create_task(
                    consume_events(
                        consumer,
                        app.state.redis,
                        None,
                        session_factory,
                    ),
                    name=f"{name}-kafka-consumer",
                )
            )

        if handles_escalations:
            tasks.append(
                asyncio.create_task(
                    process_expired_timers(app.state.redis, session_factory),
                    name="escalation-timers",
                )
            )

        app.state.background_tasks = tasks
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if producer is not None:
                await producer.stop()
            if consumer is not None:
                await consumer.stop()
            if app.state.redis is not None:
                await app.state.redis.aclose()
            await engine.dispose()

    app = FastAPI(title=f"{name.title()} Service", version="1.0.0", lifespan=lifespan)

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

    for router in routers:
        app.include_router(router)

    @app.get("/health", tags=["operations"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready", tags=["operations"])
    async def readiness() -> dict[str, str]:
        if tables:
            async with session_factory() as session:
                await session.execute(text("SELECT 1"))
        if app.state.redis is not None:
            await app.state.redis.ping()
        dead_tasks = [
            task.get_name()
            for task in getattr(app.state, "background_tasks", ())
            if task.done()
        ]
        if dead_tasks:
            raise HTTPException(
                status_code=503,
                detail=f"Background tasks stopped: {', '.join(dead_tasks)}",
            )
        return {"status": "ready"}

    return app
