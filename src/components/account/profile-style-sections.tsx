"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { ProfileMediaCropModal } from "@/components/account/profile-media-crop-modal";
import type { ProfileDraftState } from "@/components/account/profile-customizer-panel";
import { UserNameplateCard } from "@/components/social/user-nameplate-card";
import { emitProblemToast } from "@/lib/app-toast";
import { createProblemDetails } from "@/lib/problem-details";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { PublicDiscordBadge } from "@/lib/supabase/database.types";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  PROFILE_FONT_IDS,
  PROFILE_FONTS,
  type ProfileFontCategory,
} from "@/modules/profiles/profile-fonts";
import {
  processProfileImage,
  snapshotProfileImageFile,
  type ProcessedProfileImage,
  type ProfileMediaSlot,
} from "@/modules/profiles/profile-media-processor";
import { uploadProfileMedia } from "@/modules/profiles/profile-media-service";
import {
  CURATED_AVATAR_PRESETS,
  OCTOPY_COMPANION_IDS,
  OCTOPY_COMPANION_OPTIONS,
  PROFILE_ACCENT_IDS,
  PROFILE_ACCENT_THEMES,
  PROFILE_AVATAR_FRAME_IDS,
  PROFILE_AVATAR_FRAMES,
  PROFILE_BANNER_IDS,
  PROFILE_BANNERS,
  PROFILE_NAMEPLATE_PRESET_IDS,
  PROFILE_NAMEPLATE_PRESETS,
} from "@/modules/profiles/profile-themes";
import { WALLPAPER_PRESETS } from "@/modules/theme/appearance-catalog";
import { useFeatureFlag } from "@/lib/use-feature-flag";

type StyleSubSection =
  | "photo"
  | "banner"
  | "background"
  | "nameplate"
  | "font"
  | "theme";

export interface ProfileStyleSectionsProps {
  initialSection?: StyleSubSection;
  userId: string;
  draft: ProfileDraftState;
  discordBadges?: readonly PublicDiscordBadge[];
  googleAvatarUrl: string | null;
  trimmedGithub: string;
  isOnline: boolean;
  onChangeDraft: (
    updater: (current: ProfileDraftState) => ProfileDraftState,
  ) => void;
  onUploadedTempPath?: (path: string) => void;
}

const FONT_CATEGORY_ORDER: readonly ProfileFontCategory[] = [
  "sans",
  "serif",
  "mono",
  "handwriting",
];

