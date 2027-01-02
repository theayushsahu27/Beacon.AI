"use client";

import { Check, Trash2, X } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/ui/dashboard-primitives";
import type { AccessRequest, ManagedUser, Role, Team } from "@/lib/types";

const elevatedRoles: Role[] = [
  "SUPER_ADMIN",
  "DEPARTMENT_HEAD",
  "TEAM_MANAGER",
  "TEAM_LEAD",
  "ENGINEER",
  "AUDITOR",
  "ADMIN",
];

export function AccessRequestsView({
  requests,
  users,
  teams,
  role,
  currentUserEmail,
  onApprove,
  onReject,
  onRoleChange,
  onScopeChange,
  onDeleteUsers,
}: {
  requests: AccessRequest[];
  users: ManagedUser[];
  teams: Team[];
  role: Role;
  currentUserEmail: string;
  onApprove: (requestId: number, assignedRole: Role) => Promise<void>;
  onReject: (requestId: number) => void;
  onRoleChange: (email: string, assignedRole: Role) => void;
  onScopeChange: (
    email: string,
    teamName: string | null,
    department: string | null,
  ) => void;
  onDeleteUsers: (userIds: number[]) => Promise<boolean>;
}) {
  const [selectedRoles, setSelectedRoles] = useState<Record<number, Role>>({});
  const [userRoles, setUserRoles] = useState<Record<number, Role>>({});
  const [selectedUserIds, setSelectedUserIds] = useState<Set<number>>(
    () => new Set(),
  );
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
  const [deletingUsers, setDeletingUsers] = useState(false);
  const [userScopes, setUserScopes] = useState<
    Record<number, { teamName: string; department: string }>
  >({});
  const [approvingRequestId, setApprovingRequestId] = useState<number | null>(
    null,
  );
  const roles =
    role === "SUPER_ADMIN" || role === "ADMIN"
      ? elevatedRoles
      : role === "DEPARTMENT_HEAD"
        ? elevatedRoles.filter(
            (item) =>
              !["SUPER_ADMIN", "ADMIN", "DEPARTMENT_HEAD"].includes(item),
          )
        : (["TEAM_LEAD", "ENGINEER", "AUDITOR"] satisfies Role[]);
  const canDeleteUsers = role === "SUPER_ADMIN" || role === "ADMIN";
  const selectableUsers = users.filter(
    (user) => user.email.toLowerCase() !== currentUserEmail.toLowerCase(),
  );
  const selectedUsers = users.filter((user) =>
    selectedUserIds.has(user.userId),
  );
  const allSelectableUsersSelected =
    selectableUsers.length > 0 &&
    selectableUsers.every((user) => selectedUserIds.has(user.userId));

  function toggleUserSelection(userId: number, selected: boolean) {
    setSelectedUserIds((current) => {
      const next = new Set(current);
      if (selected) next.add(userId);
      else next.delete(userId);
      return next;
    });
  }

  function toggleAllSelectableUsers(selected: boolean) {
    setSelectedUserIds((current) => {
      const next = new Set(current);
      for (const user of selectableUsers) {
        if (selected) next.add(user.userId);
        else next.delete(user.userId);
      }
      return next;
    });
  }

  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">IDENTITY & ACCESS</div>
            <h2>Access requests</h2>
          </div>
          <span className="notification-count-label">
            {requests.length} pending
          </span>
        </div>
        {requests.length ? (
          <div className="incident-preview-list">
            {requests.map((request) => (
              <article
                className="incident-preview access-request-row"
                key={request.requestId}
              >
                <span className="incident-preview-copy">
                  <strong>{request.message}</strong>
                  <small>Submitted access request · #{request.requestId}</small>
                </span>
                <label
                  className="sr-only"
                  htmlFor={`request-role-${request.requestId}`}
                >
                  Role to assign
                </label>
                <div className="access-request-controls">
                  <select
                    id={`request-role-${request.requestId}`}
                    value={selectedRoles[request.requestId] ?? "ENGINEER"}
                    onChange={(event) =>
                      setSelectedRoles((current) => ({
                        ...current,
                        [request.requestId]: event.target.value as Role,
                      }))
                    }
                  >
                    {roles.map((item) => (
                      <option value={item} key={item}>
                        {item.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                  <button
                    className="button button-primary"
                    disabled={approvingRequestId === request.requestId}
                    aria-busy={approvingRequestId === request.requestId}
                    onClick={async () => {
                      setApprovingRequestId(request.requestId);
                      try {
                        await onApprove(
                          request.requestId,
                          selectedRoles[request.requestId] ?? "ENGINEER",
                        );
                      } finally {
                        setApprovingRequestId(null);
                      }
                    }}
                  >
                    <Check size={15} />
                    {approvingRequestId === request.requestId
                      ? "Approving…"
                      : "Approve"}
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Reject request ${request.requestId}`}
                    title="Reject request"
                    onClick={() => onReject(request.requestId)}
                  >
                    <X size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="notification-empty">
            <Check size={20} />
            <span>No access requests are waiting for review.</span>
          </div>
        )}
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="section-kicker">ROLE ADMINISTRATION</div>
            <h2>Active users</h2>
          </div>
          <div className="access-users-toolbar">
            {canDeleteUsers && selectableUsers.length > 0 && (
              <label className="access-select-all">
                <input
                  type="checkbox"
                  checked={allSelectableUsersSelected}
                  onChange={(event) =>
                    toggleAllSelectableUsers(event.target.checked)
                  }
                  aria-label="Select all eligible users"
                />
                <span>Select all</span>
              </label>
            )}
            {canDeleteUsers && selectedUsers.length > 0 && (
              <button
                type="button"
                className="button button-danger"
                onClick={() => setDeleteConfirmationOpen(true)}
              >
                <Trash2 size={14} /> Delete selected ({selectedUsers.length})
              </button>
            )}
            <span>{users.length} accounts</span>
          </div>
        </div>
        {users.length ? (
          <div className="incident-preview-list access-user-list">
            {users.map((user) => (
              <article
                className="incident-preview access-user-row"
                key={user.userId}
              >
                {canDeleteUsers && (
                  <label className="access-user-select">
                    <input
                      type="checkbox"
                      checked={selectedUserIds.has(user.userId)}
                      disabled={
                        user.email.toLowerCase() ===
                        currentUserEmail.toLowerCase()
                      }
                      onChange={(event) =>
                        toggleUserSelection(
                          user.userId,
                          event.target.checked,
                        )
                      }
                      aria-label={
                        user.email.toLowerCase() ===
                        currentUserEmail.toLowerCase()
                          ? `Cannot select your own account (${user.email})`
                          : `Select ${user.email} for deletion`
                      }
                      title={
                        user.email.toLowerCase() ===
                        currentUserEmail.toLowerCase()
                          ? "You cannot delete your own account"
                          : undefined
                      }
                    />
                  </label>
                )}
                <span className="incident-preview-copy">
                  <strong>{user.email}</strong>
                  <small>
                    Current role: {user.role.replaceAll("_", " ").toLowerCase()}
                  </small>
                </span>
                <div className="access-user-controls">
                  <div className="access-user-control-group">
                    <span className="access-control-caption">Role</span>
                    <div className="access-user-control-fields">
                      <label
                        className="sr-only"
                        htmlFor={`user-role-${user.userId}`}
                      >
                        Change role for {user.email}
                      </label>
                      <select
                        id={`user-role-${user.userId}`}
                        value={userRoles[user.userId] ?? user.role}
                        disabled={!roles.includes(user.role)}
                        onChange={(event) =>
                          setUserRoles((current) => ({
                            ...current,
                            [user.userId]: event.target.value as Role,
                          }))
                        }
                      >
                        {!roles.includes(user.role) && (
                          <option value={user.role}>
                            {user.role.replaceAll("_", " ")}
                          </option>
                        )}
                        {roles.map((item) => (
                          <option value={item} key={item}>
                            {item.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                      <button
                        className="button button-secondary"
                        disabled={
                          !userRoles[user.userId] ||
                          userRoles[user.userId] === user.role
                        }
                        onClick={() =>
                          onRoleChange(
                            user.email,
                            userRoles[user.userId] ?? user.role,
                          )
                        }
                      >
                        <Check size={15} /> Save role
                      </button>
                    </div>
                  </div>
                  {role !== "TEAM_MANAGER" && (
                    <div className="access-user-control-group">
                      <span className="access-control-caption">
                        Team &amp; department
                      </span>
                      <div className="access-user-control-fields access-scope-fields">
                        <label
                          className="sr-only"
                          htmlFor={`user-team-${user.userId}`}
                        >
                          Team for {user.email}
                        </label>
                        <select
                          id={`user-team-${user.userId}`}
                          value={
                            userScopes[user.userId]?.teamName ??
                            user.teamName ??
                            ""
                          }
                          onChange={(event) =>
                            setUserScopes((current) => ({
                              ...current,
                              [user.userId]: {
                                teamName: event.target.value,
                                department:
                                  current[user.userId]?.department ??
                                  user.department ??
                                  "",
                              },
                            }))
                          }
                        >
                          <option value="">Unassigned team</option>
                          {teams.map((team) => (
                            <option value={team.name} key={team.id}>
                              {team.name}
                            </option>
                          ))}
                        </select>
                        <label
                          className="sr-only"
                          htmlFor={`user-department-${user.userId}`}
                        >
                          Department for {user.email}
                        </label>
                        <input
                          id={`user-department-${user.userId}`}
                          value={
                            userScopes[user.userId]?.department ??
                            user.department ??
                            ""
                          }
                          placeholder="Department"
                          maxLength={120}
                          onChange={(event) =>
                            setUserScopes((current) => ({
                              ...current,
                              [user.userId]: {
                                teamName:
                                  current[user.userId]?.teamName ??
                                  user.teamName ??
                                  "",
                                department: event.target.value,
                              },
                            }))
                          }
                        />
                        <button
                          className="button button-secondary"
                          disabled={!userScopes[user.userId]}
                          onClick={() => {
                            const scope = userScopes[user.userId];
                            if (!scope) return;
                            onScopeChange(
                              user.email,
                              scope.teamName || null,
                              scope.department || null,
                            );
                          }}
                        >
                          <Check size={15} /> Save scope
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="notification-empty">
            <span>No active users are available to manage.</span>
          </div>
        )}
      </section>
      {deleteConfirmationOpen && (
        <Modal
          title={`Delete ${selectedUsers.length} user${selectedUsers.length === 1 ? "" : "s"}?`}
          onClose={() => {
            if (!deletingUsers) setDeleteConfirmationOpen(false);
          }}
        >
          <div className="user-delete-confirmation">
            <p>
              This permanently removes the selected accounts and their directory
              profiles. Existing incident history is retained.
            </p>
            <div className="user-delete-selected">
              <strong>Selected accounts</strong>
              <ul>
                {selectedUsers.map((user) => (
                  <li key={user.userId}>{user.email}</li>
                ))}
              </ul>
            </div>
            <p className="user-delete-warning">
              Accounts assigned to an escalation policy, an active on-call
              shift, or an unresolved incident must be reassigned first. Your
              own account and the last platform administrator cannot be deleted.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="button button-quiet"
                disabled={deletingUsers}
                onClick={() => setDeleteConfirmationOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={deletingUsers || selectedUsers.length === 0}
                aria-busy={deletingUsers}
                onClick={async () => {
                  setDeletingUsers(true);
                  try {
                    const deleted = await onDeleteUsers(
                      selectedUsers.map((user) => user.userId),
                    );
                    if (deleted) {
                      setSelectedUserIds(new Set());
                      setDeleteConfirmationOpen(false);
                    }
                  } finally {
                    setDeletingUsers(false);
                  }
                }}
              >
                <Trash2 size={15} />
                {deletingUsers
                  ? "Deleting…"
                  : `Delete ${selectedUsers.length} user${selectedUsers.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
