import Image from "next/image";
import { Suspense } from "react";
import type { Metadata } from "next";

import { ParticleWordmark } from "@/components/ui/particle-wordmark";
import SsoCallback from "@/components/auth/sso-callback";
import { ThreadsBackground } from "@/components/ui/threads-background";

export const metadata: Metadata = {
  referrer: "no-referrer",
};

export default function SsoCallbackPage() {
  return (
    <Suspense
      fallback={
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
          <section className="auth-card sso-callback-card">
            <h2>Completing sign-in</h2>
            <p>Verifying your identity with your provider.</p>
          </section>
        </main>
      }
    >
      <SsoCallback />
    </Suspense>
  );
}
