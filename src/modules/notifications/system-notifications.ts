import { Capacitor } from "@capacitor/core";
import {
  dismissNativeNotificationTag,
  showNativeRichNotification,
  type NativeRichNotificationPayload,
} from "@/lib/codit-native-bridge";
import { showDesktopCallAlert } from "@/lib/desktop-background";
import { isTauriDesktop } from "@/lib/desktop-updater";
import {
  ANDROID_HIGH_PRIORITY_CHANNEL_ID,
  hasActiveAndroidPushRegistration,
} from "@/modules/notifications/push-notification-service";
import { privacyControlsStore } from "@/modules/settings/privacy-settings";
import { hasActiveWebPushRegistration } from "@/modules/notifications/web-push-service";
import {
  buildDailyReminderCopy,
  computeNextDailyReminderDate,
} from "@/modules/notifications/notification-service";

export type SystemNotificationPermission =
  | "default"
  | "granted"
  | "denied"
  | "unsupported";

export interface SystemNotificationMetadata {
  category?: string;
  conversationId?: string | null;
  conversationTitle?: string | null;
  isGroup?: boolean;
  tag?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorUsername?: string | null;
  actorAvatarUrl?: string | null;
  /** Aviso genérico, como o push de quem escondeu a prévia. */
  hidePreview?: boolean;
}

const HIDDEN_PREVIEW_BODIES: Record<string, string> = {
  message: "Você recebeu uma nova mensagem.",
  voice_call: "Chamada recebida. Abra o Codit para responder.",
};

function isCapacitorAndroid(): boolean {
  return (
    typeof window !== "undefined" &&
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android"
  );
}

export function shouldPromptForNativeNotificationPermission(): boolean {
  return isTauriDesktop() || isCapacitorAndroid();
}

function normalizePermission(
  permission: string,
): SystemNotificationPermission {
  if (permission === "granted") {
    return "granted";
  }
  if (permission === "denied") {
    return "denied";
  }
  return "default";
}

export async function getSystemNotificationPermission(): Promise<SystemNotificationPermission> {
  try {
    if (isTauriDesktop()) {
      const { isPermissionGranted } = await import(
        "@tauri-apps/plugin-notification"
      );
      return (await isPermissionGranted()) ? "granted" : "default";
    }

    if (isCapacitorAndroid()) {
      const { PushNotifications } = await import(
        "@capacitor/push-notifications"
      );
      const permission = await PushNotifications.checkPermissions();
      return normalizePermission(permission.receive);
    }

    if (typeof window !== "undefined" && "Notification" in window) {
      return normalizePermission(window.Notification.permission);
    }
  } catch {
    return "unsupported";
  }

  return "unsupported";
}

export async function requestSystemNotificationPermission(): Promise<SystemNotificationPermission> {
  try {
    if (isTauriDesktop()) {
      const { isPermissionGranted, requestPermission } = await import(
        "@tauri-apps/plugin-notification"
      );
      if (await isPermissionGranted()) {
        return "granted";
      }
      return normalizePermission(await requestPermission());
    }

    if (isCapacitorAndroid()) {
      const { PushNotifications } = await import(
        "@capacitor/push-notifications"
      );
      const permission = await PushNotifications.requestPermissions();
      return normalizePermission(permission.receive);
    }

    if (typeof window !== "undefined" && "Notification" in window) {
      return normalizePermission(await window.Notification.requestPermission());
    }
  } catch {
    return "unsupported";
  }

  return "unsupported";
}

let lastLocalNotificationId = 0;

function nextLocalNotificationId(): number {
  const maxId = 2_147_483_647;
  const now = Date.now() % maxId;
  lastLocalNotificationId =
    Math.max(now, lastLocalNotificationId + 1) % maxId || 1;
  return lastLocalNotificationId;
}

const pageNotifications = new Map<string, Notification>();

/** Fecha o aviso de uma conversa ou chamada que já foi vista, atendida ou terminou. */
export function closeSystemNotification(tag: string): void {
  dismissNativeNotificationTag(tag);
  pageNotifications.get(tag)?.close();
  pageNotifications.delete(tag);
  // Os avisos do push pertencem ao service worker e ficariam na tela.
  const worker = globalThis.navigator?.serviceWorker as
    ServiceWorkerContainer | undefined;
  void worker
    ?.getRegistration()
    .then((registration) => registration?.getNotifications({ tag }))
    .then((list) => list?.forEach((item) => item.close()))
    .catch(() => undefined);
}

