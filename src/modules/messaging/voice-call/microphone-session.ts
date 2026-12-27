// Microfone da chamada: abre, troca e recupera sem derrubar a ligação. Antes, sair
// do lugar o fone ou escolher outro microfone só valia entrando de novo.

import {
  acquireVoiceMicrophoneStream,
  createVoiceActivityMonitor,
  stopMediaStream,
} from "@/modules/messaging/webrtc-media";
import {
  applyMicrophoneGain,
  getMicrophoneSourceTrack,
  updateMicrophoneGain,
  voicePrefsStore,
  type VoicePrefs,
} from "@/modules/settings/voice-settings";

/** O sistema avisa em rajada ao plugar um fone: espera assentar e abre uma vez. */
const SETTLE_MS = 250;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];
/** Faixa sem som por mais que isso não volta sozinha (outro app tomou o microfone). */
const SILENCED_GRACE_MS = 5_000;

interface InputDevices {
  ids: ReadonlySet<string>;
  /** Microfone por trás de "default" (Chromium); vazio nos demais navegadores. */
  systemDefault: string;
}

async function readInputDevices(): Promise<InputDevices | null> {
  const mediaDevices = globalThis.navigator?.mediaDevices;
  if (typeof mediaDevices?.enumerateDevices !== "function") {
    return null;
  }
  const inputs = (await mediaDevices.enumerateDevices()).filter(
    (device) => device.kind === "audioinput",
  );
  const standard = inputs.find((device) => device.deviceId === "default");
  return {
    ids: new Set(inputs.map((device) => device.deviceId)),
    systemDefault: standard ? `${standard.groupId}|${standard.label}` : "",
  };
}

/** A lista mudou: o microfone em uso ainda é o certo? */
export function shouldReopenMicrophone(params: {
  before: InputDevices | null;
  after: InputDevices;
  currentId: string;
  preferredId: string;
}): boolean {
  const { before, after, currentId, preferredId } = params;
  const available = (id: string) => id !== "" && after.ids.has(id);
  if (available(preferredId)) {
    return currentId !== preferredId;
  }
  if (currentId !== "" && currentId !== "default" && !available(currentId)) {
    return true;
  }
  if (!before) {
    return false;
  }
  if (after.systemDefault || before.systemDefault) {
    return after.systemDefault !== before.systemDefault;
  }
  // Firefox e Safari não dizem qual é o padrão: aparelho novo pode ter assumido.
  return [...after.ids].some((id) => !before.ids.has(id));
}

function isBusyError(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : null;
  return (
    cause instanceof DOMException &&
    (cause.name === "NotReadableError" ||
      cause.name === "TrackStartError" ||
      cause.name === "AbortError")
  );
}

function needsReopen(before: VoicePrefs, after: VoicePrefs): boolean {
  return (
    before.inputDeviceId !== after.inputDeviceId ||
    before.echoCancellation !== after.echoCancellation ||
    before.noiseSuppression !== after.noiseSuppression ||
    before.autoGainControl !== after.autoGainControl
  );
}

export interface MicrophoneSessionHost {
  /** Microfone pronto (ou trocado): publicar a faixa para os amigos. */
  onReady: (stream: MediaStream) => void;
  /** Ficou sem microfone. A sessão segue tentando recuperar. */
  onLost: (message: string) => void;
  onSpeaking: (speaking: boolean) => void;
}

export class MicrophoneSession {
  private activeStream: MediaStream | null = null;
  private muted = false;
  private closed = false;
  /** Microfone que veio de outro aparelho (Codit Connect). */
  private external: MediaStreamTrack | null = null;
  /** O externo sumiu: nada reabre o deste aparelho até a pessoa pedir. */
  private parked = false;
  /** Só a abertura mais recente vale; as anteriores são descartadas ao chegar. */
  private generation = 0;
  private failures = 0;
  private devices: InputDevices | null = null;
  private appliedPrefs = voicePrefsStore.read();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopMonitor: () => void = () => {};
  private stopWatching: () => void = () => {};
  private stopTrackWatch: () => void = () => {};

  constructor(private readonly host: MicrophoneSessionHost) {}

