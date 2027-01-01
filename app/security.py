from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from jwt import InvalidTokenError as JWTError
from pwdlib import PasswordHash

from app.config import settings

__all__ = [
    "JWTError",
    "create_token",
    "decode_token",
    "hash_password",
    "verify_password",
]


password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    return password_hash.verify(password, hashed_password)


def create_token(
    subject: str,
    role: str,
    token_type: str,
    expires_delta: timedelta,
    department: str | None = None,
    team_name: str | None = None,
) -> str:
    expires_at = datetime.now(UTC) + expires_delta
    claims: dict[str, Any] = {
        "sub": subject,
        "role": role,
        "type": token_type,
        "exp": expires_at,
    }
    if department:
        claims["department"] = department
    if team_name:
        claims["teamName"] = team_name
    return jwt.encode(
        claims,
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def decode_token(token: str) -> dict[str, Any]:
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
    )
