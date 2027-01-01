from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.schemas import (
    CreateIncidentRequest,
    CreateOnCallRequest,
    CreateEscalationPolicyRequest,
    ChangePasswordRequest,
    DeleteUsersRequest,
    RegisterRequest,
    UpdateProfilePhotoRequest,
    UpdateWorkspaceBrandingRequest,
)


def test_incident_request_accepts_existing_camel_case_payload() -> None:
    request = CreateIncidentRequest.model_validate(
        {
            "title": "Payment API unavailable",
            "description": "Health check is failing",
            "severity": "CRITICAL",
            "serviceName": "payment-api",
            "reportedByEmail": "reporter@example.com",
        }
    )

    assert request.service_name == "payment-api"
    assert request.model_dump(by_alias=True)["reportedByEmail"] == (
        "reporter@example.com"
    )


@pytest.mark.parametrize("password", ["short", "Short9!", "lowercase9!"])
def test_register_rejects_passwords_outside_security_policy(password: str) -> None:
    with pytest.raises(ValidationError):
        RegisterRequest.model_validate(
            {
                "email": "engineer@example.com",
                "password": password,
                "role": "ENGINEER",
            }
        )


def test_change_password_accepts_a_compliant_password() -> None:
    request = ChangePasswordRequest.model_validate(
        {
            "currentPassword": "OldPassword9!",
            "newPassword": "NewPassword9!",
            "confirmPassword": "NewPassword9!",
        }
    )

    assert request.new_password == "NewPassword9!"


@pytest.mark.parametrize(
    "password",
    [
        "S1!abc",
        "alllowercase9!",
        "ALLUPPERCASE9!",
        "NoNumber!!",
        "NoSpecial9",
    ],
)
def test_change_password_rejects_passwords_outside_policy(password: str) -> None:
    with pytest.raises(ValidationError):
        ChangePasswordRequest.model_validate(
            {
                "currentPassword": "OldPassword9!",
                "newPassword": password,
                "confirmPassword": password,
            }
        )


def test_change_password_rejects_mismatched_confirmation() -> None:
    with pytest.raises(ValidationError, match="Password confirmation does not match"):
        ChangePasswordRequest.model_validate(
            {
                "currentPassword": "OldPassword9!",
                "newPassword": "NewPassword9!",
                "confirmPassword": "DifferentPassword9!",
            }
        )


def test_policy_requires_at_least_one_escalation_level() -> None:
    with pytest.raises(ValidationError):
        CreateEscalationPolicyRequest.model_validate(
            {
                "serviceName": "payment-api",
                "teamName": "payments",
                "levels": [],
            }
        )


def test_delete_users_requires_unique_positive_ids() -> None:
    request = DeleteUsersRequest.model_validate({"userIds": [3, 5]})

    assert request.user_ids == [3, 5]
    with pytest.raises(ValidationError):
        DeleteUsersRequest.model_validate({"userIds": []})
    with pytest.raises(ValidationError):
        DeleteUsersRequest.model_validate({"userIds": [3, 3]})
    with pytest.raises(ValidationError):
        DeleteUsersRequest.model_validate({"userIds": [0]})


def test_on_call_shift_must_have_timezone_and_positive_duration() -> None:
    start = datetime.now(UTC)
    with pytest.raises(ValidationError):
        CreateOnCallRequest.model_validate(
            {
                "teamName": "payments",
                "onCallEngineerEmail": "oncall@example.com",
                "shiftStart": start,
                "shiftEnd": start - timedelta(minutes=1),
            }
        )


def test_profile_photo_accepts_jpeg_data_url_and_can_be_cleared() -> None:
    request = UpdateProfilePhotoRequest.model_validate(
        {"profilePhoto": "data:image/jpeg;base64,/9j/2Q=="}
    )

    assert request.profile_photo == "data:image/jpeg;base64,/9j/2Q=="
    assert UpdateProfilePhotoRequest.model_validate(
        {"profilePhoto": None}
    ).profile_photo is None


def test_workspace_branding_accepts_company_name_and_png_logo() -> None:
    request = UpdateWorkspaceBrandingRequest.model_validate(
        {
            "companyName": "  Northstar Labs  ",
            "companyLogo": "data:image/png;base64,iVBORw0KGgo=",
        }
    )

    assert request.company_name == "Northstar Labs"
    assert request.company_logo == "data:image/png;base64,iVBORw0KGgo="


@pytest.mark.parametrize(
    "company_logo",
    [
        "data:image/svg+xml;base64,PHN2Zz4=",
        "data:image/png;base64,/9j/2Q==",
        "data:image/png;base64,not-base64",
    ],
)
def test_workspace_branding_rejects_unsupported_or_invalid_logos(
    company_logo: str,
) -> None:
    with pytest.raises(ValidationError):
        UpdateWorkspaceBrandingRequest.model_validate(
            {"companyName": "Northstar Labs", "companyLogo": company_logo}
        )


def test_workspace_branding_requires_non_empty_company_name() -> None:
    with pytest.raises(ValidationError):
        UpdateWorkspaceBrandingRequest.model_validate(
            {"companyName": " ", "companyLogo": None}
        )


@pytest.mark.parametrize(
    "profile_photo",
    [
        "data:image/svg+xml;base64,PHN2Zz4=",
        "data:image/jpeg;base64,not-base64",
        "data:image/jpeg;base64,SGVsbG8=",
    ],
)
def test_profile_photo_rejects_non_jpeg_or_invalid_data(
    profile_photo: str,
) -> None:
    with pytest.raises(ValidationError):
        UpdateProfilePhotoRequest.model_validate({"profilePhoto": profile_photo})
