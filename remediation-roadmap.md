# Production Remediation Roadmap

Priorities are ordered by production risk. The user selected all three high-severity security fixes; those source/Compose changes and focused tests have been applied. Redis authentication was activated in the local stack; the RBAC code fixes are not yet in the running application image.

## P0 — Release blockers

| ID | Work | Status | Exit evidence |
|---|---|---|---|
| P0-1 | Remove Redis host exposure; put Redis on a private data network and require ACL/authentication as defense in depth. Review every Redis trust boundary used for SSO codes and tokens. | **Active in local stack; production pending.** | Local tests confirm Redis host port closed, only auth/escalation share its internal network, unauthenticated PING rejected, and both authorized services connect. Prove SSO exchange state cannot be forged and reproduce controls in production. |
| P0-2 | Enforce department/team scope on all profile list, detail, and team routes. Include department filtering for department-head queries. | **Patched and unit-tested; not active in current image.** | New route-function tests pass in full 56-test suite. Rebuild/deploy image and add seeded integration tests for all roles/foreign departments. |
| P0-3 | Validate destination team department for role/scope updates; prevent self-targeted updates from bypassing the boundary; make authorization and mutation atomic. | **Patched and unit-tested; not active in current image.** | New tests assert foreign-team and self role/scope changes are denied without mutation. Rebuild/deploy image and add seeded integration tests with newly issued tokens. |
| P0-4 | Build and deploy a current, traceable artifact instead of the stale local images; verify frontend/backend source-to-image provenance. | **Open.** | Post-deploy checks confirm registration `minlength`/guidance match policy, API 401 challenge is present, Redis is private/authenticated, and authorization behavior matches source. |
| P0-5 | Define production network/transport/security edge: TLS, ingress, security headers, CORS policy, private database/broker/cache access, and secret-management/rotation process. | **Open.** | Architecture/config review plus non-secret external validation against a production-like deployment. |
| P0-6 | Define supported roles, data scopes, tenant boundary, and complete authorization matrix; test IDOR/object-level operations across list/detail/search/export/events/WebSocket. | **Open.** | Security sign-off with complete role/action/resource coverage and no unresolved high/critical issue. |

## P1 — Reliability and operational readiness

| ID | Work | Exit evidence |
|---|---|---|
| P1-1 | Establish database backup, off-host retention, encryption, restore runbook, and disaster-recovery owners. Agree RPO/RTO. | Successful restore drill from a production-like backup meets approved RPO/RTO; evidence and runbook reviewed. |
| P1-2 | Introduce versioned database migrations and tested forward/rollback strategy; stop relying on startup `create_all` for production schema changes. | Rehearsed upgrade/rollback on representative data with integrity checks and bounded downtime. |
| P1-3 | Provide production observability: structured/redacted logs, service and dependency metrics, distributed tracing/correlation IDs, dashboards, alert thresholds, and on-call response. | Alert drills detect simulated service/dependency failures; incidents can be traced end-to-end; runbooks and ownership are current. |
| P1-4 | Define failure behavior for PostgreSQL, Redis, Kafka, downstream services, network partitions, and duplicate/out-of-order events. | Chaos/failure drills in disposable environment show bounded degradation, no data corruption, and recovery within objectives. |
| P1-5 | Add CI/CD gates: reproducible dependency lock/provenance, tests, static analysis, dependency/container scanning, artifact signing, deployment approval, and rollback. | A release candidate is built/promoted through the documented pipeline with retained evidence. |
| P1-6 | Establish service topology, replica/resource/connection limits, Kafka durability/retention, and safe scaling policy. | Capacity and failover tests verify approved availability and scale requirements. |

## P2 — User experience and enterprise quality

| ID | Work | Exit evidence |
|---|---|---|
| P2-1 | Define workload/SLO targets; execute baseline, peak, spike, stress, soak, and recovery tests. | Signed performance report with repeatable results and no unexplained SLO misses. |
| P2-2 | Complete WCAG 2.2 AA audit across all routes, flows, and responsive states, including screen readers, keyboard, zoom, contrast, and reduced motion. | No unresolved critical accessibility barriers; documented conformance exceptions and remediation. |
| P2-3 | Run the supported browser/OS/device matrix and visual regression for major workflows. | Product-defined matrix passes; any exceptions documented and approved. |
| P2-4 | Execute stakeholder UAT against agreed business acceptance criteria, including role-specific incident and escalation workflows. | Product owner and representative users record signed acceptance. |
| P2-5 | Validate privacy/data retention, audit-log retention/access, incident response, and operational ownership requirements. | Compliance/security owners approve applicable policies and evidence. |

## Release gate

Production remains **NO-GO** until all P0 items are closed, P1 operational controls and DR objectives are evidenced, and product/security owners approve P2 acceptance criteria. The Redis configuration is active locally, but the application code fixes require rebuilding and deploying the application image; any high/critical security finding, unverified data boundary, stale artifact, or failed restore/load gate blocks release.