export function ProfileStyleSections({
  userId,
  draft,
  discordBadges,
  googleAvatarUrl,
  trimmedGithub,
  isOnline,
  onChangeDraft,
  onUploadedTempPath,
  initialSection = "photo",
}: ProfileStyleSectionsProps) {
  const { t } = useI18n();
  const [activeSection, setActiveSection] = useState<StyleSubSection>(initialSection);
  const [uploadingSlot, setUploadingSlot] = useState<ProfileMediaSlot | null>(
    null,
  );
  const [pendingCrop, setPendingCrop] = useState<{
    slot: "avatar" | "banner";
    file: File;
  } | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const backgroundInputRef = useRef<HTMLInputElement | null>(null);
  const nameplateInputRef = useRef<HTMLInputElement | null>(null);

  const nameplatesEnabled = useFeatureFlag("nameplates");
  const sectionTabs: ReadonlyArray<{ id: StyleSubSection; label: string }> = [
    { id: "photo", label: t("profileCustom.section.photo") },
    { id: "banner", label: t("profileCustom.section.banner") },
    { id: "background", label: t("profileCustom.section.background") },
    ...(nameplatesEnabled
      ? [{ id: "nameplate" as const, label: "Nameplate" }]
      : []),
    { id: "font", label: t("profileCustom.section.font") },
    { id: "theme", label: t("profileCustom.section.theme") },
  ];

  function notifyMediaError(title: string, detail: string, status: number) {
    emitProblemToast(
      createProblemDetails({
        type: "https://codit.app/problems/profile-media",
        title,
        detail,
        status,
      }),
    );
  }

  async function uploadProcessedToSlot(
    slot: ProfileMediaSlot,
    processed: ProcessedProfileImage,
  ) {
    if (!isOnline) {
      notifyMediaError(
        t("profileCustom.offlineUploadError"),
        t("profileCustom.offlineUploadError"),
        503,
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      notifyMediaError(
        t("publicProfile.supabaseIsNotConfigured"),
        t("profileStyleSections.supabaseClientUnavailable"),
        500,
      );
      return;
    }

    setUploadingSlot(slot);
    try {
      const { path } = await uploadProfileMedia(
        userId,
        slot,
        processed,
        client,
      );
      onUploadedTempPath?.(path);

      onChangeDraft((current) => {
        if (slot === "avatar") {
          return {
            ...current,
            avatarPath: path,
            avatarUrl: "",
          };
        }
        if (slot === "banner") {
          return {
            ...current,
            bannerPath: path,
          };
        }
        if (slot === "nameplate") {
          return {
            ...current,
            nameplateType: "image",
            nameplatePath: path,
            nameplateImageUrl: "",
          };
        }
        return {
          ...current,
          backgroundPath: path,
          backgroundPreset: "none",
        };
      });
    } catch (error) {
      notifyMediaError(
        t("profileStyleSections.imageUploadFailed"),
        error instanceof Error
          ? error.message
          : t("profileStyleSections.couldNotUploadTheImage"),
        400,
      );
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleFileSelect(
    slot: ProfileMediaSlot,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    if (!isOnline) {
      notifyMediaError(
        t("profileCustom.offlineUploadError"),
        t("profileCustom.offlineUploadError"),
        503,
      );
      return;
    }

    // Copia os bytes agora: o File original do seletor pode ficar ilegível
    // (NotReadableError) até o usuário confirmar o recorte.
    let stableFile: File;
    try {
      stableFile = await snapshotProfileImageFile(file, slot);
    } catch (error) {
      notifyMediaError(
        t("profileStyleSections.invalidImage"),
        error instanceof Error
          ? error.message
          : t("profileStyleSections.invalidImageFormatOrSize"),
        400,
      );
      return;
    }

    // GIF não passa pelo recorte: o canvas manteria só o primeiro quadro.
    if (
      (slot === "avatar" || slot === "banner") &&
      stableFile.type !== "image/gif"
    ) {
      setPendingCrop({ slot, file: stableFile });
      return;
    }

    // Background / Nameplate: strip EXIF and resize directly
    setUploadingSlot(slot);
    try {
      const processed = await processProfileImage(stableFile, slot);
      await uploadProcessedToSlot(slot, processed);
    } catch (error) {
      notifyMediaError(
        t("profileStyleSections.invalidImage"),
        error instanceof Error
          ? error.message
          : slot === "nameplate"
            ? t("profileStyleSections.couldNotProcessTheNameplateImage")
            : t("profileStyleSections.couldNotProcessTheBackgroundImage"),
        400,
      );
      setUploadingSlot(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Sub-abas: Foto · Banner · Fundo · Fonte · Tema */}
      <div
        role="tablist"
        aria-label={t("profileCustom.section.theme")}
        className="codit-no-scrollbar flex gap-1.5 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-1"
      >
        {sectionTabs.map((tab) => {
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(tab.id)}
              className={`min-h-9 shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-1 ${
                active
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. FOTO */}
      {activeSection === "photo" ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t("profileCustom.photo.title")}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("profileCustom.photo.hint")}
            </p>
          </div>

          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            aria-label={t("profileCustom.photo.upload")}
            onChange={(event) => void handleFileSelect("avatar", event)}
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={uploadingSlot !== null || !isOnline}
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {uploadingSlot === "avatar"
                ? t("profileCustom.photo.uploading")
                : t("profileCustom.photo.upload")}
            </button>

            {draft.avatarPath ? (
              <button
                type="button"
                onClick={() =>
                  onChangeDraft((current) => ({
                    ...current,
                    avatarPath: null,
                    avatarUrl: "",
                  }))
                }
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs font-semibold text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/15"
              >
                {t("profileCustom.photo.remove")}
              </button>
            ) : null}

            {googleAvatarUrl ? (
              <button
                type="button"
                onClick={() =>
                  onChangeDraft((current) => ({
                    ...current,
                    avatarPath: null,
                    avatarUrl: googleAvatarUrl,
                  }))
                }
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
              >
                {t("profileCustom.photo.useGoogle")}
              </button>
            ) : null}

            {trimmedGithub ? (
              <button
                type="button"
                onClick={() =>
                  onChangeDraft((current) => ({
                    ...current,
                    avatarPath: null,
                    avatarUrl: `https://avatars.githubusercontent.com/${encodeURIComponent(trimmedGithub)}`,
                  }))
                }
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
              >
                {t("profileCustom.photo.useGithub")}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() =>
                onChangeDraft((current) => ({
                  ...current,
                  avatarPath: null,
                  avatarUrl: "",
                }))
              }
              className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
            >
              {t("profileCustom.photo.useInitials")}
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {t("profileCustom.photo.presetsLabel")}
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {CURATED_AVATAR_PRESETS.map((preset) => {
                const selected =
                  !draft.avatarPath && draft.avatarUrl === preset.src;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onChangeDraft((current) => ({
                        ...current,
                        avatarPath: null,
                        avatarUrl: preset.src,
                      }))
                    }
                    className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-all ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-primary)]/30"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--accent-primary)]/60"
                    }`}
                  >
                    <OctopyBadge
                      size={36}
                      variant={preset.variant}
                      className="shrink-0 rounded-xl"
                    />
                    <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {preset.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* 2. BANNER */}
      {activeSection === "banner" ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t("profileCustom.banner.title")}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("profileCustom.banner.hint")}
            </p>
          </div>

          <input
            ref={bannerInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            aria-label={t("profileCustom.banner.upload")}
            onChange={(event) => void handleFileSelect("banner", event)}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploadingSlot !== null || !isOnline}
              onClick={() => bannerInputRef.current?.click()}
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {uploadingSlot === "banner"
                ? t("profileCustom.banner.uploading")
                : t("profileCustom.banner.upload")}
            </button>

            {draft.bannerPath ? (
              <>
                <span className="inline-flex items-center rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-primary)]">
                  {t("profileCustom.banner.customActive")}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeDraft((current) => ({
                      ...current,
                      bannerPath: null,
                    }))
                  }
                  className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs font-semibold text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/15"
                >
                  {t("profileCustom.banner.remove")}
                </button>
              </>
            ) : null}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {t("profileCustom.banner.presetsLabel")}
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {PROFILE_BANNER_IDS.map((bannerId) => {
                const banner = PROFILE_BANNERS[bannerId];
                const selected =
                  !draft.bannerPath && draft.bannerPreset === bannerId;
                return (
                  <button
                    key={bannerId}
                    type="button"
                    onClick={() =>
                      onChangeDraft((current) => ({
                        ...current,
                        bannerPath: null,
                        bannerPreset: bannerId,
                      }))
                    }
                    className={`group overflow-hidden rounded-lg border text-left transition-all ${
                      selected
                        ? "border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/35"
                        : "border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/60"
                    }`}
                  >
                    <div
                      className={`relative h-14 w-full ${banner.gradientClass}`}
                    >
                      <div
                        aria-hidden="true"
                        className={`absolute inset-0 opacity-80 ${banner.patternClass}`}
                      />
                    </div>
                    <div className="bg-[var(--bg-canvas)]/50 px-3 py-2">
                      <p className="text-xs font-bold text-[var(--text-primary)]">
                        {banner.label}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {banner.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* 3. FUNDO + OPACIDADE */}
      {activeSection === "background" ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t("profileCustom.background.title")}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("profileCustom.background.hint")}
            </p>
          </div>

          <input
            ref={backgroundInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            aria-label={t("profileCustom.background.upload")}
            onChange={(event) => void handleFileSelect("background", event)}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploadingSlot !== null || !isOnline}
              onClick={() => backgroundInputRef.current?.click()}
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {uploadingSlot === "background"
                ? t("profileCustom.background.uploading")
                : t("profileCustom.background.upload")}
            </button>

            {draft.backgroundPath ? (
              <button
                type="button"
                onClick={() =>
                  onChangeDraft((current) => ({
                    ...current,
                    backgroundPath: null,
                  }))
                }
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs font-semibold text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/15"
              >
                {t("profileCustom.background.remove")}
              </button>
            ) : null}
          </div>

          {/* Slider de opacidade */}
          <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3">
            <label
              htmlFor="codit-profile-bg-opacity"
              className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]"
            >
              <span>{t("profileCustom.background.opacityLabel")}</span>
              <span className="font-mono text-[var(--text-secondary)]">
                {Math.round(draft.backgroundOpacity * 100)}%
              </span>
            </label>
            <input
              id="codit-profile-bg-opacity"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(draft.backgroundOpacity * 100)}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  backgroundOpacity: Number(event.target.value) / 100,
                }))
              }
              className="w-full accent-[var(--accent-primary)]"
            />
            <p className="text-[11px] text-[var(--text-secondary)]">
              {t("profileCustom.background.contrastNote")}
            </p>
          </div>

          {/* Wallpapers prontos existentes */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {t("profileCustom.background.presetsLabel")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() =>
                  onChangeDraft((current) => ({
                    ...current,
                    backgroundPath: null,
                    backgroundPreset: "none",
                  }))
                }
                className={`rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition-all ${
                  !draft.backgroundPath && draft.backgroundPreset === "none"
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] ring-2 ring-[var(--accent-primary)]/30"
                    : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/60"
                }`}
              >
                {t("profileCustom.background.presetNone")}
              </button>

              {WALLPAPER_PRESETS.map((wp) => {
                const selected =
                  !draft.backgroundPath && draft.backgroundPreset === wp.id;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() =>
                      onChangeDraft((current) => ({
                        ...current,
                        backgroundPath: null,
                        backgroundPreset: wp.id,
                      }))
                    }
                    className={`overflow-hidden rounded-lg border text-left transition-all ${
                      selected
                        ? "border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/30"
                        : "border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/60"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className={`h-8 w-full ${wp.previewClass}`}
                    />
                    <div className="bg-[var(--bg-canvas)]/50 px-2.5 py-1.5">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {t(wp.label)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* 3.5. NAMEPLATE (Card de conversa / feed estilo Discord) */}
      {activeSection === "nameplate" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t("profileStyleSections.nameplateInConversationsAndCommunity")}
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                {t("profileStyleSections.styledBackgroundBehindYourCardIn")}
              </p>
            </div>
            {draft.nameplateType !== "none" ? (
              <button
                type="button"
                onClick={() =>
                  onChangeDraft((current) => ({
                    ...current,
                    nameplateType: "none",
                    nameplatePreset: "none",
                    nameplatePath: null,
                    nameplateImageUrl: "",
                  }))
                }
                className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {t("profileStyleSections.removeNameplate")}
              </button>
            ) : null}
          </div>

          {/* Pré-visualização ao vivo */}
          <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3">
            <p className="font-mono text-[11px] font-semibold text-[var(--text-muted)]">
              {t("profileStyleSections.previewInChatAndCommunity")}
            </p>
            <UserNameplateCard
              name={draft.fullName.trim() || "Estudante Codit"}
              username={draft.username.trim().replace(/^@+/, "") || "usuario"}
              avatarUrl={draft.avatarUrl.trim() || null}
              avatarPath={draft.avatarPath}
              badges={discordBadges}
              nameplateType={draft.nameplateType}
              nameplatePreset={draft.nameplatePreset}
              nameplatePath={draft.nameplatePath}
              nameplateImageUrl={draft.nameplateImageUrl.trim() || null}
              statusDot="online"
              statusLabel={
                draft.octopyStatusText.trim()
                  ? `${draft.octopyStatusEmoji.trim() ? `${draft.octopyStatusEmoji.trim()} ` : ""}${draft.octopyStatusText.trim()}`
                  : null
              }
              subtitle={
                draft.headline.trim() ||
                (draft.username.trim()
                  ? t("profileStyleSections.usernameStudyingOnCodit", { username: draft.username.trim().replace(/^@+/, "") })
                  : t("profileStyleSections.readyToCodeOnCodit"))
              }
              metaRight={
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {t("notificationsBell.justNow")}
                </span>
              }
              selected
            />
          </div>

          {/* Presets padrão do Codit */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {t("profileStyleSections.coditPresets")}
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {PROFILE_NAMEPLATE_PRESET_IDS.filter((id) => id !== "none").map(
                (presetId) => {
                  const meta = PROFILE_NAMEPLATE_PRESETS[presetId];
                  const selected =
                    draft.nameplateType === "preset" &&
                    draft.nameplatePreset === presetId;
                  return (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() =>
                        onChangeDraft((current) => ({
                          ...current,
                          nameplateType: "preset",
                          nameplatePreset: presetId,
                          nameplatePath: null,
                          nameplateImageUrl: "",
                        }))
                      }
                      className={`overflow-hidden rounded-xl border text-left transition-all ${
                        selected
                          ? "border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/35"
                          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div
                        aria-hidden="true"
                        className={`relative h-10 w-full overflow-hidden ${meta.gradientClass}`}
                      >
                        {meta.patternClass ? (
                          <div
                            className={`absolute inset-0 opacity-45 ${meta.patternClass}`}
                          />
                        ) : null}
                        <div
                          className="absolute inset-0"
                          style={{
                            background:
                              "linear-gradient(90deg, rgba(9, 10, 15, 0.58) 0%, transparent 72%)",
                          }}
                        />
                      </div>
                      <div className="bg-[var(--bg-canvas)]/55 px-2.5 py-2">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {meta.label}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">
                          {meta.description}
                        </p>
                      </div>
                    </button>
                  );
                },
              )}
            </div>
          </div>

          {/* Imagem customizada (somente upload) */}
          <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("profileStyleSections.customImageUpTo3Mb")}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {t("profileStyleSections.uploadAHorizontalPngJpegWebp")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={nameplateInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => void handleFileSelect("nameplate", event)}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={!isOnline || uploadingSlot !== null}
                  onClick={() => nameplateInputRef.current?.click()}
                  className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  {uploadingSlot === "nameplate"
                    ? t("chat.outbox.sending")
                    : t("profileStyleSections.uploadImage")}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 4. FONTE */}
      {activeSection === "font" ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t("profileCustom.font.title")}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("profileCustom.font.hint")}
            </p>
          </div>

          <div className="space-y-4">
            {FONT_CATEGORY_ORDER.map((category) => {
              const fontsInCategory = PROFILE_FONT_IDS.map(
                (id) => PROFILE_FONTS[id],
              ).filter((meta) => meta.category === category);
              if (fontsInCategory.length === 0) {
                return null;
              }
              return (
                <div key={category} className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {t(`profileCustom.font.category.${category}`)}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {fontsInCategory.map((font) => {
                      const selected = draft.profileFont === font.id;
                      return (
                        <button
                          key={font.id}
                          type="button"
                          onClick={() =>
                            onChangeDraft((current) => ({
                              ...current,
                              profileFont: font.id,
                            }))
                          }
                          className={`rounded-lg border p-3 text-left transition-all ${
                            selected
                              ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-primary)]/30"
                              : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--accent-primary)]/60"
                          }`}
                        >
                          <p
                            className="text-sm font-bold text-[var(--text-primary)]"
                            style={{ fontFamily: font.fontFamily }}
                          >
                            {font.label}
                          </p>
                          <p
                            className="mt-0.5 truncate text-xs text-[var(--text-secondary)]"
                            style={{ fontFamily: font.fontFamily }}
                          >
                            {font.sampleText}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 5. TEMA (Destaque, Moldura, Octopy) */}
      {activeSection === "theme" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t("profileCustom.theme.accentTitle")}
              </h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {PROFILE_ACCENT_IDS.map((themeId) => {
                  const theme = PROFILE_ACCENT_THEMES[themeId];
                  const selected = draft.accentTheme === themeId;
                  return (
                    <button
                      key={themeId}
                      type="button"
                      onClick={() =>
                        onChangeDraft((current) => ({
                          ...current,
                          accentTheme: themeId,
                        }))
                      }
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-all ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] ring-2 ring-[var(--accent-primary)]/30"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/60 hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 rounded-full border border-white/30"
                        style={{ backgroundColor: theme.swatchHex }}
                      />
                      <span className="truncate">{theme.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {t("profileCustom.theme.frameTitle")}
              </h3>
              <div className="flex flex-wrap gap-2">
                {PROFILE_AVATAR_FRAME_IDS.map((frameId) => {
                  const frame = PROFILE_AVATAR_FRAMES[frameId];
                  const selected = draft.avatarFrame === frameId;
                  return (
                    <button
                      key={frameId}
                      type="button"
                      onClick={() =>
                        onChangeDraft((current) => ({
                          ...current,
                          avatarFrame: frameId,
                        }))
                      }
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                        selected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 text-[var(--text-primary)] hover:border-[var(--accent-primary)]/60"
                      }`}
                    >
                      {frame.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t("profileCustom.theme.companionTitle")}
            </h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {OCTOPY_COMPANION_IDS.map((moodId) => {
                const mood = OCTOPY_COMPANION_OPTIONS[moodId];
                const selected = draft.octopyCompanion === moodId;
                return (
                  <button
                    key={moodId}
                    type="button"
                    onClick={() =>
                      onChangeDraft((current) => ({
                        ...current,
                        octopyCompanion: moodId,
                      }))
                    }
                    className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-all ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent-primary)]/30"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 hover:border-[var(--accent-primary)]/60"
                    }`}
                  >
                    <OctopyBadge
                      size={36}
                      variant={moodId}
                      className="shrink-0 rounded-xl"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[var(--text-primary)]">
                        {mood.label}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-secondary)]">
                        {mood.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      <ProfileMediaCropModal
        isOpen={pendingCrop !== null}
        slot={pendingCrop?.slot ?? "avatar"}
        file={pendingCrop?.file ?? null}
        onCancel={() => setPendingCrop(null)}
        onConfirm={async (processed) => {
          const targetSlot = pendingCrop?.slot ?? "avatar";
          setPendingCrop(null);
          await uploadProcessedToSlot(targetSlot, processed);
        }}
      />
    </div>
  );
}
