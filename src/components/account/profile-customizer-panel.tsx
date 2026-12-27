"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { User } from "@supabase/supabase-js";
import { ProfileStyleSections } from "@/components/account/profile-style-sections";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import type {
  OctopyCompanionMood,
  ProfileAccentTheme,
  ProfileAvatarFrame,
  ProfileBackgroundPreset,
  ProfileBannerPreset,
  ProfileFontId,
  ProfileNameplatePreset,
  ProfileNameplateType,
  PublicDiscordBadge,
} from "@/lib/supabase/database.types";
import {
  findLanguageForSkill,
  SUGGESTED_PROFILE_SKILLS,
} from "@/modules/profiles/profile-themes";
import {
  formatDateTimePtBr,
  getUsernameChangeEligibility,
} from "@/modules/social/social-schemas";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface ProfileDraftState {
  fullName: string;
  username: string;
  headline: string;
  location: string;
  bio: string;
  githubUsername: string;
  linkedinUrl: string;
  websiteUrl: string;
  avatarUrl: string;
  avatarPath: string | null;
  bannerPath: string | null;
  backgroundPath: string | null;
  backgroundPreset: ProfileBackgroundPreset;
  backgroundOpacity: number;
  profileFont: ProfileFontId;
  bannerPreset: ProfileBannerPreset;
  accentTheme: ProfileAccentTheme;
  avatarFrame: ProfileAvatarFrame;
  octopyCompanion: OctopyCompanionMood;
  octopyStatusText: string;
  octopyStatusEmoji: string;
  octopyStatusGifUrl: string;
  nameplateType: ProfileNameplateType;
  nameplatePreset: ProfileNameplatePreset;
  nameplatePath: string | null;
  nameplateImageUrl: string;
  skills: string[];
  showEmail: boolean;
}

interface ProfileCustomizerPanelProps {
  bannerRequest?: number;
  draft: ProfileDraftState;
  currentUsername: string;
  usernameChangedAt: string | null;
  discordBadges?: readonly PublicDiscordBadge[];
  user: User;
  isSaving: boolean;
  isOnline: boolean;
  hasUnsavedChanges: boolean;
  error: string | null;
  message: string | null;
  onChangeDraft: (
    updater: (current: ProfileDraftState) => ProfileDraftState,
  ) => void;
  onUploadedTempPath?: (path: string) => void;
  onDiscard: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}

type CustomizerTab = "identity" | "style" | "skills";

const CUSTOMIZER_TABS: ReadonlyArray<{
  id: CustomizerTab;
  label: TranslationKey;
}> = [
  { id: "identity", label: "profileCustomizer.identityAndBio" },
  { id: "style", label: "profileCustomizer.profileStyle" },
  { id: "skills", label: "profileCustomizer.skills" },
];

