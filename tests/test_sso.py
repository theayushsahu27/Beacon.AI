import pytest
from pydantic import ValidationError

from app.config import Settings


def test_sso_requires_all_oidc_settings_together() -> None:
    with pytest.raises(ValidationError, match="must be configured together"):
        Settings(
            _env_file=None,
            sso_discovery_url="https://identity.example/.well-known/openid-configuration",
            sso_client_id="beacon-client",
        )


def test_sso_enables_for_a_complete_oidc_configuration() -> None:
    settings = Settings(
        _env_file=None,
        sso_discovery_url="https://identity.example/.well-known/openid-configuration",
        sso_client_id="beacon-client",
        sso_client_secret="client-secret",
        sso_redirect_uri="https://beacon.example/auth/sso/callback",
        sso_frontend_callback_url="https://beacon.example/auth/callback",
    )

    assert settings.sso_enabled


def test_sso_requires_https_urls_in_production() -> None:
    with pytest.raises(ValidationError, match="HTTPS in production"):
        Settings(
            _env_file=None,
            environment="production",
            sso_discovery_url="https://identity.example/.well-known/openid-configuration",
            sso_client_id="beacon-client",
            sso_client_secret="client-secret",
            sso_redirect_uri="http://beacon.example/auth/sso/callback",
            sso_frontend_callback_url="https://beacon.example/auth/callback",
        )
