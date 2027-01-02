import asyncio
import logging
import secrets
from datetime import UTC, datetime, timedelta

UNLOCK_SCRIPT = (
    "if redis.call('get', KEYS[1]) == ARGV[1] "
    "then return redis.call('del', KEYS[1]) else return 0 end"
)

from aiokafka import AIOKafkaConsumer, AIOKafkaProducer
from aiokafka.structs import OffsetAndMetadata, TopicPartition
from sqlalchemy import select, text
from sqlalchemy.orm import selectinload

from app.config import settings
from app.models import (
    AssignmentStatus,
    EscalationPolicy,
    EngineerProfile,
    EventOutbox,
    IncidentAssignment,
    Incident,
    Team,
)

logger = logging.getLogger(__name__)


def encode_event(value: dict) -> bytes:
    import json

    return json.dumps(value, default=lambda item: item.isoformat()).encode("utf-8")


async def dispatch_outbox(producer: AIOKafkaProducer, session_factory) -> None:
    while True:
        try:
            async with session_factory() as session:
                events = (
                    await session.scalars(
                        select(EventOutbox)
                        .where(EventOutbox.sent_at.is_(None))
                        .order_by(EventOutbox.created_at)
                        .limit(50)
                        .with_for_update(skip_locked=True)
                    )
                ).all()

                if not events:
                    await asyncio.sleep(settings.event_poll_seconds)
                    continue

                sent_any = False
                try:
                    for event in events:
                        await producer.send_and_wait(
                            event.topic,
                            encode_event(event.payload),
                            key=event.message_key.encode("utf-8"),
                        )
                        event.sent_at = datetime.now(UTC)
                        sent_any = True
                finally:
                    if sent_any:
                        await session.commit()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Kafka outbox dispatch failed; events will be retried")
            await asyncio.sleep(settings.event_poll_seconds)


async def _handle_incident_created(payload: dict, redis, session_factory) -> None:
    incident_id = int(payload["incidentId"])
    service_name = str(payload["serviceName"])

    async with session_factory() as session:
        policy = await session.scalar(
            select(EscalationPolicy)
            .options(selectinload(EscalationPolicy.levels))
            .where(EscalationPolicy.service_name == service_name)
        )
        if policy is None or not policy.levels:
            logger.warning(
                "No escalation policy with levels for service %s (incident %s)",
                service_name,
                incident_id,
            )
            return

        first_level = policy.levels[0]
        existing = await session.scalar(
            select(IncidentAssignment).where(
                IncidentAssignment.incident_id == incident_id,
                IncidentAssignment.current_level == first_level.level_number,
            )
        )
        if existing is not None:
            return

        assignment = IncidentAssignment(
            incident_id=incident_id,
            assigned_to_email=first_level.assignee_email,
            current_level=first_level.level_number,
            status=AssignmentStatus.PENDING,
            service_name=service_name,
        )
        session.add(assignment)
        session.add(
            EventOutbox(
                topic="incident-assigned",
                message_key=str(incident_id),
                payload={
                    "incidentId": incident_id,
                    "assignedToEmail": first_level.assignee_email,
                    "levelNumber": first_level.level_number,
                    "severity": payload.get("severity"),
                    "title": payload.get("title"),
                },
            )
        )
        due_at = datetime.now(UTC) + timedelta(minutes=first_level.timeout_minutes)
        timer_member = f"{incident_id}:{first_level.level_number}"
        await session.commit()
        await redis.zadd("escalation:timers", {timer_member: due_at.timestamp()})


async def _handle_user_registered(payload: dict, session_factory) -> None:
    email = str(payload["email"]).lower()
    async with session_factory() as session:
        active_user = await session.scalar(
            text(
                'SELECT 1 FROM "auth_service"."users" WHERE lower(email) = :email'
            ),
            {"email": email},
        )
        if active_user is None:
            return
        profile = await session.scalar(
            select(EngineerProfile).where(EngineerProfile.email == email)
        )
        if profile is not None:
            return
        team_name = payload.get("teamName")
        team = (
            await session.scalar(select(Team).where(Team.name == team_name))
            if team_name
            else None
        )
        session.add(
            EngineerProfile(
                email=email,
                full_name=str(payload.get("fullName") or email),
                employee_id=payload.get("employeeId"),
                department=payload.get("department"),
                role=str(payload["role"]).upper(),
                team_id=team.id if team is not None else None,
            )
        )
        await session.commit()


