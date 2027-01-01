from app.api import audit_router, incidents_router
from app.service_runtime import create_service_app

app = create_service_app(
    name="incidents",
    schema="incidents_service",
    tables=("incidents", "event_outbox", "audit_events"),
    routers=(incidents_router, audit_router),
    kafka_topics=("incident-assigned",),
    publish_events=True,
    schema_statements=(
        'ALTER TABLE "incidents_service"."incidents" ADD COLUMN IF NOT EXISTS team_name VARCHAR(120)',
        'ALTER TABLE "incidents_service"."incidents" ADD COLUMN IF NOT EXISTS department VARCHAR(120)',
    ),
)
