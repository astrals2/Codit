"use client";

import { CHUNK_ERROR_MESSAGE, isChunkLoadError } from "@/lib/lazy-import";

/**
 * Último recurso: erro no layout raiz. Precisa renderizar o próprio <html>.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const failedToDownload = isChunkLoadError(error);

  return (
    <html lang="pt-BR">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          background: "#0b0d12",
          color: "#eceef2",
          display: "flex",
          minHeight: "100vh",
          alignItems: "center",
          justifyContent: "center",
          margin: 0,
          padding: 24,
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 18 }}>
            {failedToDownload ? "O Codit não carregou" : "Algo deu errado"}
          </h1>
          <p style={{ fontSize: 14, opacity: 0.8 }}>
            {failedToDownload
              ? CHUNK_ERROR_MESSAGE
              : error.message || "Erro inesperado ao carregar o aplicativo."}
          </p>
          <button
            type="button"
            onClick={failedToDownload ? () => window.location.reload() : reset}
            style={{
              marginTop: 16,
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              background: "#eceef2",
              color: "#0b0d12",
              cursor: "pointer",
            }}
          >
            {failedToDownload ? "Recarregar a página" : "Tentar novamente"}
          </button>
        </div>
      </body>
    </html>
  );
}
