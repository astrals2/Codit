// `setInterval` da página é estrangulado (até 1 disparo por minuto) quando a
// aba fica em segundo plano. O relógio de um Web Worker continua no ritmo.

const WORKER_SOURCE =
  "let id;onmessage=(e)=>{clearInterval(id);id=setInterval(()=>postMessage(0),e.data)}";

/** Repete `callback` no intervalo pedido mesmo com a janela oculta. */
export function startBackgroundInterval(
  callback: () => void,
  intervalMs: number,
): () => void {
  let stopped = false;
  let stopTimer: () => void = () => {};
  const run = () => {
    if (!stopped) {
      callback();
    }
  };
  const startPageTimer = () => {
    const timerId = setInterval(run, intervalMs);
    stopTimer = () => clearInterval(timerId);
  };

  if (typeof Worker === "undefined" || typeof Blob === "undefined") {
    startPageTimer();
  } else {
    try {
      const url = URL.createObjectURL(
        new Blob([WORKER_SOURCE], { type: "text/javascript" }),
      );
      const worker = new Worker(url);
      stopTimer = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
      };
      worker.onmessage = run;
      // CSP ou política do navegador pode barrar o worker só ao carregar.
      worker.onerror = () => {
        stopTimer();
        if (!stopped) {
          startPageTimer();
        }
      };
      worker.postMessage(intervalMs);
    } catch {
      startPageTimer();
    }
  }

  return () => {
    stopped = true;
    stopTimer();
  };
}
