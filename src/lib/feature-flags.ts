/**
 * Feature flags do Codit (PROD-01).
 *
 * O foco do produto é "aprender programação praticando, com tutor socrático e
 * revisão espaçada". Recursos fora dessa tese continuam no código, mas ficam
 * desligados por padrão. Para ligar:
 *
 * - no build: `NEXT_PUBLIC_CODIT_FEATURES="localTools,nameplates"`;
 * - em um navegador (beta/dev): `localStorage["codit.features"] = "localTools"`.
 */

export const FEATURE_FLAGS = [
  /** Status "jogando agora" no perfil (preenchimento manual). */
  "gamePresence",
  /** Faixas de nome (nameplates) personalizadas no perfil e nas listas. */
  "nameplates",
  /** Terminal local e sidecar de agentes no aplicativo desktop. */
  "localTools",
  /** Presets de qualidade e ajuste automático de vídeo nas chamadas (P1-01). */
  "adaptiveCallQuality",
  /** Celular como câmera e microfone da chamada no computador (P1-02). */
  "coditConnect",
  /** Interface em inglês (I18N-01). */
  "englishLocale",
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

/** Recursos já liberados para todos, sem depender do build ou do navegador. */
export const DEFAULT_ENABLED_FLAGS: readonly FeatureFlag[] = ["nameplates", "englishLocale"];

const STORAGE_KEY = "codit.features";

export function parseFeatureList(raw: string | null | undefined): Set<FeatureFlag> {
  const enabled = new Set<FeatureFlag>();
  for (const part of (raw ?? "").split(",")) {
    const name = part.trim();
    if ((FEATURE_FLAGS as readonly string[]).includes(name)) {
      enabled.add(name as FeatureFlag);
    }
  }
  return enabled;
}

function readLocalOverrides(): Set<FeatureFlag> {
  try {
    if (typeof window === "undefined") return new Set();
    return parseFeatureList(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return new Set();
  }
}

/** `true` quando o recurso foi ligado no build ou neste navegador. */
export function isFeatureEnabled(
  flag: FeatureFlag,
  buildValue: string | undefined = process.env.NEXT_PUBLIC_CODIT_FEATURES,
): boolean {
  return (
    DEFAULT_ENABLED_FLAGS.includes(flag) ||
    parseFeatureList(buildValue).has(flag) ||
    readLocalOverrides().has(flag)
  );
}
