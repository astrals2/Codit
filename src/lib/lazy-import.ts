import { emitAppToast } from "@/lib/app-toast";

const RETRY_DELAYS_MS = [1_000, 3_000, 10_000, 30_000];
const FAILURES_BEFORE_NOTICE = 3;

export const CHUNK_ERROR_MESSAGE =
  "A conexão falhou ou acabou de sair uma versão nova do Codit. Recarregue a página para continuar; o que já foi salvo não se perde.";

/** Falha ao baixar um pedaço do aplicativo (o empacotador marca o erro com este nome). */
export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && error.name === "ChunkLoadError";
}

function waitToRetry(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      window.removeEventListener("online", finish);
      resolve();
    };
    const timer = setTimeout(finish, delayMs);
    window.addEventListener("online", finish);
  });
}

/**
 * `import()` das partes carregadas sob demanda com `dynamic`. O React guarda para
 * sempre a primeira falha delas, e a falha derruba a tela; na moldura, o aplicativo
 * inteiro, com chamada e tudo. Por isso a falha de rede nunca chega a ele.
 */
export async function importWithRetry<T>(load: () => Promise<T>): Promise<T> {
  for (let failures = 1; ; failures += 1) {
    try {
      return await load();
    } catch (error) {
      if (!isChunkLoadError(error)) throw error;
      if (failures === FAILURES_BEFORE_NOTICE && navigator.onLine) {
        emitAppToast({
          tone: "warning",
          title: "Parte do Codit não carregou",
          detail: "Pode ser a conexão ou uma versão nova. Continuo tentando.",
          action: {
            label: "Recarregar",
            onAction: () => window.location.reload(),
          },
        });
      }
      await waitToRetry(RETRY_DELAYS_MS[failures - 1] ?? 30_000);
    }
  }
}
