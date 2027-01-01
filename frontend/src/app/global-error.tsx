"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <main
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
            padding: "2rem",
            textAlign: "center",
            fontFamily: "system-ui, sans-serif",
          }}
        >
          <section style={{ maxWidth: 420 }}>
            <h1 style={{ fontSize: "1.5rem", marginBottom: "0.75rem" }}>
              Something went wrong
            </h1>
            <p style={{ marginBottom: "1.5rem", opacity: 0.8 }}>
              {error.message || "An unexpected application error occurred."}
            </p>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: "0.625rem 1.25rem",
                borderRadius: "0.5rem",
                border: "1px solid currentColor",
                background: "transparent",
                cursor: "pointer",
              }}
            >
              Reload
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
