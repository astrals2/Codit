import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import type {
  AppColorMode,
  AppThemeId,
  WallpaperIntensity,
  WallpaperPresetId,
} from "@/lib/supabase/database.types";

export type WallpaperCategory = "original" | "tech" | "ambient" | "minimal";

export interface AppColorModeMeta {
  id: AppColorMode;
  label: TranslationKey;
  description: TranslationKey;
}

export interface AppThemeMeta {
  id: AppThemeId;
  label: TranslationKey;
  description: TranslationKey;
  swatchHex: string;
  secondaryHex: string;
}

export interface WallpaperPresetMeta {
  id: WallpaperPresetId;
  label: TranslationKey;
  description: TranslationKey;
  category: WallpaperCategory;
  previewClass: string;
}

export interface WallpaperIntensityMeta {
  id: WallpaperIntensity;
  label: TranslationKey;
  description: TranslationKey;
}

export interface AppAppearancePrefs {
  colorMode: AppColorMode;
  appTheme: AppThemeId;
  wallpaperPreset: WallpaperPresetId;
  wallpaperIntensity: WallpaperIntensity;
  /** Cor de destaque própria; ausente usa a do tema. */
  accentHex?: string | null;
}

export const APP_COLOR_MODE_IDS: readonly AppColorMode[] = [
  "system",
  "light",
  "dark",
] as const;

export const APP_THEME_IDS: readonly AppThemeId[] = [
  "original",
  "ocean_circuit",
  "amber_terminal",
  "forest_syntax",
  "nordic_frost",
  "mono_graphite",
] as const;

export const WALLPAPER_PRESET_IDS: readonly WallpaperPresetId[] = [
  "original",
  "blueprint_grid",
  "circuit_traces",
  "topographic_flow",
  "constellation_nodes",
  "isometric_matrix",
  "aurora_mesh",
  "minimal_paper",
] as const;

export const WALLPAPER_INTENSITY_IDS: readonly WallpaperIntensity[] = [
  "subtle",
  "balanced",
  "vivid",
] as const;

export const DEFAULT_APPEARANCE_PREFS: AppAppearancePrefs = {
  colorMode: "system",
  appTheme: "original",
  wallpaperPreset: "original",
  wallpaperIntensity: "balanced",
};

export const APP_COLOR_MODES: readonly AppColorModeMeta[] = [
  {
    id: "system",
    label: "appearanceCatalog.system",
    description: "appearanceCatalog.systemDesc",
  },
  {
    id: "light",
    label: "appearanceCatalog.light",
    description: "appearanceCatalog.lightDesc",
  },
  {
    id: "dark",
    label: "appearanceCatalog.dark",
    description: "appearanceCatalog.darkDesc",
  },
] as const;

const DEFAULT_APP_THEME: AppThemeMeta = {
  id: "original",
  label: "appearanceCatalog.coditOriginal",
  description: "appearanceCatalog.coditOriginalDesc",
  swatchHex: "#6338F0",
  secondaryHex: "#0D9488",
};

export const APP_THEMES: readonly AppThemeMeta[] = [
  DEFAULT_APP_THEME,
  {
    id: "ocean_circuit",
    label: "appearanceCatalog.circuitOcean",
    description: "appearanceCatalog.circuitOceanDesc",
    swatchHex: "#0284C7",
    secondaryHex: "#06B6D4",
  },
  {
    id: "amber_terminal",
    label: "appearanceCatalog.engineeringAmber",
    description: "appearanceCatalog.engineeringAmberDesc",
    swatchHex: "#D97706",
    secondaryHex: "#EA580C",
  },
  {
    id: "forest_syntax",
    label: "appearanceCatalog.syntaxForest",
    description: "appearanceCatalog.syntaxForestDesc",
    swatchHex: "#059669",
    secondaryHex: "#10B981",
  },
  {
    id: "nordic_frost",
    label: "appearanceCatalog.nordicIce",
    description: "appearanceCatalog.nordicIceDesc",
    swatchHex: "#3B82F6",
    secondaryHex: "#60A5FA",
  },
  {
    id: "mono_graphite",
    label: "appearanceCatalog.editorialGraphite",
    description: "appearanceCatalog.editorialGraphiteDesc",
    swatchHex: "#3F475B",
    secondaryHex: "#64748B",
  },
] as const;

const DEFAULT_WALLPAPER_PRESET: WallpaperPresetMeta = {
  id: "original",
  label: "appearanceCatalog.originalDefault",
  description: "appearanceCatalog.originalDefaultDesc",
  category: "original",
  previewClass: "codit-wp-preview-original",
};

