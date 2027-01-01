import assert from "node:assert/strict";
import test from "node:test";

import {
  getPasswordChangeFailureMessage,
  validatePasswordChange,
} from "./password-validation.ts";

const validFields = {
  currentPassword: "PreviousPass9!",
  newPassword: "NewPassword9!",
  confirmPassword: "NewPassword9!",
};

test("accepts a password meeting every policy requirement", () => {
  assert.equal(validatePasswordChange(validFields), null);
});

test("requires each password field", () => {
  assert.equal(
    validatePasswordChange({ ...validFields, currentPassword: "" }),
    "Current password is required.",
  );
  assert.equal(
    validatePasswordChange({ ...validFields, newPassword: "" }),
    "New password is required.",
  );
  assert.equal(
    validatePasswordChange({ ...validFields, confirmPassword: "" }),
    "Confirm your new password.",
  );
});

test("rejects a mismatched confirmation", () => {
  assert.equal(
    validatePasswordChange({
      ...validFields,
      confirmPassword: "DifferentPass9!",
    }),
    "Password confirmation does not match.",
  );
});

test("rejects passwords that do not meet the security policy", () => {
  for (const password of [
    "S1!abc",
    "alllowercase9!",
    "ALLUPPERCASE9!",
    "NoNumber!!",
    "NoSpecial9",
  ]) {
    assert.equal(
      validatePasswordChange({
        ...validFields,
        newPassword: password,
        confirmPassword: password,
      }),
      "New password does not meet security requirements.",
    );
  }
});

test("maps API failures to user-friendly messages", () => {
  assert.equal(
    getPasswordChangeFailureMessage(400),
    "Incorrect current password.",
  );
  assert.equal(
    getPasswordChangeFailureMessage(422),
    "New password does not meet security requirements.",
  );
  assert.equal(
    getPasswordChangeFailureMessage(429),
    "Too many password change attempts. Try again later.",
  );
  assert.equal(
    getPasswordChangeFailureMessage(500),
    "Something went wrong. Please try again.",
  );
});