async def _handle_user_role_updated(payload: dict, session_factory) -> None:
    email = str(payload["email"]).lower()
    async with session_factory() as session:
        profile = await session.scalar(
            select(EngineerProfile).where(EngineerProfile.email == email)
        )
        if profile is not None:
            profile.role = str(payload["role"]).upper()
            await session.commit()


async def _handle_user_scope_updated(payload: dict, session_factory) -> None:
    email = str(payload["email"]).lower()
    team_name = payload.get("teamName")
    async with session_factory() as session:
        profile = await session.scalar(
            select(EngineerProfile).where(EngineerProfile.email == email)
        )
        if profile is not None:
            team = (
                await session.scalar(select(Team).where(Team.name == team_name))
                if team_name
                else None
            )
            profile.department = payload.get("department")
            profile.team_id = team.id if team is not None else None
            await session.commit()


async def _handle_user_deleted(payload: dict, session_factory) -> None:
    email = str(payload["email"]).lower()
    async with session_factory() as session:
        profile = await session.scalar(
            select(EngineerProfile).where(EngineerProfile.email == email)
        )
        if profile is not None:
            await session.delete(profile)
            await session.commit()


async def _handle_incident_acknowledged(payload: dict, redis, session_factory) -> None:
    incident_id = int(payload["incidentId"])
    async with session_factory() as session:
        assignment = await session.scalar(
            select(IncidentAssignment)
            .where(
                IncidentAssignment.incident_id == incident_id,
                IncidentAssignment.status == AssignmentStatus.PENDING,
            )
            .order_by(IncidentAssignment.current_level.desc())
            .with_for_update()
        )
        if assignment is not None:
            assignment.status = AssignmentStatus.ACKNOWLEDGED
            await session.commit()
            await redis.zrem(
                "escalation:timers",
                f"{incident_id}:{assignment.current_level}",
            )


async def _handle_assignment_notification(payload: dict, manager) -> None:
    await manager.notify(payload["assignedToEmail"], payload)


async def _handle_incident_assigned(payload: dict, session_factory) -> None:
    incident_id = int(payload["incidentId"])
    assigned_to_email = str(payload["assignedToEmail"]).lower()
    async with session_factory() as session:
        incident = await session.get(Incident, incident_id, with_for_update=True)
        if incident is None or incident.status == "RESOLVED":
            return
        incident.assigned_to_email = assigned_to_email
        await session.commit()


MAX_EVENT_RETRIES = 5


async def consume_events(
    consumer: AIOKafkaConsumer,
    redis,
    manager,
    session_factory,
) -> None:
    import json

    async for message in consumer:
        topic_partition = TopicPartition(message.topic, message.partition)
        attempt = 0
        while True:
            try:
                payload = json.loads(message.value.decode("utf-8"))
                if message.topic == "incident-created":
                    await _handle_incident_created(payload, redis, session_factory)
                elif message.topic == "user-registered":
                    await _handle_user_registered(payload, session_factory)
                elif message.topic == "user-role-updated":
                    await _handle_user_role_updated(payload, session_factory)
                elif message.topic == "user-scope-updated":
                    await _handle_user_scope_updated(payload, session_factory)
                elif message.topic == "user-deleted":
                    await _handle_user_deleted(payload, session_factory)
                elif message.topic == "incident-acknowledged":
                    await _handle_incident_acknowledged(
                        payload, redis, session_factory
                    )
                elif message.topic == "incident-assigned":
                    if manager is not None:
                        await _handle_assignment_notification(payload, manager)
                    else:
                        await _handle_incident_assigned(payload, session_factory)
                await consumer.commit(
                    {
                        topic_partition: OffsetAndMetadata(
                            message.offset + 1,
                            "",
                        )
                    }
                )
                break
            except asyncio.CancelledError:
                raise
            except (json.JSONDecodeError, UnicodeDecodeError, KeyError, ValueError):
                logger.exception(
                    "Poison-pill Kafka event on %s offset %s; skipping to unblock partition",
                    message.topic,
                    message.offset,
                )
                await consumer.commit(
                    {
                        topic_partition: OffsetAndMetadata(
                            message.offset + 1,
                            "",
                        )
                    }
                )
                break
            except Exception:
                attempt += 1
                if attempt >= MAX_EVENT_RETRIES:
                    logger.exception(
                        "Kafka event on %s offset %s failed after %d attempts; committing offset to avoid partition deadlock",
                        message.topic,
                        message.offset,
                        MAX_EVENT_RETRIES,
                    )
                    await consumer.commit(
                        {
                            topic_partition: OffsetAndMetadata(
                                message.offset + 1,
                                "",
                            )
                        }
                    )
                    break
                backoff = min(2**attempt, 30)
                logger.exception(
                    "Failed to process Kafka event from %s (attempt %d/%d); retrying in %ds",
                    message.topic,
                    attempt,
                    MAX_EVENT_RETRIES,
                    backoff,
                )
                await asyncio.sleep(backoff)


