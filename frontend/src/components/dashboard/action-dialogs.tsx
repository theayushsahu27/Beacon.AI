"use client";

import type { FormEvent } from "react";

import {
  Field,
  Modal,
  ModalActions,
} from "@/components/ui/dashboard-primitives";
import { severityOrder } from "@/lib/dashboard-utils";
import type { Team } from "@/lib/types";

export type DashboardDialog =
  | "incident"
  | "policy"
  | "team"
  | "profile"
  | "oncall"
  | null;

export function ActionDialogs({
  dialog,
  teams,
  incidentTeams,
  shiftDefaults,
  onClose,
  onSubmitIncident,
  onSubmitPolicy,
  onSubmitTeam,
  onSubmitProfile,
  onSubmitOnCall,
}: {
  dialog: DashboardDialog;
  teams: Team[];
  incidentTeams: Team[];
  shiftDefaults: { start: string; end: string } | null;
  onClose: () => void;
  onSubmitIncident: (event: FormEvent<HTMLFormElement>) => void;
  onSubmitPolicy: (event: FormEvent<HTMLFormElement>) => void;
  onSubmitTeam: (event: FormEvent<HTMLFormElement>) => void;
  onSubmitProfile: (event: FormEvent<HTMLFormElement>) => void;
  onSubmitOnCall: (event: FormEvent<HTMLFormElement>) => void;
}) {
  if (!dialog) return null;

  if (dialog === "incident") {
    return (
      <Modal title="Report an incident" onClose={onClose}>
        <form className="form-stack" onSubmit={onSubmitIncident}>
          <Field label="Incident title">
            <input
              name="title"
              placeholder="e.g. Checkout requests timing out"
              required
              maxLength={240}
            />
          </Field>
          <div className="form-row">
            <Field label="Severity">
              <select name="severity" defaultValue="HIGH">
                {severityOrder.map((severity) => (
                  <option key={severity} value={severity}>
                    {severity}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Affected service">
              <input
                name="serviceName"
                placeholder="payments-api"
                required
                maxLength={160}
              />
            </Field>
          </div>
          <Field label="Owning team">
            <select name="teamName" required defaultValue="">
              <option value="" disabled>
                Select a team
              </option>
              {incidentTeams.map((team) => (
                <option value={team.name} key={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="What’s happening?">
            <textarea
              name="description"
              rows={4}
              placeholder="Share symptoms, impact, and anything already tried."
            />
          </Field>
          <ModalActions onCancel={onClose} submitLabel="Create incident" />
        </form>
      </Modal>
    );
  }

  if (dialog === "policy") {
    return (
      <Modal title="Create escalation policy" onClose={onClose}>
        <form className="form-stack" onSubmit={onSubmitPolicy}>
          <div className="form-row">
            <Field label="Service name">
              <input
                name="serviceName"
                placeholder="payments-api"
                required
                maxLength={160}
              />
            </Field>
            <Field label="Owning team">
              <select name="teamName" required defaultValue="">
                <option value="" disabled>
                  Choose a team
                </option>
                {teams.map((team) => (
                  <option value={team.name} key={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="level-editor">
            <div className="level-editor-heading">
              <span className="level-number">01</span>
              <div>
                <strong>First responder</strong>
                <small>Notified as soon as an incident is reported</small>
              </div>
            </div>
            <Field label="Responder email">
              <input
                name="levelOneEmail"
                type="email"
                placeholder="engineer@company.com"
                required
              />
            </Field>
            <Field label="Wait before escalating (minutes)">
              <input
                name="levelOneTimeout"
                type="number"
                min={1}
                max={10080}
                defaultValue={10}
                required
              />
            </Field>
          </div>
          <div className="level-editor level-editor-optional">
            <div className="level-editor-heading">
              <span className="level-number">02</span>
              <div>
                <strong>Backup responder</strong>
                <small>
                  Optional next step if the incident is not acknowledged
                </small>
              </div>
            </div>
            <Field label="Responder email">
              <input
                name="levelTwoEmail"
                type="email"
                placeholder="team-lead@company.com"
              />
            </Field>
            <Field label="Wait before escalating (minutes)">
              <input
                name="levelTwoTimeout"
                type="number"
                min={1}
                max={10080}
                defaultValue={15}
              />
            </Field>
          </div>
          <ModalActions onCancel={onClose} submitLabel="Save policy" />
        </form>
      </Modal>
    );
  }

  if (dialog === "team") {
    return (
      <Modal title="Create a team" onClose={onClose}>
        <form className="form-stack" onSubmit={onSubmitTeam}>
          <Field label="Team name">
            <input
              name="name"
              placeholder="Platform engineering"
              required
              maxLength={120}
            />
          </Field>
          <Field label="Description">
            <textarea
              name="description"
              rows={3}
              placeholder="What does this team own?"
            />
          </Field>
          <ModalActions onCancel={onClose} submitLabel="Create team" />
        </form>
      </Modal>
    );
  }

  if (dialog === "profile") {
    return (
      <Modal title="Add an engineer" onClose={onClose}>
        <form className="form-stack" onSubmit={onSubmitProfile}>
          <Field label="Full name">
            <input
              name="fullName"
              placeholder="Alex Morgan"
              required
              maxLength={160}
            />
          </Field>
          <Field label="Work email">
            <input
              name="email"
              type="email"
              placeholder="alex@company.com"
              required
            />
          </Field>
          <div className="form-row">
            <Field label="Employee ID">
              <input name="employeeId" placeholder="ENG-1042" maxLength={80} />
            </Field>
            <Field label="Department">
              <input
                name="department"
                placeholder="Engineering"
                maxLength={120}
              />
            </Field>
          </div>
          <div className="form-row">
            <Field label="Role">
              <select name="role" defaultValue="ENGINEER">
                <option value="ENGINEER">Engineer</option>
                <option value="TEAM_LEAD">Team lead</option>
                <option value="AUDITOR">Read-only auditor</option>
              </select>
            </Field>
            <Field label="Team">
              <select name="teamId" defaultValue="">
                <option value="">No team</option>
                {teams.map((team) => (
                  <option value={team.id} key={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Phone number (optional)">
            <input name="phoneNumber" type="tel" placeholder="+1 555 0100" />
          </Field>
          <ModalActions onCancel={onClose} submitLabel="Add engineer" />
        </form>
      </Modal>
    );
  }

  return (
    <Modal title="Schedule on-call" onClose={onClose}>
      <form className="form-stack" onSubmit={onSubmitOnCall}>
        <Field label="Team">
          <select name="teamName" required defaultValue="">
            <option value="" disabled>
              Choose a team
            </option>
            {teams.map((team) => (
              <option value={team.name} key={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Engineer email">
          <input
            name="email"
            type="email"
            placeholder="on-call@company.com"
            required
          />
        </Field>
        <div className="form-row">
          <Field label="Shift starts">
            <input
              name="shiftStart"
              type="datetime-local"
              defaultValue={shiftDefaults?.start ?? ""}
              required
            />
          </Field>
          <Field label="Shift ends">
            <input
              name="shiftEnd"
              type="datetime-local"
              defaultValue={shiftDefaults?.end ?? ""}
              required
            />
          </Field>
        </div>
        <ModalActions onCancel={onClose} submitLabel="Schedule shift" />
      </form>
    </Modal>
  );
}
