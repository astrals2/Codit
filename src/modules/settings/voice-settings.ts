// Preferências de voz e vídeo por dispositivo: microfone, saída, câmera, volumes e processamento do som.

import {
  clampNumber,
  createDevicePrefsStore,
  readBoolean,
  readDeviceId,
} from "@/modules/settings/device-prefs-store";
import { translateForScreen } from "@/modules/i18n/i18n-service";

export const VOICE_VOLUME_MIN = 0;
export const VOICE_VOLUME_MAX = 200;

export interface VoicePrefs {
  inputDeviceId: string;
  outputDeviceId: string;
  cameraDeviceId: string;
  /** Ganho do próprio microfone em %, 100 = sem alteração. */
  inputVolume: number;
  /** Volume dos participantes da chamada em %, acima de 100 amplifica. */
  outputVolume: number;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  joinMuted: boolean;
  joinDeafened: boolean;
}

export const DEFAULT_VOICE_PREFS: VoicePrefs = {
  inputDeviceId: "",
  outputDeviceId: "",
  cameraDeviceId: "",
  inputVolume: 100,
  outputVolume: 100,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  joinMuted: false,
  joinDeafened: false,
};

export function normalizeVoicePrefs(raw: unknown): VoicePrefs {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_VOICE_PREFS };
  }
  const record = raw as Record<string, unknown>;
  return {
    inputDeviceId: readDeviceId(record.inputDeviceId),
    outputDeviceId: readDeviceId(record.outputDeviceId),
    cameraDeviceId: readDeviceId(record.cameraDeviceId),
    inputVolume: clampNumber(
      record.inputVolume,
      VOICE_VOLUME_MIN,
      VOICE_VOLUME_MAX,
      DEFAULT_VOICE_PREFS.inputVolume,
    ),
    outputVolume: clampNumber(
      record.outputVolume,
      VOICE_VOLUME_MIN,
      VOICE_VOLUME_MAX,
      DEFAULT_VOICE_PREFS.outputVolume,
    ),
    echoCancellation: readBoolean(
      record.echoCancellation,
      DEFAULT_VOICE_PREFS.echoCancellation,
    ),
    noiseSuppression: readBoolean(
      record.noiseSuppression,
      DEFAULT_VOICE_PREFS.noiseSuppression,
    ),
    autoGainControl: readBoolean(
      record.autoGainControl,
      DEFAULT_VOICE_PREFS.autoGainControl,
    ),
    joinMuted: readBoolean(record.joinMuted, DEFAULT_VOICE_PREFS.joinMuted),
    joinDeafened: readBoolean(
      record.joinDeafened,
      DEFAULT_VOICE_PREFS.joinDeafened,
    ),
  };
}

export const voicePrefsStore = createDevicePrefsStore<VoicePrefs>({
  key: "codit:voice-prefs:v1",
  defaults: DEFAULT_VOICE_PREFS,
  normalize: normalizeVoicePrefs,
});

export function isDefaultVoicePrefs(prefs: VoicePrefs): boolean {
  return (Object.keys(DEFAULT_VOICE_PREFS) as Array<keyof VoicePrefs>).every(
    (key) => prefs[key] === DEFAULT_VOICE_PREFS[key],
  );
}

export function buildMicrophoneConstraints(
  prefs: VoicePrefs,
): MediaTrackConstraints {
  return {
    echoCancellation: prefs.echoCancellation,
    noiseSuppression: prefs.noiseSuppression,
    autoGainControl: prefs.autoGainControl,
    // Só `exact` vale: com `ideal` o Chrome ignora a escolha e abre o padrão.
    ...(prefs.inputDeviceId
      ? { deviceId: { exact: prefs.inputDeviceId } }
      : {}),
  };
}

/** Abre o microfone escolhido ou, se ele não está mais lá, o padrão do sistema. */
export async function openMicrophone(
  mediaDevices: Pick<MediaDevices, "getUserMedia">,
  prefs: VoicePrefs,
): Promise<MediaStream> {
  try {
    return await mediaDevices.getUserMedia({
      audio: buildMicrophoneConstraints(prefs),
      video: false,
    });
  } catch (error) {
    // Em versões antigas esse erro não é um DOMException: vale o nome.
    const name = (error as Error | null)?.name;
    const isUnmet = name === "OverconstrainedError" || name === "TypeError";
    if (prefs.inputDeviceId && (isUnmet || name === "NotFoundError")) {
      return openMicrophone(mediaDevices, { ...prefs, inputDeviceId: "" });
    }
    if (isUnmet) {
      return mediaDevices.getUserMedia({ audio: true, video: false });
    }
    throw error;
  }
}