/** Pelo roteador: recarregar a página derrubaria uma chamada em andamento. */
function openNotificationLink(linkHref: string | null): void {
  window.focus();
  if (isSafeNotificationHref(linkHref)) {
    window.dispatchEvent(
      new CustomEvent("codit:native-navigate", { detail: { linkHref } }),
    );
  }
}

/** Chamada toca também com a janela à vista mas sem foco; no desktop, tudo avisa. */
export function shouldRaiseSystemAlert(
  category: string | undefined,
  visibility: DocumentVisibilityState,
  focused: boolean,
  isDesktopApp = false,
): boolean {
  return (
    visibility !== "visible" ||
    ((isDesktopApp || category === "voice_call") && !focused)
  );
}

export async function showSystemNotification(
  rawTitle: string,
  rawBody: string | null,
  linkHref: string | null,
  rawMetadata?: SystemNotificationMetadata,
): Promise<void> {
  let title = rawTitle;
  let body = rawBody;
  let metadata = rawMetadata;
  if (rawMetadata?.hidePreview) {
    const { category, conversationId, tag } = rawMetadata;
    title = "Codit";
    body =
      HIDDEN_PREVIEW_BODIES[category ?? ""] ??
      "Você tem uma nova notificação no Codit.";
    metadata = { category, conversationId, tag, hidePreview: true };
  } else if (
    metadata?.category === "message" &&
    privacyControlsStore.read().hideMessagePreview
  ) {
    body = null;
  }
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    !shouldRaiseSystemAlert(
      metadata?.category,
      document.visibilityState,
      document.hasFocus?.() ?? true,
      isTauriDesktop(),
    )
  ) {
    return;
  }

  try {
    if (isTauriDesktop()) {
      if (metadata?.category === "voice_call" && metadata.conversationId) {
        await showDesktopCallAlert({
          title,
          body: body ?? "",
          conversationId: metadata.conversationId,
        });
        return;
      }
      const { isPermissionGranted, sendNotification } = await import(
        "@tauri-apps/plugin-notification"
      );
      if (!(await isPermissionGranted())) {
        return;
      }
      sendNotification({
        title,
        ...(body ? { body } : {}),
        ...(linkHref ? { extra: { linkHref } } : {}),
      });
      return;
    }

    if (isCapacitorAndroid()) {
      const richPayload: NativeRichNotificationPayload = {
        title,
        body: body ?? "",
        category: metadata?.category ?? "social",
        linkHref,
        conversationId: metadata?.conversationId ?? null,
        conversationTitle: metadata?.conversationTitle ?? null,
        isGroup: Boolean(metadata?.isGroup),
        tag: metadata?.tag ?? null,
        actorId: metadata?.actorId ?? null,
        actorName: metadata?.actorName ?? null,
        actorUsername: metadata?.actorUsername ?? null,
        actorAvatarUrl: metadata?.actorAvatarUrl ?? null,
        hidePreview: metadata?.hidePreview ?? false,
      };

      // Para mensagens (RemoteInput + MessagingStyle + largeIcon circular) ou quando
      // não há FCM ativo, usa a ponte nativa com deduplicação por tag (`conv:{id}`).
      if (
        metadata?.category === "message" ||
        !hasActiveAndroidPushRegistration()
      ) {
        if (showNativeRichNotification(richPayload)) {
          return;
        }
      }

      if (hasActiveAndroidPushRegistration()) {
        return;
      }

      const { LocalNotifications } = await import(
        "@capacitor/local-notifications"
      );
      const permission = await LocalNotifications.checkPermissions();
      if (permission.display !== "granted") {
        return;
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: nextLocalNotificationId(),
            title,
            body: body ?? "",
            channelId: ANDROID_HIGH_PRIORITY_CHANNEL_ID,
            schedule: { at: new Date(Date.now() + 250) },
            smallIcon: "ic_stat_codit",
            iconColor: "#8B6BFF",
            ...(linkHref ? { extra: { linkHref } } : {}),
          },
        ],
      });
      return;
    }

    if (
      "Notification" in window &&
      window.Notification.permission === "granted" &&
      !hasActiveWebPushRegistration()
    ) {
      const tag = metadata?.tag ?? null;
      const notification = new window.Notification(title, {
        body: body ?? undefined,
        icon: "/icons/icon-192x192.png",
        // Mesma conversa: troca o aviso anterior e alerta de novo.
        ...(tag ? { tag, renotify: true } : {}),
        requireInteraction: metadata?.category === "voice_call",
      } as NotificationOptions);
      if (tag) {
        pageNotifications.set(tag, notification);
      }
      notification.onclick = () => {
        openNotificationLink(linkHref);
        notification.close();
      };
    }
  } catch {
    // A native notification failure must not interrupt the in-app notification feed.
  }
}

