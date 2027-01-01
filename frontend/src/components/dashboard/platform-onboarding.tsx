"use client";

import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  getOnboardingRoleProfile,
  getOnboardingSteps,
  type OnboardingView,
} from "@/lib/onboarding-content";
import type { Role } from "@/lib/types";

export function OnboardingWelcome({
  role,
  onStart,
  onLater,
}: {
  role: Role;
  onStart: () => void;
  onLater: () => void;
}) {
  const profile = getOnboardingRoleProfile(role);

  return (
    <section className="onboarding-welcome" aria-labelledby="onboarding-welcome-title">
      <span className="onboarding-welcome-icon" aria-hidden="true">
        <Sparkles size={19} />
      </span>
      <div className="onboarding-welcome-copy">
        <span className="section-kicker">FIRST VISIT · {profile.label}</span>
        <h2 id="onboarding-welcome-title">A quick tour, tailored to your role</h2>
        <p>{profile.summary}</p>
      </div>
      <div className="onboarding-welcome-actions">
        <button className="button button-primary" onClick={onStart}>
          Start guided tour <ArrowRight size={15} />
        </button>
        <button className="button button-quiet" onClick={onLater}>
          Not now
        </button>
      </div>
    </section>
  );
}

export function PlatformTour({
  role,
  canManageAccess,
  onNavigate,
  onFinish,
}: {
  role: Role;
  canManageAccess: boolean;
  onNavigate: (view: OnboardingView) => void;
  onFinish: (status: "complete" | "dismissed") => void;
}) {
  const steps = useMemo(
    () => getOnboardingSteps(role, canManageAccess),
    [role, canManageAccess],
  );
  const [stepIndex, setStepIndex] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const step = steps[stepIndex];
  const isLastStep = stepIndex === steps.length - 1;

  useEffect(() => {
    headingRef.current?.focus();
  }, [stepIndex]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onFinish("dismissed");
    }

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onFinish]);

  function navigateToStep(index: number) {
    const nextStep = steps[index];
    if (!nextStep) return;
    onNavigate(nextStep.view);
    setStepIndex(index);
  }

  return (
    <section
      className="platform-tour"
      role="dialog"
      aria-modal="false"
      aria-labelledby="platform-tour-title"
      aria-describedby="platform-tour-description"
      aria-live="polite"
    >
      <div className="platform-tour-topline">
        <span className="platform-tour-brand">
          <Sparkles size={14} aria-hidden="true" />
          BEACON TOUR
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="Close tour"
          onClick={() => onFinish("dismissed")}
        >
          <X size={16} />
        </button>
      </div>
      <div
        className="platform-tour-progress"
        role="progressbar"
        aria-label="Tour progress"
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={stepIndex + 1}
        aria-valuetext={`Step ${stepIndex + 1} of ${steps.length}`}
      >
        <span style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
      </div>
      <div className="platform-tour-content">
        <span className="platform-tour-kicker">{step.kicker}</span>
        <h2 id="platform-tour-title" ref={headingRef} tabIndex={-1}>
          {step.title}
        </h2>
        <p id="platform-tour-description">{step.description}</p>
        <ul className="platform-tour-points">
          {step.bullets.map((bullet) => (
            <li key={bullet}>
              <span aria-hidden="true">
                <Check size={13} />
              </span>
              {bullet}
            </li>
          ))}
        </ul>
      </div>
      <div className="platform-tour-footer">
        <button
          type="button"
          className="button button-quiet platform-tour-skip"
          onClick={() => onFinish("dismissed")}
        >
          Skip tour
        </button>
        <div className="platform-tour-controls">
          <span className="platform-tour-count">
            {String(stepIndex + 1).padStart(2, "0")} /{" "}
            {String(steps.length).padStart(2, "0")}
          </span>
          <button
            type="button"
            className="button button-secondary platform-tour-back"
            disabled={stepIndex === 0}
            onClick={() => navigateToStep(stepIndex - 1)}
            aria-label="Previous tour step"
          >
            <ArrowLeft size={15} />
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={() =>
              isLastStep
                ? onFinish("complete")
                : navigateToStep(stepIndex + 1)
            }
          >
            {isLastStep ? "Finish tour" : "Next"}
            {!isLastStep && <ArrowRight size={15} />}
          </button>
        </div>
      </div>
    </section>
  );
}
