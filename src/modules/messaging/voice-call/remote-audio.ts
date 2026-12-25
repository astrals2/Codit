// Som dos amigos na chamada. O navegador pode barrar o início (sem interação
// ainda), pausar no meio (ligação do celular) ou ficar sem a saída escolhida
// (fone tirado). Antes a falha era ignorada e a chamada seguia muda.

const RESUME_DELAY_MS = 500;

interface OutputTarget {
  setSinkId?: (deviceId: string) => Promise<void>;
}

/** Repete a tentativa quando a pessoa volta ao app ou interage com ele. */
function retryOnReturn(attempt: () => void): () => void {
  const onVisibilityChange = () => {
    if (!document.hidden) {
      attempt();
    }
  };
  window.addEventListener("pointerdown", attempt, { capture: true });
  window.addEventListener("keydown", attempt, { capture: true });
  document.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    window.removeEventListener("pointerdown", attempt, { capture: true });
    window.removeEventListener("keydown", attempt, { capture: true });
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

export function keepAudioPlaying(element: HTMLAudioElement): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const play = () => {
    if (element.paused) {
      void element.play().catch(() => undefined);
    }
  };
  const onPause = () => {
    timer ??= setTimeout(() => {
      timer = null;
      play();
    }, RESUME_DELAY_MS);
  };

  play();
  element.addEventListener("pause", onPause);
  const stopRetrying = retryOnReturn(play);
  return () => {
    element.removeEventListener("pause", onPause);
    stopRetrying();
    if (timer !== null) {
      clearTimeout(timer);
    }
  };
}

export function keepContextRunning(context: AudioContext): () => void {
  const resume = () => {
    if (context.state !== "running" && context.state !== "closed") {
      void context.resume().catch(() => undefined);
    }
  };

  resume();
  context.addEventListener("statechange", resume);
  const stopRetrying = retryOnReturn(resume);
  return () => {
    context.removeEventListener("statechange", resume);
    stopRetrying();
  };
}

/** Usa a saída escolhida enquanto ela existir; sem ela, a padrão do sistema. */
export function followOutputDevice(
  target: OutputTarget | AudioContext,
  deviceId: string,
): () => void {
  const output = target as OutputTarget;
  if (typeof output.setSinkId !== "function") {
    return () => {};
  }
  const mediaDevices = globalThis.navigator?.mediaDevices as
    MediaDevices | undefined;
  let disposed = false;

  const isAvailable = async () => {
    const devices = await mediaDevices?.enumerateDevices?.();
    return (
      !devices ||
      devices.some(
        (item) => item.kind === "audiooutput" && item.deviceId === deviceId,
      )
    );
  };
  const apply = async () => {
    const wanted = deviceId && (await isAvailable()) ? deviceId : "";
    if (disposed) {
      return;
    }
    try {
      await output.setSinkId?.(wanted);
    } catch {
      if (wanted && !disposed) {
        await output.setSinkId?.("");
      }
    }
  };
  const run = () => void apply().catch(() => undefined);

  run();
  mediaDevices?.addEventListener?.("devicechange", run);
  return () => {
    disposed = true;
    mediaDevices?.removeEventListener?.("devicechange", run);
  };
}
