/**
 * Instaladores da release pública. Tamanhos lidos da API de releases do GitHub:
 * ao publicar uma versão nova, atualize os três campos a partir de
 * `gh api repos/astrals2/codit/releases/latest`.
 */
export const PUBLIC_RELEASE = {
  version: "0.1.62",
  windows: {
    href: "https://github.com/astrals2/Codit/releases/download/v0.1.62/Codit_0.1.62_x64-setup.exe",
    bytes: 24_703_488,
  },
  android: {
    href: "https://github.com/astrals2/Codit/releases/download/v0.1.62/Codit-mobile.apk",
    bytes: 12_234_609,
  },
} as const;

export function formatDownloadSize(bytes: number, locale: string): string {
  const megabytes = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
  return `${megabytes} MB`;
}
