"use client";

import { useState, useSyncExternalStore } from "react";
import { CallIcon } from "@/components/messaging/call-controls";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  buildDiagnosticsExport,
  classifyCallQuality,
  type CallQualityLevel,
} from "@/modules/messaging/voice-call/call-quality";
import type { VideoFlow } from "@/modules/messaging/voice-call/media-window";
import {
  readCallQualityPreset,
  subscribeCallQualityPreset,
  writeCallQualityPreset,
} from "@/modules/messaging/voice-call/quality-preference";
import { CALL_QUALITY_PRESETS } from "@/modules/messaging/voice-call/quality-presets";
import type {
  CallDiagnosticsSummary,
  PeerCallDiagnostics,
} from "@/modules/messaging/voice-call/voice-call-types";

const LEVEL_TONE: Record<CallQualityLevel, string> = {
  good: "text-[var(--status-success)]",
  unstable: "text-[var(--status-warning)]",
  weak: "text-[var(--status-error)]",
};

export function CallQualityButton({
  peers,
  hasWarning,
  isOpen,
  onToggle,
}: {
  peers: readonly PeerCallDiagnostics[];
  hasWarning: boolean;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const quality = classifyCallQuality(peers);
  const levelName = quality ? t(`call.quality.${quality.level}` as TranslationKey) : null;
  const label = levelName
    ? t("call.quality.button", { level: levelName.toLowerCase() })
    : t("call.quality.buttonUnknown");
  const tone = quality
    ? LEVEL_TONE[quality.level]
    : hasWarning
      ? "text-[var(--status-warning)]"
      : "text-white/70";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={isOpen}
      onClick={onToggle}
      className={`inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md px-1.5 text-xs font-medium hover:bg-white/15 ${tone}`}
    >
      <CallIcon name="signal" size={16} />
      {levelName}
    </button>
  );
}

function PresetPicker() {
  const { t } = useI18n();
  const preset = useSyncExternalStore(
    subscribeCallQualityPreset,
    readCallQualityPreset,
    () => "auto" as const,
  );
  return (
    <fieldset className="space-y-1.5">
      <legend className="pb-1 font-semibold text-white">{t("call.preset.label")}</legend>
      <div className="flex flex-wrap gap-1.5">
        {CALL_QUALITY_PRESETS.map((option) => (
          <label
            key={option}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-white/20 px-3 text-white/80 has-checked:border-[var(--accent-primary)] has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-[var(--accent-primary)] sm:min-h-9"
          >
            <input
              type="radio"
              name="codit-call-quality"
              value={option}
              checked={preset === option}
              onChange={() => writeCallQualityPreset(option)}
              className="sr-only"
            />
            {t(`call.preset.${option}` as TranslationKey)}
          </label>
        ))}
      </div>
      <p className="text-white/70">
        {t(`call.preset.${preset}Detail` as TranslationKey)} {t("call.preset.note")}
      </p>
    </fieldset>
  );
}

function describeFlow(flow: VideoFlow): string {
  const parts = [
    flow.width && flow.height ? `${flow.width}×${flow.height}` : null,
    flow.fps !== null ? `${Math.round(flow.fps)} fps` : null,
    `${flow.kbps} kbps`,
    flow.codec,
  ];
  return parts.filter(Boolean).join(" · ");
}

function FlowRow({ flow, isSent }: { flow: VideoFlow; isSent: boolean }) {
  const { t } = useI18n();
  const label = isSent
    ? flow.kind === "screen"
      ? t("call.diagnostics.sentScreen")
      : t("call.diagnostics.sentCamera")
    : flow.kind === "screen"
      ? t("call.diagnostics.receivedScreen")
      : t("call.diagnostics.receivedCamera");
  const limit =
    flow.limitation === "cpu"
      ? t("call.diagnostics.limitedCpu")
      : flow.limitation === "bandwidth"
        ? t("call.diagnostics.limitedBandwidth")
        : null;
  return (
    <div className="sm:col-span-2">
      <dt className="text-white/70">{label}</dt>
      <dd className="font-mono text-white">
        {describeFlow(flow)}
        {limit ? <span className="text-[var(--status-warning)]"> · {limit}</span> : null}
      </dd>
    </div>
  );
}