export const WALLPAPER_PRESETS: readonly WallpaperPresetMeta[] = [
  DEFAULT_WALLPAPER_PRESET,
  {
    id: "blueprint_grid",
    label: "appearanceCatalog.blueprint",
    description: "appearanceCatalog.blueprintDesc",
    category: "tech",
    previewClass: "codit-wp-preview-blueprint",
  },
  {
    id: "circuit_traces",
    label: "appearanceCatalog.circuitTraces",
    description: "appearanceCatalog.circuitTracesDesc",
    category: "tech",
    previewClass: "codit-wp-preview-circuit",
  },
  {
    id: "topographic_flow",
    label: "appearanceCatalog.topographicMap",
    description: "appearanceCatalog.topographicMapDesc",
    category: "ambient",
    previewClass: "codit-wp-preview-topographic",
  },
  {
    id: "constellation_nodes",
    label: "appearanceCatalog.nodeNetwork",
    description: "appearanceCatalog.nodeNetworkDesc",
    category: "tech",
    previewClass: "codit-wp-preview-constellation",
  },
  {
    id: "isometric_matrix",
    label: "appearanceCatalog.isometricGrid",
    description: "appearanceCatalog.isometricGridDesc",
    category: "tech",
    previewClass: "codit-wp-preview-isometric",
  },
  {
    id: "aurora_mesh",
    label: "appearanceCatalog.borealNebula",
    description: "appearanceCatalog.borealNebulaDesc",
    category: "ambient",
    previewClass: "codit-wp-preview-aurora",
  },
  {
    id: "minimal_paper",
    label: "appearanceCatalog.plain",
    description: "appearanceCatalog.plainDesc",
    category: "minimal",
    previewClass: "codit-wp-preview-minimal",
  },
] as const;

export const WALLPAPER_INTENSITIES: readonly WallpaperIntensityMeta[] = [
  {
    id: "subtle",
    label: "appearanceCatalog.soft",
    description: "appearanceCatalog.softDesc",
  },
  {
    id: "balanced",
    label: "appearanceCatalog.balanced",
    description: "appearanceCatalog.balancedDesc",
  },
  {
    id: "vivid",
    label: "appearanceCatalog.bold",
    description: "appearanceCatalog.boldDesc",
  },
] as const;

export function getAppThemeMeta(themeId: AppThemeId): AppThemeMeta {
  return APP_THEMES.find((item) => item.id === themeId) ?? DEFAULT_APP_THEME;
}

export function getWallpaperPresetMeta(
  presetId: WallpaperPresetId,
): WallpaperPresetMeta {
  return (
    WALLPAPER_PRESETS.find((item) => item.id === presetId) ??
    DEFAULT_WALLPAPER_PRESET
  );
}

export function isDefaultAppearance(prefs: AppAppearancePrefs): boolean {
  return (
    prefs.colorMode === DEFAULT_APPEARANCE_PREFS.colorMode &&
    prefs.appTheme === DEFAULT_APPEARANCE_PREFS.appTheme &&
    prefs.wallpaperPreset === DEFAULT_APPEARANCE_PREFS.wallpaperPreset &&
    prefs.wallpaperIntensity === DEFAULT_APPEARANCE_PREFS.wallpaperIntensity &&
    !prefs.accentHex
  );
}

export type EditorFontSize = 12 | 13 | 14 | 16;
export type EditorTabSize = 2 | 4;

export interface EditorPrefs {
  fontSize: EditorFontSize;
  tabSize: EditorTabSize;
  lineWrapping: boolean;
  lineNumbers: boolean;
}

export const EDITOR_FONT_SIZES: readonly EditorFontSize[] = [
  12,
  13,
  14,
  16,
] as const;

export const EDITOR_TAB_SIZES: readonly EditorTabSize[] = [2, 4] as const;

export const DEFAULT_EDITOR_PREFS: EditorPrefs = {
  fontSize: 13,
  tabSize: 2,
  lineWrapping: true,
  lineNumbers: true,
};

export function isDefaultEditorPrefs(prefs: EditorPrefs): boolean {
  return (
    prefs.fontSize === DEFAULT_EDITOR_PREFS.fontSize &&
    prefs.tabSize === DEFAULT_EDITOR_PREFS.tabSize &&
    prefs.lineWrapping === DEFAULT_EDITOR_PREFS.lineWrapping &&
    prefs.lineNumbers === DEFAULT_EDITOR_PREFS.lineNumbers
  );
}