export function isSafeNotificationHref(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    // `/\host` vira `//host` no navegador.
    !value.includes("\\")
  );
}

export const DAILY_STUDY_REMINDER_NOTIFICATION_ID = 904201;

let desktopReminderTimer: ReturnType<typeof setTimeout> | null = null;

export interface DailyStudyReminderSyncOptions {
  enabled: boolean;
  time: string;
  muteAll: boolean;
  studiedToday: boolean;
  currentStreak: number;
  now?: Date;
}

export interface DailyStudyReminderSyncResult {
  scheduledAt: Date | null;
  cancelled: boolean;
}

export async function cancelDailyStudyReminder(): Promise<void> {
  if (desktopReminderTimer !== null) {
    clearTimeout(desktopReminderTimer);
    desktopReminderTimer = null;
  }

  if (isCapacitorAndroid()) {
    try {
      const { LocalNotifications } = await import(
        "@capacitor/local-notifications"
      );
      await LocalNotifications.cancel({
        notifications: [{ id: DAILY_STUDY_REMINDER_NOTIFICATION_ID }],
      });
    } catch {
      // Falha ao cancelar notificação local não interrompe o fluxo.
    }
  }
}

export async function syncDailyStudyReminder(
  options: DailyStudyReminderSyncOptions,
): Promise<DailyStudyReminderSyncResult> {
  await cancelDailyStudyReminder();

  if (typeof window === "undefined" || !options.enabled || options.muteAll) {
    return { scheduledAt: null, cancelled: true };
  }

  const now = options.now ?? new Date();
  const nextAt = computeNextDailyReminderDate(
    options.time,
    options.studiedToday,
    now,
  );
  const { title, body } = buildDailyReminderCopy(options.currentStreak);

  try {
    if (isCapacitorAndroid()) {
      const { LocalNotifications } = await import(
        "@capacitor/local-notifications"
      );
      const permission = await LocalNotifications.checkPermissions();
      if (permission.display !== "granted") {
        return { scheduledAt: null, cancelled: false };
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: DAILY_STUDY_REMINDER_NOTIFICATION_ID,
            title,
            body,
            channelId: ANDROID_HIGH_PRIORITY_CHANNEL_ID,
            schedule: { at: nextAt },
            smallIcon: "ic_stat_codit",
            iconColor: "#8B6BFF",
            extra: { linkHref: "/trilhas" },
          },
        ],
      });
      return { scheduledAt: nextAt, cancelled: false };
    }

    const delayMs = nextAt.getTime() - now.getTime();
    if (delayMs > 0 && delayMs <= 48 * 60 * 60 * 1000) {
      desktopReminderTimer = setTimeout(() => {
        desktopReminderTimer = null;
        void (async () => {
          try {
            if (isTauriDesktop()) {
              const { isPermissionGranted, sendNotification } = await import(
                "@tauri-apps/plugin-notification"
              );
              if (await isPermissionGranted()) {
                sendNotification({
                  title,
                  body,
                  extra: { linkHref: "/trilhas" },
                });
              }
              return;
            }
            if (
              "Notification" in window &&
              window.Notification.permission === "granted"
            ) {
              const notification = new window.Notification(title, {
                body,
                icon: "/icons/icon-192x192.png",
              });
              notification.onclick = () => {
                openNotificationLink("/trilhas");
                notification.close();
              };
            }
          } catch {
            // Falha silenciosa ao disparar lembrete local.
          }
        })();
      }, delayMs);
    }

    return { scheduledAt: nextAt, cancelled: false };
  } catch {
    return { scheduledAt: null, cancelled: false };
  }
}
