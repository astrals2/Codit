"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LinkedText } from "@/components/messaging/linked-text";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { getSupabaseClient } from "@/lib/supabase/client";
import { getSignedChatAttachmentUrl } from "@/modules/messaging/messaging-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

const viewerButtonClass =
  "inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-50";

function fileNameFor(storagePath: string | undefined, blob: Blob): string {
  const base = storagePath?.split("/").pop();
  if (base && /\.[a-z0-9]{2,5}$/i.test(base)) {
    return base;
  }
  const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "jpg";
  return `imagem-codit.${ext}`;
}

interface ImageViewerProps {
  open: boolean;
  url: string;
  alt: string;
  storagePath: string | undefined;
  onClose: () => void;
}

function ImageViewer({ open, url, alt, storagePath, onClose }: ImageViewerProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useDialogA11y({
    open,
    containerRef: dialogRef,
    onClose,
    initialFocusRef: closeRef,
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  async function fetchBlob(): Promise<Blob> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error("fetch failed");
    }
    return response.blob();
  }

  async function handleDownload() {
    setBusy(true);
    setNotice(null);
    try {
      const blob = await fetchBlob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileNameFor(storagePath, blob);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch {
      setNotice(t("chatImageAttachment.couldNotDownloadTheImage"));
    } finally {
      setBusy(false);
    }
  }

  async function handleShare() {
    setBusy(true);
    setNotice(null);
    try {
      const blob = await fetchBlob();
      const file = new File([blob], fileNameFor(storagePath, blob), {
        type: blob.type || "image/jpeg",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        await navigator.share({ url });
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setNotice(t("chatImageAttachment.couldNotShareTheImage"));
      }
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("chatImageAttachment.fullScreenImage")}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90"
      onClick={onClose}
    >
      <div
        className="absolute right-0 top-0 flex items-center gap-2 p-3"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className={viewerButtonClass}
          onClick={() => void handleDownload()}
          disabled={busy}
          aria-label={t("chatImageAttachment.downloadImage")}
          title={t("chatImageAttachment.download")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 21h14" />
          </svg>
        </button>
        {canShare ? (
          <button
            type="button"
            className={viewerButtonClass}
            onClick={() => void handleShare()}
            disabled={busy}
            aria-label={t("chatImageAttachment.shareImage")}
            title={t("lessonPlus.victory.share")}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
            </svg>
          </button>
        ) : null}
        <button
          ref={closeRef}
          type="button"
          className={viewerButtonClass}
          onClick={onClose}
          aria-label={t("common.close")}
          title={t("common.close")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={alt}
        onClick={(event) => event.stopPropagation()}
        className="max-h-full max-w-full object-contain p-2 pt-16"
      />
      {notice ? (
        <p
          role="status"
          className="absolute bottom-6 rounded-full bg-black/70 px-4 py-2 text-sm text-white"
        >
          {notice}
        </p>
      ) : null}
    </div>,
    document.body,
  );
}

export interface ChatImageAttachmentProps {
  storagePath?: string | undefined;
  caption: string;
}

export function ChatImageAttachment({
  storagePath,
  caption,
}: ChatImageAttachmentProps) {
  const { t } = useI18n();
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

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

  return (
    <div className="space-y-1.5">
      {signedUrl ? (
        <>
          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            aria-label={t("chatImageAttachment.openImageInFullScreen")}
            className="block cursor-zoom-in overflow-hidden rounded-xl border border-[var(--border-subtle)]/60 bg-black/10"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={signedUrl}
              alt={caption}
              loading="lazy"
              className="max-h-72 w-full max-w-xs rounded-xl object-cover"
            />
          </button>
          <ImageViewer
            open={viewerOpen}
            url={signedUrl}
            alt={caption}
            storagePath={storagePath}
            onClose={() => setViewerOpen(false)}
          />
        </>
      ) : failed || !storagePath ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)]/70 px-3 py-2 text-xs opacity-80">
          {t("chatImageAttachment.imageUnavailable")}
        </div>
      ) : (
        <div className="h-36 w-56 animate-pulse rounded-xl bg-black/15" />
      )}
      {caption ? (
        <p className="whitespace-pre-wrap break-words text-xs leading-relaxed opacity-90">
          <LinkedText text={caption} />
        </p>
      ) : null}
    </div>
  );
}
