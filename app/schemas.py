import base64
import binascii
from datetime import datetime
from enum import StrEnum
from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


def password_meets_policy(value: str) -> bool:
    return (
        any(character.isupper() for character in value)
        and any(character.islower() for character in value)
        and any(character.isdigit() for character in value)
        and any(
            not character.isalnum() and not character.isspace()
            for character in value
        )
    )


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
    )


class Role(StrEnum):
    SUPER_ADMIN = "SUPER_ADMIN"
    DEPARTMENT_HEAD = "DEPARTMENT_HEAD"
    TEAM_MANAGER = "TEAM_MANAGER"
    ENGINEER = "ENGINEER"
    TEAM_LEAD = "TEAM_LEAD"
    AUDITOR = "AUDITOR"
    ADMIN = "ADMIN"


class Severity(StrEnum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class IncidentState(StrEnum):
    OPEN = "OPEN"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    RESOLVED = "RESOLVED"


class RegisterRequest(ApiModel):
    email: EmailStr
    password: Annotated[str, StringConstraints(min_length=8, max_length=128)]
    full_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
    ] = "Employee"
    employee_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ] = "UNASSIGNED"
    department: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] = "Engineering"
    team_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] = "Unassigned"

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if not password_meets_policy(value):
            raise ValueError(
                "Password must include an uppercase letter, a lowercase "
                "letter, a number, and a special character."
            )
        return value


class AccessRequestResponse(ApiModel):
    request_id: int
    status: str
    message: str


class AuditEventResponse(ApiModel):
    id: str
    actor_email: EmailStr
    action: str
    resource_type: str
    resource_id: str
    details: dict
    created_at: datetime


class AccessApprovalRequest(ApiModel):
    role: Role


class UpdateUserRoleRequest(ApiModel):
    role: Role


class UpdateUserScopeRequest(ApiModel):
    department: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None
    team_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None


class LoginRequest(ApiModel):
    email: EmailStr
    password: str


class ChangePasswordRequest(ApiModel):
    current_password: Annotated[
        str, StringConstraints(min_length=1, max_length=128)
    ]
    new_password: Annotated[
        str, StringConstraints(min_length=8, max_length=128)
    ]
    confirm_password: Annotated[
        str, StringConstraints(min_length=1, max_length=128)
    ]

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        if not password_meets_policy(value):
            raise ValueError(
                "New password must include an uppercase letter, a lowercase "
                "letter, a number, and a special character."
            )
        return value

    @model_validator(mode="after")
    def validate_confirmation(self) -> "ChangePasswordRequest":
        if self.new_password != self.confirm_password:
            raise ValueError("Password confirmation does not match.")
        return self


class SsoCodeRequest(ApiModel):
    code: str = Field(min_length=1, max_length=256)


class RefreshRequest(ApiModel):
    refresh_token: str = Field(min_length=1)


class UserResponse(ApiModel):
    user_id: int
    email: EmailStr
    role: Role
    department: str | None = None
    team_name: str | None = None


class DeleteUsersRequest(ApiModel):
    user_ids: list[Annotated[int, Field(gt=0)]] = Field(min_length=1)

    @field_validator("user_ids")
    @classmethod
    def reject_duplicate_user_ids(cls, value: list[int]) -> list[int]:
        if len(value) != len(set(value)):
            raise ValueError("User IDs must be unique.")
        return value


class DeleteUsersResponse(ApiModel):
    deleted_user_ids: list[int]
    deleted_count: int


class TokenResponse(ApiModel):
    user_id: int
    access_token: str
    refresh_token: str
    role: Role
    email: EmailStr


class AccessTokenResponse(ApiModel):
    access_token: str


class MessageResponse(ApiModel):
    message: str


class RegistrationResponse(MessageResponse):
    user_id: int


