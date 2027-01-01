export type IncidentStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type Role =
  | "SUPER_ADMIN"
  | "DEPARTMENT_HEAD"
  | "TEAM_MANAGER"
  | "TEAM_LEAD"
  | "ENGINEER"
  | "AUDITOR"
  | "ADMIN";

export interface Incident {
  id: number;
  title: string;
  description: string | null;
  severity: Severity;
  status: IncidentStatus;
  serviceName: string;
  teamName: string | null;
  department: string | null;
  reportedByEmail: string;
  assignedToEmail: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface Team {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
}

export interface Profile {
  id: number;
  email: string;
  fullName: string;
  employeeId: string | null;
  department: string | null;
  phoneNumber: string | null;
  role: Role;
  teamId: number | null;
  createdAt: string;
}

export interface ProfilePhoto {
  profilePhoto: string | null;
}

export interface WorkspaceBranding {
  companyName: string;
  companyLogo: string | null;
}

export interface EscalationLevel {
  levelNumber: number;
  assigneeEmail: string;
  timeoutMinutes: number;
}

export interface EscalationPolicy {
  id: number;
  serviceName: string;
  teamName: string;
  createdAt: string;
  levels: EscalationLevel[];
}

export interface OnCallSchedule {
  id: number;
  teamName: string;
  onCallEngineerEmail: string;
  shiftStart: string;
  shiftEnd: string;
  createdAt: string;
}

export interface AuthResponse {
  userId: number;
  accessToken: string;
  refreshToken: string;
  role: Role;
  email: string;
}

export interface AssignmentNotification {
  incidentId: number;
  assignedToEmail: string;
  levelNumber: number;
  severity: Severity | null;
  title: string | null;
}

export interface AccessRequest {
  requestId: number;
  status: string;
  message: string;
}

export interface ManagedUser {
  userId: number;
  email: string;
  role: Role;
  department: string | null;
  teamName: string | null;
}
