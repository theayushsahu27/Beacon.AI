import { useState } from "react";
import type { Dispatch, FormEvent, SetStateAction } from "react";

import {
  apiRequest,
  clearSession,
  saveSession,
} from "@/lib/api";
import { getErrorNotice, type Notice } from "@/lib/dashboard-utils";
import type {
  AuthResponse,
  EscalationPolicy,
  Incident,
  OnCallSchedule,
  Profile,
  Team,
} from "@/lib/types";
import type { DashboardDialog } from "@/components/dashboard/action-dialogs";

export function useDashboardActions({
  email,
  refreshData,
  setNotice,
  setDialog,
  closeIncident,
  onSignedOut,
}: {
  email: string;
  refreshData: () => Promise<void>;
  setNotice: Dispatch<SetStateAction<Notice>>;
  setDialog: Dispatch<SetStateAction<DashboardDialog>>;
  closeIncident: () => void;
  onSignedOut: () => void;
}) {
  const [authLoading, setAuthLoading] = useState(false);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthLoading(true);
    setNotice(null);
    const formData = new FormData(event.currentTarget);
    const credentials = {
      email: String(formData.get("email")).trim().toLowerCase(),
      password: String(formData.get("password")),
    };
    const rememberMe = formData.get("rememberMe") === "on";
    try {
      const result = await apiRequest<AuthResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
        accessToken: null,
        retryAuth: false,
      });
      saveSession(result.accessToken, result.refreshToken, rememberMe);
    } catch (error) {
      setNotice(getErrorNotice(error));
    } finally {
      setAuthLoading(false);
    }
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthLoading(true);
    setNotice(null);
    const formData = new FormData(event.currentTarget);
    const credentials = {
      email: String(formData.get("email")).trim().toLowerCase(),
      password: String(formData.get("password")),
      fullName: String(formData.get("fullName")).trim(),
      employeeId: String(formData.get("employeeId")).trim(),
      department: String(formData.get("department")).trim(),
      teamName: String(formData.get("teamName")).trim(),
    };
    try {
      const request = await apiRequest<{ message: string }>("/auth/register", {
        method: "POST",
        body: JSON.stringify(credentials),
        accessToken: null,
        retryAuth: false,
      });
      setNotice({
        kind: "success",
        message: request.message,
      });
    } catch (error) {
      setNotice(getErrorNotice(error));
    } finally {
      setAuthLoading(false);
    }
  }

  async function logout() {
    try {
      await apiRequest("/auth/logout", { method: "GET" });
    } catch (error) {
      const notice = getErrorNotice(error);
      setNotice({ ...notice, message: `Signed out locally. ${notice.message}` });
    } finally {
      clearSession();
      onSignedOut();
    }
  }

  async function submitIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<Incident>("/incidents/create", {
        method: "POST",
        body: JSON.stringify({
          title: data.get("title"),
          description: data.get("description"),
          severity: data.get("severity"),
          serviceName: data.get("serviceName"),
          teamName: data.get("teamName"),
          reportedByEmail: email,
        }),
      });
      setDialog(null);
      setNotice({ kind: "success", message: "Incident reported successfully." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function updateIncident(
    incident: Incident,
    action: "acknowledge" | "resolve",
  ) {
    try {
      await apiRequest(
        `/incidents/${incident.id}/${action}`,
        { method: "POST" },
      );
      closeIncident();
      setNotice({
        kind: "success",
        message:
          action === "acknowledge"
            ? `Incident #${incident.id} acknowledged.`
            : `Incident #${incident.id} resolved.`,
      });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function submitPolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const levels = [
      {
        assigneeEmail: data.get("levelOneEmail"),
        timeoutMinutes: Number(data.get("levelOneTimeout")),
      },
    ];
    if (data.get("levelTwoEmail")) {
      levels.push({
        assigneeEmail: data.get("levelTwoEmail"),
        timeoutMinutes: Number(data.get("levelTwoTimeout")),
      });
    }
    try {
      await apiRequest<EscalationPolicy>("/escalation-policies", {
        method: "POST",
        body: JSON.stringify({
          serviceName: data.get("serviceName"),
          teamName: data.get("teamName"),
          levels,
        }),
      });
      setDialog(null);
      setNotice({ kind: "success", message: "Escalation policy created." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function submitTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<Team>("/teams/create", {
        method: "POST",
        body: JSON.stringify({
          name: data.get("name"),
          description: data.get("description"),
        }),
      });
      setDialog(null);
      setNotice({ kind: "success", message: "Team created." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const teamId = data.get("teamId");
    try {
      await apiRequest<Profile>("/profiles/create", {
        method: "POST",
        body: JSON.stringify({
          email: data.get("email"),
          fullName: data.get("fullName"),
          employeeId: data.get("employeeId") || null,
          department: data.get("department") || null,
          phoneNumber: data.get("phoneNumber") || null,
          role: data.get("role"),
          teamId: teamId ? Number(teamId) : null,
        }),
      });
      setDialog(null);
      setNotice({ kind: "success", message: "Engineer added to the directory." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function submitOnCall(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<OnCallSchedule>("/on-call", {
        method: "POST",
        body: JSON.stringify({
          teamName: data.get("teamName"),
          onCallEngineerEmail: data.get("email"),
          shiftStart: new Date(String(data.get("shiftStart"))).toISOString(),
          shiftEnd: new Date(String(data.get("shiftEnd"))).toISOString(),
        }),
      });
      setDialog(null);
      setNotice({ kind: "success", message: "On-call shift scheduled." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  return {
    authLoading,
    handleAuth,
    createAccount,
    logout,
    submitIncident,
    updateIncident,
    submitPolicy,
    submitTeam,
    submitProfile,
    submitOnCall,
  };
}