function PeerDetails({ peer }: { peer: PeerCallDiagnostics }) {
  const { t } = useI18n();
  const media = peer.media ?? null;
  const loss = media
    ? Math.max(media.sendLossPct ?? 0, media.receiveLossPct ?? 0)
    : peer.packetLossPct;
  const facts: [string, string][] = [
    [
      t("call.diagnostics.path"),
      t(peer.usingTurn ? "call.diagnostics.relayYes" : "call.diagnostics.relayNo", {
        type: peer.candidateType,
      }),
    ],
    [t("call.diagnostics.loss"), loss === null ? "—" : `${loss}%`],
    [t("call.diagnostics.latency"), peer.rttMs === null ? "—" : `${peer.rttMs} ms`],
    [t("call.diagnostics.jitter"), peer.jitterMs === null ? "—" : `${peer.jitterMs} ms`],
  ];
  if (media) {
    facts.push([
      t("call.diagnostics.rate"),
      t("call.diagnostics.rateValue", { sent: media.sendKbps, received: media.receiveKbps }),
    ]);
  }
  return (
    <li className="rounded-md border border-white/15 px-3 py-2">
      <p className="flex items-center justify-between gap-2">
        <span className="truncate font-semibold text-white">{peer.remoteLabel}</span>
        <span className="shrink-0 font-mono text-white/70">
          {peer.iceConnectionState} · {peer.connectionState}
        </span>
      </p>
      <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-white/70">{label}</dt>
            <dd className="font-mono text-white">{value}</dd>
          </div>
        ))}
        {media?.sent.map((flow) => <FlowRow key={`s-${flow.kind}`} flow={flow} isSent />)}
        {media?.received.map((flow) => (
          <FlowRow key={`r-${flow.kind}`} flow={flow} isSent={false} />
        ))}
      </dl>
    </li>
  );
}

/** Resumo em linguagem comum, escolha de qualidade e números técnicos da chamada. */
export function CallDiagnosticsPanel({
  diagnostics,
}: {
  diagnostics: CallDiagnosticsSummary | undefined;
}) {
  const { t } = useI18n();
  const canChoosePreset = useFeatureFlag("adaptiveCallQuality");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const peers = diagnostics?.peers ?? [];
  const quality = classifyCallQuality(peers);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(
        buildDiagnosticsExport(peers, {
          hasTurnConfigured: Boolean(diagnostics?.hasTurnConfigured),
          preset: canChoosePreset ? readCallQualityPreset() : null,
        }),
      );
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div
      role="region"
      aria-label={t("call.diagnostics.region")}
      className="space-y-3 rounded-lg border border-white/15 bg-black/35 p-3 text-xs text-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{t("call.diagnostics.title")}</p>
        <p
          className={
            diagnostics?.hasTurnConfigured
              ? "text-[var(--status-success)]"
              : "text-[var(--status-warning)]"
          }
        >
          {t(diagnostics?.hasTurnConfigured ? "call.diagnostics.turnOn" : "call.diagnostics.turnOff")}
        </p>
      </div>

      {diagnostics?.failureHint ? (
        <p role="status" className="text-[var(--status-warning)]">
          {diagnostics.failureHint}
        </p>
      ) : null}

      {quality ? (
        <ul className="space-y-1">
          {quality.reasons.length === 0 ? <li>{t("call.quality.allGood")}</li> : null}
          {quality.reasons.map((reason) => (
            <li key={reason}>{t(`call.quality.reason.${reason}` as TranslationKey)}</li>
          ))}
        </ul>
      ) : null}

      {canChoosePreset ? <PresetPicker /> : null}

      {peers.length === 0 ? (
        <p className="text-white/70">{t("call.diagnostics.waiting")}</p>
      ) : (
        <>
          <ul className="space-y-2">
            {peers.map((peer) => (
              <PeerDetails key={peer.remoteUserId} peer={peer} />
            ))}
          </ul>
          <p className="flex flex-wrap items-center gap-x-3">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-11 font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] sm:min-h-9"
            >
              {t("call.diagnostics.copy")}
            </button>
            <span role="status" className="text-white/70">
              {copyState === "copied" ? t("call.diagnostics.copied") : null}
              {copyState === "failed" ? t("call.diagnostics.copyFailed") : null}
            </span>
          </p>
        </>
      )}
    </div>
  );
}