async def process_expired_timers(redis, session_factory) -> None:
    while True:
        try:
            due_members = await redis.zrangebyscore(
                "escalation:timers", min="-inf", max=datetime.now(UTC).timestamp()
            )
            for raw_member in due_members:
                member = raw_member.decode() if isinstance(raw_member, bytes) else raw_member
                lock_key = f"escalation:lock:{member}"
                lock_token = secrets.token_urlsafe(16)
                if not await redis.set(lock_key, lock_token, nx=True, ex=30):
                    continue
                try:
                    incident_text, level_text = member.split(":", maxsplit=1)
                    incident_id = int(incident_text)
                    expired_level = int(level_text)
                    async with session_factory() as session:
                        assignment = await session.scalar(
                            select(IncidentAssignment)
                            .where(
                                IncidentAssignment.incident_id == incident_id,
                                IncidentAssignment.current_level == expired_level,
                                IncidentAssignment.status == AssignmentStatus.PENDING,
                            )
                            .with_for_update()
                        )
                        if assignment is None:
                            await session.commit()
                            await redis.zrem("escalation:timers", member)
                            continue

                        policy = await session.scalar(
                            select(EscalationPolicy)
                            .options(selectinload(EscalationPolicy.levels))
                            .where(
                                EscalationPolicy.service_name
                                == assignment.service_name
                            )
                        )
                        next_level = (
                            next(
                                (
                                    level
                                    for level in policy.levels
                                    if level.level_number == expired_level + 1
                                ),
                                None,
                            )
                            if policy
                            else None
                        )
                        if next_level is None:
                            logger.warning(
                                "No next escalation level for incident %s at level %s",
                                incident_id,
                                expired_level,
                            )
                            await session.commit()
                            await redis.zrem("escalation:timers", member)
                            continue

                        assignment.status = AssignmentStatus.ESCALATED
                        session.add(
                            IncidentAssignment(
                                incident_id=incident_id,
                                assigned_to_email=next_level.assignee_email,
                                current_level=next_level.level_number,
                                status=AssignmentStatus.PENDING,
                                service_name=assignment.service_name,
                            )
                        )
                        session.add(
                            EventOutbox(
                                topic="incident-assigned",
                                message_key=str(incident_id),
                                payload={
                                    "incidentId": incident_id,
                                    "assignedToEmail": next_level.assignee_email,
                                    "levelNumber": next_level.level_number,
                                    "severity": None,
                                    "title": None,
                                },
                            )
                        )
                        next_due = datetime.now(UTC) + timedelta(
                            minutes=next_level.timeout_minutes
                        )
                        await session.commit()
                        await redis.zadd(
                            "escalation:timers",
                            {
                                f"{incident_id}:{next_level.level_number}": (
                                    next_due.timestamp()
                                )
                            },
                        )
                    await redis.zrem("escalation:timers", member)
                finally:
                    await redis.eval(UNLOCK_SCRIPT, 1, lock_key, lock_token)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Escalation timer processing failed")

        await asyncio.sleep(settings.escalation_poll_seconds)
