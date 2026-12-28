"use client";

import type { KeyboardEvent } from "react";
import type {
  SandboxLanguage,
  SandboxVisibility,
} from "@/lib/supabase/database.types";
import {
  LANGUAGE_CATALOG,
  ORDERED_SANDBOX_LANGUAGES,
} from "@/modules/sandbox/language-catalog";
import { VISIBILITY_OPTIONS } from "@/components/account/project-studio/project-studio-types";
import { CopyPublicLinkButton } from "@/components/social/copy-public-link-button";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface ProjectStudioMetadataBarProps {
  title: string;
  description: string;
  language: SandboxLanguage;
  visibility: SandboxVisibility;
  isPinned: boolean;
  tags: string[];
  tagInput: string;
  repositoryUrl: string;
  liveUrl: string;
  isOwner: boolean;
  isCollaboratorMode: boolean;
  ownerUsername: string | null;
  showOptionalDetails: boolean;
  confirmTemplateSwap: boolean;
  metaFileName: string;
  /** Projeto salvo com visibilidade pública ou não listada: mostra "Copiar link público". */
  publicLinkProjectId?: string | null;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onSelectLanguage: (language: SandboxLanguage) => void;
  onVisibilityChange: (visibility: SandboxVisibility) => void;
  onToggleOptionalDetails: () => void;
  onTagInputChange: (value: string) => void;
  onTagKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onAddTag: (rawTag: string) => void;
  onRemoveTag: (tag: string) => void;
  onRepositoryUrlChange: (value: string) => void;
  onLiveUrlChange: (value: string) => void;
  onPinnedChange: (checked: boolean) => void;
  onRequestTemplate: () => void;
  onApplyTemplate: () => void;
  onCancelTemplateSwap: () => void;
}

