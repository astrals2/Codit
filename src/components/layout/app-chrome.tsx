"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { UiFeedbackBridge } from "@/components/feedback/ui-feedback-bridge";
import { AnnouncementBanner } from "@/components/layout/announcement-banner";
import { AppShell } from "@/components/layout/top-navbar";
import { DesktopBackground } from "@/components/native/desktop-background";
import { NativeBackButton } from "@/components/native/native-back-button";
import { NativeInsetsSync } from "@/components/native/native-insets-sync";
import { NotificationToastViewport } from "@/components/notifications/notification-toast-viewport";
import { TitleBadge } from "@/components/notifications/title-badge";
import { ObservabilityErrorObserver } from "@/components/observability/observability-error-observer";
import { PresenceHeartbeat } from "@/components/profile/presence-heartbeat";
import { OfflineBanner } from "@/components/pwa/offline-banner";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { TelemetryErrorObserver } from "@/components/telemetry/telemetry-error-observer";
import { useWidgetSync } from "@/hooks/use-widget-sync";
import { importWithRetry } from "@/lib/lazy-import";
import { isIsolatedToolWindowPath, shouldShowTopNavbar } from "@/lib/navigation";
import { VoiceCallProvider } from "@/modules/messaging/voice-call-provider";
import { NotificationsProvider } from "@/modules/notifications/notifications-provider";
import { useAuth } from "@/modules/auth/auth-provider";

// PERF-01: diálogos e camadas que quase nunca aparecem saem do JS inicial.
const MfaGate = dynamic(() => importWithRetry(() => import("@/components/auth/mfa-gate")).then((m) => m.MfaGate), { ssr: false });
const DownloadTray = dynamic(
  () => importWithRetry(() => import("@/components/downloads/download-tray")).then((m) => m.DownloadTray),
  { ssr: false },
);
const WhatsNewDialog = dynamic(
  () => importWithRetry(() => import("@/components/layout/whats-new-dialog")).then((m) => m.WhatsNewDialog),
  { ssr: false },
);
const GlobalCallOverlay = dynamic(
  () => importWithRetry(() => import("@/components/messaging/global-call-overlay")).then((m) => m.GlobalCallOverlay),
  { ssr: false },
);
const ChatOutboxSync = dynamic(
  () => importWithRetry(() => import("@/components/messaging/chat-outbox-sync")).then((m) => m.ChatOutboxSync),
  { ssr: false },
);
const AppUpdateModal = dynamic(
  () => importWithRetry(() => import("@/components/native/app-update-modal")).then((m) => m.AppUpdateModal),
  { ssr: false },
);
const ChatWallpaperHost = dynamic(
  () => importWithRetry(() => import("@/components/messaging/chat-wallpaper-host")).then((m) => m.ChatWallpaperHost),
  { ssr: false },
);
const PrivacyConsentGate = dynamic(
  () => importWithRetry(() => import("@/components/privacy/privacy-consent-gate")).then((m) => m.PrivacyConsentGate),
  { ssr: false },
);

/**
 * Camadas globais do app. A janela de ferramentas locais do desktop (SEC-01)
 * recebe só a página: sem notificações, chamadas, chat ou presença, para nunca
 * exibir conteúdo de outras pessoas onde há acesso a terminal e agentes. A janela
 * destacada do estúdio também, senão a chamada tocaria nela e na principal.
 */
export function AppChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const signedIn = Boolean(user);
  // Widget Android de sequência e lição do dia (sem efeito fora do Android).
  useWidgetSync();

  // Download-only public host keeps technical routes but no regular app chrome.
  if (process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1") {
    return <div className="codit-app-content flex min-h-dvh flex-col">{children}</div>;
  }

  if (isIsolatedToolWindowPath(pathname)) {
    return (
      <div className="codit-app-content flex min-h-dvh flex-col">
        <TelemetryErrorObserver />
        <ObservabilityErrorObserver />
        {children}
      </div>
    );
  }

  return (
    <NotificationsProvider>
      <VoiceCallProvider>
        <div className="codit-app-content flex min-h-dvh flex-col">
          <PresenceHeartbeat />
          <DownloadTray />
          <TelemetryErrorObserver />
          <ObservabilityErrorObserver />
          <NativeInsetsSync />
          <NativeBackButton />
          <DesktopBackground />
          <ServiceWorkerRegister />
          {/* No desktop, a barra lateral fixa cobriria o começo das faixas. */}
          <div
            className={
              shouldShowTopNavbar(pathname) ? "lg:pl-[280px]" : undefined
            }
          >
            <OfflineBanner />
            <AnnouncementBanner />
          </div>
          <AppUpdateModal />
          <WhatsNewDialog />
          {signedIn ? <PrivacyConsentGate /> : null}
          {signedIn ? <MfaGate /> : null}
          <NotificationToastViewport />
          <UiFeedbackBridge />
          {signedIn ? <GlobalCallOverlay /> : null}
          {signedIn ? <ChatOutboxSync /> : null}
          {signedIn ? <TitleBadge /> : null}
          {signedIn ? <ChatWallpaperHost /> : null}
          <AppShell>{children}</AppShell>
        </div>
      </VoiceCallProvider>
    </NotificationsProvider>
  );
}
