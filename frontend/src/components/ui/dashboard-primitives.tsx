"use client";

import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Lightbulb,
  LoaderCircle,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, type CSSProperties, type ReactNode } from "react";

import { readableStatus, type Notice } from "@/lib/dashboard-utils";
import type { IncidentStatus, Severity } from "@/lib/types";

export function StatusBadge({ status }: { status: IncidentStatus }) {
  return (
    <span className={`status-badge status-${status.toLowerCase()}`}>
      <span />
      {readableStatus(status)}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`severity-badge severity-badge-${severity.toLowerCase()}`}>
      <span />
      {severity.toLowerCase()}
    </span>
  );
}

export function LoadingRows() {
  return (
    <div className="loading-rows" role="status">
      <LoaderCircle className="spin" size={20} />
      <span>Loading incidents…</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`empty-state ${compact ? "empty-state-compact" : ""}`}>
      <span className="empty-icon">{icon}</span>
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && onClose()
      }
    >
      <section
        className={`modal-card ${wide ? "modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-heading">
          <div>
            <span className="section-kicker">BEACON WORKSPACE</span>
            <h2>{title}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function ModalActions({
  onCancel,
  submitLabel,
  submitDisabled = false,
}: {
  onCancel: () => void;
  submitLabel: string;
  submitDisabled?: boolean;
}) {
  return (
    <div className="modal-actions">
      <button type="button" className="button button-quiet" onClick={onCancel}>
        Cancel
      </button>
      <button
        type="submit"
        className="button button-primary"
        disabled={submitDisabled}
      >
        {submitLabel} <ArrowRight size={15} />
      </button>
    </div>
  );
}

export function InlineNotice({ notice }: { notice: Notice }) {
  if (!notice) return null;
  const Icon =
    notice.kind === "success"
      ? CheckCircle2
      : notice.kind === "warning"
        ? TriangleAlert
        : notice.kind === "suggestion"
          ? Lightbulb
          : CircleAlert;
  return (
    <div
      className={`inline-notice inline-notice-${notice.kind}`}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      <Icon size={15} aria-hidden="true" />
      <span>{notice.message}</span>
      {notice.recoveryAction && (
        <small className="inline-notice-recovery">{notice.recoveryAction}</small>
      )}
      {notice.code && (
        <small className="inline-notice-recovery">
          Support code: {notice.code}
        </small>
      )}
    </div>
  );
}

export function Toast({
  notice,
  onDismiss,
  durationMs,
}: {
  notice: NonNullable<Notice>;
  onDismiss: () => void;
  durationMs: number;
}) {
  const Icon =
    notice.kind === "success"
      ? CheckCircle2
      : notice.kind === "warning"
        ? TriangleAlert
        : notice.kind === "suggestion"
          ? Lightbulb
          : CircleAlert;
  const title =
    notice.title ??
    (notice.kind === "success"
      ? "Success"
      : notice.kind === "warning"
        ? "Warning"
        : notice.kind === "suggestion"
          ? "Suggestion"
          : "Something went wrong");

  return (
    <div
      className={`toast toast-${notice.kind}`}
      role={notice.kind === "error" ? "alert" : "status"}
      style={{ "--toast-duration": `${durationMs}ms` } as CSSProperties}
    >
      <span className="toast-icon" aria-hidden="true">
        <Icon size={19} />
      </span>
      <div className="toast-content">
        <strong className="toast-title">{title}</strong>
        <p className="toast-message">{notice.message}</p>
        {notice.recoveryAction && (
          <small className="toast-recovery">{notice.recoveryAction}</small>
        )}
        {notice.action && (
          <button
            type="button"
            className="toast-action"
            onClick={() => {
              notice.action?.onClick();
              onDismiss();
            }}
          >
            {notice.action.label}
            <ArrowRight size={14} />
          </button>
        )}
        {notice.code && <small className="toast-code">Support code: {notice.code}</small>}
      </div>
      <button
        type="button"
        className="toast-dismiss"
        onClick={onDismiss}
        aria-label="Dismiss notification"
      >
        <X size={16} />
      </button>
      <span className="toast-progress" aria-hidden="true" />
    </div>
  );
}
