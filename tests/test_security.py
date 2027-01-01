from datetime import timedelta

from app.security import create_token, decode_token, hash_password, verify_password


def test_password_hash_verifies_only_matching_password() -> None:
    encoded = hash_password("a-longer-test-password")

    assert verify_password("a-longer-test-password", encoded)
    assert not verify_password("incorrect-password", encoded)


def test_access_and_refresh_tokens_have_distinct_types() -> None:
    expires = timedelta(minutes=5)

    access = decode_token(create_token("user@example.com", "ENGINEER", "access", expires))
    refresh = decode_token(
        create_token("user@example.com", "ENGINEER", "refresh", expires)
    )

    assert access["type"] == "access"
    assert refresh["type"] == "refresh"