type AudioContextCtor = typeof AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const globalWindow = window as typeof window & {
    webkitAudioContext?: AudioContextCtor;
  };
  return globalWindow.AudioContext ?? globalWindow.webkitAudioContext ?? null;
}

interface MicrophonePipeline {
  source: MediaStream;
  setPercent: (percent: number) => void;
}

const microphonePipelines = new WeakMap<MediaStream, MicrophonePipeline>();

/**
 * Faixa do aparelho por trás do stream. O ganho cria uma faixa sintética que
 * nunca avisa quando o microfone é desconectado.
 */
export function getMicrophoneSourceTrack(
  stream: MediaStream | null,
): MediaStreamTrack | undefined {
  if (!stream) {
    return undefined;
  }
  const source = microphonePipelines.get(stream)?.source ?? stream;
  return source.getAudioTracks()[0];
}

/** Ajusta o ganho sem reabrir o microfone. `false` se o stream não tem ganho. */
export function updateMicrophoneGain(
  stream: MediaStream,
  percent: number,
): boolean {
  const pipeline = microphonePipelines.get(stream);
  pipeline?.setPercent(percent);
  return pipeline !== undefined;
}

/**
 * Aplica o ganho do microfone (0-200%) via Web Audio. Retorna o stream original
 * quando o ganho é 100% ou quando Web Audio não está disponível. Ao parar a faixa
 * processada, as faixas originais e o contexto de áudio são encerrados juntos.
 * `always` mantém o grafo mesmo em 100%.
 */
export function applyMicrophoneGain(
  source: MediaStream,
  percent: number,
  { always = false }: { always?: boolean } = {},
): MediaStream {
  const Ctor = resolveAudioContextCtor();
  if ((percent === 100 && !always) || !Ctor) {
    return source;
  }

  try {
    const context = new Ctor();
    const input = context.createMediaStreamSource(source);
    const gain = context.createGain();
    const setPercent = (value: number) => {
      gain.gain.value = Math.max(0, value) / 100;
    };
    setPercent(percent);
    const destination = context.createMediaStreamDestination();
    input.connect(gain);
    gain.connect(destination);

    const processed = destination.stream;
    const processedTrack = processed.getAudioTracks()[0];
    if (!processedTrack) {
      void context.close().catch(() => undefined);
      return source;
    }

    // Uma ligação telefônica ou a tela bloqueada pode suspender o contexto, e a
    // voz sairia muda até entrar de novo na chamada.
    const resume = () => {
      if (context.state !== "running" && context.state !== "closed") {
        void context.resume().catch(() => undefined);
      }
    };
    void context.resume().catch(() => undefined);
    context.addEventListener("statechange", resume);
    microphonePipelines.set(processed, { source, setPercent });

    const originalStop = processedTrack.stop.bind(processedTrack);
    processedTrack.stop = () => {
      originalStop();
      for (const track of source.getTracks()) {
        track.stop();
      }
      void context.close().catch(() => undefined);
    };
    return processed;
  } catch {
    return source;
  }
}

export function supportsOutputDeviceSelection(): boolean {
  return (
    typeof HTMLMediaElement !== "undefined" &&
    typeof (HTMLMediaElement.prototype as { setSinkId?: unknown }).setSinkId ===
      "function"
  );
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
}

export async function listAudioDevices(): Promise<{
  inputs: MediaDeviceOption[];
  outputs: MediaDeviceOption[];
  labelsHidden: boolean;
}> {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.mediaDevices?.enumerateDevices !== "function"
  ) {
    return { inputs: [], outputs: [], labelsHidden: false };
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const toOption = (device: MediaDeviceInfo, index: number, kind: string) => ({
    deviceId: device.deviceId,
    label: device.label || `${kind} ${index + 1}`,
  });
  const audioInputs = devices.filter((device) => device.kind === "audioinput");
  const audioOutputs = devices.filter(
    (device) => device.kind === "audiooutput",
  );

  return {
    inputs: audioInputs.map((device, index) =>
      toOption(device, index, translateForScreen("voiceVideoSettings.microphone")),
    ),
    outputs: audioOutputs.map((device, index) =>
      toOption(device, index, translateForScreen("audioDeviceList.soundOutput")),
    ),
    labelsHidden: audioInputs.length > 0 && audioInputs.every((d) => !d.label),
  };
}

/** Câmeras do aparelho. O nome só vem depois que a pessoa permite o uso da câmera. */
export async function listCameras(): Promise<MediaDeviceOption[]> {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.mediaDevices?.enumerateDevices !== "function"
  ) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === "videoinput" && device.deviceId)
    .map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `${translateForScreen("connect.camera")} ${index + 1}`,
    }));
}
