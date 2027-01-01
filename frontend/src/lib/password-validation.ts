export type PasswordChangeFields = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

const hasUppercase = /\p{Lu}/u;
const hasLowercase = /\p{Ll}/u;
const hasNumber = /\p{N}/u;
const hasSpecialCharacter = /[^\p{L}\p{N}\s]/u;

export function validatePasswordChange(
  fields: PasswordChangeFields,
): string | null {
  if (!fields.currentPassword) return "Current password is required.";
  if (!fields.newPassword) return "New password is required.";
  if (!fields.confirmPassword) return "Confirm your new password.";
  if (fields.newPassword !== fields.confirmPassword) {
    return "Password confirmation does not match.";
  }

  const password = fields.newPassword;
  if (
    password.length < 8 ||
    password.length > 128 ||
    !hasUppercase.test(password) ||
    !hasLowercase.test(password) ||
    !hasNumber.test(password) ||
    !hasSpecialCharacter.test(password)
  ) {
    return "New password does not meet security requirements.";
  }

  return null;
}

export function getPasswordChangeFailureMessage(status: number): string {
  if (status === 400) return "Incorrect current password.";
  if (status === 422) {
    return "New password does not meet security requirements.";
  }
  if (status === 429) {
    return "Too many password change attempts. Try again later.";
  }
  return "Something went wrong. Please try again.";
}
