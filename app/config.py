import secrets
from functools import lru_cache
from urllib.parse import urlsplit

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "ServiceNow Escalation API"
    default_company_name: str = "Northstar Labs"
    environment: str = "development"
    auto_create_schema: bool | None = None
    database_url: str = "postgresql+asyncpg://servicenow:servicenow@localhost:5432/servicenow"
    database_schema: str = "public"
    redis_url: str = "redis://localhost:6379/0"
    kafka_bootstrap_servers: str = "localhost:9092"
    auth_service_url: str = "http://auth-service:8000"
    users_service_url: str = "http://users-service:8000"
    incidents_service_url: str = "http://incidents-service:8000"
    escalation_service_url: str = "http://escalation-service:8000"
    notifications_service_url: str = "http://notifications-service:8000"
    notifications_ws_url: str = "ws://notifications-service:8000"
    cors_origins: list[str] = ["http://localhost:3000"]
    jwt_secret: str = Field(
        default_factory=lambda: secrets.token_urlsafe(32),
        min_length=32,
    )
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = Field(default=15, gt=0)
    refresh_token_days: int = Field(default=7, gt=0)
    trusted_proxy_count: int = Field(default=1, ge=0)
    max_request_body_bytes: int = Field(default=2 * 1024 * 1024, gt=0)
    event_poll_seconds: float = Field(default=1.0, gt=0)
    escalation_poll_seconds: float = Field(default=2.0, gt=0)
    sso_discovery_url: str | None = None
    sso_client_id: str | None = None
    sso_client_secret: str | None = None
    sso_redirect_uri: str | None = None
    sso_frontend_callback_url: str | None = None
    sso_session_secret: str | None = Field(default=None, min_length=32)
    sso_provider_name: str = "Single Sign-On"
    sso_auto_provision: bool = True

    @model_validator(mode="after")
    def validate_sso_settings(self) -> "Settings":
        required = (
            self.sso_discovery_url,
            self.sso_client_id,
            self.sso_client_secret,
            self.sso_redirect_uri,
            self.sso_frontend_callback_url,
        )
        if any(required) and not all(required):
            raise ValueError(
                "SSO discovery URL, client credentials, redirect URI, and "
                "frontend callback URL must be configured together"
            )
        if all(required):
            urls = (
                self.sso_discovery_url,
                self.sso_redirect_uri,
                self.sso_frontend_callback_url,
            )
            for value in urls:
                if value is None:
                    raise ValueError("SSO URLs must be configured")
                parsed = urlsplit(value)
                if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                    raise ValueError("SSO URLs must use a valid HTTP or HTTPS URL")
                if self.environment.lower() == "production" and parsed.scheme != "https":
                    raise ValueError("SSO URLs must use HTTPS in production")
        return self

    @property
    def should_auto_create_schema(self) -> bool:
        if self.auto_create_schema is not None:
            return self.auto_create_schema
        return self.environment.lower() != "production"

    @property
    def sso_enabled(self) -> bool:
        return all(
            (
                self.sso_discovery_url,
                self.sso_client_id,
                self.sso_client_secret,
                self.sso_redirect_uri,
                self.sso_frontend_callback_url,
            )
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
