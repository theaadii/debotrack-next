"use client";

/** Last resort when the root layout itself fails. Renders its own document, so it carries its own minimal styles. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, padding: 24, textAlign: "center" }}>
        <title>Something went wrong · deboTrack</title>
        <div>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>deboTrack couldn&apos;t load</h1>
          <p style={{ color: "#666", marginBottom: 16 }}>Please try again in a moment.</p>
          <button onClick={() => retry()} style={{ padding: "8px 18px", borderRadius: 999, border: "1px solid #111", background: "#111", color: "#fff", cursor: "pointer" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
