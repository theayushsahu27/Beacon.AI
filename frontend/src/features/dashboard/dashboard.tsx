"use client";

import Image from "next/image";
import {
  ArrowRight,
  FileWarning,
  Headset,
  LayoutDashboard,
  LogOut,
  Pencil,
  Radio,
  Sparkles,
  UserRoundCheck,
  UserRound,
  Users,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { usePathname, useRouter } from "next/navigation";

import { AuthScreen } from "@/components/auth/auth-screen";
import { ParticleWordmark } from "@/components/ui/particle-wordmark";
import { AccessRequestsView } from "@/components/dashboard/access-requests";
import { ActionDialogs, type DashboardDialog } from "@/components/dashboard/action-dialogs";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import {
  EscalationView,
  IncidentList,
  Overview,
  PeopleView,
  ProfileView,
} from "@/components/dashboard/dashboard-views";
import { IncidentDetail } from "@/components/incidents/incident-detail";
import {
  ApiError,
  apiRequest,
  clearSession,
  getAccessToken,
  refreshAccessToken,
  subscribeSession,
  websocketUrl,
} from "@/lib/api";
import {
  dateTimeLocal,
  getErrorNotice,
  initials,
  readSessionClaims,
  type Notice,
  type NoticeKind,
} from "@/lib/dashboard-utils";
import {
  getPasswordChangeFailureMessage,
  type PasswordChangeFields,
} from "@/lib/password-validation";
import type {
  AssignmentNotification,
  AccessRequest,
  EscalationPolicy,
  Incident,
  IncidentStatus,
  ManagedUser,
  OnCallSchedule,
  Profile,
  ProfilePhoto,
  Role,
  Team,
  WorkspaceBranding,
} from "@/lib/types";
import {
  Field,
  InlineNotice,
  Modal,
  ModalActions,
  Toast,
} from "@/components/ui/dashboard-primitives";
import {
  OnboardingWelcome,
  PlatformTour,
} from "@/components/dashboard/platform-onboarding";
import { useDashboardActions } from "@/features/dashboard/use-dashboard-actions";

type View =
  | "overview"
  | "incidents"
  | "escalation"
  | "team"
  | "profile"
  | "access";
type LiveStatus = "connected" | "reconnecting" | "offline";

const noticeDurations: Record<NoticeKind, number> = {
  success: 4200,
  error: 7200,
  warning: 5600,
  suggestion: 7200,
};

const navigation: {
  id: View;
  label: string;
  icon: typeof LayoutDashboard;
}[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "incidents", label: "Incidents", icon: FileWarning },
  { id: "escalation", label: "Escalation", icon: Radio },
  { id: "team", label: "People & teams", icon: Users },
  { id: "profile", label: "My profile", icon: UserRound },
  { id: "access", label: "Access requests", icon: UserRoundCheck },
];

const viewPaths: Record<View, string> = {
  overview: "/",
  incidents: "/incidents",
  escalation: "/escalation",
  team: "/team",
  profile: "/profile",
  access: "/access",
};

const ONBOARDING_CHANGE_EVENT = "beacon-onboarding-change";
const DEFAULT_WORKSPACE_BRANDING: WorkspaceBranding = {
  companyName: "Northstar Labs",
  companyLogo: null,
};
const MAX_COMPANY_LOGO_BYTES = 512 * 1024;
const MAX_COMPANY_LOGO_DIMENSION = 1600;
const COMPANY_LOGO_QUALITIES = [0.9, 0.82, 0.74, 0.66, 0.58];

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("The selected logo could not be read."));
      }
    };
    reader.onerror = () =>
      reject(new Error("The selected logo could not be read."));
    reader.readAsDataURL(blob);
  });
}

function loadCompanyLogoImage(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("The selected logo could not be decoded."));
    };
    image.src = objectUrl;
  });
}

function canvasToWebpBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("The selected logo could not be compressed."));
        }
      },
      "image/webp",
      quality,
    );
  });
}

