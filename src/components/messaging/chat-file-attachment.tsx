"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { downloadFromUrl } from "@/modules/downloads/download-manager";
import { formatChatFileSize } from "@/modules/messaging/messaging-schemas";
import { getSignedChatAttachmentUrl } from "@/modules/messaging/messaging-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface ChatFileAttachmentProps {
  storagePath?: string | undefined;
  filename: string;
  fileSize?: number | undefined;
  isOwn?: boolean;
}

function getExtensionBadge(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) {
    return "ARQ";
  }
  return filename.slice(dot + 1, dot + 6).toUpperCase();
}

export function ChatFileAttachment({
  storagePath,
  filename,
  fileSize,
  isOwn = false,
}: ChatFileAttachmentProps) {
  const { t } = useI18n();
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!storagePath) {
      return;
    }
    let cancelled = false;
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    void getSignedChatAttachmentUrl(storagePath, client)
      .then((url) => {
        if (!cancelled) {
          if (url) {
            setSignedUrl(url);
          } else {
            setFailed(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [storagePath]);

  const badge = getExtensionBadge(filename);
  const formattedSize = formatChatFileSize(fileSize);

  return (
    <div
      className={`flex min-w-[210px] max-w-xs items-center gap-3 rounded-xl border px-3 py-2.5 ${
        isOwn
          ? "border-white/20 bg-black/15 text-[var(--accent-primary-fg)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold ${
          isOwn
            ? "bg-white/15 text-[var(--accent-primary-fg)]"
            : "bg-accent-soft text-[var(--accent-primary-hover)]"
        }`}
      >
        {badge}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold" title={filename}>
          {filename}
        </p>
        <p className="text-[11px] opacity-80">{formattedSize}</p>
        {signedUrl ? (
          <button
            type="button"
            onClick={() => void downloadFromUrl(signedUrl, filename)}
            className={`mt-1 inline-flex items-center text-[11px] font-semibold underline-offset-2 hover:underline ${
              isOwn ? "text-[var(--accent-primary-fg)]" : "text-[var(--accent-primary-hover)]"
            }`}
          >
            {t("chatFileAttachment.downloadFile")}
          </button>
        ) : failed || !storagePath ? (
          <span className="mt-1 inline-block text-[11px] opacity-75">
            {t("chatFileAttachment.fileUnavailable")}
          </span>
        ) : (
          <span className="mt-1 inline-block text-[11px] opacity-75">
            {t("chatFileAttachment.preparingLink")}
          </span>
        )}
      </div>
    </div>
  );
}
