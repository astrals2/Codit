/**
 * Instaladores da release pública. Tamanhos lidos da API de releases do GitHub:
 * ao publicar uma versão nova, atualize os três campos a partir de
 * `gh api repos/astrals2/codit/releases/latest`.
 */
export const PUBLIC_RELEASE = {
  version: "0.1.61",
  windows: {
    href: "https://github.com/astrals2/Codit/releases/download/v0.1.61/Codit_0.1.61_x64-setup.exe",
    bytes: 24_441_344,
  },
  android: {
    href: "https://github.com/astrals2/Codit/releases/download/v0.1.61/Codit-mobile.apk",
    bytes: 11_998_380,
  },
} as const;

export function formatDownloadSize(bytes: number, locale: string): string {
  const megabytes = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
  return `${megabytes} MB`;
}
