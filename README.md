# ServiceNow Escalation System

An enterprise-grade, cloud-native incident management platform powered by Agentic AI, LangChain, LangGraph, and RAG. Built with FastAPI, Next.js, PostgreSQL, Redis, Kafka, and GCP for intelligent incident analysis, automated workflows, and secure team collaboration.

The application is a FastAPI microservice system. The API gateway preserves the
public HTTP interface and forwards requests to independently deployable auth,
users, incidents, escalation, and notifications services.

## Run locally

1. Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD`,
   `REDIS_PASSWORD`, and `JWT_SECRET` to unique values. Use a URL-safe value
   for `REDIS_PASSWORD` (letters, numbers, `_`, and `-`).
2. Start the stack:

   ```powershell
   docker compose up --build
   ```

3. Open `http://localhost:8000/docs` for the interactive API reference.
4. Open `http://localhost:3000` for the Beacon incident-response dashboard.

The API is available at `http://localhost:8000`. The frontend uses
`NEXT_PUBLIC_API_URL` (default `http://localhost:8000`); rebuild the frontend
after changing this value because Next.js embeds it in the browser bundle.
PostgreSQL and Kafka are exposed on their usual local ports for development.
Redis is restricted to the private Compose network and requires authentication.
Each data-owning service uses its own PostgreSQL schema
(`auth_service`, `users_service`,
`incidents_service`, and `escalation_service`) within the local PostgreSQL
instance. Tables are initialized on startup; named volumes preserve data across
restarts.

## Frontend structure

The Next.js app keeps routing and global styles in `frontend/src/app`. The
dashboard feature coordinates session state and API actions in
`frontend/src/features/dashboard`; focused views and dialogs live under
`frontend/src/components`, with shared formatting and API helpers in
`frontend/src/lib`.

## Single Sign-On

The auth service supports any standards-compliant OpenID Connect (OIDC)
provider, including Microsoft Entra ID, Okta, Google, and Keycloak. Configure
the provider in `.env`, then rebuild/restart the auth service:

```dotenv
SSO_DISCOVERY_URL=https://identity.example/.well-known/openid-configuration
SSO_CLIENT_ID=your-client-id
SSO_CLIENT_SECRET=your-client-secret
SSO_REDIRECT_URI=http://localhost:8000/auth/sso/callback
SSO_FRONTEND_CALLBACK_URL=http://localhost:3000/auth/callback
SSO_SESSION_SECRET=replace-with-a-random-secret-of-at-least-32-characters
SSO_PROVIDER_NAME=Company account
SSO_AUTO_PROVISION=true
```

Register `SSO_REDIRECT_URI` as the OIDC client's callback URL. The provider
must return a verified email claim. When auto-provisioning is enabled, a new
SSO identity submits an access request and remains unable to sign in until an
authorized reviewer approves it. Set `SSO_AUTO_PROVISION=false` to require an
existing Beacon account. SSO is disabled when the provider settings are blank.

The login screen only displays the provider button when the auth service
reports a complete OIDC configuration. The backend exchanges authorization
codes through a short-lived, single-use Redis entry; provider secrets remain
on the server. SAML-only providers are not supported unless they also expose
an OIDC interface.

## Service layout

| Service | Owns | Integrations |
| --- | --- | --- |
| `gateway` | Public HTTP API and WebSocket proxy | Routes to the internal services; validates access JWTs |
| `auth-service` | Users and refresh-token storage | PostgreSQL, Redis, Kafka outbox |
| `users-service` | Teams and engineer profiles | PostgreSQL, consumes `user-registered` |
| `incidents-service` | Incident records | PostgreSQL, Kafka outbox |
| `escalation-service` | Policies, schedules, assignments | PostgreSQL, Redis timers, Kafka consumer/outbox |
| `notifications-service` | Live WebSocket connections | Consumes `incident-assigned` |

Services share the Python package and container image, but run as separate
processes, have separate health checks, and own separate database schemas.
Only the gateway is exposed on port 8000; the internal services are reachable
only over the Compose network.
Existing records in the former shared `public` schema are not copied into these
service schemas automatically.

## Roles and access approval

