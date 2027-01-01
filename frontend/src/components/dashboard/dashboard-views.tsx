"use client";

import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  Eye,
  EyeOff,
  FileWarning,
  Filter,
  Headset,
  Pencil,
  Plus,
  Radio,
  Shield,
  Siren,
  Trash2,
  Users,
  UserRound,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import {
  EmptyState,
  LoadingRows,
  SeverityBadge,
  StatusBadge,
} from "@/components/ui/dashboard-primitives";
import { ProfileLanyard } from "@/components/dashboard/profile-lanyard";
import {
  initials,
  severityOrder,
  timeAgo,
} from "@/lib/dashboard-utils";
import {
  validatePasswordChange,
  type PasswordChangeFields,
} from "@/lib/password-validation";
import type {
  EscalationPolicy,
  Incident,
  IncidentStatus,
  OnCallSchedule,
  Profile,
  Role,
  Team,
} from "@/lib/types";

export function Overview({
  email,
  loading,
  incidents,
  teams,
  schedules,
  openCount,
  acknowledgedCount,
  criticalCount,
  unresolvedCount,
  canCreateIncident,
  onViewIncidents,
  onCreateIncident,
  onSelectIncident,
}: {
  email: string;
  loading: boolean;
  incidents: Incident[];
  teams: Team[];
  schedules: OnCallSchedule[];
  openCount: number;
  acknowledgedCount: number;
  criticalCount: number;
  unresolvedCount: number;
  canCreateIncident: boolean;
  onViewIncidents: () => void;
  onCreateIncident: () => void;
  onSelectIncident: (incident: Incident) => void;
}) {
  const recent = incidents.slice(0, 5);
  const firstName = email.split("@")[0].split(/[._-]/)[0];
  const today = new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  const severityCounts = severityOrder.map((severity) => ({
    severity,
    count: incidents.filter(
      (incident) =>
        incident.severity === severity && incident.status !== "RESOLVED",
    ).length,
  }));
  const severityTotal = severityCounts.reduce((sum, item) => sum + item.count, 0);

  return (
    <>
      <section className="welcome-row">
        <div>
          <div className="eyebrow eyebrow-light">
            <span className="eyebrow-dot" /> {today.toUpperCase()} · YOUR RESPONSE
            DESK
          </div>
          <h1>Good to have you, {firstName}.</h1>
          <p>Here’s the pulse of your operations right now.</p>
        </div>
        {canCreateIncident && (
          <button className="button button-primary" onClick={onCreateIncident}>
            <Plus size={17} /> Report incident
          </button>
        )}
      </section>

      <section className="metrics-grid" aria-label="Incident summary">
        <MetricCard
          label="Open incidents"
          value={openCount}
          detail="Awaiting acknowledgement"
          icon={<CircleAlert size={18} />}
          tone="amber"
          trend="Live"
        />
        <MetricCard
          label="Being worked"
          value={acknowledgedCount}
          detail="Acknowledged by responders"
          icon={<Activity size={18} />}
          tone="blue"
          trend="Live"
        />
        <MetricCard
          label="Critical right now"
          value={criticalCount}
          detail="Needs your attention"
          icon={<Siren size={18} />}
          tone="red"
          trend={criticalCount ? "Review" : "Clear"}
        />
        <MetricCard
          label="Response teams"
          value={teams.length}
          detail="Across your workspace"
          icon={<Users size={18} />}
          tone="green"
          trend={`${unresolvedCount} active`}
        />
      </section>

      <div className="overview-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">LIVE QUEUE</div>
              <h2>Recent incidents</h2>
            </div>
            <button className="text-button" onClick={onViewIncidents}>
              View all <ArrowRight size={14} />
            </button>
          </div>
          {loading && incidents.length === 0 ? (
            <LoadingRows />
          ) : recent.length ? (
            <div className="incident-preview-list">
              {recent.map((incident) => (
                <button
                  className="incident-preview"
                  key={incident.id}
                  onClick={() => onSelectIncident(incident)}
                >
                  <span
                    className={`severity-marker severity-marker-${incident.severity.toLowerCase()}`}
                  />
                  <span className="incident-preview-copy">
                    <strong>{incident.title}</strong>
                    <small>
                      <span>#{incident.id}</span>
                      <span className="dot-separator">·</span>
                      {incident.serviceName}
                    </small>
                  </span>
                  <StatusBadge status={incident.status} />
                  <span className="preview-time">
                    {timeAgo(incident.createdAt)}
                  </span>
                  <ArrowRight className="preview-arrow" size={15} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<CheckCircle2 size={22} />}
              title="Clear skies"
              description="No incidents have been reported yet."
              action={
                canCreateIncident ? (
                  <button className="text-button" onClick={onCreateIncident}>
                    Report the first incident <ArrowRight size={14} />
                  </button>
                ) : undefined
              }
            />
          )}
          <div className="queue-footer">
            <span>
              <span className="live-dot" /> Live updates enabled
            </span>
            <span>{incidents.length} total</span>
          </div>
        </section>

        <section className="panel pulse-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">AT A GLANCE</div>
              <h2>Active severity</h2>
            </div>
            <span className="panel-icon">
              <Activity size={17} />
            </span>
          </div>
          <div className="severity-total">
            <strong>{severityTotal}</strong>
            <span>unresolved</span>
          </div>
          <div className="severity-stack" aria-label="Severity breakdown">
            {severityCounts.map(({ severity, count }) => (
              <span
                key={severity}
                className={`stack-segment stack-${severity.toLowerCase()}`}
                style={{
                  width: `${severityTotal ? (count / severityTotal) * 100 : 0}%`,
                }}
              />
            ))}
          </div>
          <div className="severity-breakdown">
            {severityCounts.map(({ severity, count }) => (
              <div className="severity-line" key={severity}>
                <span
                  className={`severity-dot severity-dot-${severity.toLowerCase()}`}
                />
                <span>
                  {severity.charAt(0) + severity.slice(1).toLowerCase()}
                </span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
          <div className="response-note">
            <Clock3 size={15} />
            <span>Escalation timers are managed automatically</span>
          </div>
        </section>
      </div>

      <div className="lower-grid">
        <section className="panel oncall-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">COVERAGE</div>
              <h2>On-call now</h2>
            </div>
            <span className="online-label">
              <span className="live-dot" /> LIVE
            </span>
          </div>
          {schedules.length ? (
            <div className="oncall-list">
              {schedules.slice(0, 4).map((schedule) => (
                <div className="oncall-item" key={schedule.id}>
                  <span className="avatar avatar-person">
                    {initials(schedule.onCallEngineerEmail)}
                  </span>
                  <span className="oncall-copy">
                    <strong>{schedule.onCallEngineerEmail.split("@")[0]}</strong>
                    <small>{schedule.teamName}</small>
                  </span>
                  <span className="oncall-shift">
                    Ends{" "}
                    {new Date(schedule.shiftEnd).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon={<Headset size={20} />}
              title="No active shifts"
              description="Schedule a team member to provide coverage."
            />
          )}
        </section>
        <section className="response-banner">
          <div className="response-banner-orb">
            <Shield size={22} />
          </div>
          <div className="response-banner-copy">
            <span>RESPONSE READINESS</span>
            <strong>
              {unresolvedCount ? "Your team is on it." : "Ready when you are."}
            </strong>
            <small>
              {unresolvedCount
                ? `${acknowledgedCount} incident${acknowledgedCount === 1 ? "" : "s"} actively being worked`
                : "Your response workflow is standing by."}
            </small>
          </div>
          {criticalCount ? (
            <span className="readiness-alert">
              <Siren size={15} /> {criticalCount} critical
            </span>
          ) : (
            <span className="readiness-good">
              <Check size={15} /> All clear
            </span>
          )}
        </section>
      </div>
      <ResolutionCalendar incidents={incidents} />
    </>
  );
}

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function ResolutionCalendar({ incidents }: { incidents: Incident[] }) {
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const daysInMonth = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();
  const counts = new Map<string, number>();
  for (const incident of incidents) {
    if (!incident.resolvedAt) continue;
    const key = localDateKey(new Date(incident.resolvedAt));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const monthlyTotal = Array.from(counts.entries()).reduce(
    (total, [key, count]) =>
      key.startsWith(
        `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`,
      )
        ? total + count
        : total,
    0,
  );
  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
    return { date, count: counts.get(localDateKey(date)) ?? 0 };
  });

  return (
    <section className="panel resolution-calendar">
      <div className="panel-heading">
        <div>
          <div className="section-kicker">RESOLUTION ACTIVITY</div>
          <h2>Incident calendar</h2>
        </div>
        <div className="calendar-month-controls">
          <strong>
            {monthStart.toLocaleDateString(undefined, {
              month: "long",
              year: "numeric",
            })}
          </strong>
          <button
            type="button"
            className="icon-button"
            aria-label="Previous month"
            onClick={() =>
              setMonth(
                new Date(month.getFullYear(), month.getMonth() - 1, 1),
              )
            }
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Next month"
            onClick={() =>
              setMonth(
                new Date(month.getFullYear(), month.getMonth() + 1, 1),
              )
            }
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <p className="calendar-summary">
        <CalendarDays size={15} /> {monthlyTotal} incident
        {monthlyTotal === 1 ? "" : "s"} resolved this month
      </p>
      <div className="calendar-grid" role="grid" aria-label="Resolved incidents by day">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
          <span className="calendar-weekday" role="columnheader" key={weekday}>
            {weekday}
          </span>
        ))}
        {Array.from({ length: monthStart.getDay() }, (_, index) => (
          <span
            className="calendar-day calendar-day-empty"
            role="gridcell"
            aria-hidden="true"
            key={`empty-${index}`}
          />
        ))}
        {days.map(({ date, count }) => {
          const label = date.toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          });
          return (
            <button
              type="button"
              className={`calendar-day${count ? " calendar-day-active" : ""}`}
              role="gridcell"
              key={localDateKey(date)}
              title={`${count} incident${count === 1 ? "" : "s"} resolved on ${label}`}
              aria-label={`${label}: ${count} incident${count === 1 ? "" : "s"} resolved`}
            >
              <span>{date.getDate()}</span>
              {count > 0 && <small>{count}</small>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function formatAverageMinutes(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = Math.round(minutes % 60);
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function PasswordChangeField({
  id,
  name,
  label,
  placeholder,
  autoComplete,
  visible,
  onToggleVisibility,
}: {
  id: string;
  name: keyof PasswordChangeFields;
  label: string;
  placeholder: string;
  autoComplete: string;
  visible: boolean;
  onToggleVisibility: () => void;
}) {
  const VisibilityIcon = visible ? EyeOff : Eye;

  return (
    <div className="form-field password-change-field">
      <label htmlFor={id}>{label}</label>
      <span className="password-input-shell">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required
          maxLength={128}
        />
        <button
          type="button"
          className="password-visibility-toggle"
          aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          aria-pressed={visible}
          onClick={onToggleVisibility}
        >
          <VisibilityIcon size={16} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

export function ProfileView({
  email,
  role,
  teamName,
  incidents,
  profilePhoto,
  uploadingProfilePhoto,
  onProfilePhotoChange,
  onChangePassword,
}: {
  email: string;
  role: Role;
  teamName: string | null;
  incidents: Incident[];
  profilePhoto: string | null;
  uploadingProfilePhoto: boolean;
  onProfilePhotoChange: (photo: string | null) => Promise<boolean>;
  onChangePassword: (fields: PasswordChangeFields) => Promise<boolean>;
}) {
  const [visiblePasswords, setVisiblePasswords] = useState({
    current: false,
    new: false,
    confirm: false,
  });
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [passwordValidationError, setPasswordValidationError] = useState<
    string | null
  >(null);
  const assigned = incidents.filter(
    (incident) => incident.assignedToEmail?.toLowerCase() === email.toLowerCase(),
  );
  const resolved = assigned.filter(
    (incident) => incident.status === "RESOLVED" && incident.resolvedAt,
  );
  const acknowledged = assigned.filter(
    (incident) => incident.acknowledgedAt,
  );
  const averageMinutes = (values: number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const averageAcknowledgeMinutes = averageMinutes(
    acknowledged.map(
      (incident) =>
        (new Date(incident.acknowledgedAt!).getTime() -
          new Date(incident.createdAt).getTime()) /
        60_000,
    ).filter((minutes) => minutes >= 0),
  );
  const averageResolveMinutes = averageMinutes(
    resolved.map(
      (incident) =>
        (new Date(incident.resolvedAt!).getTime() -
          new Date(incident.createdAt).getTime()) /
        60_000,
    ).filter((minutes) => minutes >= 0),
  );
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const chartDays = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(todayStart);
    date.setDate(todayStart.getDate() - (13 - index));
    const key = localDateKey(date);
    return {
      date,
      count: resolved.filter(
        (incident) =>
          incident.resolvedAt &&
          localDateKey(new Date(incident.resolvedAt)) === key,
      ).length,
    };
  });
  const last30DaysCount = resolved.filter(
    (incident) =>
      now.getTime() - new Date(incident.resolvedAt!).getTime() <=
      30 * 24 * 60 * 60 * 1000,
  ).length;
  const resolutionRate = assigned.length
    ? Math.round((resolved.length / assigned.length) * 100)
    : 0;
  const maxDaily = Math.max(1, ...chartDays.map((day) => day.count));
  const firstName = email.split("@")[0].replace(/[._-]/g, " ");

  async function submitPasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const readPassword = (name: keyof PasswordChangeFields) => {
      const value = formData.get(name);
      return typeof value === "string" ? value : "";
    };
    const fields: PasswordChangeFields = {
      currentPassword: readPassword("currentPassword"),
      newPassword: readPassword("newPassword"),
      confirmPassword: readPassword("confirmPassword"),
    };
    const validationError = validatePasswordChange(fields);
    setPasswordValidationError(validationError);
    if (validationError) return;

    setPasswordSubmitting(true);
    try {
      if (await onChangePassword(fields)) {
        form.reset();
        setVisiblePasswords({ current: false, new: false, confirm: false });
      }
    } finally {
      setPasswordSubmitting(false);
    }
  }

  return (
    <>
      <section className="page-heading-row">
        <div>
          <div className="eyebrow eyebrow-light">
            <span className="eyebrow-dot" /> PERSONAL ACTIVITY
          </div>
          <h1>My profile</h1>
          <p>Incident performance based on your assigned response history.</p>
        </div>
      </section>
      <section className="panel profile-identity profile-lanyard-panel">
        <ProfileLanyard
          email={email}
          name={firstName}
          role={role}
          teamName={teamName}
          photo={profilePhoto}
          uploading={uploadingProfilePhoto}
          onPhotoChange={onProfilePhotoChange}
        />
      </section>
      <section className="panel change-password-panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">ACCOUNT SECURITY</div>
            <h2>Change password</h2>
          </div>
        </div>
        <p className="change-password-description">
          Choose a strong password that you do not use elsewhere.
        </p>
        <form
          className="change-password-form"
          noValidate
          onChange={() => setPasswordValidationError(null)}
          onSubmit={(event) => void submitPasswordChange(event)}
        >
          <div className="password-fields-grid">
            <PasswordChangeField
              id="current-password"
              name="currentPassword"
              label="Current password"
              placeholder="Enter current password"
              autoComplete="current-password"
              visible={visiblePasswords.current}
              onToggleVisibility={() =>
                setVisiblePasswords((current) => ({
                  ...current,
                  current: !current.current,
                }))
              }
            />
            <PasswordChangeField
              id="new-password"
              name="newPassword"
              label="New password"
              placeholder="Create a new password"
              autoComplete="new-password"
              visible={visiblePasswords.new}
              onToggleVisibility={() =>
                setVisiblePasswords((current) => ({
                  ...current,
                  new: !current.new,
                }))
              }
            />
            <PasswordChangeField
              id="confirm-new-password"
              name="confirmPassword"
              label="Confirm new password"
              placeholder="Re-enter new password"
              autoComplete="new-password"
              visible={visiblePasswords.confirm}
              onToggleVisibility={() =>
                setVisiblePasswords((current) => ({
                  ...current,
                  confirm: !current.confirm,
                }))
              }
            />
          </div>
          <p className="password-policy-hint">
            Use at least 8 characters, including an uppercase letter, a
            lowercase letter, a number, and a special character.
          </p>
          {passwordValidationError && (
            <p className="password-validation-error" role="alert">
              {passwordValidationError}
            </p>
          )}
          <button
            type="submit"
            className="button button-primary change-password-submit"
            disabled={passwordSubmitting}
            aria-busy={passwordSubmitting}
          >
            {passwordSubmitting ? "Changing password…" : "Change Password"}
          </button>
        </form>
      </section>
      <section className="metrics-grid profile-metrics" aria-label="Personal incident metrics">
        <MetricCard
          label="Performance"
          value={resolved.length}
          detail="Incidents resolved"
          icon={<CheckCircle2 size={18} />}
          tone="green"
          trend="All time"
        />
        <MetricCard
          label="Efficiency"
          value={resolutionRate}
          detail="Assigned incidents resolved"
          icon={<Activity size={18} />}
          tone="blue"
          trend="%"
        />
        <MetricCard
          label="Productivity"
          value={last30DaysCount}
          detail="Resolved in the last 30 days"
          icon={<ArrowUpRight size={18} />}
          tone="amber"
          trend="30 days"
        />
        <article className="metric-card profile-time-card">
          <div className="metric-topline">
            <span>Time</span>
            <span className="metric-icon metric-icon-blue"><Clock3 size={18} /></span>
          </div>
          <div className="profile-time-values">
            <span><strong>{formatAverageMinutes(averageAcknowledgeMinutes)}</strong><small>Avg. acknowledge</small></span>
            <span><strong>{formatAverageMinutes(averageResolveMinutes)}</strong><small>Avg. resolution</small></span>
          </div>
          <div className="metric-foot"><span>Based on recorded timestamps</span></div>
        </article>
      </section>
      <section className="panel profile-chart-panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">PERSONAL PRODUCTIVITY</div>
            <h2>Resolved incidents · last 14 days</h2>
          </div>
          <span className="panel-icon"><UserRound size={17} /></span>
        </div>
        <div
          className="profile-chart"
          role="img"
          aria-label={`Daily incidents resolved over the last 14 days. Total: ${chartDays.reduce((sum, day) => sum + day.count, 0)}.`}
        >
          {chartDays.map(({ date, count }) => (
            <div className="profile-chart-column" key={localDateKey(date)}>
              <strong>{count || ""}</strong>
              <span className="profile-chart-track">
                <span
                  className="profile-chart-bar"
                  style={{ height: `${count ? Math.max(8, (count / maxDaily) * 100) : 0}%` }}
                  title={`${count} resolved on ${date.toLocaleDateString()}`}
                />
              </span>
              <small>{date.toLocaleDateString(undefined, { day: "numeric" })}</small>
            </div>
          ))}
        </div>
        <p className="profile-chart-note">
          Metrics reflect incidents visible to your account. Time values are elapsed
          time from incident creation, not tracked work hours.
        </p>
      </section>
    </>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon,
  tone,
  trend,
}: {
  label: string;
  value: number;
  detail: string;
  icon: ReactNode;
  tone: string;
  trend: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-topline">
        <span>{label}</span>
        <span className={`metric-icon metric-icon-${tone}`}>{icon}</span>
      </div>
      <div className="metric-value">{value.toString().padStart(2, "0")}</div>
      <div className="metric-foot">
        <span>{detail}</span>
        <span className={`metric-trend metric-trend-${tone}`}>
          {tone === "red" && value > 0 ? (
            <ArrowUpRight size={12} />
          ) : (
            <ArrowDownRight size={12} />
          )}
          {trend}
        </span>
      </div>
    </article>
  );
}

export function IncidentList({
  incidents,
  search,
  statusFilter,
  onStatusFilter,
  onClearFilters,
  onCreate,
  canCreate,
  onSelect,
}: {
  incidents: Incident[];
  search: string;
  statusFilter: IncidentStatus | "ALL";
  onStatusFilter: (status: IncidentStatus | "ALL") => void;
  onClearFilters: () => void;
  onCreate: () => void;
  canCreate: boolean;
  onSelect: (incident: Incident) => void;
}) {
  const filtered = Boolean(search.trim()) || statusFilter !== "ALL";

  return (
    <>
      <section className="page-heading-row">
        <div>
          <div className="eyebrow eyebrow-light">
            <span className="eyebrow-dot" /> OPERATIONS
          </div>
          <h1>Incidents</h1>
          <p>Track, triage, and resolve issues across your services.</p>
        </div>
        {canCreate && (
          <button className="button button-primary" onClick={onCreate}>
            <Plus size={17} /> Report incident
          </button>
        )}
      </section>
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div className="table-count">
            <strong>{filtered ? "Matching incidents" : "All incidents"}</strong>
            <span>{incidents.length}</span>
          </div>
          <div className="table-filters">
            <label className="filter-select">
              <Filter size={15} />
              <select
                value={statusFilter}
                onChange={(event) =>
                  onStatusFilter(
                    event.target.value as IncidentStatus | "ALL",
                  )
                }
              >
                <option value="ALL">All statuses</option>
                <option value="OPEN">Open</option>
                <option value="ACKNOWLEDGED">Acknowledged</option>
                <option value="RESOLVED">Resolved</option>
              </select>
              <ChevronDown size={14} />
            </label>
            {filtered && (
              <button
                className="text-button"
                onClick={onClearFilters}
                type="button"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
        {incidents.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Incident</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Assignee</th>
                  <th>Reported</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {incidents.map((incident) => (
                  <tr
                    key={incident.id}
                    onClick={() => onSelect(incident)}
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelect(incident);
                      }
                    }}
                  >
                    <td>
                      <span className="table-title">{incident.title}</span>
                      <span className="table-subtitle">
                        #{incident.id} · {incident.serviceName}
                      </span>
                    </td>
                    <td>
                      <SeverityBadge severity={incident.severity} />
                    </td>
                    <td>
                      <StatusBadge status={incident.status} />
                    </td>
                    <td>
                      {incident.assignedToEmail ? (
                        <span className="assignee-cell">
                          <span className="avatar avatar-mini">
                            {initials(incident.assignedToEmail)}
                          </span>
                          {incident.assignedToEmail.split("@")[0]}
                        </span>
                      ) : (
                        <span className="muted-cell">Unassigned</span>
                      )}
                    </td>
                    <td className="table-time">{timeAgo(incident.createdAt)}</td>
                    <td>
                      <ArrowRight className="table-arrow" size={15} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<FileWarning size={22} />}
            title={search ? "No matching incidents" : "No incidents to show"}
            description={
              search
                ? `No incidents match “${search}”. Try a different query or clear your filters.`
                : "Try another status filter, or report a new incident."
            }
            action={
              !filtered && (
                canCreate ? (
                  <button className="text-button" onClick={onCreate}>
                    Report incident <ArrowRight size={14} />
                  </button>
                ) : undefined
              )
            }
          />
        )}
      </section>
    </>
  );
}

export function EscalationView({
  policies,
  teams,
  onCreate,
  canManage,
}: {
  policies: EscalationPolicy[];
  teams: Team[];
  onCreate: () => void;
  canManage: boolean;
}) {
  return (
    <>
      <section className="page-heading-row">
        <div>
          <div className="eyebrow eyebrow-light">
            <span className="eyebrow-dot" /> RESPONSE AUTOMATION
          </div>
          <h1>Escalation policies</h1>
          <p>
            Make sure every incident reaches the right person, at the right
            time.
          </p>
        </div>
        {canManage && (
          <button className="button button-primary" onClick={onCreate}>
            <Plus size={17} /> New policy
          </button>
        )}
      </section>
      {policies.length ? (
        <section className="policy-grid">
          {policies.map((policy) => (
            <article className="panel policy-card" key={policy.id}>
              <div className="policy-card-top">
                <span className="policy-symbol">
                  <Radio size={18} />
                </span>
                <span className="policy-active">
                  <span className="live-dot" /> ACTIVE
                </span>
                <span className="policy-level-count">
                  {policy.levels.length} level
                  {policy.levels.length === 1 ? "" : "s"}
                </span>
              </div>
              <h2>{policy.serviceName}</h2>
              <p className="policy-team">
                <Users size={14} /> {policy.teamName}
              </p>
              <div className="policy-levels">
                {policy.levels.map((level, index) => (
                  <div
                    className="policy-level"
                    key={`${policy.id}-${level.levelNumber}`}
                  >
                    <span className="policy-level-dot">
                      {String(level.levelNumber).padStart(2, "0")}
                    </span>
                    <span className="policy-level-copy">
                      <strong>
                        {index === 0
                          ? "First responder"
                          : `Escalation ${level.levelNumber}`}
                      </strong>
                      <small>{level.assigneeEmail}</small>
                    </span>
                    {index < policy.levels.length - 1 && (
                      <span className="policy-timeout">
                        <Clock3 size={12} /> {level.timeoutMinutes}m
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="policy-card-footer">
                <span>Created {new Date(policy.createdAt).toLocaleDateString()}</span>
              </div>
            </article>
          ))}
        </section>
      ) : (
        <section className="panel empty-panel">
          <EmptyState
            icon={<Radio size={22} />}
            title="No escalation policies yet"
            description={
              teams.length
                ? "Create a policy to route incidents for a service to your responders."
                : "Create a team first, then set up its escalation policy."
            }
            action={canManage ? (
              <button className="button button-primary" onClick={onCreate}>
                <Plus size={16} /> Create policy
              </button>
            ) : undefined}
          />
        </section>
      )}
    </>
  );
}

export function PeopleView({
  teams,
  profiles,
  schedules,
  onCreateTeam,
  onUpdateTeam,
  onDeleteTeam,
  onCreateProfile,
  onCreateSchedule,
  canCreateTeam,
  canEditTeams,
  canDeleteTeams,
  canManagePeople,
  canManageOnCall,
}: {
  teams: Team[];
  profiles: Profile[];
  schedules: OnCallSchedule[];
  onCreateTeam: () => void;
  onUpdateTeam: (
    teamId: number,
    name: string,
    description: string,
  ) => Promise<boolean>;
  onDeleteTeam: (team: Team) => void;
  onCreateProfile: () => void;
  onCreateSchedule: () => void;
  canCreateTeam: boolean;
  canEditTeams: boolean;
  canDeleteTeams: boolean;
  canManagePeople: boolean;
  canManageOnCall: boolean;
}) {
  const [tab, setTab] = useState<"teams" | "directory" | "oncall">("teams");
  const [editingTeamId, setEditingTeamId] = useState<number | null>(null);
  const [teamName, setTeamName] = useState("");
  const [teamDescription, setTeamDescription] = useState("");
  const [savingTeam, setSavingTeam] = useState(false);

  return (
    <>
      <section className="page-heading-row">
        <div>
          <div className="eyebrow eyebrow-light">
            <span className="eyebrow-dot" /> YOUR RESPONDERS
          </div>
          <h1>People & teams</h1>
          <p>Know who owns each service and who’s on call.</p>
        </div>
        <div className="button-group">
          {tab === "teams" && canCreateTeam && (
            <button className="button button-secondary" onClick={onCreateTeam}>
              <Plus size={16} /> New team
            </button>
          )}
          {tab === "directory" && canManagePeople && (
            <button
              className="button button-secondary"
              onClick={onCreateProfile}
            >
              <Plus size={16} /> Add engineer
            </button>
          )}
          {tab === "oncall" && canManageOnCall && (
            <button
              className="button button-primary"
              onClick={onCreateSchedule}
            >
              <Plus size={16} /> Schedule shift
            </button>
          )}
        </div>
      </section>
      <div className="segmented-tabs" role="tablist" aria-label="People views">
        <button
          className={tab === "teams" ? "tab-active" : ""}
          role="tab"
          aria-selected={tab === "teams"}
          onClick={() => setTab("teams")}
        >
          Teams <span>{teams.length}</span>
        </button>
        <button
          className={tab === "directory" ? "tab-active" : ""}
          role="tab"
          aria-selected={tab === "directory"}
          onClick={() => setTab("directory")}
        >
          Directory <span>{profiles.length}</span>
        </button>
        <button
          className={tab === "oncall" ? "tab-active" : ""}
          role="tab"
          aria-selected={tab === "oncall"}
          onClick={() => setTab("oncall")}
        >
          On-call <span>{schedules.length}</span>
        </button>
      </div>
      {tab === "teams" &&
        (teams.length ? (
          <section className="team-grid">
            {teams.map((team) => {
              const members = profiles.filter(
                (profile) => profile.teamId === team.id,
              );
              const onCall = schedules.find(
                (schedule) => schedule.teamName === team.name,
              );
              return (
                <article className="panel team-card" key={team.id}>
                  <div className="team-card-heading">
                    <span className="team-mark">{initials(team.name)}</span>
                    <div className="team-card-actions">
                      {canEditTeams && (
                        <button
                          className="icon-button"
                          aria-label={`Edit ${team.name}`}
                          title="Edit team"
                          onClick={() => {
                            setEditingTeamId(team.id);
                            setTeamName(team.name);
                            setTeamDescription(team.description ?? "");
                          }}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                      {canDeleteTeams && (
                        <button
                          className="icon-button team-delete-button"
                          aria-label={`Delete ${team.name}`}
                          title="Delete team"
                          onClick={() => onDeleteTeam(team)}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  {editingTeamId === team.id ? (
                    <form
                      className="team-edit-form"
                      onSubmit={async (event) => {
                        event.preventDefault();
                        setSavingTeam(true);
                        try {
                          const saved = await onUpdateTeam(
                            team.id,
                            teamName,
                            teamDescription,
                          );
                          if (saved) setEditingTeamId(null);
                        } finally {
                          setSavingTeam(false);
                        }
                      }}
                    >
                      <label>
                        Team name
                        <input
                          value={teamName}
                          onChange={(event) => setTeamName(event.target.value)}
                          maxLength={120}
                          required
                        />
                      </label>
                      <label>
                        Description
                        <textarea
                          value={teamDescription}
                          onChange={(event) =>
                            setTeamDescription(event.target.value)
                          }
                          rows={2}
                        />
                      </label>
                      <div className="team-edit-actions">
                        <button
                          className="button button-secondary"
                          type="button"
                          onClick={() => setEditingTeamId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          className="button button-primary"
                          type="submit"
                          disabled={savingTeam}
                        >
                          {savingTeam ? "Saving…" : "Save changes"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <h2>{team.name}</h2>
                      <p>{team.description || "No team description yet."}</p>
                    </>
                  )}
                  <div className="team-card-meta">
                    <span>
                      <Users size={14} /> {members.length} member
                      {members.length === 1 ? "" : "s"}
                    </span>
                    {onCall ? (
                      <span className="team-oncall">
                        <span className="live-dot" />{" "}
                        {onCall.onCallEngineerEmail.split("@")[0]}
                      </span>
                    ) : (
                      <span className="muted-cell">No on-call</span>
                    )}
                  </div>
                  <div className="team-member-stack">
                    {members.slice(0, 4).map((member, index) => (
                      <span
                        className={`avatar avatar-stack avatar-color-${index % 4}`}
                        key={member.id}
                        title={member.fullName}
                      >
                        {initials(member.fullName)}
                      </span>
                    ))}
                    {!members.length && (
                      <span className="empty-member">
                        Add responders from the directory
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        ) : (
          <section className="panel empty-panel">
            <EmptyState
              icon={<Users size={22} />}
              title="No teams created"
              description={
                canCreateTeam
                  ? "Create your first team to organize responders and service ownership."
                  : "No teams are available yet. Contact an administrator to set one up."
              }
              action={
                canCreateTeam ? (
                  <button
                    className="button button-primary"
                    onClick={onCreateTeam}
                  >
                    <Plus size={16} /> Create team
                  </button>
                ) : undefined
              }
            />
          </section>
        ))}
      {tab === "directory" && (
        <section className="panel table-panel">
          {profiles.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Engineer</th>
                    <th>Role</th>
                    <th>Team</th>
                    <th>Contact</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {profiles.map((profile) => (
                    <tr key={profile.id}>
                      <td>
                        <span className="person-cell">
                          <span className="avatar avatar-person">
                            {initials(profile.fullName)}
                          </span>
                          <span>
                            <strong>{profile.fullName}</strong>
                            <small>{profile.email}</small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="role-chip">
                          {profile.role.replace("_", " ").toLowerCase()}
                        </span>
                      </td>
                      <td>
                        {teams.find((team) => team.id === profile.teamId)?.name ??
                          <span className="muted-cell">Unassigned</span>}
                      </td>
                      <td>
                        {profile.phoneNumber ?? (
                          <span className="muted-cell">—</span>
                        )}
                      </td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Users size={22} />}
              title="Your directory is empty"
              description="Add engineers to keep contact and team details in one place."
              action={canManagePeople ? (
                <button
                  className="button button-primary"
                  onClick={onCreateProfile}
                >
                  <Plus size={16} /> Add engineer
                </button>
              ) : undefined}
            />
          )}
        </section>
      )}
      {tab === "oncall" && (
        <section className="panel table-panel">
          {schedules.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Responder</th>
                    <th>Team</th>
                    <th>Shift starts</th>
                    <th>Shift ends</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {schedules.map((schedule) => (
                    <tr key={schedule.id}>
                      <td>
                        <span className="assignee-cell">
                          <span className="avatar avatar-mini">
                            {initials(schedule.onCallEngineerEmail)}
                          </span>
                          {schedule.onCallEngineerEmail}
                        </span>
                      </td>
                      <td>{schedule.teamName}</td>
                      <td>{new Date(schedule.shiftStart).toLocaleString()}</td>
                      <td>{new Date(schedule.shiftEnd).toLocaleString()}</td>
                      <td>
                        <span className="status-badge status-acknowledged">
                          <span /> On call
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Headset size={22} />}
              title="No active on-call shifts"
              description="Schedule an engineer to ensure incidents always have a responder."
              action={canManageOnCall ? (
                <button
                  className="button button-primary"
                  onClick={onCreateSchedule}
                >
                  <Plus size={16} /> Schedule shift
                </button>
              ) : undefined}
            />
          )}
        </section>
      )}
    </>
  );
}
