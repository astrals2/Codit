"use client";

import { useEffect, useRef } from "react";
import { CallIcon, type CallIconName } from "@/components/messaging/call-controls";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import type { CompanionGuestSnapshot } from "@/modules/messaging/companion/companion-guest";

/** A tela não pode apagar com a câmera em uso: o navegador pararia a captura. */
function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) {
      return;
    }
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const request = () => {
      if (document.visibilityState !== "visible") return;
      void navigator.wakeLock
        .request("screen")
        .then((next) => {
          if (released) void next.release();
          else lock = next;
        })
        .catch(() => undefined);
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

function MicrophoneLevel({ stream }: { stream: MediaStream }) {
  const { t } = useI18n();
  const meterRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const power = samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0);
      const level = Math.min(100, Math.round(Math.sqrt(power / samples.length) * 220));
      meterRef.current?.setAttribute("aria-valuenow", String(level));
      if (barRef.current) barRef.current.style.transform = `scaleX(${level / 100})`;
    }, 100);
    return () => {
      clearInterval(timer);
      void context.close().catch(() => undefined);
    };
  }, [stream]);

  return (
    <div
      ref={meterRef}
      role="meter"
      aria-label={t("connect.phone.level")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
      className="h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]"
    >
      <span
        ref={barRef}
        className="block h-full origin-left bg-[var(--status-success)]"
        style={{ transform: "scaleX(0)" }}
      />
    </div>
  );
}

function SourceButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: CallIconName;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-20 flex-1 flex-col items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
        active
          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
      }`}
    >
      <CallIcon name={icon} size={22} />
      <span className="text-center">{label}</span>
    </button>
  );
}

function usageKey(snapshot: CompanionGuestSnapshot): TranslationKey {
  const { usage } = snapshot;
  if (usage?.camera && usage.microphone) return "connect.phone.sendingBoth";
  if (usage?.camera) return "connect.phone.sendingCamera";
  if (usage?.microphone) return "connect.phone.sendingMicrophone";
  return "connect.phone.sendingNone";
}

/** Controles da câmera e do microfone, sempre à vista enquanto o celular está ligado. */
export function CompanionLive({
  callTitle,
  snapshot,
  onCamera,
  onFlip,
  onMicrophone,
  onDisconnect,
  onRestart,
}: {
  callTitle: string | null;
  snapshot: CompanionGuestSnapshot;
  onCamera: (on: boolean) => void;
  onFlip: () => void;
  onMicrophone: (on: boolean) => void;
  onDisconnect: () => void;
  onRestart: () => void;
}) {
  const { t } = useI18n();
  const previewRef = useRef<HTMLVideoElement | null>(null);
  const { phase, cameraStream, microphoneStream, facing, mediaError } = snapshot;
  const linked = phase === "connected" || phase === "reconnecting";
  useWakeLock(cameraStream !== null || microphoneStream !== null);

  useEffect(() => {
    if (previewRef.current) {
      previewRef.current.srcObject = cameraStream;
    }
  }, [cameraStream]);

  if (phase === "ended") {
    return (
      <section className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <p role="status" className="text-sm text-[var(--text-primary)]">
          {t(`connect.end.${snapshot.endReason ?? "closed"}`)}
        </p>
        <Button size="lg" className="w-full" onClick={onRestart}>
          {t("connect.phone.again")}
        </Button>
      </section>
    );
  }

  const status =
    phase === "waiting"
      ? callTitle
        ? t("connect.phone.waitingFor", { title: callTitle })
        : t("connect.phone.waiting")
      : t(`connect.phone.${phase}`);

  return (
    <section className="space-y-4">
      <div role="status" className="space-y-1 text-sm">
        <p className="font-medium text-[var(--text-primary)]">{status}</p>
        <p className="text-[var(--text-secondary)]">
          {linked ? t(usageKey(snapshot)) : t("connect.phone.notYet")}
        </p>
        {linked && snapshot.usage?.muted && microphoneStream ? (
          <p className="text-[var(--status-warning)]">{t("connect.phone.muted")}</p>
        ) : null}
        {snapshot.paused ? (
          <p className="text-[var(--status-warning)]">{t("connect.phone.paused")}</p>
        ) : null}
      </div>

      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)]">
        <video
          ref={previewRef}
          autoPlay
          playsInline
          muted
          aria-label={t("connect.phone.previewLabel")}
          className={`h-full w-full object-contain ${facing === "user" ? "-scale-x-100" : ""} ${cameraStream ? "" : "hidden"}`}
        />
        {cameraStream ? null : (
          <p className="text-sm text-[var(--text-secondary)]">{t("connect.phone.previewOff")}</p>
        )}
      </div>

      {microphoneStream ? <MicrophoneLevel stream={microphoneStream} /> : null}
      {mediaError ? (
        <p role="alert" className="text-sm text-[var(--status-error)]">
          {t(`connect.phone.media.${mediaError.source}.${mediaError.code}`)}
        </p>
      ) : null}

      <div className="flex gap-2">
        <SourceButton
          icon={cameraStream ? "camera" : "cameraOff"}
          active={cameraStream !== null}
          label={t(cameraStream ? "connect.phone.cameraOff" : "connect.phone.cameraOn")}
          onClick={() => onCamera(!cameraStream)}
        />
        {cameraStream ? (
          <SourceButton
            icon="flip"
            active={false}
            label={t("connect.phone.flip")}
            onClick={onFlip}
          />
        ) : null}
        <SourceButton
          icon={microphoneStream ? "mic" : "micOff"}
          active={microphoneStream !== null}
          label={t(microphoneStream ? "connect.phone.micOff" : "connect.phone.micOn")}
          onClick={() => onMicrophone(!microphoneStream)}
        />
      </div>

      <Button variant="danger" size="lg" className="w-full" onClick={onDisconnect}>
        {t("connect.disconnect")}
      </Button>
    </section>
  );
}