Public registration submits an access request with employee, department, and
team details; it no longer accepts a role or creates an immediately usable
account. Registration passwords must be at least eight characters and include
uppercase and lowercase letters, a number, and a special character. A reviewer
approves the request with an assigned role or rejects it.
Failed sign-ins are rate-limited to five attempts per account and twenty per
client IP within a 15-minute window.
The dashboard exposes this workflow to Super Admins, Department Heads, and
Team Managers. Team Manager reviews are limited to their team, and Department
Head reviews are limited to their department.

For a fresh deployment with no administrators, complete sign-in once to create
the first pending request, then bootstrap that exact account from the host:

```powershell
docker compose exec auth-service python -m app.bootstrap_admin you@company.com
```

This local-only command works only when no platform administrator exists and
the supplied email has a pending request. It grants the initial Super Admin
role; sign in again with that account after it completes.

Supported roles are Super Admin, Department Head, Team Manager, Team Lead,
Engineer, and Read-Only Auditor. Existing `ADMIN` accounts remain compatible as
platform administrators. API authorization is enforced server-side. Incident
records carry team and department scope; engineers and auditors see their
team's incidents, while managers are restricted to their team or department.
Auditors cannot create or change incidents. Access approvals, incident changes,
team/profile creation, policies, and on-call changes are recorded as
append-only application audit entries, exposed through a read-only endpoint.
Administrators can query the combined feed at `GET /audit`. Admins can update
user roles and team/department assignments from the access screen. The ten
standard engineering teams are seeded idempotently at users-service startup
and can be extended by platform administrators.

The dashboard refreshes its data every 60 seconds in addition to its live
WebSocket notifications.

## API routes

| Area | Routes |
| --- | --- |
| Authentication | `POST /auth/register`, `POST /auth/login`, `POST /auth/change-password`, `POST /auth/refresh`, `GET /auth/logout`, access review at `/auth/access-requests*`, user management at `/auth/users*` (including `DELETE /auth/users`), OIDC SSO at `/auth/sso/*` |
| Teams | `POST /teams/create`, `GET /teams/{id}`, `PATCH /teams/{id}`, `DELETE /teams/{id}`, `GET /teams/getAllTeams` |
| Profiles | `POST /profiles/create`, `GET /profiles`, `GET /profiles/{email}`, `GET /profiles/team/{teamId}`, `GET /profiles/me/photo`, `PUT /profiles/me/photo` |
| Workspace | `GET /workspace/branding`, `PUT /workspace/branding` |
| Incidents | `POST /incidents/create`, `GET /incidents`, `GET /incidents/{id}`, `GET /incidents/assigned/{email}`, `POST /incidents/{id}/acknowledge`, `POST /incidents/{id}/resolve` |
| Escalation | `POST /escalation-policies`, `GET /escalation-policies`, `GET /escalation-policies/{serviceName}`, `POST /on-call`, `GET /on-call`, `GET /on-call/{teamName}` |
| Operations | `GET /health`, `GET /ready`, administrator-only `GET /audit` |
| Notifications | WebSocket `/ws-notifications/{email}?token=<access-token>` |

All routes other than registration, login, and refresh require a bearer access
token. Payload and response properties use the existing camelCase API naming.
Incident state changes are validated: only open incidents can be acknowledged,
and only acknowledged incidents can be resolved. Engineers can claim and
acknowledge unassigned incidents in their team; incidents assigned to another
engineer can only be acknowledged by that assignee.

## Events and escalation

Auth, incidents, and escalation write Kafka outbox records in their own
PostgreSQL schema in the same transaction as the business change. Each service
has its own publisher. Consumers commit offsets only after handling succeeds.
The services exchange:

- `user-registered` to create the initial profile using the email as its
  placeholder full name.
- `incident-created` to create the first assignment and start its Redis timer.
- `incident-acknowledged` to mark the assignment acknowledged and cancel its timer.
- `incident-assigned` to push a notification to connected WebSocket clients.

Redis sorted-set timers are checked by the escalation service and advance
pending assignments through the configured policy levels.

## Configuration

Settings are read from environment variables or `.env`. See `.env.example` for
the required local configuration. The compose stack will not start until both
the database password and JWT secret are set. Set `CORS_ORIGINS` to a JSON
array of allowed frontend origins when hosting the web app outside localhost.

## Run tests

Install the development dependencies and run the focused unit tests:

```powershell
pip install -r requirements-dev.txt
pytest -q
```
