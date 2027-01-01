export type ApiErrorSeverity = "error" | "warning" | "suggestion";

export type ApiErrorMetadata = {
  code: string;
  title: string;
  message: string;
  recoveryAction: string;
  retryable: boolean;
  severity: ApiErrorSeverity;
  supportCode?: string;
};

const catalog: Record<string, ApiErrorMetadata> = {
  "AUTH-001": {
    code: "AUTH-001",
    title: "Sign-in failed",
    message: "The email or password is incorrect. Check your details and try again.",
    recoveryAction: "Re-enter your email and password.",
    retryable: true,
    severity: "error",
  },
  "AUTH-002": {
    code: "AUTH-002",
    title: "Session expired",
    message: "Your session has expired. Please sign in again.",
    recoveryAction: "Sign in to continue.",
    retryable: true,
    severity: "error",
  },
  "AUTH-003": {
    code: "AUTH-003",
    title: "Access denied",
    message: "You don't have permission to perform this action.",
    recoveryAction: "Contact an administrator if you need access.",
    retryable: false,
    severity: "error",
  },
  "VAL-001": {
    code: "VAL-001",
    title: "Check your information",
    message: "Some information is missing or invalid.",
    recoveryAction: "Review the fields and try again.",
    retryable: true,
    severity: "error",
  },
  VALIDATION_ERROR: {
    code: "VALIDATION_ERROR",
    title: "Check your information",
    message: "Please check the fields and try again.",
    recoveryAction: "Correct the highlighted fields.",
    retryable: true,
    severity: "error",
  },
  "RES-001": {
    code: "RES-001",
    title: "Item not found",
    message: "The requested item could not be found.",
    recoveryAction: "Refresh the page or search again.",
    retryable: false,
    severity: "error",
  },
  "RES-002": {
    code: "RES-002",
    title: "Already exists",
    message: "This record already exists.",
    recoveryAction: "Review the existing record and try again.",
    retryable: false,
    severity: "error",
  },
  "HTTP-405": {
    code: "HTTP-405",
    title: "Action not supported",
    message: "This action is not available here.",
    recoveryAction: "Check that you're using the correct action for this page.",
    retryable: false,
    severity: "error",
  },
  PASSWORD_WEAK: {
    code: "PASSWORD_WEAK",
    title: "Choose a stronger password",
    message: "Please choose a stronger password.",
    recoveryAction: "Use a longer password that meets the password requirements.",
    retryable: true,
    severity: "error",
  },
  PASSWORD_MISMATCH: {
    code: "PASSWORD_MISMATCH",
    title: "Passwords don't match",
    message: "Passwords do not match. Please try again.",
    recoveryAction: "Enter the same password in both fields.",
    retryable: true,
    severity: "error",
  },
  "NET-001": {
    code: "NET-001",
    title: "Connection problem",
    message: "Unable to connect. Check your network connection and try again.",
    recoveryAction: "Check your connection, then retry.",
    retryable: true,
    severity: "error",
  },
  "NET-002": {
    code: "NET-002",
    title: "Request timed out",
    message: "The request took too long to complete.",
    recoveryAction: "Please try again.",
    retryable: true,
    severity: "error",
  },
  "NET-003": {
    code: "NET-003",
    title: "Too many requests",
    message: "You're making requests too quickly. Please wait a moment.",
    recoveryAction: "Wait briefly before trying again.",
    retryable: true,
    severity: "warning",
  },
  "FILE-001": {
    code: "FILE-001",
    title: "File is too large",
    message: "The selected file is too large.",
    recoveryAction: "Choose a smaller file and try again.",
    retryable: true,
    severity: "error",
  },
  "FILE-002": {
    code: "FILE-002",
    title: "File type not supported",
    message: "This file type is not supported.",
    recoveryAction: "Choose a supported file format.",
    retryable: true,
    severity: "error",
  },
  "SYS-001": {
    code: "SYS-001",
    title: "Something went wrong",
    message: "Something went wrong on our side. Please try again later.",
    recoveryAction: "Try again in a few minutes.",
    retryable: true,
    severity: "error",
  },
  "SYS-002": {
    code: "SYS-002",
    title: "Service unavailable",
    message: "This service is temporarily unavailable.",
    recoveryAction: "Please try again shortly.",
    retryable: true,
    severity: "error",
  },
  "API-409": {
    code: "API-409",
    title: "This action conflicts with current data",
    message: "The request conflicts with the current state.",
    recoveryAction: "Refresh the page and try again.",
    retryable: false,
    severity: "error",
  },
  "API-ERROR": {
    code: "API-ERROR",
    title: "Request failed",
    message: "The request could not be completed.",
    recoveryAction: "Please try again.",
    retryable: false,
    severity: "error",
  },
};

const aliases: Record<string, string> = {
  USER_NOT_FOUND: "RES-001",
  INVALID_CREDENTIALS: "AUTH-001",
  SESSION_EXPIRED: "AUTH-002",
  ACCESS_DENIED: "AUTH-003",
  RESOURCE_NOT_FOUND: "RES-001",
  DUPLICATE_RECORD: "RES-002",
  INVALID_FILE_TYPE: "FILE-002",
  NETWORK_ERROR: "NET-001",
  REQUEST_TIMEOUT: "NET-002",
  RATE_LIMIT_EXCEEDED: "NET-003",
  SERVER_ERROR: "SYS-001",
  SERVICE_UNAVAILABLE: "SYS-002",
  DATABASE_ERROR: "SYS-001",
  MAINTENANCE_MODE: "SYS-002",
};

const statusCodes: Record<number, string> = {
  400: "VAL-001",
  401: "AUTH-002",
  403: "AUTH-003",
  404: "RES-001",
  405: "HTTP-405",
  408: "NET-002",
  409: "API-409",
  413: "FILE-001",
  415: "FILE-002",
  422: "VALIDATION_ERROR",
  429: "NET-003",
  500: "SYS-001",
  502: "SYS-002",
  503: "SYS-002",
  504: "NET-002",
};

export function getErrorMetadata(code: string | undefined) {
  return code ? catalog[code] ?? catalog[aliases[code]] : undefined;
}

export function getHttpErrorMetadata(status: number, path: string) {
  const code =
    status === 401 && path.split("?")[0] === "/auth/login"
      ? "AUTH-001"
      : statusCodes[status] ?? "API-ERROR";
  return catalog[code];
}

export function getNetworkErrorMetadata() {
  return catalog["NET-001"];
}
