"use client";

import type { ReactNode } from "react";
import {
  getSettingsSection,
  SETTINGS_GROUPS,
  type SettingsSectionId,
} from "@/modules/settings/settings-catalog";
import { useI18n } from "@/modules/i18n/i18n-provider";

const ICON_PATHS: Record<SettingsSectionId, string> = {
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0",
  portfolio:
    "M4 8h16v11H4V8Zm5 0V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V8M4 13h16",
  security:
    "M12 3 5 6v5c0 4.5 3 8.2 7 10 4-1.8 7-5.5 7-10V6l-7-3Zm-1 11 5-5m-5 5-2-2",
  privacy:
    "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  notifications:
    "M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7Zm4 10a2 2 0 0 0 4 0",
  voice:
    "M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm-6-3a6 6 0 0 0 12 0m-6 6v3",
  appearance:
    "M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.6-1.3.2-2.5 1.6-2.5H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5Z",
  accessibility:
    "M12 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM5 8l7 1.5L19 8m-7 1.5V14m0 0-3 7m3-7 3 7",
  ai: "M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2M18 6l-2 2M8 16l-2 2m6-9 1.5 2.5L16 13l-2.5 1.5L12 17l-1.5-2.5L8 13l2.5-1.5L12 9Z",
};

function SectionIcon({ id }: { id: SettingsSectionId }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICON_PATHS[id]} />
    </svg>
  );
}

export function SettingsShell({
  activeSection,
  onSelectSection,
  unsavedSections = [],
  children,
}: {
  activeSection: SettingsSectionId;
  onSelectSection: (section: SettingsSectionId) => void;
  unsavedSections?: ReadonlyArray<SettingsSectionId>;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const active = getSettingsSection(activeSection);

  // Editar o perfil é uma tela própria, fora do menu de configurações.
  if (activeSection === "profile") {
    return (
      <div className="w-full min-w-0 space-y-4 sm:space-y-5">
        <header className="space-y-0.5 px-1">
          <h1 className="text-lg font-bold text-[var(--text-primary)] sm:text-xl">
            {t("publicProfile.editProfile")}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">{t(active.description)}</p>
        </header>
        {children}
      </div>
    );
  }

  return (
    <div className="grid w-full gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6">
      <nav
        aria-label={t("settingsShell.settingsCategories")}
        className="codit-no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:sticky lg:top-6 lg:mx-0 lg:max-h-[calc(100dvh-3rem)] lg:flex-col lg:gap-0.5 lg:self-start lg:overflow-y-auto lg:px-0 lg:pb-0"
      >
        {SETTINGS_GROUPS.map((group) => (
          <div
            key={group.id}
            className="flex shrink-0 gap-1 lg:block lg:space-y-0.5 lg:[&:not(:first-child)]:mt-3 lg:[&:not(:first-child)]:border-t lg:[&:not(:first-child)]:border-[var(--border-subtle)] lg:[&:not(:first-child)]:pt-3"
          >
            {group.label ? (
              <p className="hidden px-3 pb-1 text-[11px] font-semibold text-[var(--text-secondary)] lg:block">
                {t(group.label)}
              </p>
            ) : null}
            {group.sections
              .filter((section) => section.id !== "profile")
              .map((section) => {
              const isActive = section.id === activeSection;
              return (
                <button
                  key={section.id}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelectSection(section.id)}
                  className={`flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors lg:w-full ${
                    isActive
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                  }`}
                >
                  <SectionIcon id={section.id} />
                  <span className="whitespace-nowrap">{t(section.label)}</span>
                  {unsavedSections.includes(section.id) ? (
                    <span
                      role="img"
                      aria-label={t("profileCustom.unsaved")}
                      className="ml-auto h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="min-w-0 space-y-4 sm:space-y-5">
        <header className="space-y-0.5 px-1">
          <h1 className="text-lg font-bold text-[var(--text-primary)] sm:text-xl">
            {t(active.label)}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">{t(active.description)}</p>
        </header>
        {children}
      </div>
    </div>
  );
}
