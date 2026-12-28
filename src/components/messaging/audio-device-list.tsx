"use client";

import { useEffect, useId, useState } from "react";
import { CompanionControls } from "@/components/messaging/companion/companion-controls";
import {
  listAudioDevices,
  listCameras,
  supportsOutputDeviceSelection,
  voicePrefsStore,
  type MediaDeviceOption,
} from "@/modules/settings/voice-settings";
import { useI18n } from "@/modules/i18n/i18n-provider";

export type AudioDeviceKind = "input" | "output" | "camera";

const PREF_BY_KIND = {
  input: "inputDeviceId",
  output: "outputDeviceId",
  camera: "cameraDeviceId",
} as const;

const TITLE_BY_KIND = {
  input: "voiceVideoSettings.microphone",
  output: "audioDeviceList.soundOutput",
  camera: "connect.camera",
} as const;

/** Aparelhos do tipo pedido; `null` até a primeira leitura. Segue o plugar e tirar. */
function useAudioDevices(kind: AudioDeviceKind): MediaDeviceOption[] | null {
  const [devices, setDevices] = useState<MediaDeviceOption[] | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      const listing =
        kind === "camera"
          ? listCameras()
          : listAudioDevices().then((result) =>
              kind === "input" ? result.inputs : result.outputs,
            );
      void listing
        .catch(() => [])
        .then((list) => {
          if (alive) {
            setDevices(list.filter((item) => item.deviceId !== "default"));
          }
        });
    };
    refresh();
    const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
    mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => {
      alive = false;
      mediaDevices?.removeEventListener?.("devicechange", refresh);
    };
  }, [kind]);

  return devices;
}

/** Escolha do microfone, da saída de áudio ou da câmera; durante a chamada vale na hora. */
export function AudioDeviceList({
  kind,
  inUse,
}: {
  kind: AudioDeviceKind;
  /** Aparelho em uso agora, quando o navegador informa. */
  inUse?: string | null;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const prefs = voicePrefsStore.useValue();
  const devices = useAudioDevices(kind);
  const selected = prefs[PREF_BY_KIND[kind]];
  const unsupported = kind === "output" && !supportsOutputDeviceSelection();
  const isSelectedMissing =
    selected !== "" &&
    devices !== null &&
    !devices.some((item) => item.deviceId === selected);

  return (
    <div role="group" aria-labelledby={titleId} className="min-w-0">
      <p
        id={titleId}
        className="px-2 py-1 text-xs font-semibold text-[var(--text-primary)]"
      >
        {t(TITLE_BY_KIND[kind])}
      </p>
      {unsupported ? (
        <p className="px-2 py-1 text-xs text-[var(--text-muted)]">
          {t("audioDeviceList.thisBrowserDoesNotLetYou")}
        </p>
      ) : (
        <ul>
          {[
            { deviceId: "", label: t("audioDeviceList.systemDefault") },
            ...(devices ?? []),
          ].map((device) => (
            <li key={device.deviceId || "padrao"}>
              <button
                type="button"
                aria-pressed={selected === device.deviceId}
                onClick={() =>
                  voicePrefsStore.update({ [PREF_BY_KIND[kind]]: device.deviceId })
                }
                className="flex min-h-8 w-full items-center rounded-md px-2 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--text-primary)]"
              >
                <span className="truncate">{device.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {isSelectedMissing && !unsupported ? (
        <p className="px-2 py-1 text-[11px] text-[var(--text-muted)]">
          {t("audioDeviceList.theDeviceYouChoseIsDisconnected")}
        </p>
      ) : null}
      {inUse ? (
        <p className="truncate px-2 py-1 text-[11px] text-[var(--text-muted)]">
          {t("audioDeviceList.inUse")} {inUse}
        </p>
      ) : null}
    </div>
  );
}

/** Painel da chamada para trocar de microfone, saída e câmera sem sair dela. */
export function CallAudioDevices({
  id,
  microphoneLabel,
}: {
  id: string;
  microphoneLabel: string | null;
}) {
  return (
    // Largura zero com mínimo de 100%: nome comprido não alarga o painel.
    <div
      id={id}
      className="mb-2 grid max-h-56 w-0 min-w-full touch-pan-y grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2 overflow-y-auto rounded-xl border border-white/15 bg-black/35 p-1.5"
    >
      <CompanionControls />
      <AudioDeviceList kind="input" inUse={microphoneLabel} />
      <AudioDeviceList kind="output" />
      <AudioDeviceList kind="camera" />
    </div>
  );
}