function getGoogleAvatarFromUser(user: User): string | null {
  const metadata = user.user_metadata ?? {};
  const raw =
    typeof metadata.avatar_url === "string"
      ? metadata.avatar_url
      : typeof metadata.picture === "string"
        ? metadata.picture
        : "";
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function ProfileCustomizerPanel({
  bannerRequest = 0,
  draft,
  currentUsername,
  usernameChangedAt,
  discordBadges,
  user,
  isSaving,
  isOnline,
  hasUnsavedChanges,
  error,
  message,
  onChangeDraft,
  onUploadedTempPath,
  onDiscard,
  onSave,
}: ProfileCustomizerPanelProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<CustomizerTab>("identity");
  const [skillInput, setSkillInput] = useState("");
  const [handledBannerRequest, setHandledBannerRequest] = useState(0);
  const formRef = useRef<HTMLFormElement | null>(null);

  if (bannerRequest !== handledBannerRequest) {
    setHandledBannerRequest(bannerRequest);
    setActiveTab("style");
  }

  useEffect(() => {
    if (bannerRequest > 0) {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [bannerRequest]);
  const googleAvatarUrl = getGoogleAvatarFromUser(user);
  const trimmedGithub = draft.githubUsername.trim().replace(/^@+/, "");
  const usernameEligibility = getUsernameChangeEligibility(usernameChangedAt);
  const isUsernameLocked =
    Boolean(currentUsername) &&
    !usernameEligibility.canChange &&
    usernameEligibility.nextAllowedAt !== null;

  function addSkill(rawLabel: string) {
    const cleaned = rawLabel.trim();
    if (!cleaned || cleaned.length > 32) {
      return;
    }

    onChangeDraft((current) => {
      if (current.skills.length >= 12) {
        return current;
      }
      const exists = current.skills.some(
        (item) => item.toLowerCase() === cleaned.toLowerCase(),
      );
      if (exists) {
        return current;
      }
      return {
        ...current,
        skills: [...current.skills, cleaned],
      };
    });
    setSkillInput("");
  }

  function removeSkill(label: string) {
    onChangeDraft((current) => ({
      ...current,
      skills: current.skills.filter((item) => item !== label),
    }));
  }

  function toggleSuggestedSkill(label: string) {
    const exists = draft.skills.some(
      (item) => item.toLowerCase() === label.toLowerCase(),
    );
    if (exists) {
      onChangeDraft((current) => ({
        ...current,
        skills: current.skills.filter(
          (item) => item.toLowerCase() !== label.toLowerCase(),
        ),
      }));
    } else {
      addSkill(label);
    }
  }

  function handleSkillKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      addSkill(skillInput);
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={(event) => void onSave(event)}
      className="codit-panel space-y-6 p-5  sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)] sm:text-xl">
            {t("profileCustomizer.customizeProfile")}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            {t("profileCustomizer.seeYourChangesLiveOnThe")}
          </p>
        </div>

        {hasUnsavedChanges ? (
          <span className="inline-flex items-center rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary)]">
            {t("profileCustom.unsaved")}
          </span>
        ) : null}
      </div>

      {/* Navegação por abas curtas */}
      <div
        role="tablist"
        aria-label={t("profileCustomizer.customizationSections")}
        className="codit-no-scrollbar flex gap-1.5 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-1"
      >
        {CUSTOMIZER_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-10 shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors sm:flex-1 ${
                active
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] "
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t(tab.label)}
              {tab.id === "skills" ? ` (${draft.skills.length}/12)` : ""}
            </button>
          );
        })}
      </div>

      {activeTab === "identity" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="codit-profile-fullname"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("auth.fullNameLabel")}
            </label>
            <input
              id="codit-profile-fullname"
              type="text"
              required
              maxLength={120}
              value={draft.fullName}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  fullName: event.target.value,
                }))
              }
              placeholder={t("auth.fullNamePlaceholder")}
              className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="codit-profile-username"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("profileCustomizer.usernameInTheCoditCommunity")}
            </label>
            <div
              data-field-shell
              className={`flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] px-3.5 ${
                isUsernameLocked
                  ? "cursor-not-allowed bg-[var(--bg-elevated)]/60 opacity-80"
                  : "bg-[var(--bg-canvas)] focus-within:border-[var(--accent-primary)]"
              }`}
            >
              <span
                aria-hidden="true"
                className="pr-1 font-mono text-sm text-[var(--text-secondary)]"
              >
                @
              </span>
              <input
                id="codit-profile-username"
                type="text"
                maxLength={30}
                disabled={isUsernameLocked}
                value={isUsernameLocked ? currentUsername : draft.username}
                onChange={(event) =>
                  onChangeDraft((current) => ({
                    ...current,
                    username: event.target.value,
                  }))
                }
                placeholder={t("auth.username.placeholder")}
                className="w-full bg-transparent py-2.5 font-mono text-sm text-[var(--text-primary)] focus:outline-none disabled:cursor-not-allowed"
              />
            </div>
            {isUsernameLocked &&
            usernameEligibility.nextAllowedAt &&
            usernameEligibility.lastChangedAt ? (
              <p className="rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-primary)]">
                {t("profileCustomizer.lastChangedOn")}{" "}
                <strong>
                  {formatDateTimePtBr(usernameEligibility.lastChangedAt)}
                </strong>
                . {t("profileCustomizer.youCanChangeYour")}{" "}
                <code className="font-mono">{t("community.handle")}</code> {t("profileCustomizer.againOn")}{" "}
                <strong>
                  {formatDateTimePtBr(usernameEligibility.nextAllowedAt)}
                </strong>{" "}
                {t("profileCustomizer.missing")} {usernameEligibility.remainingDays}{" "}
                {usernameEligibility.remainingDays === 1 ? "dia" : "dias"}).
              </p>
            ) : usernameEligibility.isFirstDefinition ? (
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t("profileCustomizer.youCanSetItNow3")}
              </p>
            ) : (
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t("profileCustomizer.youCanChangeYourUsernameNow")}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="codit-profile-headline"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("profileCustomizer.titleCurrentFocus")}
            </label>
            <input
              id="codit-profile-headline"
              type="text"
              maxLength={120}
              value={draft.headline}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  headline: event.target.value,
                }))
              }
              placeholder={t("profileCustomizer.titlePlaceholder")}
              className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="codit-profile-location"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("profileCustomizer.locationOptional")}
            </label>
            <input
              id="codit-profile-location"
              type="text"
              maxLength={80}
              value={draft.location}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  location: event.target.value,
                }))
              }
              placeholder={t("profileCustomizer.eGSOPauloBrazil")}
              className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="codit-profile-github"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("profileCustomizer.githubUsernameWithout")}
            </label>
            <input
              id="codit-profile-github"
              type="text"
              maxLength={39}
              value={draft.githubUsername}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  githubUsername: event.target.value,
                }))
              }
              placeholder={t("profileCustomizer.eGOctopyDev")}
              className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="codit-profile-linkedin"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("profileCustomizer.linkedinUrlOptional")}
            </label>
            <input
              id="codit-profile-linkedin"
              type="url"
              maxLength={300}
              value={draft.linkedinUrl}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  linkedinUrl: event.target.value,
                }))
              }
              placeholder="https://linkedin.com/in/seu-perfil"
              className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label
              htmlFor="codit-profile-website"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t("profileCustomizer.websiteOrPortfolioOptional")}
            </label>
            <input
              id="codit-profile-website"
              type="url"
              maxLength={300}
              value={draft.websiteUrl}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  websiteUrl: event.target.value,
                }))
              }
              placeholder="https://seuportfolio.dev"
              className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="codit-profile-bio"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                {t("profileCustomizer.bioCareerGoal")}
              </label>
              <span className="text-[11px] text-[var(--text-secondary)]">
                {draft.bio.length}/500
              </span>
            </div>
            <textarea
              id="codit-profile-bio"
              rows={3}
              maxLength={500}
              value={draft.bio}
              onChange={(event) =>
                onChangeDraft((current) => ({
                  ...current,
                  bio: event.target.value,
                }))
              }
              placeholder={t("profileCustomizer.sayWhatYouAreBuildingWhat")}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <fieldset className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4 sm:grid-cols-3">
              <legend className="px-1 text-xs font-semibold text-[var(--text-primary)]">
                {t("profileCustomizer.statusGif")}
              </legend>
              <p className="text-xs text-[var(--text-secondary)] sm:col-span-3">
                {t("profileCustomizer.textEmojiAndPresenceAreUnder")}
              </p>
              <label className="space-y-1.5 text-xs font-medium text-[var(--text-primary)] sm:col-span-3">
                {t("profileCustomizer.smallGifGifLinkFromGiphy")}
                <input
                  type="url"
                  value={draft.octopyStatusGifUrl}
                  onChange={(event) =>
                    onChangeDraft((current) => ({
                      ...current,
                      octopyStatusGifUrl: event.target.value,
                    }))
                  }
                  placeholder="https://media.giphy.com/media/…/giphy.gif"
                  className="min-h-10 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </label>
            </fieldset>
          </div>

          <div className="sm:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={draft.showEmail}
                onChange={(event) =>
                  onChangeDraft((current) => ({
                    ...current,
                    showEmail: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
              />
              <span>{t("profileCustomizer.showMyEmailOnTheMain")}</span>
            </label>
          </div>
        </div>
      ) : activeTab === "style" ? (
        <ProfileStyleSections
          key={bannerRequest}
          initialSection={bannerRequest > 0 ? "banner" : "photo"}
          userId={user.id}
          draft={draft}
          discordBadges={discordBadges}
          googleAvatarUrl={googleAvatarUrl}
          trimmedGithub={trimmedGithub}
          isOnline={isOnline}
          onChangeDraft={onChangeDraft}
          onUploadedTempPath={onUploadedTempPath}
        />
      ) : activeTab === "skills" ? (
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {t("profileCustomizer.skillsTechnologies")} ({draft.skills.length}/12)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("profileCustomizer.knownTechnologiesGetTheirLanguageIcon")}
            </p>
          </div>

          {draft.skills.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {draft.skills.map((skill) => {
                const lang = findLanguageForSkill(skill);
                return (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-primary)]/40 bg-accent-soft/50 px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)]"
                  >
                    {lang ? <LanguageIcon language={lang} size={14} /> : null}
                    <span>{skill}</span>
                    <button
                      type="button"
                      aria-label={t("profileCustomizer.removeSkillSkill", { skill })}
                      onClick={() => removeSkill(skill)}
                      className="ml-1 rounded-full px-1 text-[var(--text-secondary)] transition-colors hover:bg-black/10 hover:text-[var(--text-primary)] dark:hover:bg-white/10"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              maxLength={32}
              value={skillInput}
              onChange={(event) => setSkillInput(event.target.value)}
              onKeyDown={handleSkillKeyDown}
              placeholder={t("profileCustomizer.addASkillEGPython")}
              className="min-h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="button"
              disabled={!skillInput.trim() || draft.skills.length >= 12}
              onClick={() => addSkill(skillInput)}
              className="min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t("profileCustomizer.add")}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_PROFILE_SKILLS.map((item) => {
              const active = draft.skills.some(
                (skill) => skill.toLowerCase() === item.label.toLowerCase(),
              );
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => toggleSuggestedSkill(item.label)}
                  disabled={!active && draft.skills.length >= 12}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/60 hover:text-[var(--text-primary)] disabled:opacity-45"
                  }`}
                >
                  {item.language ? (
                    <LanguageIcon language={item.language} size={13} />
                  ) : null}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
        >
          {error}
        </p>
      ) : null}

      {message ? (
        <p
          role="status"
          className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
        >
          {message}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2.5 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:justify-end">
        {hasUnsavedChanges ? (
          <button
            type="button"
            onClick={onDiscard}
            disabled={isSaving}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-60"
          >
            {t("profileCustomizer.discardChanges")}
          </button>
        ) : null}

        <button
          type="submit"
          disabled={isSaving || !isOnline}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving ? t("profileCustomizer.savingChanges") : t("profileCustom.save")}
        </button>
      </div>
    </form>
  );
}
