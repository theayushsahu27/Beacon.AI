import type { Role } from "./types";

export type OnboardingView =
  | "overview"
  | "incidents"
  | "escalation"
  | "team"
  | "profile"
  | "access";

export interface OnboardingStep {
  id: string;
  view: OnboardingView;
  kicker: string;
  title: string;
  description: string;
  bullets: string[];
}

export interface OnboardingRoleProfile {
  label: string;
  summary: string;
}

const roleProfiles: Record<Role, OnboardingRoleProfile> = {
  SUPER_ADMIN: {
    label: "Workspace administrator",
    summary:
      "You can configure workspace response operations and review access, subject to your assigned scope.",
  },
  ADMIN: {
    label: "Workspace administrator",
    summary:
      "You can configure workspace response operations and review access, subject to your assigned scope.",
  },
  DEPARTMENT_HEAD: {
    label: "Department leader",
    summary:
      "You can coordinate department response and review access within your authorized department scope.",
  },
  TEAM_MANAGER: {
    label: "Team manager",
    summary:
      "You can coordinate team response, escalation coverage, schedules, and eligible access requests within your scope.",
  },
  TEAM_LEAD: {
    label: "Team lead",
    summary:
      "Your workspace centers on incident coordination; administrative controls depend on the permissions assigned to you.",
  },
  ENGINEER: {
    label: "Responder",
    summary:
      "Use incidents and response coverage to understand what needs attention in your assigned team or department.",
  },
  AUDITOR: {
    label: "Read-only reviewer",
    summary:
      "Review the incidents and operational insights available to you. Create and change actions are not enabled for this role.",
  },
};

export function getOnboardingRoleProfile(role: Role): OnboardingRoleProfile {
  return roleProfiles[role];
}

export function getOnboardingSteps(
  role: Role,
  canManageAccess: boolean,
): OnboardingStep[] {
  const profile = getOnboardingRoleProfile(role);
  const accessStep: OnboardingStep = canManageAccess
    ? {
        id: "access",
        view: "access",
        kicker: "ACCESS & ADMINISTRATION",
        title: "Keep access intentional",
        description:
          "Access requests is the administration area available in Beacon. Review requests and make role or scope changes only within the permissions granted to you.",
        bullets: [
          "Choose only roles appropriate to the request.",
          "Team and department scope determine which records people can access.",
          "Changes here can affect access across the workspace.",
        ],
      }
    : {
        id: "access",
        view: "overview",
        kicker: "ACCESS & ADMINISTRATION",
        title: "Permissions shape your workspace",
        description:
          "Access administration is available only to authorized approvers. If you need a different role or scope, contact your workspace administrator.",
        bullets: [
          "Your role determines which actions are available.",
          "Your team and department can further limit the records you see.",
          "Restricted administration controls are intentionally not shown.",
        ],
      };

  return [
    {
      id: "welcome",
      view: "overview",
      kicker: `YOUR ROLE · ${profile.label.toUpperCase()}`,
      title: "Welcome to your response workspace",
      description: profile.summary,
      bullets: [
        "Your role and team or department scope shape what you can see and do.",
        "Controls you are not allowed to use are hidden or disabled.",
      ],
    },
    {
      id: "overview",
      view: "overview",
      kicker: "OVERVIEW",
      title: "Dashboard insights & reporting",
      description:
        "The overview brings together live incident counts, severity, recent activity, and response-team context so you can spot what needs attention.",
      bullets: [
        "Use the live queue to open an incident and follow its status.",
        "The overview and personal activity are the built-in reporting views; there is no separate Reports section in this version.",
      ],
    },
    {
      id: "incidents",
      view: "incidents",
      kicker: "INCIDENTS",
      title: "Triage and follow incidents",
      description:
        "Capture the affected service, impact, and severity, then follow the response from open through acknowledged to resolved.",
      bullets: [
        "Search and filter the incident list to find relevant work.",
        "Create, acknowledge, or resolve actions depend on your role and assignment.",
      ],
    },
    {
      id: "escalation",
      view: "escalation",
      kicker: "ESCALATION POLICIES",
      title: "Make the response path clear",
      description:
        "Policies connect a service and team to an ordered responder chain, with timeouts that define when escalation moves to the next level.",
      bullets: [
        "Review the service, owning team, and responder sequence.",
        "Policy creation and management controls appear only for permitted roles.",
      ],
    },
    {
      id: "people",
      view: "team",
      kicker: "PEOPLE, TEAMS & SCHEDULES",
      title: "See who owns the response",
      description:
        "People & teams brings together team ownership, the people directory, and on-call schedules. Department and team assignments provide important access context.",
      bullets: [
        "Use the tabs to switch between teams, directory, and on-call coverage.",
        "Schedule and people-management controls depend on your permissions.",
      ],
    },
    accessStep,
    {
      id: "profile",
      view: "profile",
      kicker: "PROFILE & PERSONAL ACTIVITY",
      title: "Make the workspace yours",
      description:
        "Your profile shows your account context and activity based on incidents assigned to you, and includes account security settings.",
      bullets: [
        "Check your role, team, and personal response history.",
        "Use account security controls to maintain your credentials.",
      ],
    },
  ];
}
