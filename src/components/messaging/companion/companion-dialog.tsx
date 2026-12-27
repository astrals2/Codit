"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { QrCode } from "@/components/messaging/companion/qr-code";
import { Button } from "@/components/ui/button";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  COMPANION_ROUTE,
  formatCompanionCode,
} from "@/modules/messaging/companion/companion-protocol";
import type { CallCompanionSnapshot } from "@/modules/messaging/voice-call/voice-call-types";

function formatRemaining(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Countdown({ expiresAt }: { expiresAt: number }) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="text-xs text-[var(--text-muted)]">
      {t("connect.expiresIn", { time: formatRemaining(expiresAt - now) })}
    </p>
  );
}

/** Do código até o celular aprovado. Fechar aqui cancela o pareamento. */
export function CompanionDialog({
  companion,
  onApprove,
  onRetry,
  onClose,
}: {
  companion: CallCompanionSnapshot;
  onApprove: () => Promise<void>;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [approving, setApproving] = useState(false);
  useDialogA11y({ open: true, containerRef, onClose });

  const { phase, url, code, expiresAt, errorCode, endReason } = companion;
  const device = companion.deviceLabel || t("connect.unknownDevice");
  const isRequest = phase === "requested";

  async function approve() {
    setApproving(true);
    try {
      await onApprove();
    } finally {
      setApproving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center overflow-y-auto bg-black/55 px-4 py-4 sm:items-center">
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="codit-companion-title"
        className="w-full max-w-sm space-y-4 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 text-[var(--text-primary)] shadow-lg"
      >
        <h2
          id="codit-companion-title"
          className="font-display text-base font-semibold tracking-[-0.02em]"
        >
          {t(isRequest ? "connect.requestTitle" : "connect.title")}
        </h2>

        <div aria-live="polite" className="space-y-3 text-sm text-[var(--text-secondary)]">
          {phase === "creating" ? <p>{t("connect.creating")}</p> : null}
          {phase === "connecting" ? <p>{t("connect.connecting")}</p> : null}
          {isRequest ? <p>{t("connect.requestBody", { device })}</p> : null}
          {phase === "ended" || errorCode ? (
            <p className="text-[var(--status-error)]">
              {errorCode
                ? t(`connect.error.${errorCode}`)
                : t(`connect.end.${endReason ?? "failed"}`)}
            </p>
          ) : null}
        </div>

        {phase === "waiting" && url && code && expiresAt ? (
          <div className="space-y-3 text-sm text-[var(--text-secondary)]">
            <p>{t("connect.scan")}</p>
            <div className="flex justify-center">
              <QrCode value={url} label={t("connect.qrLabel")} />
            </div>
            <p>{t("connect.orCode", { address: `${new URL(url).host}${COMPANION_ROUTE}` })}</p>
            <p className="text-center font-mono text-2xl font-semibold tracking-[0.12em] text-[var(--text-primary)]">
              {formatCompanionCode(code)}
            </p>
            <Countdown expiresAt={expiresAt} />
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t(isRequest ? "connect.deny" : phase === "ended" ? "common.close" : "common.cancel")}
          </Button>
          {isRequest ? (
            <Button disabled={approving} onClick={() => void approve()}>
              {t("connect.allow")}
            </Button>
          ) : null}
          {phase === "ended" ? (
            <Button onClick={onRetry}>{t("connect.newCode")}</Button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
