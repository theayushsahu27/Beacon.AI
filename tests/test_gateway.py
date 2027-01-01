from datetime import timedelta

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.gateway import app, authenticate, service_url, upstream_headers
from app.security import create_token


def test_gateway_routes_each_api_family_to_its_service() -> None:
    assert service_url("/auth/login") == "http://auth-service:8000"
    assert service_url("/profiles/me@example.com") == "http://users-service:8000"
    assert service_url("/incidents/42") == "http://incidents-service:8000"
    assert service_url("/on-call/platform") == "http://escalation-service:8000"
    assert service_url("/workspace/branding") == "http://users-service:8000"


def test_gateway_overwrites_untrusted_forwarded_for_header() -> None:
    headers = upstream_headers(
        {
            "x-forwarded-for": "198.51.100.1",
            "content-length": "123",
            "authorization": "Bearer token",
        },
        "203.0.113.4",
    )

    assert headers["x-forwarded-for"] == "203.0.113.4"
    assert headers["authorization"] == "Bearer token"
    assert "content-length" not in headers


def test_gateway_only_allows_anonymous_auth_endpoints_without_a_token() -> None:
    authenticate({}, "/auth/login")
    authenticate({}, "/auth/sso/config")
    authenticate({}, "/auth/sso/callback")
    authenticate({}, "/auth/sso/exchange")

    with pytest.raises(HTTPException) as error:
        authenticate({}, "/incidents")

    assert error.value.status_code == 401
    assert error.value.headers["WWW-Authenticate"] == "Bearer"
    with pytest.raises(HTTPException) as error:
        authenticate({}, "/auth/change-password")

    assert error.value.status_code == 401


def test_protected_gateway_response_includes_bearer_challenge() -> None:
    with TestClient(app) as client:
        response = client.get("/profiles")

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_gateway_rejects_refresh_tokens_on_protected_routes() -> None:
    refresh = create_token(
        "engineer@example.com",
        "ENGINEER",
        "refresh",
        expires_delta=timedelta(minutes=5),
    )

    with pytest.raises(HTTPException) as error:
        authenticate({"authorization": f"Bearer {refresh}"}, "/incidents")

    assert error.value.status_code == 401
    assert error.value.headers["WWW-Authenticate"] == "Bearer"


def test_gateway_openapi_keeps_the_public_service_contract() -> None:
    schema = app.openapi()

    assert "/auth/register" in schema["paths"]
    assert "/incidents/{incident_id}/acknowledge" in schema["paths"]
    assert "/profiles/create" in schema["paths"]
    assert "/workspace/branding" in schema["paths"]
    assert "/auth/sso/config" in schema["paths"]
    assert "/auth/sso/exchange" in schema["paths"]
    assert "/auth/change-password" in schema["paths"]
    assert "/{path}" not in schema["paths"]
