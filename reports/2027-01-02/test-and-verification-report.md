# Test & Verification Report

**Date:** 2027-01-02  
**Environment:** Windows host (Python 3.15.2 `.venv`, Node 22 / Next.js 16.4.6 Turbopack; Docker Desktop engine not running)

---

## 1. Summary Table

| Check | Command | Result | Notes |
|---|---|---|---|
| Frontend TypeScript | `frontend\node_modules\.bin\tsc.cmd -p frontend\tsconfig.json --noEmit` | **PASS** | 0 type errors |
| Frontend Unit Tests | `npm --prefix frontend test` | **PASS** | **8/8 passed** (177 ms). 2 Node `[MODULE_TYPELESS_PACKAGE_JSON]` warnings remain. |
| Frontend ESLint | `npm --prefix frontend run lint` | **PASS** | **0 errors, 0 warnings** (all 4 previous `<img>` warnings resolved) |
| Frontend Security Audit | `npm audit` (before fix) | **FAIL** | 1 HIGH (`js-yaml` `GHSA-2xrw-5p2q-h55j`); previous `cross-spawn` & `minimatch` already gone |
| Frontend Audit Remediation | `npm audit fix; npm audit` | **PASS** | Changed 1 package — **`found 0 vulnerabilities`** |
| Frontend Production Build | `npm --prefix frontend run build` | **PASS** | Next.js 16.4.6 Turbopack compiled in 18.4s; TypeScript 5.2s; **10/10 static pages** generated |
| Backend Dependency Install | `.venv\Scripts\python.exe -m pip install "PyJWT[crypto]>=2.10,<3" "alembic>=1.14,<2"` | **PASS** | Installed `PyJWT 2.15.1`, `alembic 1.20.1`, `Mako 1.4.3`, `MarkupSafe 3.0.4` |
| Backend Unit Tests (non-SQLAlchemy) | `.venv\Scripts\python.exe -m pytest tests/test_schemas.py tests/test_security.py tests/test_sso.py -v` | **PASS** | **28/28 passed** in 2.38s (verifies `PyJWT` token creation/decoding & schemas) |
| Backend Full Suite (SQLAlchemy) | `pytest -v` (full) | **BLOCKED on Windows host** | Requires Linux/Docker container (Windows Application Control blocks `_collections_cy` on Python 3.15) |
| Docker Compose Validation | `docker compose config --quiet` | **PASS** | `compose.yml OK` |
| Docker Compose Prod Validation | `docker compose -f docker-compose.yml -f docker-compose.prod.yml config --quiet` | **PASS** | `compose.prod.yml OK` |
| Docker Engine Status | `docker info` | **NOT RUNNING** | Live container/PostgreSQL/Redis/Kafka smoke & integration tests skipped |

---

## 2. Detailed Passing Outputs

### Backend Unit Tests (`28/28 passed`)
- `tests/test_schemas.py` — 23/23 passed (incident camelCase payload, password policies, escalation policy, user deletion, on-call shifts, profile photo & workspace branding magic-byte validation).
- `tests/test_security.py` — 2/2 passed (Argon2 hashing & `PyJWT` access/refresh token distinct types).
- `tests/test_sso.py` — 3/3 passed (OIDC settings validation, production HTTPS enforcement).

### Frontend Unit Tests (`8/8 passed`)
- `src/lib/onboarding-content.test.mjs` — 3/3 passed.
- `src/lib/password-validation.test.mjs` — 5/5 passed.

### Frontend Security Audit (`0 vulnerabilities`)
- `npm audit fix` updated `js-yaml` to a patched version; final `npm audit` reported `found 0 vulnerabilities`.

### Frontend Production Build (`next build`)
- Compiled successfully in `18.4s` (Turbopack).
- TypeScript verification passed in `5.2s`.
- Static pages generated: `10/10` in `4.8s`.

---

## 3. Recommended Next Verification Steps (Once Docker Desktop Is Running)

```powershell
# 1. Run full backend test suite inside Python 3.12 Linux container
docker compose build gateway
docker run --rm --entrypoint pytest servicenow-escalation:latest -v

# 2. Rebuild frontend and start full stack
docker compose up -d --build

# 3. Verify health & readiness endpoints
curl http://localhost:8000/health
curl http://localhost:8000/ready
```
