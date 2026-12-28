"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SecondaryButton,
  SelectRow,
  SettingsGroupTitle,
} from "@/components/settings/settings-controls";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";
import {
  listCameras,
  voicePrefsStore,
  type MediaDeviceOption,
} from "@/modules/settings/voice-settings";

type PreviewState = "off" | "starting" | "on";

/** Escolha da câmera e prévia que só esta pessoa vê. A câmera abre só pelo botão. */
export function CameraSettings() {
  const { t } = useI18n();
  const { cameraDeviceId } = voicePrefsStore.useValue();
  const [cameras, setCameras] = useState<MediaDeviceOption[] | null>(null);
  const [preview, setPreview] = useState<PreviewState>("off");
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** Cada pedido novo invalida o anterior: uma permissão tardia não reabre a câmera. */
  const requestRef = useRef(0);

  const refresh = useCallback(() => {
    void listCameras()
      .catch(() => [])
      .then(setCameras);
  }, []);

  const release = useCallback(() => {
    requestRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setPreview("off");
  }, [release]);

  useEffect(() => {
    refresh();
    const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
    mediaDevices?.addEventListener?.("devicechange", refresh);
    // Sair da aba ou minimizar desliga a prévia: nada de câmera aberta sem ninguém vendo.
    const onVisibility = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mediaDevices?.removeEventListener?.("devicechange", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      release();
    };
  }, [refresh, release, stop]);

  async function start(deviceId: string) {
    release();
    const request = requestRef.current;
    setError(null);
    setPreview("starting");
    try {
      const { acquireCameraVideoStream } = await import("@/modules/messaging/webrtc-media");
      const stream = await acquireCameraVideoStream(undefined, "user", deviceId);
      if (request !== requestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      stream.getVideoTracks()[0]?.addEventListener("ended", stop);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setPreview("on");
      // Com a permissão dada, o navegador passa a informar o nome das câmeras.
      refresh();
    } catch (cause) {
      if (request !== requestRef.current) return;
      stop();
      setError(cause instanceof Error ? cause.message : translateForScreen("cameraSettings.failed"));
    }
  }

  const isMissing =
    cameraDeviceId !== "" &&
    cameras !== null &&
    !cameras.some((camera) => camera.deviceId === cameraDeviceId);

  return (
    <>
      <SettingsGroupTitle>{t("connect.camera")}</SettingsGroupTitle>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-3">
          <SelectRow
            label={t("connect.camera")}
            value={isMissing ? "" : cameraDeviceId}
            description={isMissing ? t("audioDeviceList.theDeviceYouChoseIsDisconnected") : undefined}
            options={[
              { value: "", label: t("audioDeviceList.systemDefault") },
              ...(cameras ?? []).map((camera) => ({ value: camera.deviceId, label: camera.label })),
            ]}
            onChange={(next) => {
              voicePrefsStore.update({ cameraDeviceId: next });
              if (preview !== "off") void start(next);
            }}
          />
          {preview === "off" ? (
            <SecondaryButton onClick={() => void start(cameraDeviceId)}>
              {t("cameraSettings.test")}
            </SecondaryButton>
          ) : (
            <SecondaryButton onClick={stop}>{t("cameraSettings.stop")}</SecondaryButton>
          )}
          <p className="text-sm text-[var(--text-secondary)]">{t("cameraSettings.privacy")}</p>
        </div>
        <div className="codit-code-surface bg-[var(--bg-code)] relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-[var(--border-subtle)]">
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label={t("cameraSettings.previewLabel")}
            className={`h-full w-full -scale-x-100 object-cover ${preview === "on" ? "" : "invisible"}`}
          />
          {preview === "on" ? null : (
            <p role="status" className="absolute px-4 text-center text-sm text-[var(--text-secondary)]">
              {t(preview === "starting" ? "cameraSettings.starting" : "cameraSettings.off")}
            </p>
          )}
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-[var(--status-error)]">
          {error}
        </p>
      ) : null}
    </>
  );
}
