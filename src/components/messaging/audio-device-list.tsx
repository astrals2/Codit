"use client";

import { useEffect, useId, useState } from "react";
import { CompanionControls } from "@/components/messaging/companion/companion-controls";
import {
  listAudioDevices,
  supportsOutputDeviceSelection,
  voicePrefsStore,
  type AudioDeviceOption,
} from "@/modules/settings/voice-settings";
import { useI18n } from "@/modules/i18n/i18n-provider";

export type AudioDeviceKind = "input" | "output";

/** Aparelhos de áudio; `null` até a primeira leitura. Segue o plugar e tirar. */
function useAudioDevices(kind: AudioDeviceKind): AudioDeviceOption[] | null {
  const [devices, setDevices] = useState<AudioDeviceOption[] | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void listAudioDevices()
        .then((result) => (kind === "input" ? result.inputs : result.outputs))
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

/** Escolha do microfone ou da saída de áudio; durante a chamada vale na hora. */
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
  const selected =
    kind === "input" ? prefs.inputDeviceId : prefs.outputDeviceId;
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
        {kind === "input" ? t("connect.microphone") : t("audioDeviceList.soundOutput")}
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
                  voicePrefsStore.update(
                    kind === "input"
                      ? { inputDeviceId: device.deviceId }
                      : { outputDeviceId: device.deviceId },
                  )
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

/** Painel da chamada para trocar de microfone e de saída sem sair dela. */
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
    </div>
  );
}
