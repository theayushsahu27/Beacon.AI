import type { IncidentStatus, Role, Severity } from "@/lib/types";
import { ApiError } from "@/lib/api";

export type NoticeKind = "success" | "error" | "warning" | "suggestion";
export type Notice = {
  kind: NoticeKind;
  message: string;
  title?: string;
  recoveryAction?: string;
  code?: string;
  action?: { label: string; onClick: () => void };
} | null;
export type SessionClaims = {
  sub: string;
  role: Role;
  department?: string;
  teamName?: string;
};

export const severityOrder: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

export function initials(value: string) {
  return value
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

export function timeAgo(value: string) {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 60_000),
  );
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function dateTimeLocal(value: Date) {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function readableStatus(value: IncidentStatus) {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

export function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function getErrorNotice(error: unknown): NonNullable<Notice> {
  if (error instanceof ApiError) {
    return {
      kind: error.severity,
      title: error.title,
      message: error.message,
      recoveryAction: error.recoveryAction,
      code: error.supportCode,
    };
  }

  return {
    kind: "error",
    title: "Something went wrong",
    message: getErrorMessage(error),
  };
}

function isRole(value: unknown): value is Role {
  return [
    "SUPER_ADMIN",
    "DEPARTMENT_HEAD",
    "TEAM_MANAGER",
    "TEAM_LEAD",
    "ENGINEER",
    "AUDITOR",
    "ADMIN",
  ].includes(String(value));
}

export function readSessionClaims(token: string | null): SessionClaims | null {
  if (!token) return null;
  try {
    const encoded = token
      .split(".")[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const payload = JSON.parse(
      atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
    ) as {
      sub?: unknown;
      role?: unknown;
      department?: unknown;
      teamName?: unknown;
    };
    if (typeof payload.sub === "string" && isRole(payload.role)) {
      return {
        sub: payload.sub,
        role: payload.role,
        ...(typeof payload.department === "string"
          ? { department: payload.department }
          : {}),
        ...(typeof payload.teamName === "string"
          ? { teamName: payload.teamName }
          : {}),
      };
    }
  } catch {
    return null;
  }
  return null;
}