export function ProjectStudioMetadataBar({
  title,
  description,
  language,
  visibility,
  isPinned,
  tags,
  tagInput,
  repositoryUrl,
  liveUrl,
  isOwner,
  isCollaboratorMode,
  ownerUsername,
  showOptionalDetails,
  confirmTemplateSwap,
  metaFileName,
  publicLinkProjectId = null,
  onTitleChange,
  onDescriptionChange,
  onSelectLanguage,
  onVisibilityChange,
  onToggleOptionalDetails,
  onTagInputChange,
  onTagKeyDown,
  onAddTag,
  onRemoveTag,
  onRepositoryUrlChange,
  onLiveUrlChange,
  onPinnedChange,
  onRequestTemplate,
  onApplyTemplate,
  onCancelTemplateSwap,
}: ProjectStudioMetadataBarProps) {
  const { t } = useI18n();
  return (
    <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 sm:px-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_170px_160px_auto] sm:items-center">
        <input
          id="codit-studio-title"
          aria-label={t("projectStudioMetadataBar.projectTitle")}
          type="text"
          required
          maxLength={120}
          readOnly={isCollaboratorMode}
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          placeholder={t("projectStudioMetadataBar.projectTitleEGBmiCalculator")}
          className="min-h-9 w-full min-w-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none read-only:opacity-80"
        />

        <select
          id="codit-studio-language"
          aria-label={t("projectStudioMetadataBar.projectLanguage")}
          disabled={isCollaboratorMode}
          value={language}
          onChange={(event) =>
            onSelectLanguage(event.target.value as SandboxLanguage)
          }
          className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none disabled:opacity-75"
        >
          {ORDERED_SANDBOX_LANGUAGES.map((langId) => {
            const item = LANGUAGE_CATALOG[langId];
            return (
              <option key={langId} value={langId}>
                {item.label} ({item.fileName})
              </option>
            );
          })}
        </select>

        <select
          id="codit-studio-visibility"
          aria-label={t("projectStudioMetadataBar.projectVisibility")}
          disabled={isCollaboratorMode}
          value={visibility}
          onChange={(event) =>
            onVisibilityChange(event.target.value as SandboxVisibility)
          }
          className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none disabled:opacity-75"
        >
          {VISIBILITY_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {t(option.labelKey)}
            </option>
          ))}
        </select>

        {isOwner ? (
          <button
            type="button"
            onClick={onToggleOptionalDetails}
            aria-expanded={showOptionalDetails}
            className={`inline-flex min-h-9 items-center justify-center rounded-md border px-3 py-1.5 text-xs transition-colors ${
              showOptionalDetails
                ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            {showOptionalDetails ? t("projectStudioMetadataBar.hideDetails") : t("studio.mobile.details")}
          </button>
        ) : (
          <span className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
            {t("projectStudioMetadataBar.owner")} {ownerUsername ? `@${ownerUsername}` : "colega"}
          </span>
        )}
      </div>

      {publicLinkProjectId ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <CopyPublicLinkButton projectId={publicLinkProjectId} />
        </div>
      ) : null}

      {showOptionalDetails ? (
        <div className="mt-2.5 space-y-3 border-t border-[var(--border-subtle)] pt-2.5">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="codit-studio-description"
                className="block font-mono text-[11px] text-[var(--text-muted)]"
              >
                {t("projectStudioMetadataBar.shortDescription")}
              </label>
              <input
                id="codit-studio-description"
                type="text"
                maxLength={500}
                value={description}
                onChange={(event) => onDescriptionChange(event.target.value)}
                placeholder={t("projectStudioMetadataBar.whatDoesThisProjectDoAnd")}
                className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="codit-studio-tag-input"
                className="block font-mono text-[11px] text-[var(--text-muted)]"
              >
                Tags ({tags.length}/6)
              </label>
              <div className="flex gap-2">
                <input
                  id="codit-studio-tag-input"
                  type="text"
                  maxLength={24}
                  value={tagInput}
                  onChange={(event) => onTagInputChange(event.target.value)}
                  onKeyDown={onTagKeyDown}
                  placeholder={t("projectStudioMetadataBar.eGFrontendAlgorithm")}
                  className="min-h-9 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!tagInput.trim() || tags.length >= 6}
                  onClick={() => onAddTag(tagInput)}
                  className="min-h-9 shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
                >
                  + Tag
                </button>
              </div>
              {tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
                    >
                      <span>#{tag}</span>
                      <button
                        type="button"
                        aria-label={t("projectStudioMetadataBar.removeTagTag", { tag })}
                        onClick={() => onRemoveTag(tag)}
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="codit-studio-repo"
                className="block font-mono text-[11px] text-[var(--text-muted)]"
              >
                {t("projectStudioMetadataBar.githubRepository")}
              </label>
              <input
                id="codit-studio-repo"
                type="url"
                maxLength={300}
                value={repositoryUrl}
                onChange={(event) => onRepositoryUrlChange(event.target.value)}
                placeholder="https://github.com/usuario/projeto"
                className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="codit-studio-live"
                className="block font-mono text-[11px] text-[var(--text-muted)]"
              >
                Demo / deploy
              </label>
              <input
                id="codit-studio-live"
                type="url"
                maxLength={300}
                value={liveUrl}
                onChange={(event) => onLiveUrlChange(event.target.value)}
                placeholder="https://meu-projeto.vercel.app"
                className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(event) => onPinnedChange(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
              />
              <span>{t("projectStudioMetadataBar.pinProjectToTheTopOf")}</span>
            </label>

            {confirmTemplateSwap ? (
              <div className="flex items-center gap-1.5 font-mono text-[11px]">
                <span className="text-[var(--accent-primary)]">
                  {t("projectStudioMetadataBar.replaceTheCodeWithTheTemplate")}
                </span>
                <button
                  type="button"
                  onClick={onApplyTemplate}
                  className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent-primary)]"
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={onCancelTemplateSwap}
                  className="rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[var(--text-secondary)]"
                >
                  {t("projectStudioMetadataBar.no")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onRequestTemplate}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {t("projectStudioMetadataBar.restoreTemplate")} ({metaFileName})
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
