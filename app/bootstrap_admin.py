import argparse
import asyncio
from datetime import UTC, datetime

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import select, text

from app.config import settings
from app.database import Base, create_database
from app.models import AccessRequest, AuditEvent, EventOutbox, User
from app import models  # noqa: F401 - register every table with SQLAlchemy metadata

email_adapter = TypeAdapter(EmailStr)
ADMIN_BOOTSTRAP_LOCK = 617204318


async def bootstrap_admin(email: str) -> None:
    engine, session_factory = create_database(settings.database_url, "auth_service")
    try:
        async with engine.begin() as connection:
            await connection.execute(
                text('CREATE SCHEMA IF NOT EXISTS "auth_service"')
            )
            tables = [
                Base.metadata.tables[name]
                for name in ("users", "event_outbox", "access_requests", "audit_events")
            ]
            await connection.run_sync(
                lambda sync_connection: Base.metadata.create_all(
                    sync_connection,
                    tables=tables,
                )
            )
            await connection.execute(
                text(
                    'ALTER TABLE "auth_service"."users" '
                    "ADD COLUMN IF NOT EXISTS department VARCHAR(120)"
                )
            )
            await connection.execute(
                text(
                    'ALTER TABLE "auth_service"."users" '
                    "ADD COLUMN IF NOT EXISTS team_name VARCHAR(120)"
                )
            )

        async with session_factory() as session:
            async with session.begin():
                await session.execute(
                    text("SELECT pg_advisory_xact_lock(:lock_id)"),
                    {"lock_id": ADMIN_BOOTSTRAP_LOCK},
                )
                existing_admin = await session.scalar(
                    select(User.user_id)
                    .where(User.role.in_(("SUPER_ADMIN", "ADMIN")))
                    .limit(1)
                    .with_for_update()
                )
                if existing_admin is not None:
                    raise RuntimeError(
                        "A platform administrator already exists; bootstrap is disabled."
                    )

                access_request = await session.scalar(
                    select(AccessRequest)
                    .where(
                        AccessRequest.email == email,
                        AccessRequest.status == "PENDING",
                    )
                    .with_for_update()
                )
                if access_request is None:
                    raise RuntimeError(
                        "No pending access request exists for this email. "
                        "Complete Google sign-in first and use that account email."
                    )
                if not access_request.password_hash:
                    raise RuntimeError(
                        "The pending request has no password hash and cannot be approved."
                    )

                user = User(
                    email=access_request.email,
                    password_hash=access_request.password_hash,
                    role="SUPER_ADMIN",
                    department=access_request.department,
                    team_name=access_request.team_name,
                )
                session.add(user)
                await session.flush()

                access_request.status = "APPROVED"
                access_request.assigned_role = "SUPER_ADMIN"
                access_request.reviewed_by = "bootstrap"
                access_request.reviewed_at = datetime.now(UTC)
                access_request.password_hash = ""

                session.add(
                    EventOutbox(
                        topic="user-registered",
                        message_key=user.email,
                        payload={
                            "email": user.email,
                            "role": user.role,
                            "fullName": access_request.full_name,
                            "employeeId": access_request.employee_id,
                            "department": access_request.department,
                            "teamName": access_request.team_name,
                            "registeredAt": user.created_at.isoformat(),
                        },
                    )
                )
                session.add(
                    AuditEvent(
                        actor_email=user.email,
                        action="INITIAL_SUPER_ADMIN_BOOTSTRAPPED",
                        resource_type="user",
                        resource_id=str(user.user_id),
                        details={"role": user.role, "source": "local_cli"},
                    )
                )
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Promote one pending access request to the initial Super Admin."
    )
    parser.add_argument("email", help="Email address used for the pending request")
    arguments = parser.parse_args()
    try:
        email = str(email_adapter.validate_python(arguments.email)).lower()
        asyncio.run(bootstrap_admin(email))
    except (ValidationError, RuntimeError) as error:
        parser.error(str(error))
    print(f"Initial Super Admin provisioned for {email}. Sign in with your account.")


if __name__ == "__main__":
    main()
