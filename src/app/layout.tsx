import type { Metadata, Viewport } from "next";
import { Geist, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { AppChrome } from "@/components/layout/app-chrome";
import { AuthProvider } from "@/modules/auth/auth-provider";
import { I18nProvider } from "@/modules/i18n/i18n-provider";
import { AccessibilityApplier } from "@/modules/settings/accessibility-applier";
import { GlassApplier } from "@/modules/settings/glass-applier";
import { EARLY_TAP_SCRIPT } from "@/modules/theme/early-tap";
import { GLASS_BOOT_SCRIPT } from "@/modules/settings/glass-boot";
import { SeasonalApplier } from "@/modules/settings/seasonal-applier";
import { AppearanceProvider } from "@/modules/theme/appearance-provider";
import { CODIT_PUBLIC_WEB_ORIGIN } from "@/modules/social/public-project-link";
import { APPEARANCE_BOOT_SCRIPT } from "@/modules/theme/appearance-boot";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const geist = Geist({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-geist",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(CODIT_PUBLIC_WEB_ORIGIN),
  title: {
    default: "Codit: aprenda a programar, crie projetos e colabore ao vivo",
    template: "%s | Codit",
  },
  description:
    "Trilhas de programação com correção na hora, um estúdio que roda no navegador e chamadas para programar junto. Grátis, com turmas para professores.",
  applicationName: "Codit",
  // Relativo de propósito: cada página aponta para o próprio endereço, sem a busca.
  alternates: { canonical: "./" },
  openGraph: {
    type: "website",
    siteName: "Codit",
    locale: "pt_BR",
    images: [
      {
        url: "/og/codit.png",
        width: 1200,
        height: 630,
        alt: "Estúdio do Codit com o código de um placar e a prévia ao lado",
      },
    ],
  },
  twitter: { card: "summary_large_image", images: ["/og/codit.png"] },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Codit",
  },
  icons: {
    icon: [
      { url: "/icons/octopy-mark.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F8F6" },
    { media: "(prefers-color-scheme: dark)", color: "#0D0E11" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      data-color-mode="system"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${geist.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Tema salvo antes do primeiro paint: evita o pisca ao recarregar. */}
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: GLASS_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: EARLY_TAP_SCRIPT }} />
      </head>
      <body className="codit-app-shell bg-[var(--bg-canvas)] text-[var(--text-primary)] antialiased">
        <AccessibilityApplier />
        <GlassApplier />
        <SeasonalApplier />
        <AuthProvider>
          <I18nProvider>
            <AppearanceProvider>
              <AppChrome>{children}</AppChrome>
            </AppearanceProvider>
          </I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
