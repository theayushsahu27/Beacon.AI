"use client";

import Image from "next/image";
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  Shield,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  Field,
  InlineNotice,
} from "@/components/ui/dashboard-primitives";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { ParticleWordmark } from "@/components/ui/particle-wordmark";
import { ThreadsBackground } from "@/components/ui/threads-background";
import { apiRequest, beginSsoLogin } from "@/lib/api";
import type { Notice } from "@/lib/dashboard-utils";

export function AuthScreen({
  loading,
  notice,
  onLogin,
  onRegister,
}: {
  loading: boolean;
  notice: Notice;
  onLogin: (event: FormEvent<HTMLFormElement>) => void;
  onRegister: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [registering, setRegistering] = useState(false);
  const [sso, setSso] = useState<{
    enabled: boolean;
    providerName: string;
  } | null>(null);
  const [ssoError, setSsoError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const submit = registering ? onRegister : onLogin;

  useEffect(() => {
    let active = true;
    apiRequest<{ enabled: boolean; providerName: string }>("/auth/sso/config")
      .then((config) => {
        if (active) setSso(config);
      })
      .catch(() => {
        if (active) setSsoError("Single Sign-On options could not be loaded.");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="auth-page">
      <div className="auth-decoration auth-decoration-one" />
      <div className="auth-decoration auth-decoration-two" />
      <ThreadsBackground />
      <div className="auth-brand">
        <span className="brand-mark">
          <Image src="/beacon-spark.png" alt="" width={28} height={28} />
        </span>
        <span className="brand-name">
          <ParticleWordmark />
        </span>
        <AnimatedThemeToggler variant="circle" />
      </div>
      <div className="auth-layout">
        <section className="auth-intro">
          <div className="eyebrow">
            <span className="eyebrow-dot" /> Incident response, in sync
          </div>
          <h1>
            Calm in the
            <br />
            middle of <span>critical.</span>
          </h1>
          <p>
            Bring your people, services, and response playbooks together.
            Resolve incidents with clarity, not chaos.
          </p>
          <div className="auth-proof">
            <div className="proof-avatars">
              <span>AM</span>
              <span>JK</span>
              <span>SR</span>
              <span>+</span>
            </div>
            <span>Trusted by teams who keep things running</span>
          </div>
        </section>
        <section className="auth-card">
          <div className="auth-card-heading">
            <div className="auth-card-icon">
              <Shield size={20} />
            </div>
            <div>
              <h2>{registering ? "Create your account" : "Welcome back"}</h2>
              <p>
                {registering
                  ? "Start coordinating your response."
                  : "Sign in to your response workspace."}
              </p>
            </div>
          </div>
          {notice && <InlineNotice notice={notice} />}
          <form className="form-stack auth-form" onSubmit={submit} ref={formRef}>
            <Field label="Work email">
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
              />
            </Field>
            <Field label="Password">
              <input
                name="password"
                type="password"
                autoComplete={registering ? "new-password" : "current-password"}
                minLength={registering ? 8 : undefined}
                placeholder={
                  registering
                    ? "8+ chars, upper/lower, number, symbol"
                    : "Enter your password"
                }
                required
              />
            </Field>
            {registering && (
              <>
                <Field label="Full name">
                  <input
                    name="fullName"
                    autoComplete="name"
                    placeholder="Your name"
                    maxLength={160}
                    required
                  />
                </Field>
                <Field label="Employee ID">
                  <input
                    name="employeeId"
                    placeholder="e.g. ENG-1042"
                    maxLength={80}
                    required
                  />
                </Field>
                <Field label="Department">
                  <input
                    name="department"
                    placeholder="e.g. Engineering"
                    maxLength={120}
                    required
                  />
                </Field>
                <Field label="Requested team">
                  <input
                    name="teamName"
                    placeholder="e.g. Backend Team"
                    maxLength={120}
                    required
                  />
                </Field>
              </>
            )}
            <div className="auth-form-meta">
              <label className="remember-check">
                <input name="rememberMe" type="checkbox" defaultChecked />
                <span>Keep me signed in</span>
              </label>
              {!registering && (
                <span className="form-hint">
                  Session refreshes automatically
                </span>
              )}
            </div>
            <button
              className="button button-primary auth-submit"
              disabled={loading}
            >
              {loading ? (
                <LoaderCircle size={17} className="spin" />
              ) : (
                <>
                  {registering ? "Create account" : "Sign in"}
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>
          {!registering && sso?.enabled && (
            <>
              <div className="auth-divider">
                <span>or continue with</span>
              </div>
              <button
                className="button button-secondary auth-submit"
                type="button"
                disabled={loading}
                onClick={() => {
                  const rememberMe =
                    formRef.current?.querySelector<HTMLInputElement>(
                      'input[name="rememberMe"]',
                    )?.checked ?? true;
                  beginSsoLogin(rememberMe);
                }}
              >
                <KeyRound size={16} />
                Continue with {sso.providerName}
              </button>
            </>
          )}
          {ssoError && (
            <InlineNotice notice={{ kind: "error", message: ssoError }} />
          )}
          <div className="auth-switch">
            <span>
              {registering ? "Already have an account?" : "New to Beacon?"}
            </span>
            <button onClick={() => setRegistering((value) => !value)}>
              {registering ? "Sign in" : "Create account"}
            </button>
          </div>
          <div className="auth-card-footer">
            <span>
              <CheckCircle2 size={14} /> Secure, encrypted access
            </span>
            <span>v1.0</span>
          </div>
        </section>
      </div>
      <div className="auth-footer">
        <span>Beacon Response</span>
        <span>Built for the moments that matter</span>
      </div>
    </main>
  );
}