  get stream(): MediaStream | null {
    return this.activeStream;
  }

  /** Nome do microfone em uso, para mostrar na chamada. */
  get label(): string | null {
    return getMicrophoneSourceTrack(this.activeStream)?.label || null;
  }

  /** Abre o microfone. Sem um, lança o motivo e fica à espera de aparecer. */
  async start(): Promise<void> {
    this.watchEnvironment();
    await this.open();
  }

  /** Passa a falar por uma faixa de outro aparelho e solta o microfone deste. */
  async useExternal(track: MediaStreamTrack): Promise<boolean> {
    this.external = track;
    return this.retry();
  }

  /** Pedido da pessoa: volta ao microfone deste aparelho. */
  async useOwn(): Promise<boolean> {
    this.external = null;
    return this.retry();
  }

  /** A fonte externa sumiu: mudo, com o motivo, sem religar captura nenhuma. */
  park(message: string): void {
    if (this.closed) {
      return;
    }
    this.external = null;
    this.parked = true;
    this.generation += 1;
    this.clearTimer();
    this.release();
    this.host.onLost(message);
  }

  /** Pedido da pessoa: tenta agora, sem esperar a recuperação automática. */
  async retry(): Promise<boolean> {
    if (this.closed) {
      return false;
    }
    this.parked = false;
    this.failures = 0;
    try {
      await this.open();
      return this.activeStream !== null;
    } catch (error) {
      if (!this.closed && !this.isLive()) {
        this.lose(error);
      }
      return false;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMuted(this.activeStream);
  }

  /** A janela voltou: confere se o microfone sobreviveu à pausa. */
  check(): void {
    if (!this.closed && this.activeStream && !this.isLive()) {
      this.schedule(0);
    }
  }

  close(): void {
    this.closed = true;
    this.generation += 1;
    this.clearTimer();
    this.stopWatching();
    this.release();
  }

  private isLive(): boolean {
    return getMicrophoneSourceTrack(this.activeStream)?.readyState === "live";
  }

  private applyMuted(stream: MediaStream | null): void {
    for (const track of stream?.getAudioTracks() ?? []) {
      track.enabled = !this.muted;
    }
  }

  private release(): void {
    const stream = this.activeStream;
    this.activeStream = null;
    this.stopTrackWatch();
    this.stopTrackWatch = () => {};
    this.stopMonitor();
    this.stopMonitor = () => {};
    stopMediaStream(stream);
  }

  private async open(): Promise<void> {
    this.clearTimer();
    this.generation += 1;
    const generation = this.generation;
    const isCurrent = () => !this.closed && this.generation === generation;
    const prefs = voicePrefsStore.read();

    let next: MediaStream;
    try {
      next = await this.acquire(prefs, isCurrent);
    } catch (error) {
      if (!isCurrent()) {
        return;
      }
      throw error;
    }
    if (!isCurrent()) {
      stopMediaStream(next);
      return;
    }

    const previous = this.activeStream;
    this.stopTrackWatch();
    this.stopMonitor();
    this.activeStream = next;
    this.appliedPrefs = prefs;
    this.failures = 0;
    this.applyMuted(next);
    this.watchTrack(next);
    this.stopMonitor = createVoiceActivityMonitor(next, (speaking) =>
      this.host.onSpeaking(speaking && !this.muted),
    );
    this.host.onReady(next);
    // O anterior só para depois de o novo assumir: a voz não falha na troca.
    stopMediaStream(previous);
    void this.refreshDevices(generation);
  }

  private async acquire(
    prefs: VoicePrefs,
    isCurrent: () => boolean,
  ): Promise<MediaStream> {
    if (this.external) {
      // Cópia: parar esta captura não pode encerrar a ligação com o outro aparelho.
      return applyMicrophoneGain(
        new MediaStream([this.external.clone()]),
        prefs.inputVolume,
        { always: true },
      );
    }
    const attempts = [
      prefs,
      // Android e Firefox não abrem dois microfones: solta o atual e tenta de novo.
      ...(this.activeStream ? [prefs] : []),
      // Preso em outro aplicativo: antes falar pelo padrão do que ficar mudo.
      ...(prefs.inputDeviceId ? [{ ...prefs, inputDeviceId: "" }] : []),
    ];
    let failure: unknown;
    for (const attempt of attempts) {
      try {
        return await acquireVoiceMicrophoneStream(undefined, attempt);
      } catch (error) {
        failure = error;
        if (!isCurrent() || !isBusyError(error)) {
          break;
        }
        this.release();
      }
    }
    throw failure;
  }

  private async refreshDevices(generation: number): Promise<void> {
    const devices = await readInputDevices().catch(() => null);
    if (this.generation === generation && devices) {
      this.devices = devices;
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(delayMs: number): void {
    if (this.closed) {
      return;
    }
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.reopen();
    }, delayMs);
  }

  private async reopen(): Promise<void> {
    try {
      await this.open();
    } catch (error) {
      if (this.closed) {
        return;
      }
      if (this.isLive()) {
        // Não deu para usar o novo: segue com o que já funciona.
        this.appliedPrefs = voicePrefsStore.read();
        return;
      }
      this.lose(error);
      const delay = RETRY_DELAYS_MS[this.failures];
      this.failures += 1;
      // Depois disso, só um microfone conectado (ou a pessoa) tenta de novo.
      if (delay !== undefined) {
        this.schedule(delay);
      }
    }
  }

  private lose(error: unknown): void {
    this.release();
    this.host.onLost(
      error instanceof Error
        ? error.message
        : "Não foi possível ativar o microfone.",
    );
  }

  private watchTrack(stream: MediaStream): void {
    const track = getMicrophoneSourceTrack(stream);
    if (typeof track?.addEventListener !== "function") {
      return;
    }
    let silencedTimer: ReturnType<typeof setTimeout> | null = null;
    const onEnded = () => this.schedule(SETTLE_MS);
    const onSilenced = () => {
      silencedTimer ??= setTimeout(() => {
        silencedTimer = null;
        if (track.muted) {
          this.schedule(0);
        }
      }, SILENCED_GRACE_MS);
    };
    track.addEventListener("ended", onEnded);
    track.addEventListener("mute", onSilenced);
    this.stopTrackWatch = () => {
      track.removeEventListener?.("ended", onEnded);
      track.removeEventListener?.("mute", onSilenced);
      if (silencedTimer !== null) {
        clearTimeout(silencedTimer);
      }
    };
  }

  private watchEnvironment(): void {
    this.stopWatching();
    const mediaDevices = globalThis.navigator?.mediaDevices;
    const onDeviceChange = () => void this.handleDeviceChange();
    mediaDevices?.addEventListener?.("devicechange", onDeviceChange);
    const unsubscribe = voicePrefsStore.subscribe(() =>
      this.handlePrefsChange(),
    );
    this.stopWatching = () => {
      mediaDevices?.removeEventListener?.("devicechange", onDeviceChange);
      unsubscribe();
    };
    void this.refreshDevices(this.generation);
  }

  private async handleDeviceChange(): Promise<void> {
    const after = await readInputDevices().catch(() => null);
    if (this.closed || !after) {
      return;
    }
    const before = this.devices;
    this.devices = after;
    if (this.external || this.parked) {
      return;
    }
    const reopen = this.isLive()
      ? shouldReopenMicrophone({
          before,
          after,
          currentId:
            getMicrophoneSourceTrack(this.activeStream)?.getSettings?.()
              .deviceId ?? "",
          preferredId: voicePrefsStore.read().inputDeviceId,
        })
      : after.ids.size > 0;
    if (reopen) {
      this.failures = 0;
      this.schedule(SETTLE_MS);
    }
  }

  private handlePrefsChange(): void {
    const before = this.appliedPrefs;
    const after = voicePrefsStore.read();
    if (this.parked) {
      return;
    }
    if (!this.external && needsReopen(before, after)) {
      this.failures = 0;
      this.schedule(SETTLE_MS);
      return;
    }
    if (before.inputVolume === after.inputVolume || !this.activeStream) {
      return;
    }
    if (updateMicrophoneGain(this.activeStream, after.inputVolume)) {
      this.appliedPrefs = after;
    } else {
      this.schedule(SETTLE_MS);
    }
  }
}
