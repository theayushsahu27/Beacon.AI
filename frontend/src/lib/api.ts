import {
  getErrorMetadata,
  getHttpErrorMetadata,
  getNetworkErrorMetadata,
  type ApiErrorMetadata,
  type ApiErrorSeverity,
} from "@/lib/error-catalog";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(
  /\/$/,
  "",
);
const SESSION_CHANGE_EVENT = "beacon-session-change";
const SSO_REMEMBER_KEY = "beacon-sso-remember";

interface ApiOptions extends RequestInit {
  accessToken?: string | null;
  retryAuth?: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    metadata: ApiErrorMetadata,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = metadata.code;
    this.title = metadata.title;
    this.recoveryAction = metadata.recoveryAction;
    this.retryable = metadata.retryable;
    this.severity = metadata.severity;
    this.supportCode = metadata.supportCode ?? metadata.code;
  }

  readonly code: string;
  readonly title: string;
  readonly recoveryAction: string;
  readonly retryable: boolean;
  readonly severity: ApiErrorSeverity;
  readonly supportCode: string;
}

export function saveSession(
  accessToken: string,
  refreshToken: string,
  rememberMe = true,
) {
  clearStoredSession();
  const storage = rememberMe ? localStorage : sessionStorage;
  storage.setItem("accessToken", accessToken);
  storage.setItem("refreshToken", refreshToken);
  window.dispatchEvent(new Event(SESSION_CHANGE_EVENT));
}

export function clearSession() {
  clearStoredSession();
  window.dispatchEvent(new Event(SESSION_CHANGE_EVENT));
}

export function beginSsoLogin(rememberMe: boolean) {
  sessionStorage.setItem(SSO_REMEMBER_KEY, String(rememberMe));
  // The provider redirect starts at the API gateway, outside the Next.js app.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = `${API_URL}/auth/sso/login`;
}

export function takeSsoRememberPreference() {
  const rememberMe = sessionStorage.getItem(SSO_REMEMBER_KEY) !== "false";
  sessionStorage.removeItem(SSO_REMEMBER_KEY);
  return rememberMe;
}

function clearStoredSession() {
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
  sessionStorage.removeItem("accessToken");
  sessionStorage.removeItem("refreshToken");
}

export function getAccessToken() {
  return (
    localStorage.getItem("accessToken") ??
    sessionStorage.getItem("accessToken")
  );
}

export function subscribeSession(listener: () => void) {
  window.addEventListener(SESSION_CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(SESSION_CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function performRefresh(): Promise<string | null> {
  const storage = localStorage.getItem("refreshToken")
    ? localStorage
    : sessionStorage;
  const refreshToken = storage.getItem("refreshToken");
  if (!refreshToken) return null;

  const response = await fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (!response.ok) {
    clearSession();
    return null;
  }
  const result = (await response.json()) as { accessToken: string };
  storage.setItem("accessToken", result.accessToken);
  window.dispatchEvent(new Event(SESSION_CHANGE_EVENT));
  return result.accessToken;
}

export async function apiRequest<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const { accessToken, retryAuth = true, ...requestOptions } = options;
  const token =
    Object.prototype.hasOwnProperty.call(options, "accessToken")
      ? accessToken
      : getAccessToken();
  const headers = new Headers(requestOptions.headers);
  if (requestOptions.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...requestOptions,
      headers,
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof TypeError) {
      const metadata = getNetworkErrorMetadata();
      throw new ApiError(metadata.message, 0, metadata);
    }
    throw error;
  }

  if (response.status === 401 && retryAuth && path !== "/auth/refresh") {
    let refreshed: string | null;
    try {
      refreshed = await refreshAccessToken();
    } catch (error) {
      if (error instanceof TypeError) {
        const metadata = getNetworkErrorMetadata();
        throw new ApiError(metadata.message, 0, metadata);
      }
      throw error;
    }
    if (refreshed) {
      return apiRequest<T>(path, {
        ...options,
        accessToken: refreshed,
        retryAuth: false,
      });
    }
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const body =
      payload && typeof payload === "object" && "error" in payload
        ? payload.error
        : payload;
    const bodyRecord =
      body && typeof body === "object" ? body as Record<string, unknown> : null;
    const providedCode =
      typeof bodyRecord?.code === "string"
        ? bodyRecord.code
        : typeof bodyRecord?.errorCode === "string"
          ? bodyRecord.errorCode
          : undefined;
    const providedSupportCode =
      typeof bodyRecord?.supportCode === "string"
        ? bodyRecord.supportCode
        : undefined;
    const metadata =
      getErrorMetadata(providedCode) ??
      getHttpErrorMetadata(response.status, path);
    const userMessage =
      typeof bodyRecord?.userMessage === "string"
        ? bodyRecord.userMessage
        : typeof bodyRecord?.message === "string"
          ? bodyRecord.message
          : null;
    const detail = bodyRecord?.detail;
    const detailMessage =
      typeof detail === "string"
        ? detail
        : formatValidationErrors(detail);
    const isServerError = response.status >= 500;
    const message =
      userMessage ??
      (response.status === 401
        ? metadata.message
        : isServerError
          ? metadata.message
          : detailMessage ?? metadata.message);
    const retryAfter = response.headers.get("Retry-After");
    const retryDelay = retryAfter && /^\d+$/.test(retryAfter)
      ? Number(retryAfter)
      : null;
    const retryMessage =
      response.status === 429 && retryDelay
        ? `Wait ${retryDelay} seconds before trying again.`
        : metadata.recoveryAction;
    throw new ApiError(message, response.status, {
      ...metadata,
      code: providedCode ?? metadata.code,
      supportCode: providedSupportCode ?? metadata.supportCode ?? providedCode,
      title:
        typeof bodyRecord?.title === "string"
          ? bodyRecord.title
          : metadata.title,
      recoveryAction:
        typeof bodyRecord?.recoveryAction === "string"
          ? bodyRecord.recoveryAction
          : retryMessage,
      retryable:
        typeof bodyRecord?.retryable === "boolean"
          ? bodyRecord.retryable
          : metadata.retryable,
      severity:
        bodyRecord?.severity === "Warning" ||
        bodyRecord?.severity === "warning"
          ? "warning"
          : bodyRecord?.severity === "Info" ||
              bodyRecord?.severity === "info"
            ? "suggestion"
          : metadata.severity,
    });
  }
  return payload as T;
}

function formatValidationErrors(detail: unknown) {
  if (!Array.isArray(detail)) return null;
  const messages = detail
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const error = item as { loc?: unknown; msg?: unknown };
      if (typeof error.msg !== "string") return null;
      const location = Array.isArray(error.loc)
        ? error.loc.filter(
            (part): part is string | number =>
              (typeof part === "string" && !["body", "query", "path"].includes(part)) ||
              typeof part === "number",
          )
        : [];
      const field = location.at(-1);
      return field ? `${String(field)}: ${error.msg}` : error.msg;
    })
    .filter((message): message is string => message !== null)
    .slice(0, 3);
  return messages.length > 0 ? messages.join("; ") : null;
}

export function websocketUrl(email: string, token: string) {
  const url = new URL(API_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `/ws-notifications/${encodeURIComponent(email)}`;
  url.searchParams.set("token", token);
  return url.toString();
}
