"use client";

import Image from "next/image";
import {
  Bell,
  CheckCircle2,
  Command,
  LoaderCircle,
  Menu,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { initials, timeAgo } from "@/lib/dashboard-utils";
import type { Incident } from "@/lib/types";

export function DashboardHeader({
  email,
  profilePhoto,
  pageTitle,
  search,
  incidents,
  loading,
  onSearchChange,
  onRefresh,
  onSelectIncident,
  onSignOut,
  onOpenMenu,
}: {
  email: string;
  profilePhoto: string | null;
  pageTitle: string;
  search: string;
  incidents: Incident[];
  loading: boolean;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onSelectIncident: (incident: Incident) => void;
  onSignOut: () => void;
  onOpenMenu: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const attentionItems = incidents.filter(
    (incident) =>
      incident.status === "OPEN" ||
      (incident.severity === "CRITICAL" && incident.status !== "RESOLVED"),
  );

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") {
        setNotificationsOpen(false);
        searchRef.current?.blur();
      }
    }

    function closeNotifications(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !notificationRef.current?.contains(event.target)
      ) {
        setNotificationsOpen(false);
      }
    }

    window.addEventListener("keydown", handleShortcut);
    document.addEventListener("pointerdown", closeNotifications);
    return () => {
      window.removeEventListener("keydown", handleShortcut);
      document.removeEventListener("pointerdown", closeNotifications);
    };
  }, []);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          className="icon-button mobile-menu"
          onClick={onOpenMenu}
          aria-label="Open navigation"
        >
          <Menu size={19} />
        </button>
        <div className="breadcrumbs">
          <span>Workspace</span>
          <span className="breadcrumb-separator">/</span>
          <strong>{pageTitle}</strong>
        </div>
      </div>
      <div className="topbar-actions">
        <div className="global-search">
          <Search size={16} />
          <input
            ref={searchRef}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search incidents"
            aria-label="Search incidents"
            aria-keyshortcuts="Control+K Meta+K"
          />
          {search ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => onSearchChange("")}
              aria-label="Clear incident search"
            >
              <X size={14} />
            </button>
          ) : (
            <kbd>
              <Command size={10} /> K
            </kbd>
          )}
        </div>
        <button
          className="icon-button refresh-button"
          onClick={onRefresh}
          disabled={loading}
          aria-label={loading ? "Refreshing dashboard" : "Refresh dashboard"}
          title="Refresh dashboard"
        >
          {loading ? (
            <LoaderCircle className="spin" size={17} />
          ) : (
            <RefreshCw size={16} />
          )}
        </button>
        <div className="notification-wrap" ref={notificationRef}>
          <button
            className="icon-button notification-button"
            aria-label={`Notifications, ${attentionItems.length} need attention`}
            aria-expanded={notificationsOpen}
            aria-haspopup="true"
            onClick={() => setNotificationsOpen((open) => !open)}
          >
            <Bell size={18} />
            {attentionItems.length > 0 && (
              <span className="notification-count">
                {attentionItems.length > 9 ? "9+" : attentionItems.length}
              </span>
            )}
          </button>
          {notificationsOpen && (
            <section
              className="notification-panel"
              aria-label="Notifications"
              aria-live="polite"
            >
              <div className="notification-heading">
                <div>
                  <strong>Needs attention</strong>
                  <span>
                    {attentionItems.length
                      ? `${attentionItems.length} incident${attentionItems.length === 1 ? "" : "s"}`
                      : "Nothing urgent right now"}
                  </span>
                </div>
                {attentionItems.length > 0 && (
                  <span className="notification-count-label">
                    {attentionItems.length}
                  </span>
                )}
              </div>
              {attentionItems.length ? (
                <div className="notification-list">
                  {attentionItems.slice(0, 5).map((incident) => (
                    <button
                      className="notification-item"
                      key={incident.id}
                      onClick={() => {
                        setNotificationsOpen(false);
                        onSelectIncident(incident);
                      }}
                    >
                      <span
                        className={`severity-marker severity-marker-${incident.severity.toLowerCase()}`}
                      />
                      <span>
                        <strong>{incident.title}</strong>
                        <small>
                          #{incident.id} · {incident.serviceName} ·{" "}
                          {timeAgo(incident.createdAt)}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="notification-empty">
                  <CheckCircle2 size={20} />
                  <span>Your response queue is clear.</span>
                </div>
              )}
            </section>
          )}
        </div>
        <AnimatedThemeToggler variant="circle" />
        <span className="topbar-divider" />
        <button
          className="avatar avatar-top"
          onClick={onSignOut}
          title="Sign out"
          aria-label={`Sign out ${email}`}
        >
          {profilePhoto ? (
            <Image
              src={profilePhoto}
              alt=""
              width={31}
              height={31}
              unoptimized
            />
          ) : (
            initials(email)
          )}
        </button>
      </div>
    </header>
  );
}
