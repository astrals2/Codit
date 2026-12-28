"use client";

import { PresenceGlyph } from "@/components/profile/presence-indicators";
import { StatusModal } from "@/components/profile/status-modal";
import { TitleBadge, TitlesModal } from "@/components/profile/titles";
import { useMyTitles } from "@/modules/profiles/titles";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ProfileCustomizerPanel,
  type ProfileDraftState,
} from "@/components/account/profile-customizer-panel";
import { AiAccountPanel } from "@/components/ai/ai-account-panel";
import { AppearanceInlinePanel } from "@/components/layout/appearance-menu";
import { NotificationPreferencesPanel } from "@/components/notifications/notification-preferences-panel";
import { AccessibilitySettingsPanel } from "@/components/settings/accessibility-settings-panel";
import { FeedbackSettingsPanel } from "@/components/settings/feedback-settings-panel";
import { PrivacyControlsPanel } from "@/components/settings/privacy-controls-panel";
import { SignInGate } from "@/components/ui/sign-in-gate";
import { SettingsShell } from "@/components/settings/settings-shell";
import { SettingsPanel } from "@/components/settings/settings-controls";
import { useSettingsSection } from "@/components/settings/use-settings-section";
import { VoiceVideoSettingsPanel } from "@/components/settings/voice-video-settings-panel";
import { SecurityPanel } from "@/components/account/security-panel";
import { ProfessionalProfilePanel } from "@/components/account/professional-profile-panel";
import { ProfileActivitySection } from "@/components/account/profile-activity-section";
import { PrivacyDataPanel } from "@/components/account/privacy-data-panel";
import { ProfileHeroCard } from "@/components/account/profile-hero-card";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  ProfileRow,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { DEFAULT_PROFILE_CUSTOMIZATION } from "@/modules/profiles/profile-themes";
import {
  removeProfileMediaPaths,
  saveProfileCustomization,
} from "@/modules/profiles/profile-media-service";
import { updateProfile } from "@/modules/profiles/profile-service";
import { listUserSandboxProjects } from "@/modules/sandbox/sandbox-project-service";
import { translateForScreen } from "@/modules/i18n/i18n-service";

export function AccountSignOutSection({
  onSignOut,
}: {
  onSignOut: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  async function handleConfirmSignOut() {
    setIsSigningOut(true);
    setSignOutError(null);
    try {
      await onSignOut();
    } catch (error) {
      setSignOutError(
        error instanceof Error
          ? error.message
          : t("account.couldNotSignYouOutTry"),
      );
      setIsSigningOut(false);
    }
  }

  return (
    <section
      aria-labelledby="account-sign-out-heading"
      className="codit-panel flex flex-col gap-3 px-4 py-5 sm:px-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2
            id="account-sign-out-heading"
            className="text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            {t("account.sessionOnThisDevice")}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {t("account.signOutOnThisDeviceYou")}
          </p>
        </div>

        {!confirming ? (
          <button
            type="button"
            onClick={() => {
              setSignOutError(null);
              setConfirming(true);
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-2 text-xs font-semibold text-[var(--status-error)] transition-colors hover:border-[var(--status-error)] hover:bg-[var(--status-error)]/15"
          >
            {t("privacyConsent.signOutButton")}
          </button>
        ) : null}
      </div>

      {confirming ? (
        <div
          role="group"
          aria-label={t("account.confirmSigningOut")}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-error)]/35 bg-[var(--status-error)]/5 px-3.5 py-3"
        >
          <p className="text-xs font-medium text-[var(--text-primary)]">
            {t("account.doYouWantToSignOut")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSigningOut}
              onClick={() => {
                setConfirming(false);
                setSignOutError(null);
              }}
              className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              disabled={isSigningOut}
              onClick={() => void handleConfirmSignOut()}
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--status-error)] px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSigningOut ? t("auth.signingOut") : t("account.confirmSignOut")}
            </button>
          </div>
        </div>
      ) : null}

      {signOutError ? (
        <p
          role="alert"
          className="text-xs font-medium text-[var(--status-error)]"
        >
          {signOutError}
        </p>
      ) : null}
    </section>
  );
}

