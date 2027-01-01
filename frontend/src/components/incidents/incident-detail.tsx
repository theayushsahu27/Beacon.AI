"use client";

import { Check, CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";

import {
  Modal,
  SeverityBadge,
  StatusBadge,
} from "@/components/ui/dashboard-primitives";
import type { Incident } from "@/lib/types";

export function IncidentDetail({
  incident,
  canModify,
  canAcknowledge,
  onClose,
  onAcknowledge,
  onResolve,
}: {
  incident: Incident;
  canModify: boolean;
  canAcknowledge: boolean;
  onClose: () => void;
  onAcknowledge: () => void;
  onResolve: () => void;
}) {
  return (
    <Modal title={`Incident #${incident.id}`} onClose={onClose} wide>
      <div className="detail-header">
        <span
          className={`severity-marker severity-marker-${incident.severity.toLowerCase()}`}
        />
        <h2>{incident.title}</h2>
        <SeverityBadge severity={incident.severity} />
      </div>
      <p className="detail-description">
        {incident.description || "No description was provided."}
      </p>
      <div className="detail-meta-grid">
        <DetailItem label="Status">
          <StatusBadge status={incident.status} />
        </DetailItem>
        <DetailItem label="Affected service">
          <strong>{incident.serviceName}</strong>
        </DetailItem>
        <DetailItem label="Owning team">
          <strong>{incident.teamName ?? "Unassigned"}</strong>
        </DetailItem>
        <DetailItem label="Reported by">
          <strong>{incident.reportedByEmail}</strong>
        </DetailItem>
        <DetailItem label="Assigned to">
          <strong>{incident.assignedToEmail || "Awaiting responder"}</strong>
        </DetailItem>
        <DetailItem label="Created">
          <strong>{new Date(incident.createdAt).toLocaleString()}</strong>
        </DetailItem>
        {incident.acknowledgedAt && (
          <DetailItem label="Acknowledged">
            <strong>
              {new Date(incident.acknowledgedAt).toLocaleString()}
            </strong>
          </DetailItem>
        )}
        {incident.resolvedAt && (
          <DetailItem label="Resolved">
            <strong>{new Date(incident.resolvedAt).toLocaleString()}</strong>
          </DetailItem>
        )}
      </div>
      <div className="modal-actions">
        <button className="button button-quiet" onClick={onClose}>
          Close
        </button>
        {canAcknowledge && incident.status === "OPEN" && (
          <button className="button button-primary" onClick={onAcknowledge}>
            <Check size={16} />
            {incident.assignedToEmail ? "Acknowledge" : "Claim & acknowledge"}
          </button>
        )}
        {canModify && incident.status === "ACKNOWLEDGED" && (
          <button className="button button-primary" onClick={onResolve}>
            <CheckCircle2 size={16} /> Mark resolved
          </button>
        )}
      </div>
    </Modal>
  );
}

function DetailItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="detail-item">
      <span>{label}</span>
      {children}
    </div>
  );
}