async function prepareCompanyLogo(
  file: File,
): Promise<{ dataUrl: string; sizeBytes: number; compressed: boolean }> {
  if (file.size <= MAX_COMPANY_LOGO_BYTES) {
    return {
      dataUrl: await readBlobAsDataUrl(file),
      sizeBytes: file.size,
      compressed: false,
    };
  }

  const image = await loadCompanyLogoImage(file);
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("The selected logo has invalid image dimensions.");
  }

  let scale = Math.min(
    1,
    MAX_COMPANY_LOGO_DIMENSION /
      Math.max(image.naturalWidth, image.naturalHeight),
  );
  const canvas = document.createElement("canvas");

  for (let resizeAttempt = 0; resizeAttempt < 6; resizeAttempt += 1) {
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Image compression is unavailable in this browser.");
    }

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of COMPANY_LOGO_QUALITIES) {
      const blob = await canvasToWebpBlob(canvas, quality);
      if (blob.size <= MAX_COMPANY_LOGO_BYTES) {
        return {
          dataUrl: await readBlobAsDataUrl(blob),
          sizeBytes: blob.size,
          compressed: true,
        };
      }
    }

    scale *= 0.75;
  }

  throw new Error("This logo could not be compressed below 512 KB.");
}

function formatFileSize(sizeBytes: number) {
  return `${Math.ceil(sizeBytes / 1024)} KB`;
}

function subscribeOnboarding(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(ONBOARDING_CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(ONBOARDING_CHANGE_EVENT, listener);
  };
}

function readOnboardingStatus(key: string, email: string) {
  return email ? window.localStorage.getItem(key) : null;
}

function saveOnboardingStatus(key: string, status: string) {
  window.localStorage.setItem(key, status);
  window.dispatchEvent(new Event(ONBOARDING_CHANGE_EVENT));
}