export function AccountWorkspace() {
  const isOnline = useIsOnline();
  const {
    user,
    profile,
    isLoading,
    isConfigured,
    authError,
    refreshProfile,
    signOut,
  } = useAuth();
  const { t } = useI18n();
  const userId = user?.id ?? null;

  const [profileDraftOverride, setProfileDraftOverride] =
    useState<ProfileDraftState | null>(null);
  const [tempUploadedPaths, setTempUploadedPaths] = useState<string[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [projects, setProjects] = useState<SandboxProjectRow[]>([]);
  const [activeSection, setActiveSection] = useSettingsSection();
  const [bannerRequest, setBannerRequest] = useState(0);
  const [statusOpen, setStatusOpen] = useState(false);
  const [titlesOpen, setTitlesOpen] = useState(false);
  const titles = useMyTitles(user?.id ?? null);
  const activeTitle = titles.catalog.find(
    (item) => item.id === titles.progress?.active_title_id,
  );
  const recentTitles = (titles.progress?.unlocked ?? [])
    .slice(0, 4)
    .flatMap((entry) => {
      const title = titles.catalog.find((item) => item.id === entry.title_id);
      return title ? [<TitleBadge key={title.id} title={title} compact />] : [];
    });

  const baseProfileDraft = useMemo<ProfileDraftState>(() => {
    const metadataFullName =
      typeof user?.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : "";
    return {
      fullName: profile?.full_name ?? metadataFullName,
      username: profile?.username ?? "",
      headline: profile?.headline ?? "",
      location: profile?.location ?? "",
      bio: profile?.bio ?? "",
      githubUsername: profile?.github_username ?? "",
      linkedinUrl: profile?.linkedin_url ?? "",
      websiteUrl: profile?.website_url ?? "",
      avatarUrl: profile?.avatar_url ?? "",
      avatarPath: profile?.avatar_path ?? null,
      bannerPath: profile?.banner_path ?? null,
      backgroundPath: profile?.background_path ?? null,
      backgroundPreset:
        profile?.background_preset ??
        DEFAULT_PROFILE_CUSTOMIZATION.background_preset ??
        "none",
      backgroundOpacity:
        profile?.background_opacity ??
        DEFAULT_PROFILE_CUSTOMIZATION.background_opacity ??
        0.25,
      profileFont:
        profile?.profile_font ??
        DEFAULT_PROFILE_CUSTOMIZATION.profile_font ??
        "default",
      bannerPreset:
        profile?.banner_preset ?? DEFAULT_PROFILE_CUSTOMIZATION.banner_preset,
      accentTheme:
        profile?.accent_theme ?? DEFAULT_PROFILE_CUSTOMIZATION.accent_theme,
      avatarFrame:
        profile?.avatar_frame ?? DEFAULT_PROFILE_CUSTOMIZATION.avatar_frame,
      octopyCompanion:
        profile?.octopy_companion ??
        DEFAULT_PROFILE_CUSTOMIZATION.octopy_companion,
      octopyStatusText: profile?.octopy_status_text ?? "",
      octopyStatusEmoji: profile?.octopy_status_emoji ?? "",
      octopyStatusGifUrl: profile?.octopy_status_gif_url ?? "",
      nameplateType:
        profile?.nameplate_type ??
        DEFAULT_PROFILE_CUSTOMIZATION.nameplate_type ??
        "none",
      nameplatePreset:
        profile?.nameplate_preset ??
        DEFAULT_PROFILE_CUSTOMIZATION.nameplate_preset ??
        "none",
      nameplatePath: profile?.nameplate_path ?? null,
      nameplateImageUrl: profile?.nameplate_image_url ?? "",
      skills: profile?.skills ?? DEFAULT_PROFILE_CUSTOMIZATION.skills,
      showEmail:
        profile?.show_email ?? DEFAULT_PROFILE_CUSTOMIZATION.show_email,
    };
  }, [profile, user]);

  const activeDraft = profileDraftOverride ?? baseProfileDraft;

  const previewProfile = useMemo<ProfileRow | null>(() => {
    if (!user) {
      return null;
    }

    const baseRow: ProfileRow = profile ?? {
      id: user.id,
      email: user.email ?? "",
      full_name: baseProfileDraft.fullName || translateForScreen("community.studentFallback"),
      username: baseProfileDraft.username,
      username_changed_at: null,
      avatar_url: baseProfileDraft.avatarUrl || null,
      avatar_path: null,
      banner_path: null,
      background_path: null,
      background_preset: "none",
      background_opacity: 0.25,
      profile_font: "default",
      role: "student",
      bio: null,
      github_username: null,
      headline: null,
      location: null,
      website_url: null,
      linkedin_url: null,
      banner_preset: DEFAULT_PROFILE_CUSTOMIZATION.banner_preset,
      accent_theme: DEFAULT_PROFILE_CUSTOMIZATION.accent_theme,
      avatar_frame: DEFAULT_PROFILE_CUSTOMIZATION.avatar_frame,
      octopy_companion: DEFAULT_PROFILE_CUSTOMIZATION.octopy_companion,
      skills: [],
      show_email: false,
      created_at: user.created_at ?? new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (!profileDraftOverride) {
      return baseRow;
    }

    return {
      ...baseRow,
      full_name: activeDraft.fullName.trim() || baseRow.full_name,
      username:
        activeDraft.username.trim().replace(/^@+/, "") || baseRow.username,
      headline: activeDraft.headline.trim() || null,
      location: activeDraft.location.trim() || null,
      bio: activeDraft.bio.trim() || null,
      github_username: activeDraft.githubUsername.trim() || null,
      linkedin_url: activeDraft.linkedinUrl.trim() || null,
      website_url: activeDraft.websiteUrl.trim() || null,
      avatar_url: activeDraft.avatarUrl.trim() || null,
      avatar_path: activeDraft.avatarPath,
      banner_path: activeDraft.bannerPath,
      background_path: activeDraft.backgroundPath,
      background_preset: activeDraft.backgroundPreset,
      background_opacity: activeDraft.backgroundOpacity,
      profile_font: activeDraft.profileFont,
      banner_preset: activeDraft.bannerPreset,
      accent_theme: activeDraft.accentTheme,
      avatar_frame: activeDraft.avatarFrame,
      octopy_companion: activeDraft.octopyCompanion,
      octopy_status_text: profile?.octopy_status_text ?? null,
      octopy_status_emoji: profile?.octopy_status_emoji ?? null,
      octopy_status_gif_url: activeDraft.octopyStatusGifUrl || null,
      nameplate_type: activeDraft.nameplateType,
      nameplate_preset: activeDraft.nameplatePreset,
      nameplate_path: activeDraft.nameplatePath,
      nameplate_image_url: activeDraft.nameplateImageUrl.trim() || null,
      skills: activeDraft.skills,
      show_email: activeDraft.showEmail,
    };
  }, [activeDraft, baseProfileDraft, profile, profileDraftOverride, user]);

  useEffect(() => {
    if (!userId) {
      return;
    }

    let cancelled = false;

    async function fetchSummaryProjects(targetUserId: string) {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      try {
        const items = await listUserSandboxProjects(targetUserId, client);
        if (!cancelled) {
          setProjects(items);
        }
      } catch {
        // Métricas de projetos são complementares nesta página de perfil.
      }
    }

    void fetchSummaryProjects(userId);

    return () => {
      cancelled = true;
    };
  }, [userId]);

  function handleChangeDraft(
    updater: (current: ProfileDraftState) => ProfileDraftState,
  ) {
    setProfileError(null);
    setProfileMessage(null);
    setProfileDraftOverride((current) => updater(current ?? baseProfileDraft));
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) {
      return;
    }

    setProfileMessage(null);
    setProfileError(null);

    if (!isOnline) {
      setProfileError(
        t("account.youAreOfflineConnectToThe"),
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setProfileError(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setSavingProfile(true);
    try {
      const resolvedCurrentProfile = profile ?? (await refreshProfile());

      await updateProfile(
        userId,
        {
          fullName: activeDraft.fullName,
          username: activeDraft.username,
          headline: activeDraft.headline,
          location: activeDraft.location,
          bio: activeDraft.bio,
          githubUsername: activeDraft.githubUsername.replace(/^@+/, ""),
          linkedinUrl: activeDraft.linkedinUrl,
          websiteUrl: activeDraft.websiteUrl,
          avatarUrl: activeDraft.avatarPath ? "" : activeDraft.avatarUrl,
          bannerPreset: activeDraft.bannerPreset,
          accentTheme: activeDraft.accentTheme,
          avatarFrame: activeDraft.avatarFrame,
          octopyCompanion: activeDraft.octopyCompanion,
          skills: activeDraft.skills,
          showEmail: activeDraft.showEmail,
        },
        client,
        {
          currentProfile: resolvedCurrentProfile,
        },
      );

      const previousPaths = [
        resolvedCurrentProfile?.avatar_path,
        resolvedCurrentProfile?.banner_path,
        resolvedCurrentProfile?.background_path,
        resolvedCurrentProfile?.nameplate_path,
        ...tempUploadedPaths,
      ];

      await saveProfileCustomization(
        userId,
        {
          avatarPath: activeDraft.avatarPath,
          bannerPath: activeDraft.bannerPath,
          backgroundPath: activeDraft.backgroundPath,
          backgroundPreset: activeDraft.backgroundPreset,
          backgroundOpacity: activeDraft.backgroundOpacity,
          profileFont: activeDraft.profileFont,
          bannerPreset: activeDraft.bannerPreset,
          accentTheme: activeDraft.accentTheme,
          avatarFrame: activeDraft.avatarFrame,
          octopyCompanion: activeDraft.octopyCompanion,
          octopyStatusText: resolvedCurrentProfile?.octopy_status_text ?? "",
          octopyStatusEmoji: resolvedCurrentProfile?.octopy_status_emoji ?? "",
          octopyStatusGifUrl: activeDraft.octopyStatusGifUrl,
          updateOctopyStatus:
            activeDraft.octopyStatusGifUrl !==
            (resolvedCurrentProfile?.octopy_status_gif_url ?? ""),
          avatarUrl: activeDraft.avatarPath
            ? null
            : activeDraft.avatarUrl.trim() || null,
          updateAvatarUrl: true,
          nameplateType: activeDraft.nameplateType,
          nameplatePreset: activeDraft.nameplatePreset,
          nameplatePath:
            activeDraft.nameplateType === "image"
              ? activeDraft.nameplatePath
              : null,
          nameplateImageUrl:
            activeDraft.nameplateType === "image" && !activeDraft.nameplatePath
              ? activeDraft.nameplateImageUrl.trim() || null
              : null,
          updateNameplate: true,
          replacedMediaPaths: previousPaths,
        },
        client,
      );

      await refreshProfile();
      setTempUploadedPaths([]);
      setProfileDraftOverride(null);
      setProfileMessage(t("account.yourProfileChangesWereSaved"));
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? error.message
          : t("account.couldNotSaveYourProfile"),
      );
    } finally {
      setSavingProfile(false);
    }
  }

  if (isLoading) {
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-6xl items-center justify-center px-4 py-10">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
          <p className="text-sm text-[var(--text-secondary)]">
            {t("account.loadingYourCoditProfile")}
          </p>
        </div>
      </main>
    );
  }

  if (!user || !previewProfile) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <SignInGate
          headingLevel="h1"
          title={t("gate.account.title")}
          description={t(isConfigured ? "gate.account.detail" : "gate.account.notConfigured")}
          secondary={isConfigured ? undefined : { label: t("projects.gate.demo"), href: "/demo" }}
        />
      </main>
    );
  }

  return (
    <main className="flex w-full flex-col gap-4 px-4 py-6 sm:gap-5 sm:px-6 sm:py-8 lg:px-8">
      {authError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)] sm:text-sm"
        >
          <p className="min-w-0 flex-1">{authError}</p>
          <button
            type="button"
            onClick={() => void refreshProfile()}
            disabled={!isOnline}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
          >
            {t("common.retry")}
          </button>
        </div>
      ) : null}

      <SettingsShell
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        unsavedSections={profileDraftOverride !== null ? ["profile"] : []}
      >
        {activeSection === "profile" ? (
          <>
            <ProfileHeroCard
              profile={previewProfile}
              userEmail={user.email ?? ""}
              projects={projects}
              isEditingPreview={profileDraftOverride !== null}
              onEditBanner={() => setBannerRequest((current) => current + 1)}
              onEditStatus={() => setStatusOpen(true)}
              onOpenTitles={() => {
                titles.reload();
                setTitlesOpen(true);
              }}
              titleBadge={
                activeTitle ? <TitleBadge title={activeTitle} /> : null
              }
              recentTitles={recentTitles.length > 0 ? recentTitles : null}
              completedTracks={
                titles.progress?.metrics.tracks_completed ?? null
              }
              titlesCount={titles.progress?.unlocked.length ?? null}
              statusDot={
                <PresenceGlyph
                  size={20}
                  presence={
                    profile?.presence_pref === "invisible"
                      ? "offline"
                      : (profile?.presence_pref ?? "online")
                  }
                />
              }
            />

            {titlesOpen ? (
              <TitlesModal
                userId={user.id}
                catalog={titles.catalog}
                progress={titles.progress}
                isLoading={titles.isLoading}
                onClose={() => setTitlesOpen(false)}
                onChanged={() => {
                  titles.reload();
                  return refreshProfile();
                }}
              />
            ) : null}

            {statusOpen ? (
              <StatusModal
                userId={user.id}
                initialPresence={profile?.presence_pref ?? "online"}
                initialText={profile?.octopy_status_text ?? ""}
                initialEmoji={profile?.octopy_status_emoji ?? ""}
                onClose={() => setStatusOpen(false)}
                onSaved={refreshProfile}
              />
            ) : null}

            <div className="codit-panel flex flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-5">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
                  {t("account.aCodeStudioWithItsOwn")}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("account.createEditAndRunYourProjects")}
                </p>
              </div>
              <Link
                href="/projetos"
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-accent-soft px-4 py-2 text-xs font-semibold text-[var(--accent-primary-hover)] transition-colors hover:border-[var(--accent-primary)]"
              >
                {t("auth.session.openProjects")} ({projects.length})
              </Link>
            </div>

            <ProfileActivitySection userId={user.id} />

            <ProfileCustomizerPanel
              bannerRequest={bannerRequest}
              draft={activeDraft}
              currentUsername={profile?.username ?? ""}
              usernameChangedAt={profile?.username_changed_at ?? null}
              discordBadges={profile?.discord_badges}
              user={user}
              isSaving={savingProfile}
              isOnline={isOnline}
              hasUnsavedChanges={profileDraftOverride !== null}
              error={profileError}
              message={profileMessage}
              onChangeDraft={handleChangeDraft}
              onUploadedTempPath={(uploadedPath) =>
                setTempUploadedPaths((current) => [...current, uploadedPath])
              }
              onDiscard={() => {
                const client = getSupabaseClient();
                if (client && tempUploadedPaths.length > 0) {
                  void removeProfileMediaPaths(
                    user.id,
                    tempUploadedPaths,
                    client,
                  );
                }
                setTempUploadedPaths([]);
                setProfileDraftOverride(null);
                setProfileError(null);
                setProfileMessage(null);
              }}
              onSave={handleSaveProfile}
            />
          </>
        ) : null}

        {activeSection === "portfolio" ? (
          <ProfessionalProfilePanel userId={user.id} />
        ) : null}

        {activeSection === "security" ? (
          <>
            <SecurityPanel />
            <AccountSignOutSection onSignOut={signOut} />
          </>
        ) : null}

        {activeSection === "privacy" ? (
          <>
            <PrivacyControlsPanel
              onOpenProfile={() => setActiveSection("profile")}
            />
            <PrivacyDataPanel
              userId={user.id}
              profile={previewProfile}
              isOnline={isOnline}
              onRefreshProfile={refreshProfile}
              onSignOut={signOut}
            />
          </>
        ) : null}

        {activeSection === "notifications" ? (
          <SettingsPanel
            title={t("notificationsBell.notifications")}
            description={t("account.chooseWhatAlertsYouMuteConversations")}
          >
            <NotificationPreferencesPanel />
          </SettingsPanel>
        ) : null}

        {activeSection === "voice" ? <VoiceVideoSettingsPanel /> : null}

        {activeSection === "appearance" ? (
          <SettingsPanel
            title={t("account.appearanceAndEditor")}
            description={t("account.themeWallpaperLanguageAndCodeEditor")}
          >
            <AppearanceInlinePanel />
          </SettingsPanel>
        ) : null}

        {activeSection === "accessibility" ? (
          <>
            <AccessibilitySettingsPanel />
            <FeedbackSettingsPanel />
          </>
        ) : null}

        {activeSection === "ai" ? <AiAccountPanel /> : null}
      </SettingsShell>
    </main>
  );
}
