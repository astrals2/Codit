const READ_DEADLINE_MS = 15_000;
/** Gravações e entrada na conta esperam mais: interromper cedo deixaria dúvida se valeu. */
const WRITE_DEADLINE_MS = 30_000;

/**
 * Servidor que não responde vira erro de rede, para a tela sair do carregamento.
 * O prazo vale até o início da resposta: baixar muita coisa em rede lenta não é interrompido.
 * Arquivos e Edge Functions ficam de fora, porque envio grande e IA demoram de verdade.
 */
export const fetchWithDeadline: typeof fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!/\/(rest|auth)\/v1\//.test(url)) return fetch(input, init);

  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const deadline = new AbortController();
  const timer = setTimeout(
    // "AbortError" evita que o cliente do banco repita a espera três vezes.
    () => deadline.abort(new DOMException("Failed to fetch (no response in time)", "AbortError")),
    method === "GET" || method === "HEAD" ? READ_DEADLINE_MS : WRITE_DEADLINE_MS,
  );
  const outer = init?.signal;
  const forward = () => deadline.abort(outer?.reason);
  if (outer?.aborted) forward();
  outer?.addEventListener("abort", forward, { once: true });
  try {
    return await fetch(input, { ...init, signal: deadline.signal });
  } finally {
    clearTimeout(timer);
  }
};
