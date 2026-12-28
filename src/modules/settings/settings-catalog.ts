import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";

// Catálogo das categorias de /conta (barra lateral estilo configurações de apps de chat).

export type SettingsSectionId =
  | "profile"
  | "portfolio"
  | "security"
  | "privacy"
  | "notifications"
  | "voice"
  | "appearance"
  | "accessibility"
  | "ai";

export interface SettingsSection {
  id: SettingsSectionId;
  label: TranslationKey;
  description: TranslationKey;
}

export interface SettingsGroup {
  id: string;
  label: TranslationKey | null;
  sections: ReadonlyArray<SettingsSection>;
}

export const SETTINGS_GROUPS: ReadonlyArray<SettingsGroup> = [
  {
    id: "account",
    label: null,
    sections: [
      {
        id: "profile",
        label: "settingsCatalog.myProfile",
        description: "settingsCatalog.identityProfileStyleAndSkills",
      },
      {
        id: "portfolio",
        label: "settingsCatalog.professionalProfile",
        description: "settingsCatalog.githubFeaturedRepositoriesAndSocialLinks",
      },
      {
        id: "security",
        label: "settingsCatalog.passwordAndSession",
        description: "settingsCatalog.changeYourPasswordAndSignOut",
      },
      {
        id: "privacy",
        label: "settingsCatalog.dataAndPrivacy",
        description: "settingsCatalog.privacyControlsJsonExportAndDeletion",
      },
      {
        id: "notifications",
        label: "notificationsBell.notifications",
        description: "settingsCatalog.chooseWhatAlertsYouAndMute",
      },
    ],
  },
  {
    id: "experience",
    label: "settingsCatalog.experience",
    sections: [
      {
        id: "voice",
        label: "settingsCatalog.voiceAndVideo",
        description: "settingsCatalog.microphoneCallVolumeAndSoundProcessing",
      },
      {
        id: "appearance",
        label: "account.appearanceAndEditor",
        description: "settingsCatalog.themeWallpaperLanguageAndCodeEditor",
      },
      {
        id: "accessibility",
        label: "settingsCatalog.accessibilityAndSounds",
        description: "settingsCatalog.textContrastMotionSoundsAndVibration",
      },
      {
        id: "ai",
        label: "lesson.tabTutor",
        description: "settingsCatalog.yourOwnKeysProvidersAndAssistant",
      },
    ],
  },
];

export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = "profile";

const ALL_SECTIONS: ReadonlyArray<SettingsSection> = SETTINGS_GROUPS.flatMap(
  (group) => group.sections,
);

export function isSettingsSectionId(
  value: unknown,
): value is SettingsSectionId {
  return ALL_SECTIONS.some((section) => section.id === value);
}

export function getSettingsSection(id: SettingsSectionId): SettingsSection {
  const found = ALL_SECTIONS.find((section) => section.id === id);
  if (!found) {
    throw new Error(`Seção de configurações desconhecida: ${id}`);
  }
  return found;
}

/** Lê a seção do hash da URL (`/conta#voice`); retorna o padrão quando inválido. */
export function parseSettingsHash(hash: string): SettingsSectionId {
  const raw = hash.replace(/^#/, "").trim().toLowerCase();
  return isSettingsSectionId(raw) ? raw : DEFAULT_SETTINGS_SECTION;
}
