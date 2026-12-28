"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AuthHeaderControls,
  SettingsLink,
} from "@/components/auth/auth-header-controls";
import { useActivityLabel } from "@/components/profile/presence-indicators";
import { DailyGoalMiniRing } from "@/components/today/daily-goal-ring";
import { useDailyGoalSnapshot } from "@/components/today/use-daily-goal";
import {
  AudioDeviceList,
  type AudioDeviceKind,
} from "@/components/messaging/audio-device-list";
import type { DailyGoalSnapshot } from "@/modules/learning/daily-goal";
import { resolveNameplateVisual } from "@/components/social/user-nameplate-card";
import { UserAvatar } from "@/components/social/user-avatar";
import type { ProfileRow } from "@/lib/supabase/database.types";
import { useAuth } from "@/modules/auth/auth-provider";
import { useVoiceCall } from "@/modules/messaging/voice-call-provider";
import { usePresence } from "@/modules/profiles/presence-store";
import { voicePrefsStore } from "@/modules/settings/voice-settings";
import { useI18n } from "@/modules/i18n/i18n-provider";

const ICONS = {
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm-6-3a6 6 0 0 0 12 0m-6 6v3",
  headphones:
    "M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2Zm16 0a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2Z",
  chevron: "m6 9 6 6 6-6",
} as const;

function Icon({
  name,
  size = 17,
  slashed = false,
}: {
  name: keyof typeof ICONS;
  size?: number;
  slashed?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS[name]} />
      {slashed ? <path d="m4 4 16 16" /> : null}
    </svg>
  );
}

function DeviceControl({
  kind,
  active,
  label,
  menuLabel,
  onToggle,
  icon,
  open,
  onOpenChange,
  children,
}: {
  kind: AudioDeviceKind;
  active: boolean;
  label: string;
  menuLabel: string;
  onToggle: () => void;
  icon: keyof typeof ICONS;
  open: boolean;
  onOpenChange: (next: AudioDeviceKind | null) => void;
  children: ReactNode;
}) {
  const tone = active
    ? "text-[var(--status-error)]"
    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]";

  return (
    <div className="flex shrink-0 items-center">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={active}
        aria-label={label}
        title={label}
        className={`inline-flex h-8 w-7 items-center justify-center rounded-md transition-[background-color,transform] hover:bg-[var(--bg-canvas)] active:scale-90 ${tone}`}
      >
        <Icon name={icon} slashed={active} />
      </button>
      <button
        type="button"
        onClick={() => onOpenChange(open ? null : kind)}
        aria-expanded={open}
        aria-label={menuLabel}
        title={menuLabel}
        className="inline-flex h-8 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
      >
        <Icon name="chevron" size={12} />
      </button>
      {open ? children : null}
    </div>
  );
}

function DeviceMenu({
  kind,
  inUse,
}: {
  kind: AudioDeviceKind;
  inUse?: string | null;
}) {
  const { t } = useI18n();
  return (
    <div className="codit-glass-popover absolute bottom-full left-0 right-0 z-50 mb-2 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.7)]">
      <AudioDeviceList kind={kind} inUse={inUse} />
      <Link
        href="/conta#voice"
        className="mt-1 flex min-h-8 items-center rounded-md border-t border-[var(--border-subtle)] px-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
      >
        {t("sidebarUser.voiceSettings")}
      </Link>
    </div>
  );
}

