from app.api import audit_router, profiles_router, teams_router, workspace_router
from app.service_runtime import create_service_app

app = create_service_app(
    name="users",
    schema="users_service",
    tables=("teams", "engineer_profiles", "audit_events", "workspace_branding"),
    routers=(teams_router, profiles_router, workspace_router, audit_router),
    kafka_topics=(
        "user-registered",
        "user-role-updated",
        "user-scope-updated",
        "user-deleted",
    ),
    schema_statements=(
        'ALTER TABLE "users_service"."teams" ADD COLUMN IF NOT EXISTS department VARCHAR(120)',
        'ALTER TABLE "users_service"."engineer_profiles" ADD COLUMN IF NOT EXISTS employee_id VARCHAR(80)',
        'ALTER TABLE "users_service"."engineer_profiles" ADD COLUMN IF NOT EXISTS department VARCHAR(120)',
        'ALTER TABLE "users_service"."engineer_profiles" ADD COLUMN IF NOT EXISTS profile_photo TEXT',
    ),
    initial_teams=(
        ("CI/CD Team", "Build, delivery pipelines, and release automation."),
        ("Backend Team", "API services, data systems, and backend reliability."),
        ("Frontend Team", "Web application development and user experience."),
        ("Android Team", "Android application engineering."),
        ("iOS Team", "iOS application engineering."),
        ("DevOps Team", "Developer tooling and operational automation."),
        ("SRE Team", "Reliability engineering and service operations."),
        ("Cloud Infrastructure Team", "Cloud platforms and infrastructure."),
        ("Security Team", "Product and infrastructure security."),
        ("QA Team", "Quality engineering and test automation."),
    ),
)
