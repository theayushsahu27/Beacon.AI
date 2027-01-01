"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { LoaderCircle, Shield } from "lucide-react";

import { ParticleWordmark } from "@/components/ui/particle-wordmark";
import { ThreadsBackground } from "@/components/ui/threads-background";
import {
  apiRequest,
  saveSession,
  takeSsoRememberPreference,
} from "@/lib/api";
import { getErrorMessage } from "@/lib/dashboard-utils";
import type { AuthResponse } from "@/lib/types";

const ssoErrors: Record<string, string> = {
  access_pending:
    "Your access request was submitted. You can sign in after an administrator approves it.",
  account_not_provisioned:
    "Your account is not set up for this workspace. Contact your administrator.",
  authentication_failed:
    "Your identity provider could not sign you in. Please try again.",
  verified_email_required:
    "Your identity provider must return a verified email address.",
};

export default function SsoCallback() {
  const searchParams = useSearchParams();
  const code = searchParams.get("code");
  const providerError = searchParams.get("error");
  const router = useRouter();
  const started = useRef(false);
  const mounted = useRef(false);
  const initialError = providerError
    ? (ssoErrors[providerError] ?? "Single Sign-On could not be completed.")
    : code
      ? ""
      : "The Single Sign-On response was missing its login code.";
  const [error, setError] = useState(initialError);

  useEffect(() => {
    mounted.current = true;
    window.history.replaceState(null, "", window.location.pathname);

    if (initialError) {
      takeSsoRememberPreference();
      return () => {
        mounted.current = false;
      };
    }

    if (started.current) {
      return () => {
        mounted.current = false;
      };
    }

    started.current = true;
    apiRequest<AuthResponse>("/auth/sso/exchange", {
      method: "POST",
      body: JSON.stringify({ code }),
      accessToken: null,
      retryAuth: false,
    })
      .then((result) => {
        if (!mounted.current) return;
        saveSession(
          result.accessToken,
          result.refreshToken,
          takeSsoRememberPreference(),
        );
        router.replace("/");
      })
      .catch((cause: unknown) => {
        takeSsoRememberPreference();
        if (mounted.current) setError(getErrorMessage(cause));
      });

    return () => {
      mounted.current = false;
    };
  }, [code, initialError, router]);

  return (
    <main className="auth-page sso-callback-page">
      <ThreadsBackground />
      <div className="auth-brand">
        <span className="brand-mark">
          <Image src="/beacon-spark.png" alt="" width={28} height={28} />
        </span>
        <span className="brand-name">
          <ParticleWordmark />
        </span>
      </div>
      <section className="auth-card sso-callback-card" aria-live="polite">
        <div className="auth-card-heading">
          <div className="auth-card-icon">
            {error ? (
              <Shield size={20} />
            ) : (
              <LoaderCircle size={20} className="spin" />
            )}
          </div>
          <div>
            <h2>{error ? "Sign-in could not be completed" : "Signing you in"}</h2>
            <p>
              {error
                ? "Check your account or provider settings and try again."
                : "Verifying your identity with your provider."}
            </p>
          </div>
        </div>
        {error && (
          <>
            <p className="sso-callback-error" role="alert">
              {error}
            </p>
            <Link className="button button-primary auth-submit" href="/">
              Back to sign in
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