export function SidebarUserPanelView({
  profile,
  profileHref,
  statusLine,
  goalSnapshot = null,
  muted,
  deafened,
  microphoneLabel = null,
  onToggleMute,
  onToggleDeafen,
}: {
  profile: ProfileRow;
  profileHref: string;
  statusLine: string | null;
  goalSnapshot?: DailyGoalSnapshot | null;
  muted: boolean;
  deafened: boolean;
  /** Microfone em uso na chamada; `null` fora dela. */
  microphoneLabel?: string | null;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
}) {
  const { t } = useI18n();
  const [openMenu, setOpenMenu] = useState<AudioDeviceKind | null>(null);
  const [failedPlateUrl, setFailedPlateUrl] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) {
      return;
    }
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openMenu]);

  const plate = resolveNameplateVisual({
    nameplateType: profile.nameplate_type,
    nameplatePreset: profile.nameplate_preset,
    nameplatePath: profile.nameplate_path,
    nameplateImageUrl: profile.nameplate_image_url,
  });
  const showImage =
    plate.mode === "image" && plate.imageUrl !== failedPlateUrl;
  const showPreset = !showImage && plate.mode !== "none" && plate.preset.id !== "none";
  const name = profile.full_name || t("community.studentFallback");

  return (
    <div
      ref={rootRef}
      className="relative isolate flex items-center gap-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
    >
      {showImage || showPreset ? (
        // Nameplate ocupa o painel inteiro; fica atrás do perfil e dos botões.
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[11px]"
        >
          {showImage && plate.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={plate.imageUrl}
              alt=""
              onError={() => setFailedPlateUrl(plate.imageUrl)}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className={`absolute inset-0 ${plate.preset.gradientClass}`} />
          )}
          {/* Véu: nome legível à esquerda, ícones legíveis à direita. */}
          <span className="absolute inset-0 bg-gradient-to-r from-[color-mix(in_srgb,var(--bg-elevated)_82%,transparent)] via-[color-mix(in_srgb,var(--bg-elevated)_30%,transparent)] to-[color-mix(in_srgb,var(--bg-elevated)_55%,transparent)]" />
        </span>
      ) : null}
      <Link
        href={profileHref}
        title={t("auth.goToProfile")}
        className="relative flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 transition-colors hover:bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)]"
      >
        <span className="relative">
          <UserAvatar
            userId={profile.id}
            name={name}
            username={profile.username}
            avatarUrl={profile.avatar_url}
            avatarPath={profile.avatar_path}
            size="sm"
            className="!h-8 !w-8 !rounded-full"
          />
        </span>
        <span className="relative min-w-0 leading-tight">
          <span className="block truncate text-[13px] font-semibold text-[var(--text-primary)]">
            {name}
          </span>
          <span className="block truncate text-[11px] text-[var(--text-secondary)]">
            {statusLine || profile.username}
          </span>
        </span>
      </Link>
      <DailyGoalMiniRing snapshot={goalSnapshot} />

      <DeviceControl
        kind="input"
        icon="mic"
        active={muted}
        label={muted ? t("sidebarUser.unmuteMicrophone") : t("sidebarUser.muteMicrophone")}
        menuLabel={t("sidebarUser.chooseMicrophone")}
        onToggle={onToggleMute}
        open={openMenu === "input"}
        onOpenChange={setOpenMenu}
      >
        <DeviceMenu kind="input" inUse={microphoneLabel} />
      </DeviceControl>
      <DeviceControl
        kind="output"
        icon="headphones"
        active={deafened}
        label={deafened ? t("sidebarUser.turnSoundOn") : t("sidebarUser.muteSound")}
        menuLabel={t("sidebarUser.chooseSoundOutput")}
        onToggle={onToggleDeafen}
        open={openMenu === "output"}
        onOpenChange={setOpenMenu}
      >
        <DeviceMenu kind="output" />
      </DeviceControl>
      <SettingsLink className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]" />
    </div>
  );
}

/** Rodapé da barra lateral: nameplate, presença, microfone, áudio e ajustes. */
export function SidebarUserPanel() {
  const { user, profile, isLoading } = useAuth();
  const { activeCall, toggleMute, toggleDeafen } = useVoiceCall();
  const prefs = voicePrefsStore.useValue();
  const presence = usePresence(user?.id);
  const { snapshot: goalSnapshot } = useDailyGoalSnapshot();
  const activityLabel = useActivityLabel(presence?.activity, presence?.activityKind);

  if (isLoading || !user || !profile) {
    return <AuthHeaderControls variant="sidebar" />;
  }

  // Fora de chamada os botões definem como você entra na próxima.
  const muted = activeCall
    ? activeCall.isMuted
    : prefs.joinMuted || prefs.joinDeafened;
  const deafened = activeCall ? activeCall.isDeafened : prefs.joinDeafened;

  return (
    <SidebarUserPanelView
      profile={profile}
      profileHref={
        profile.username
          ? `/comunidade/perfil?u=${encodeURIComponent(profile.username)}`
          : `/comunidade/perfil?id=${encodeURIComponent(user.id)}`
      }
      statusLine={
        [
          [presence?.emoji, presence?.text].filter(Boolean).join(" "),
          activityLabel,
        ]
          .filter(Boolean)
          .join(" · ") || null
      }
      goalSnapshot={goalSnapshot}
      muted={muted}
      deafened={deafened}
      microphoneLabel={activeCall?.microphoneLabel ?? null}
      onToggleMute={() => {
        if (activeCall) {
          toggleMute();
        } else {
          voicePrefsStore.update(
            muted
              ? { joinMuted: false, joinDeafened: false }
              : { joinMuted: true },
          );
        }
      }}
      onToggleDeafen={() => {
        if (activeCall) {
          toggleDeafen();
        } else {
          voicePrefsStore.update({ joinDeafened: !prefs.joinDeafened });
        }
      }}
    />
  );
}
