from app.api import audit_router, escalation_router
from app.service_runtime import create_service_app

app = create_service_app(
    name="escalation",
    schema="escalation_service",
    tables=(
        "escalation_policies",
        "escalation_policy_levels",
        "on_call_schedules",
        "incident_assignments",
        "event_outbox",
        "audit_events",
    ),
    routers=(escalation_router, audit_router),
    kafka_topics=("incident-created", "incident-acknowledged"),
    publish_events=True,
    handles_escalations=True,
)