class CreateTeamRequest(ApiModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    description: str | None = None
    department: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None = None


class UpdateTeamRequest(ApiModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    description: str | None = None
    department: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None = None


class TeamResponse(ApiModel):
    id: int
    name: str
    description: str | None
    department: str | None = None
    created_at: datetime


class CreateProfileRequest(ApiModel):
    email: EmailStr
    full_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    employee_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
    ] | None = None
    department: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None = None
    phone_number: str | None = None
    role: Role
    team_id: int | None = None


class ProfileResponse(ApiModel):
    id: int
    email: EmailStr
    full_name: str
    employee_id: str | None
    department: str | None
    phone_number: str | None
    role: Role
    team_id: int | None
    created_at: datetime


class ProfilePhotoResponse(ApiModel):
    profile_photo: str | None


class UpdateProfilePhotoRequest(ApiModel):
    profile_photo: Annotated[str, StringConstraints(max_length=700_000)] | None

    @field_validator("profile_photo")
    @classmethod
    def validate_profile_photo(cls, value: str | None) -> str | None:
        if value is None:
            return None

        prefix, separator, encoded_image = value.partition(",")
        if prefix != "data:image/jpeg;base64" or not separator:
            raise ValueError("Profile photos must be JPEG data URLs")
        try:
            image = base64.b64decode(encoded_image, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Profile photo data is not valid base64") from exc
        if len(image) > 512 * 1024 or not image.startswith(b"\xff\xd8\xff"):
            raise ValueError("Profile photo must be a JPEG image smaller than 512 KB")
        return value


class WorkspaceBrandingResponse(ApiModel):
    company_name: str
    company_logo: str | None


class UpdateWorkspaceBrandingRequest(ApiModel):
    company_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ]
    company_logo: Annotated[str, StringConstraints(max_length=700_000)] | None

    @field_validator("company_logo")
    @classmethod
    def validate_company_logo(cls, value: str | None) -> str | None:
        if value is None:
            return None

        prefix, separator, encoded_image = value.partition(",")
        image_types = {
            "data:image/jpeg;base64": lambda image: image.startswith(b"\xff\xd8\xff"),
            "data:image/png;base64": lambda image: image.startswith(b"\x89PNG\r\n\x1a\n"),
            "data:image/webp;base64": lambda image: (
                len(image) >= 12 and image[:4] == b"RIFF" and image[8:12] == b"WEBP"
            ),
        }
        signature_matches = image_types.get(prefix)
        if signature_matches is None or not separator:
            raise ValueError("Company logos must be JPEG, PNG, or WebP data URLs")
        try:
            image = base64.b64decode(encoded_image, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Company logo data is not valid base64") from exc
        if len(image) > 512 * 1024 or not signature_matches(image):
            raise ValueError("Company logo must be a valid image smaller than 512 KB")
        return value


class CreateIncidentRequest(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
    description: str | None = None
    severity: Severity
    service_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    reported_by_email: EmailStr | None = None
    team_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] | None = None


class IncidentResponse(ApiModel):
    id: int
    title: str
    description: str | None
    severity: Severity
    status: IncidentState
    service_name: str
    team_name: str | None
    department: str | None
    reported_by_email: EmailStr
    assigned_to_email: EmailStr | None
    created_at: datetime
    acknowledged_at: datetime | None
    resolved_at: datetime | None


class EscalationLevelRequest(ApiModel):
    assignee_email: EmailStr
    timeout_minutes: int = Field(gt=0, le=10080)


class CreateEscalationPolicyRequest(ApiModel):
    service_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    team_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    levels: list[EscalationLevelRequest] = Field(min_length=1)


class EscalationLevelResponse(ApiModel):
    level_number: int
    assignee_email: EmailStr
    timeout_minutes: int


class EscalationPolicyResponse(ApiModel):
    id: int
    service_name: str
    team_name: str
    created_at: datetime
    levels: list[EscalationLevelResponse]


class CreateOnCallRequest(ApiModel):
    team_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    on_call_engineer_email: EmailStr
    shift_start: datetime
    shift_end: datetime

    @model_validator(mode="after")
    def validate_shift(self) -> "CreateOnCallRequest":
        if self.shift_start.tzinfo is None or self.shift_end.tzinfo is None:
            raise ValueError("Shift times must include a timezone")
        if self.shift_start >= self.shift_end:
            raise ValueError("Shift end must be after shift start")
        return self


class OnCallResponse(ApiModel):
    id: int
    team_name: str
    on_call_engineer_email: EmailStr
    shift_start: datetime
    shift_end: datetime
    created_at: datetime