export default function Dashboard() {
  const pathname = usePathname();
  const router = useRouter();
  const currentPath = pathname.replace(/\/$/, "") || "/";
  const requestedView =
    navigation.find((item) => viewPaths[item.id] === currentPath)?.id ??
    "overview";
  const token = useSyncExternalStore(
    subscribeSession,
    getAccessToken,
    () => null,
  );
  const claims = useMemo(() => readSessionClaims(token), [token]);
  const email = claims?.sub ?? "";
  const role: Role = claims?.role ?? "ENGINEER";
  const canApproveAccess = [
    "SUPER_ADMIN",
    "ADMIN",
    "DEPARTMENT_HEAD",
    "TEAM_MANAGER",
  ].includes(role);
  const canCreateIncident = role !== "AUDITOR";
  const canManageTeam = [
    "SUPER_ADMIN",
    "ADMIN",
    "DEPARTMENT_HEAD",
    "TEAM_MANAGER",
  ].includes(role);
  const canCreateTeam = ["SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD"].includes(role);
  const canEditTeams = [
    "SUPER_ADMIN",
    "ADMIN",
    "DEPARTMENT_HEAD",
    "TEAM_MANAGER",
  ].includes(role);
  const canDeleteTeams = ["SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD"].includes(
    role,
  );
  const view =
    requestedView === "access" && !canApproveAccess
      ? "overview"
      : requestedView;
  const [loading, setLoading] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("offline");
  const [notice, setNotice] = useState<Notice>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | "ALL">(
    "ALL",
  );
  const [dialog, setDialog] = useState<DashboardDialog>(null);
  const [responseGuideOpen, setResponseGuideOpen] = useState(false);
  const [tourOwner, setTourOwner] = useState<string | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(
    null,
  );
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profilePhotoState, setProfilePhotoState] = useState<{
    email: string;
    photo: string | null;
  } | null>(null);
  const [workspaceBranding, setWorkspaceBranding] = useState(
    DEFAULT_WORKSPACE_BRANDING,
  );
  const [brandingDialogOpen, setBrandingDialogOpen] = useState(false);
  const [companyNameDraft, setCompanyNameDraft] = useState(
    DEFAULT_WORKSPACE_BRANDING.companyName,
  );
  const [companyLogoDraft, setCompanyLogoDraft] = useState<string | null>(null);
  const [savingWorkspaceBranding, setSavingWorkspaceBranding] = useState(false);
  const [processingCompanyLogo, setProcessingCompanyLogo] = useState(false);
  const [companyLogoStatus, setCompanyLogoStatus] = useState("");
  const profilePhoto =
    token && profilePhotoState?.email === email ? profilePhotoState.photo : null;
  const [uploadingProfilePhoto, setUploadingProfilePhoto] = useState(false);
  const [policies, setPolicies] = useState<EscalationPolicy[]>([]);
  const [schedules, setSchedules] = useState<OnCallSchedule[]>([]);
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([]);
  const [managedUsers, setManagedUsers] = useState<ManagedUser[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [shiftDefaults, setShiftDefaults] = useState<{
    start: string;
    end: string;
  } | null>(null);
  const onboardingKey = `beacon:onboarding:v1:${email.toLowerCase()}:${role}`;
  const onboardingStatus = useSyncExternalStore(
    subscribeOnboarding,
    () => readOnboardingStatus(onboardingKey, email),
    () => null,
  );
  const showOnboardingWelcome = Boolean(email && onboardingStatus === null);
  const platformTourOpen = tourOwner === onboardingKey;

  useEffect(() => {
    if (!token) return;

    let active = true;
    apiRequest<WorkspaceBranding>("/workspace/branding")
      .then((branding) => {
        if (active) setWorkspaceBranding(branding);
      })
      .catch((error) => {
        if (active) setNotice(getErrorNotice(error));
      });

    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token || !email) return;

    let active = true;
    apiRequest<ProfilePhoto>("/profiles/me/photo")
      .then(({ profilePhoto: photo }) => {
        if (active) setProfilePhotoState({ email, photo });
      })
      .catch((error) => {
        if (active) {
          setNotice(getErrorNotice(error));
        }
      });

    return () => {
      active = false;
    };
  }, [email, token]);

  const updateProfilePhoto = async (photo: string | null) => {
    setUploadingProfilePhoto(true);
    try {
      const result = await apiRequest<ProfilePhoto>("/profiles/me/photo", {
        method: "PUT",
        body: JSON.stringify({ profilePhoto: photo }),
      });
      setProfilePhotoState({ email, photo: result.profilePhoto });
      setNotice({
        kind: "success",
        message: photo ? "Profile photo updated." : "Profile photo removed.",
      });
      return true;
    } catch (error) {
      setNotice(getErrorNotice(error));
      return false;
    } finally {
      setUploadingProfilePhoto(false);
    }
  };

  function openBrandingDialog() {
    setCompanyNameDraft(workspaceBranding.companyName);
    setCompanyLogoDraft(workspaceBranding.companyLogo);
    setCompanyLogoStatus("");
    setBrandingDialogOpen(true);
  }

  async function selectCompanyLogo(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = event.target.files?.[0];
    input.value = "";
    if (!file) return;

    setCompanyLogoStatus("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setNotice({
        kind: "error",
        message: "Choose a PNG, JPEG, or WebP logo.",
      });
      return;
    }

    setProcessingCompanyLogo(true);
    setCompanyLogoStatus(
      file.size > MAX_COMPANY_LOGO_BYTES
        ? `Compressing ${formatFileSize(file.size)} logo…`
        : "Preparing logo…",
    );
    try {
      const prepared = await prepareCompanyLogo(file);
      setCompanyLogoDraft(prepared.dataUrl);
      setCompanyLogoStatus(
        prepared.compressed
          ? `Compressed from ${formatFileSize(file.size)} to ${formatFileSize(
              prepared.sizeBytes,
            )}.`
          : `Logo ready (${formatFileSize(prepared.sizeBytes)}).`,
      );
    } catch (error) {
      setCompanyLogoStatus("");
      setNotice(getErrorNotice(error));
    } finally {
      setProcessingCompanyLogo(false);
    }
  }

  async function saveWorkspaceBranding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingWorkspaceBranding || processingCompanyLogo) return;
    setSavingWorkspaceBranding(true);
    try {
      const updatedBranding = await apiRequest<WorkspaceBranding>(
        "/workspace/branding",
        {
          method: "PUT",
          body: JSON.stringify({
            companyName: companyNameDraft,
            companyLogo: companyLogoDraft,
          }),
        },
      );
      setWorkspaceBranding(updatedBranding);
      setBrandingDialogOpen(false);
      setNotice({ kind: "success", message: "Workspace branding updated." });
    } catch (error) {
      setNotice(getErrorNotice(error));
    } finally {
      setSavingWorkspaceBranding(false);
    }
  }

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      const [
        nextIncidents,
        nextTeams,
        nextProfiles,
        nextPolicies,
        nextSchedules,
        nextAccessRequests,
        nextManagedUsers,
      ] = await Promise.all([
        apiRequest<Incident[]>("/incidents"),
        apiRequest<Team[]>("/teams/getAllTeams"),
        apiRequest<Profile[]>("/profiles"),
        apiRequest<EscalationPolicy[]>("/escalation-policies"),
        apiRequest<OnCallSchedule[]>("/on-call"),
        canApproveAccess
          ? apiRequest<AccessRequest[]>("/auth/access-requests")
          : Promise.resolve([]),
        canApproveAccess
          ? apiRequest<ManagedUser[]>("/auth/users")
          : Promise.resolve([]),
      ]);
      setIncidents(nextIncidents);
      setTeams(nextTeams);
      setProfiles(nextProfiles);
      setPolicies(nextPolicies);
      setSchedules(nextSchedules);
      setAccessRequests(nextAccessRequests);
      setManagedUsers(nextManagedUsers);
    } catch (error) {
      setNotice(getErrorNotice(error));
    } finally {
      setLoading(false);
    }
  }, [canApproveAccess]);

  useEffect(() => {
    if (token && !claims) clearSession();
  }, [claims, token]);

  useEffect(() => {
    if (!token) return;
    const timeout = window.setTimeout(() => void refreshData(), 0);
    return () => window.clearTimeout(timeout);
  }, [token, refreshData]);

  useEffect(() => {
    if (!token) return;
    const interval = window.setInterval(() => void refreshData(), 60_000);
    return () => window.clearInterval(interval);
  }, [token, refreshData]);

  useEffect(() => {
    if (!token) return;

    const handleOffline = () =>
      setNotice({
        kind: "warning",
        title: "You're offline",
        message: "Some workspace features may be unavailable until you reconnect.",
        recoveryAction: "Check your internet connection.",
      });
    const handleOnline = () =>
      setNotice({
        kind: "suggestion",
        title: "Connection restored",
        message: "You can retry any action that did not complete while offline.",
      });

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    if (!window.navigator.onLine) handleOffline();

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [token]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(
      () => setNotice(null),
      noticeDurations[notice.kind],
    );
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!token || !email) return;
    let currentToken = token;
    let active = true;
    let socket: WebSocket | undefined;
    let retryTimer: number | undefined;
    let retryCount = 0;

    function scheduleReconnect() {
      if (!active) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setLiveStatus("offline");
        return;
      }
      setLiveStatus("reconnecting");
      const base = Math.min(30_000, 1000 * 2 ** retryCount);
      const jitter = Math.floor(Math.random() * 500);
      retryCount += 1;
      retryTimer = window.setTimeout(connect, base + jitter);
    }

    function connect() {
      if (!active) return;
      socket = new WebSocket(websocketUrl(email, currentToken));
      socket.onopen = () => {
        retryCount = 0;
        setLiveStatus("connected");
      };
      socket.onmessage = (event: MessageEvent<string>) => {
        try {
          const assignment = JSON.parse(event.data) as AssignmentNotification;
          setNotice({
            kind: "success",
            message: `Incident #${assignment.incidentId} assigned to you`,
          });
          void refreshData();
        } catch {
          setNotice({
            kind: "error",
            message: "Received an invalid notification.",
          });
        }
      };
      socket.onerror = () => socket?.close();
      socket.onclose = (event: CloseEvent) => {
        if (!active) return;
        if (event.code === 1008) {
          setLiveStatus("reconnecting");
          void refreshAccessToken().then((refreshed) => {
            if (!active) return;
            if (!refreshed) {
              setLiveStatus("offline");
              return;
            }
            currentToken = refreshed;
            retryCount = 0;
            retryTimer = window.setTimeout(connect, 250);
          });
          return;
        }
        scheduleReconnect();
      };
    }

    connect();
    return () => {
      active = false;
      window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [email, refreshData, token]);

  const openCount = incidents.filter(
    (incident) => incident.status === "OPEN",
  ).length;
  const acknowledgedCount = incidents.filter(
    (incident) => incident.status === "ACKNOWLEDGED",
  ).length;
  const criticalCount = incidents.filter(
    (incident) =>
      incident.severity === "CRITICAL" && incident.status !== "RESOLVED",
  ).length;
  const unresolvedCount = openCount + acknowledgedCount;

  const filteredIncidents = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    return incidents.filter((incident) => {
      const matchesStatus =
        statusFilter === "ALL" || incident.status === statusFilter;
      const matchesSearch =
        !normalized ||
        [
          incident.title,
          incident.serviceName,
          incident.reportedByEmail,
          incident.assignedToEmail ?? "",
          String(incident.id),
        ]
          .join(" ")
          .toLowerCase()
          .includes(normalized);
      return matchesStatus && matchesSearch;
    });
  }, [incidents, search, statusFilter]);

  function openOnCallDialog() {
    const now = new Date();
    setShiftDefaults({
      start: dateTimeLocal(now),
      end: dateTimeLocal(new Date(now.getTime() + 8 * 60 * 60 * 1000)),
    });
    setDialog("oncall");
  }

  function handleSearchChange(value: string) {
    setSearch(value);
    if (value.trim()) navigateToView("incidents");
  }

  function navigateToView(nextView: View) {
    const path = viewPaths[nextView];
    if (currentPath !== path) router.push(path);
  }

  function startPlatformTour() {
    saveOnboardingStatus(onboardingKey, "started");
    setResponseGuideOpen(false);
    setTourOwner(onboardingKey);
    navigateToView("overview");
  }

  function dismissOnboardingWelcome() {
    saveOnboardingStatus(onboardingKey, "dismissed");
  }

  function finishPlatformTour(status: "complete" | "dismissed") {
    saveOnboardingStatus(onboardingKey, status);
    setTourOwner(null);
  }

  const actions = useDashboardActions({
    email,
    refreshData,
    setNotice,
    setDialog,
    closeIncident: () => setSelectedIncident(null),
    onSignedOut: () => {
      setIncidents([]);
      setTeams([]);
      setProfiles([]);
      setPolicies([]);
      setSchedules([]);
      setAccessRequests([]);
      setManagedUsers([]);
      setWorkspaceBranding(DEFAULT_WORKSPACE_BRANDING);
      setBrandingDialogOpen(false);
      setTourOwner(null);
    },
  });

  async function approveAccessRequest(
    requestId: number,
    assignedRole: Role,
  ): Promise<void> {
    try {
      await apiRequest(`/auth/access-requests/${requestId}/approve`, {
        method: "POST",
        body: JSON.stringify({ role: assignedRole }),
      });
      setNotice({ kind: "success", message: "Access request approved." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function updateTeam(
    teamId: number,
    name: string,
    description: string,
  ): Promise<boolean> {
    try {
      await apiRequest<Team>(`/teams/${teamId}`, {
        method: "PATCH",
        body: JSON.stringify({ name, description: description || null }),
      });
      setNotice({ kind: "success", message: "Team updated." });
      await refreshData();
      return true;
    } catch (error) {
      setNotice(getErrorNotice(error));
      return false;
    }
  }

  async function deleteTeam(team: Team) {
    if (
      !window.confirm(
        `Delete ${team.name}? Teams with members or operational records cannot be deleted.`,
      )
    ) {
      return;
    }
    try {
      await apiRequest(`/teams/${team.id}`, { method: "DELETE" });
      setNotice({ kind: "success", message: `${team.name} deleted.` });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function rejectAccessRequest(requestId: number) {
    try {
      await apiRequest(`/auth/access-requests/${requestId}/reject`, {
        method: "POST",
      });
      setNotice({ kind: "success", message: "Access request rejected." });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
    }
  }

  async function updateUserRole(emailAddress: string, assignedRole: Role) {
    try {
      await apiRequest(`/auth/users/${encodeURIComponent(emailAddress)}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: assignedRole }),
      });
      setNotice({ kind: "success", message: `Updated access for ${emailAddress}.` });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
      await refreshData();
    }
  }

  async function updateUserScope(
    emailAddress: string,
    teamName: string | null,
    department: string | null,
  ) {
    try {
      await apiRequest(`/auth/users/${encodeURIComponent(emailAddress)}/scope`, {
        method: "PATCH",
        body: JSON.stringify({ teamName, department }),
      });
      setNotice({ kind: "success", message: `Updated team access for ${emailAddress}.` });
      await refreshData();
    } catch (error) {
      setNotice(getErrorNotice(error));
      await refreshData();
    }
  }

  async function deleteManagedUsers(userIds: number[]): Promise<boolean> {
    try {
      const result = await apiRequest<{ deletedCount: number }>("/auth/users", {
        method: "DELETE",
        body: JSON.stringify({ userIds }),
      });
      setNotice({
        kind: "success",
        message: `Deleted ${result.deletedCount} user${result.deletedCount === 1 ? "" : "s"}.`,
      });
      await refreshData();
      return true;
    } catch (error) {
      setNotice(getErrorNotice(error));
      await refreshData();
      return false;
    }
  }

  async function changePassword(
    fields: PasswordChangeFields,
  ): Promise<boolean> {
    try {
      const response = await apiRequest<{ message: string }>(
        "/auth/change-password",
        {
          method: "POST",
          body: JSON.stringify(fields),
        },
      );
      setNotice({ kind: "success", message: response.message });
      return true;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setNotice({
        kind: "error",
        message: getPasswordChangeFailureMessage(status),
      });
      return false;
    }
  }

  if (!token) {
    return (
      <AuthScreen
        loading={actions.authLoading}
        notice={notice}
        onLogin={actions.handleAuth}
        onRegister={actions.createAccount}
      />
    );
  }

  const pageTitle =
    navigation.find((item) => item.id === view)?.label ?? "Overview";

  return (
    <div className="app-shell">
      {mobileNavOpen && (
        <button
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <button
          className="brand"
          type="button"
          onClick={() => {
            navigateToView("overview");
            setMobileNavOpen(false);
          }}
        >
          <span className="brand-mark">
            <Image src="/beacon-spark.png" alt="" width={28} height={28} />
          </span>
          <span className="brand-name">
            <ParticleWordmark />
          </span>
        </button>

        <div className="workspace-switcher">
          <span className="workspace-avatar">
            {workspaceBranding.companyLogo ? (
              <Image
                src={workspaceBranding.companyLogo}
                alt=""
                width={32}
                height={32}
                unoptimized
              />
            ) : (
              initials(workspaceBranding.companyName)
            )}
          </span>
          <span className="workspace-copy">
            <strong>{workspaceBranding.companyName}</strong>
            <small>Workspace</small>
          </span>
          {role === "SUPER_ADMIN" && (
            <button
              type="button"
              className="workspace-edit-button"
              aria-label="Edit company name and logo"
              title="Edit company name and logo"
              onClick={openBrandingDialog}
            >
              <Pencil size={14} aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}
        </div>

        <p className="nav-caption">WORKSPACE</p>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation
            .filter(({ id }) => id !== "access" || canApproveAccess)
            .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-link ${view === id ? "nav-link-active" : ""}`}
              aria-current={view === id ? "page" : undefined}
              onClick={() => {
                navigateToView(id);
                setMobileNavOpen(false);
              }}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
              {id === "incidents" && openCount > 0 && (
                <span className="nav-count">{openCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            className="help-card"
            aria-haspopup="dialog"
            onClick={() => setResponseGuideOpen(true)}
          >
            <span className="help-icon">
              <Headset size={16} aria-hidden="true" />
            </span>
            <div>
              <strong>Need a hand?</strong>
              <span>Visit the response guide</span>
            </div>
            <ArrowRight className="help-arrow" size={15} aria-hidden="true" />
          </button>
          <button
            className="account-button"
            onClick={() => void actions.logout()}
          >
              <span className="avatar avatar-sidebar">
                {profilePhoto ? (
                  <Image
                    src={profilePhoto}
                    alt=""
                    width={33}
                    height={33}
                    unoptimized
                  />
                ) : (
                  initials(email)
                )}
              </span>
            <span className="account-copy">
              <strong>{email.split("@")[0]}</strong>
              <small>{role.replace("_", " ").toLowerCase()}</small>
            </span>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <div className="main-column">
        <DashboardHeader
          email={email}
          profilePhoto={profilePhoto}
          pageTitle={pageTitle}
          search={search}
          incidents={incidents}
          loading={loading}
          onSearchChange={handleSearchChange}
          onRefresh={() => void refreshData()}
          onSelectIncident={setSelectedIncident}
          onSignOut={() => void actions.logout()}
          onOpenMenu={() => setMobileNavOpen(true)}
        />

        <main className="page-content">
          {showOnboardingWelcome && (
            <OnboardingWelcome
              role={role}
              onStart={startPlatformTour}
              onLater={dismissOnboardingWelcome}
            />
          )}
          {view === "overview" && (
            <Overview
              email={email}
              loading={loading}
              incidents={incidents}
              teams={teams}
              schedules={schedules}
              openCount={openCount}
              acknowledgedCount={acknowledgedCount}
              criticalCount={criticalCount}
              unresolvedCount={unresolvedCount}
              canCreateIncident={canCreateIncident}
              onViewIncidents={() => navigateToView("incidents")}
              onCreateIncident={() => setDialog("incident")}
              onSelectIncident={setSelectedIncident}
            />
          )}
          {view === "incidents" && (
            <IncidentList
              incidents={filteredIncidents}
              search={search}
              statusFilter={statusFilter}
              canCreate={canCreateIncident}
              onStatusFilter={setStatusFilter}
              onClearFilters={() => {
                setSearch("");
                setStatusFilter("ALL");
              }}
              onCreate={() => setDialog("incident")}
              onSelect={setSelectedIncident}
            />
          )}
          {view === "escalation" && (
            <EscalationView
              policies={policies}
              teams={teams}
              canManage={canManageTeam}
              onCreate={() => setDialog("policy")}
            />
          )}
          {view === "team" && (
            <PeopleView
              teams={teams}
              profiles={profiles}
              schedules={schedules}
              canCreateTeam={canCreateTeam}
              canEditTeams={canEditTeams}
              canDeleteTeams={canDeleteTeams}
              canManagePeople={canManageTeam}
              canManageOnCall={canManageTeam}
              onCreateTeam={() => setDialog("team")}
              onUpdateTeam={updateTeam}
              onDeleteTeam={(team) => void deleteTeam(team)}
              onCreateProfile={() => setDialog("profile")}
              onCreateSchedule={openOnCallDialog}
            />
          )}
          {view === "profile" && (
            <ProfileView
              email={email}
              role={role}
              teamName={claims?.teamName ?? null}
              incidents={incidents}
              profilePhoto={profilePhoto}
              uploadingProfilePhoto={uploadingProfilePhoto}
              onProfilePhotoChange={updateProfilePhoto}
              onChangePassword={changePassword}
            />
          )}
          {view === "access" && canApproveAccess && (
            <AccessRequestsView
              requests={accessRequests}
              users={managedUsers}
              teams={teams}
              role={role}
              currentUserEmail={email}
              onApprove={approveAccessRequest}
              onReject={(requestId) => void rejectAccessRequest(requestId)}
              onRoleChange={(emailAddress, assignedRole) =>
                void updateUserRole(emailAddress, assignedRole)
              }
              onScopeChange={(emailAddress, teamName, department) =>
                void updateUserScope(emailAddress, teamName, department)
              }
              onDeleteUsers={deleteManagedUsers}
            />
          )}
        </main>
        <footer className="page-footer">
          <span>Beacon incident response</span>
          <span>
            <span className={`footer-status-dot footer-status-${liveStatus}`} />
            {loading
              ? "Updating workspace…"
              : liveStatus === "connected"
                ? "Live updates connected"
                : liveStatus === "reconnecting"
                  ? "Reconnecting live updates…"
                  : "Live updates offline"}
          </span>
        </footer>
      </div>

      {notice && (
        <Toast
          notice={notice}
          durationMs={noticeDurations[notice.kind]}
          onDismiss={() => setNotice(null)}
        />
      )}
      {brandingDialogOpen && role === "SUPER_ADMIN" && (
        <Modal
          title="Company branding"
          onClose={() => setBrandingDialogOpen(false)}
        >
          <form
            className="form-stack"
            onSubmit={(event) => void saveWorkspaceBranding(event)}
          >
            <Field label="Company name">
              <input
                value={companyNameDraft}
                onChange={(event) => setCompanyNameDraft(event.target.value)}
                maxLength={120}
                required
              />
            </Field>
            <Field label="Company logo">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={processingCompanyLogo}
                onChange={selectCompanyLogo}
              />
            </Field>
            <div className="workspace-branding-preview">
              <span className="workspace-avatar">
                {companyLogoDraft ? (
                  <Image
                    src={companyLogoDraft}
                    alt=""
                    width={32}
                    height={32}
                    unoptimized
                  />
                ) : (
                  initials(
                    companyNameDraft || DEFAULT_WORKSPACE_BRANDING.companyName,
                  )
                )}
              </span>
              <span>{companyNameDraft || "Company name preview"}</span>
              {companyLogoDraft && (
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={() => setCompanyLogoDraft(null)}
                >
                  Remove logo
                </button>
              )}
            </div>
            <p className="workspace-branding-hint">
              PNG, JPEG, or WebP. Images over 512 KB are automatically compressed.
            </p>
            <InlineNotice
              notice={
                processingCompanyLogo
                  ? { kind: "suggestion", message: companyLogoStatus }
                  : companyLogoStatus
                    ? { kind: "success", message: companyLogoStatus }
                    : savingWorkspaceBranding
                  ? { kind: "suggestion", message: "Saving company branding…" }
                  : null
              }
            />
            <ModalActions
              onCancel={() => setBrandingDialogOpen(false)}
              submitLabel={savingWorkspaceBranding ? "Saving…" : "Save changes"}
              submitDisabled={savingWorkspaceBranding || processingCompanyLogo}
            />
          </form>
        </Modal>
      )}
      {responseGuideOpen && (
        <Modal
          title="Response guide"
          onClose={() => setResponseGuideOpen(false)}
        >
          <div className="response-guide">
            <p className="response-guide-intro">
              A quick guide to coordinating incident response in Beacon.
            </p>
            <ol className="response-guide-list">
              <li>
                <span className="response-guide-number">01</span>
                <div>
                  <strong>Report the incident</strong>
                  <p>
                    Open Incidents and include the affected service, impact,
                    and severity.
                  </p>
                </div>
              </li>
              <li>
                <span className="response-guide-number">02</span>
                <div>
                  <strong>Coordinate the response</strong>
                  <p>
                    Acknowledge the incident, keep its details current, and
                    resolve it when service is restored.
                  </p>
                </div>
              </li>
              <li>
                <span className="response-guide-number">03</span>
                <div>
                  <strong>Review escalation coverage</strong>
                  <p>
                    Use Escalation and People &amp; teams to review response
                    policies and on-call schedules.
                  </p>
                </div>
              </li>
            </ol>
            <div className="response-guide-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={startPlatformTour}
              >
                <Sparkles size={15} /> Take platform tour
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  setResponseGuideOpen(false);
                  navigateToView("incidents");
                }}
              >
                Open incidents <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </Modal>
      )}
      {platformTourOpen && (
        <PlatformTour
          role={role}
          canManageAccess={canApproveAccess}
          onNavigate={navigateToView}
          onFinish={finishPlatformTour}
        />
      )}
      <ActionDialogs
        dialog={dialog}
        teams={teams}
        incidentTeams={
          role === "SUPER_ADMIN" ||
          role === "ADMIN" ||
          role === "DEPARTMENT_HEAD"
            ? teams
            : teams.filter((team) => team.name === claims?.teamName)
        }
        shiftDefaults={shiftDefaults}
        onClose={() => setDialog(null)}
        onSubmitIncident={actions.submitIncident}
        onSubmitPolicy={actions.submitPolicy}
        onSubmitTeam={actions.submitTeam}
        onSubmitProfile={actions.submitProfile}
        onSubmitOnCall={actions.submitOnCall}
      />
      {selectedIncident && (
        <IncidentDetail
          incident={selectedIncident}
          canModify={role !== "AUDITOR"}
          canAcknowledge={
            role !== "AUDITOR" &&
            (role !== "ENGINEER" ||
              !selectedIncident.assignedToEmail ||
              selectedIncident.assignedToEmail.toLowerCase() ===
                email.toLowerCase())
          }
          onClose={() => setSelectedIncident(null)}
          onAcknowledge={() =>
            void actions.updateIncident(selectedIncident, "acknowledge")
          }
          onResolve={() =>
            void actions.updateIncident(selectedIncident, "resolve")
          }
        />
      )}
    </div>
  );
}
