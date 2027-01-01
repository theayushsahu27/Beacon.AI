import assert from "node:assert/strict";
import test from "node:test";

import {
  getOnboardingRoleProfile,
  getOnboardingSteps,
} from "./onboarding-content.ts";

test("role guidance reflects read-only auditor permissions", () => {
  const profile = getOnboardingRoleProfile("AUDITOR");
  const steps = getOnboardingSteps("AUDITOR", false);

  assert.match(profile.label, /Read-only/);
  assert.equal(steps.find((step) => step.id === "access").view, "overview");
  assert.match(
    steps.find((step) => step.id === "access").description,
    /authorized approvers/,
  );
});

test("access approvers are guided to access administration", () => {
  const steps = getOnboardingSteps("ADMIN", true);
  const accessStep = steps.find((step) => step.id === "access");

  assert.equal(accessStep.view, "access");
  assert.match(accessStep.title, /access intentional/i);
});

test("the tour covers platform workflows without inventing a reports page", () => {
  const steps = getOnboardingSteps("ENGINEER", false);
  const overviewStep = steps.find((step) => step.id === "overview");

  assert.deepEqual(
    steps.map((step) => step.id),
    ["welcome", "overview", "incidents", "escalation", "people", "access", "profile"],
  );
  assert.match(overviewStep.description, /live incident counts/);
  assert.match(overviewStep.bullets.join(" "), /no separate Reports section/);
});
