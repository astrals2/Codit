"use client";

import dynamic from "next/dynamic";
import { useId, useState } from "react";
import { importWithRetry } from "@/lib/lazy-import";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { useVoiceCall } from "@/modules/messaging/voice-call-provider";
import type {
  CallCompanionSnapshot,
  CallMediaSource,
} from "@/modules/messaging/voice-call/voice-call-types";

const CompanionDialog = dynamic(
  () =>
    importWithRetry(() => import("@/components/messaging/companion/companion-dialog")).then(
      (module) => module.CompanionDialog,
    ),
  { ssr: false },
);

const ITEM =
  "flex min-h-8 w-full items-center rounded-md px-2 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60";

function SourceChoice({
  kind,
  companion,
  onSelect,
}: {
  kind: "camera" | "microphone";
  companion: CallCompanionSnapshot;
  onSelect: (source: CallMediaSource) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const current = kind === "camera" ? companion.cameraSource : companion.microphoneSource;
  const available = companion[kind];
  return (
    <div role="group" aria-labelledby={titleId} className="min-w-0">
      <p id={titleId} className="px-2 py-1 text-xs font-semibold text-[var(--text-primary)]">
        {t(`connect.${kind}`)}
      </p>
      {(["computer", "phone"] as const).map((source) => (
        <button
          key={source}
          type="button"
          aria-pressed={current === source}
          disabled={source === "phone" && !available}
          onClick={() => onSelect(source)}
          className={`${ITEM} aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--text-primary)]`}
        >
          {t(source === "phone" && !available ? "connect.phoneOff" : `connect.${source}`)}
        </button>
      ))}
    </div>
  );
}

/** Seção "celular" do painel de aparelhos da chamada. */
export function CompanionControls() {
  const { t } = useI18n();
  const enabled = useFeatureFlag("coditConnect");
  const {
    activeCall,
    connectCompanion,
    approveCompanion,
    disconnectCompanion,
    selectCallSource,
  } = useVoiceCall();
  const [opening, setOpening] = useState(false);

  if (!enabled || !activeCall) {
    return null;
  }

  const companion = activeCall.companion;
  const linked = companion?.phase === "connected" || companion?.phase === "reconnecting";
  const device = companion?.deviceLabel || t("connect.unknownDevice");
  // Quem encerrou de propósito não precisa de um diálogo explicando.
  const showsDialog =
    companion !== null &&
    !linked &&
    !(companion.phase === "ended" && companion.deviceLabel !== null && !companion.errorCode);

  async function open() {
    setOpening(true);
    try {
      await connectCompanion();
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="col-span-full border-b border-white/15 pb-1.5">
      {linked && companion ? (
        <>
          <p role="status" className="px-2 py-1 text-xs text-[var(--text-secondary)]">
            {t(
              companion.phase === "connected" ? "connect.connected" : "connect.reconnecting",
              { device },
            )}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(["camera", "microphone"] as const).map((kind) => (
              <SourceChoice
                key={kind}
                kind={kind}
                companion={companion}
                onSelect={(source) => void selectCallSource(kind, source)}
              />
            ))}
          </div>
          {companion.microphoneSource === "phone" ? (
            <p className="px-2 py-1 text-[11px] text-[var(--text-muted)]">{t("connect.echo")}</p>
          ) : null}
          <button type="button" onClick={disconnectCompanion} className={ITEM}>
            {t("connect.disconnect")}
          </button>
        </>
      ) : (
        <>
          {companion?.phase === "ended" && !showsDialog ? (
            <p role="status" className="px-2 py-1 text-xs text-[var(--text-secondary)]">
              {t(`connect.end.${companion.endReason ?? "closed"}`)}
            </p>
          ) : null}
          <button type="button" disabled={opening} onClick={() => void open()} className={ITEM}>
            {t("connect.open")}
          </button>
        </>
      )}
      {showsDialog ? (
        <CompanionDialog
          companion={companion}
          onApprove={approveCompanion}
          onRetry={() => void open()}
          onClose={disconnectCompanion}
        />
      ) : null}
    </div>
  );
}
