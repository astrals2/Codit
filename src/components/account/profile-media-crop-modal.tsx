"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  computeCenteredCropRect,
  processProfileImage,
  type ProcessedProfileImage,
  type ProfileCropRect,
} from "@/modules/profiles/profile-media-processor";

export interface ProfileMediaCropModalProps {
  isOpen: boolean;
  slot: "avatar" | "banner";
  file: File | null;
  onCancel: () => void;
  onConfirm: (processed: ProcessedProfileImage) => Promise<void> | void;
}

export function ProfileMediaCropModal({
  isOpen,
  slot,
  file,
  onCancel,
  onConfirm,
}: ProfileMediaCropModalProps) {
  if (!isOpen || !file) {
    return null;
  }

  const fileKey = `${slot}:${file.name}:${file.size}:${file.lastModified}`;
  return (
    <ProfileMediaCropDialog
      key={fileKey}
      slot={slot}
      file={file}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

function ProfileMediaCropDialog({
  slot,
  file,
  onCancel,
  onConfirm,
}: {
  slot: "avatar" | "banner";
  file: File;
  onCancel: () => void;
  onConfirm: (processed: ProcessedProfileImage) => Promise<void> | void;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 1,
    h: 1,
  });
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(50);
  const [offsetY, setOffsetY] = useState(50);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useDialogA11y({ open: true, containerRef: dialogRef, onClose: onCancel });

  const previewUrl = useMemo(() => URL.createObjectURL(file), [file]);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const targetAspect = slot === "avatar" ? 1 : 3;

  function buildCropRect(): ProfileCropRect {
    const base = computeCenteredCropRect(
      naturalSize.w,
      naturalSize.h,
      targetAspect,
    );
    const width = Math.max(0.05, Math.min(1, base.width / zoom));
    const height = Math.max(0.05, Math.min(1, base.height / zoom));
    const maxOffsetX = Math.max(0, 1 - width);
    const maxOffsetY = Math.max(0, 1 - height);
    return {
      x: (offsetX / 100) * maxOffsetX,
      y: (offsetY / 100) * maxOffsetY,
      width,
      height,
    };
  }

  async function handleConfirm() {
    if (!file) {
      return;
    }
    setIsProcessing(true);
    setError(null);
    try {
      const cropRect = buildCropRect();
      const processed = await processProfileImage(file, slot, cropRect);
      await onConfirm(processed);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("profileMediaCrop.couldNotProcessTheImage"),
      );
    } finally {
      setIsProcessing(false);
    }
  }

  return (
    <div
      className="codit-safe-modal fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-xs"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isProcessing) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-crop-modal-title"
        tabIndex={-1}
        className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-[var(--text-primary)] shadow-xl sm:p-5"
      >
        <div className="space-y-1">
          <h3
            id="profile-crop-modal-title"
            className="text-base font-bold text-[var(--text-primary)]"
          >
            {slot === "avatar"
              ? t("profileCustom.crop.titleAvatar")
              : t("profileCustom.crop.titleBanner")}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {t("profileCustom.crop.subtitle")}
          </p>
        </div>

        {/* Viewport de pré-visualização com guia circular (avatar) ou 3:1 (banner) */}
        <div className="flex justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
          <div
            className={`relative overflow-hidden border-2 border-[var(--accent-primary)] bg-black/20 ${
              slot === "avatar"
                ? "h-48 w-48 rounded-full sm:h-56 sm:w-56"
                : "aspect-[3/1] w-full rounded-lg"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt=""
              onLoad={(event) => {
                const img = event.currentTarget;
                setNaturalSize({
                  w: img.naturalWidth || 1,
                  h: img.naturalHeight || 1,
                });
              }}
              className="h-full w-full object-cover transition-transform duration-75"
              style={{
                objectPosition: `${offsetX}% ${offsetY}%`,
                transform: `scale(${zoom})`,
                transformOrigin: `${offsetX}% ${offsetY}%`,
              }}
            />
          </div>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1 text-xs">
            <span className="flex items-center justify-between font-medium text-[var(--text-primary)]">
              <span>{t("profileCustom.crop.zoom")}</span>
              <span className="font-mono text-[var(--text-secondary)]">
                {zoom.toFixed(1)}x
              </span>
            </span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.1}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span className="flex items-center justify-between font-medium text-[var(--text-primary)]">
                <span>{t("profileCustom.crop.posX")}</span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {offsetX}%
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={offsetX}
                onChange={(event) => setOffsetX(Number(event.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="flex items-center justify-between font-medium text-[var(--text-primary)]">
                <span>{t("profileCustom.crop.posY")}</span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {offsetY}%
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={offsetY}
                onChange={(event) => setOffsetY(Number(event.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs font-medium text-[var(--status-error)]"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isProcessing}
            onClick={onCancel}
            className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-60"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => void handleConfirm()}
            className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {isProcessing
              ? t("profileCustom.crop.processing")
              : t("profileCustom.crop.apply")}
          </button>
        </div>
      </div>
    </div>
  );
}
