"use client"; // Zastępuje główny layout, gdy błąd wystąpi w nim samym — musi mieć własne <html>/<body>.

import { useEffect } from "react";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined;

  return (
    <html lang="pl">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f7f8fb",
          color: "#0e1120",
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        }}
      >
        <title>Błąd aplikacji · Omnitoring</title>
        <main style={{ maxWidth: 480, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontFamily: "Georgia, serif", fontWeight: 400 }}>Aplikacja napotkała błąd</h1>
          <p style={{ color: "#5d6478", fontSize: 14 }}>
            Spróbuj ponownie za chwilę. Jeśli problem się powtarza, sprawdź połączenie z bazą danych
            (adres <code>/api/health</code>) lub skontaktuj się z administratorem
            {digest ? ` (kod błędu: ${digest})` : ""}.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              marginTop: 12,
              padding: "8px 16px",
              borderRadius: 10,
              border: 0,
              background: "#4f46e5",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            Spróbuj ponownie
          </button>
        </main>
      </body>
    </html>
  );
}
