"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { ProfileRow } from "@/lib/supabase/database.types";
import { effectiveStreak, hasStudiedToday } from "@/modules/learning/study-day";
import {
  createDefaultNotificationPreferences,
  isConversationMuted as checkConversationMuted,
  normalizeNotificationPreferences,
  type NotificationPreferenceCategoryKey,
  type NotificationPreferences,
} from "@/modules/notifications/notification-schemas";
import {
  fetchUserNotificationPrefs,
  persistUserNotificationPrefs,
  readLocalNotificationPrefs,
  writeLocalNotificationPrefs,
} from "@/modules/notifications/notification-service";
import {
  hasActiveAndroidPushRegistration,
  persistAndroidPushToken,
  unregisterCurrentAndroidPushDevice,
} from "@/modules/notifications/push-notification-service";
import {
  cancelDailyStudyReminder,
  getSystemNotificationPermission,
  requestSystemNotificationPermission,
  shouldPromptForNativeNotificationPermission,
  syncDailyStudyReminder,
} from "@/modules/notifications/system-notifications";
import {
  getWebPushConfigStatus,
  hasActiveWebPushRegistration,
  subscribeCurrentWebPushDevice,
  unregisterCurrentWebPushDevice,
  type WebPushConfigStatus,
  type WebPushSubscribeFailureReason,
} from "@/modules/notifications/web-push-service";
import type { BrowserNotificationPermission } from "@/modules/notifications/provider/notifications-types";

interface UseNotificationPrefsParams {
  user: User | null;
  profile: ProfileRow | null;
  userId: string | null;
  isAuthLoading: boolean;
  isConfigured: boolean;
  isOnline: boolean;
  webPushResyncTick: number;
  onGuestReset: () => void;
  onUserHydrateStart: (uid: string) => void;
}

export function useNotificationPrefs({
  user,
  profile,
  userId,
  isAuthLoading,
  isConfigured,
  isOnline,
  webPushResyncTick,
  onGuestReset,
  onUserHydrateStart,
}: UseNotificationPrefsParams) {
  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    createDefaultNotificationPreferences(),
  );
  const [hydratedScope, setHydratedScope] = useState<string | null>(null);
  const currentAuthScope = isAuthLoading ? null : (userId ?? "guest");
  const prefsHydrated =
    currentAuthScope !== null && hydratedScope === currentAuthScope;
  const [browserPermission, setBrowserPermission] =
    useState<BrowserNotificationPermission>("default");
  const [webPushSupported, setWebPushSupported] = useState(false);
  const [webPushActive, setWebPushActive] = useState(false);
  const [webPushConfigStatus, setWebPushConfigStatus] =
    useState<WebPushConfigStatus>("unsupported");
  const [webPushLastError, setWebPushLastError] =
    useState<WebPushSubscribeFailureReason | null>(null);
  const [isSyncingPrefs, setIsSyncingPrefs] = useState(false);

  const prefsRef = useRef(prefs);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedPrefsUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    return () => {
      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
      }
    };
  }, []);

  const schedulePrefsPersistence = useCallback(
    (nextPrefs: NotificationPreferences) => {
      writeLocalNotificationPrefs(nextPrefs, userId);

      if (!userId || !isConfigured || !isOnline) {
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
      }

      persistTimerRef.current = setTimeout(() => {
        setIsSyncingPrefs(true);
        void persistUserNotificationPrefs(userId, nextPrefs, client)
          .catch(() => undefined)
          .finally(() => {
            setIsSyncingPrefs(false);
          });
      }, 450);
    },
    [isConfigured, isOnline, userId],
  );

  const updatePrefs = useCallback(
    (patch: Partial<NotificationPreferences>) => {
      setPrefs((current) => {
        const next = normalizeNotificationPreferences({
          ...current,
          ...patch,
          categories: {
            ...current.categories,
            ...(patch.categories ?? {}),
          },
        });
        prefsRef.current = next;
        schedulePrefsPersistence(next);
        return next;
      });
    },
    [schedulePrefsPersistence],
  );

  const setCategoryEnabled = useCallback(
    (key: NotificationPreferenceCategoryKey, enabled: boolean) => {
      setPrefs((current) => {
        const next = normalizeNotificationPreferences({
          ...current,
          categories: {
            ...current.categories,
            [key]: enabled,
          },
        });
        prefsRef.current = next;
        schedulePrefsPersistence(next);
        return next;
      });
    },
    [schedulePrefsPersistence],
  );

  const toggleMuteAll = useCallback(() => {
    setPrefs((current) => {
      const next = normalizeNotificationPreferences({
        ...current,
        muteAll: !current.muteAll,
      });
      prefsRef.current = next;
      schedulePrefsPersistence(next);
      return next;
    });
  }, [schedulePrefsPersistence]);

  const toggleConversationMute = useCallback(
    (conversationId: string) => {
      setPrefs((current) => {
        const exists = current.mutedConversationIds.includes(conversationId);
        const nextIds = exists
          ? current.mutedConversationIds.filter((id) => id !== conversationId)
          : [conversationId, ...current.mutedConversationIds];

        const next = normalizeNotificationPreferences({
          ...current,
          mutedConversationIds: nextIds,
        });
        prefsRef.current = next;
        schedulePrefsPersistence(next);
        return next;
      });
    },
    [schedulePrefsPersistence],
  );

  const isConversationMuted = useCallback(
    (conversationId: string | null | undefined) => {
      return checkConversationMuted(prefs, conversationId);
    },
    [prefs],
  );

  const resetPrefs = useCallback(() => {
    const next = {
      ...createDefaultNotificationPreferences(),
      browserPushEnabled: prefsRef.current.browserPushEnabled,
    };
    prefsRef.current = next;
    setPrefs(next);
    schedulePrefsPersistence(next);
  }, [schedulePrefsPersistence]);

  const requestBrowserPermission = useCallback(async () => {
    try {
      const result = await requestSystemNotificationPermission();
      setBrowserPermission(result);
      if (result === "granted") {
        updatePrefs({ browserPushEnabled: true });
      } else {
        updatePrefs({ browserPushEnabled: false });
      }
      return result;
    } catch {
      const current = await getSystemNotificationPermission();
      setBrowserPermission(current);
      return current;
    }
  }, [updatePrefs]);

  // Pede a permissão nativa uma vez após hidratar preferências; no navegador, via botão.
  useEffect(() => {
    let cancelled = false;
    let promptTimer: number | undefined;

    const refreshPermission = async () => {
      const permission = await getSystemNotificationPermission();
      if (cancelled) return;
      setBrowserPermission(permission);

      if (!shouldPromptForNativeNotificationPermission() || !prefsHydrated) {
        return;
      }

      try {
        // v3: até a v0.1.60, negar em outro aparelho desligava o push deste.
        const permissionPromptKey = `codit:native-notification-prompted:v3:${userId ?? "guest"}`;
        if (window.localStorage.getItem(permissionPromptKey) === "1") return;

        if (permission === "granted") {
          window.localStorage.setItem(permissionPromptKey, "1");
          if (!prefsRef.current.browserPushEnabled) {
            updatePrefs({ browserPushEnabled: true });
          }
          return;
        }
        if (permission !== "default") {
          window.localStorage.setItem(permissionPromptKey, "1");
          return;
        }

        promptTimer = window.setTimeout(() => {
          try {
            window.localStorage.setItem(permissionPromptKey, "1");
          } catch {
            // Segue com o prompt mesmo sem localStorage gravável.
          }
          void requestBrowserPermission();
        }, 1200);
      } catch {
        // O estado da permissão segue disponível pelo painel de preferências.
      }
    };

    void refreshPermission();
    const refreshOnFocus = () => {
      if (document.visibilityState === "visible") void refreshPermission();
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      cancelled = true;
      if (promptTimer !== undefined) window.clearTimeout(promptTimer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, [prefsHydrated, requestBrowserPermission, updatePrefs, userId]);

  // Sincroniza o token FCM no servidor ou revoga quando o usuário desativa push.
  useEffect(() => {
    if (!userId || !isConfigured || !prefsHydrated) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let disposed = false;
    const cleanups: Array<() => void> = [];

    const setup = async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (
          !Capacitor.isNativePlatform() ||
          Capacitor.getPlatform() !== "android"
        ) {
          return;
        }

        if (!prefs.browserPushEnabled) {
          if (hasActiveAndroidPushRegistration()) {
            await unregisterCurrentAndroidPushDevice(client);
          }
          return;
        }

        const { PushNotifications } = await import(
          "@capacitor/push-notifications"
        );
        const registrationListener = await PushNotifications.addListener(
          "registration",
          (token) => {
            void persistAndroidPushToken(userId, token.value, client);
          },
        );
        const registrationErrorListener = await PushNotifications.addListener(
          "registrationError",
          () => undefined,
        );

        if (disposed) {
          await registrationListener.remove();
          await registrationErrorListener.remove();
          return;
        }
        cleanups.push(() => void registrationListener.remove());
        cleanups.push(() => void registrationErrorListener.remove());

        const permission = await PushNotifications.checkPermissions();
        if (permission.receive === "granted") {
          await PushNotifications.register();
        }
      } catch {
        // O app ainda funciona sem push enquanto Firebase não está configurado.
      }
    };

    void setup();
    return () => {
      disposed = true;
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [
    browserPermission,
    isConfigured,
    prefs.browserPushEnabled,
    prefsHydrated,
    userId,
  ]);

  // Sincroniza inscrição Web Push (VAPID) no navegador/PWA quando o usuário ativa push.
  useEffect(() => {
    const configStatus = getWebPushConfigStatus();
    const supported = configStatus === "configured";

    let cancelled = false;

    const syncWebPush = async () => {
      await Promise.resolve();
      if (cancelled) {
        return;
      }
      setWebPushConfigStatus(configStatus);
      setWebPushSupported(supported);

      if (!supported || !userId || !isConfigured || !prefsHydrated) {
        if (!supported || !userId) {
          setWebPushActive(false);
          setWebPushLastError(null);
        }
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      if (
        !prefs.browserPushEnabled ||
        prefs.muteAll ||
        browserPermission !== "granted"
      ) {
        if (hasActiveWebPushRegistration()) {
          await unregisterCurrentWebPushDevice(client);
        }
        if (!cancelled) {
          setWebPushActive(false);
          setWebPushLastError(null);
        }
        return;
      }

      const result = await subscribeCurrentWebPushDevice(userId, client);
      if (!cancelled) {
        setWebPushActive(result.ok);
        setWebPushLastError(result.ok ? null : result.reason);
      }
    };

    void syncWebPush();
    return () => {
      cancelled = true;
    };
  }, [
    browserPermission,
    isConfigured,
    prefs.browserPushEnabled,
    prefs.muteAll,
    prefsHydrated,
    userId,
    webPushResyncTick,
  ]);

  // Sincroniza lembrete diário local (Android Capacitor / Tauri / Web) e cancela se já estudou hoje.
  useEffect(() => {
    if (!prefsHydrated) {
      return;
    }

    if (!userId) {
      void cancelDailyStudyReminder();
      return;
    }

    const studiedToday = hasStudiedToday(profile?.last_activity_date);
    void syncDailyStudyReminder({
      enabled: prefs.dailyReminderEnabled,
      time: prefs.dailyReminderTime,
      muteAll: prefs.muteAll,
      studiedToday,
      currentStreak: effectiveStreak(profile?.current_streak, profile?.last_activity_date),
    });

    return () => {
      void cancelDailyStudyReminder();
    };
  }, [
    browserPermission,
    prefs.dailyReminderEnabled,
    prefs.dailyReminderTime,
    prefs.muteAll,
    prefsHydrated,
    profile?.current_streak,
    profile?.last_activity_date,
    userId,
  ]);

  // Carregar preferências e alertas locais quando o usuário autenticado muda.
  useEffect(() => {
    if (isAuthLoading) {
      return;
    }

    if (!userId) {
      loadedPrefsUserIdRef.current = null;
      const guestLocal =
        readLocalNotificationPrefs(null) ??
        createDefaultNotificationPreferences();
      void Promise.resolve().then(() => {
        prefsRef.current = guestLocal;
        setPrefs(guestLocal);
        onGuestReset();
        setHydratedScope("guest");
      });
      return;
    }

    const localFirst = readLocalNotificationPrefs(userId);
    void Promise.resolve().then(() => {
      if (localFirst) {
        prefsRef.current = localFirst;
        setPrefs(localFirst);
      }
      onUserHydrateStart(userId);
    });

    if (!isConfigured || !user || loadedPrefsUserIdRef.current === userId) {
      void Promise.resolve().then(() => setHydratedScope(userId));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      void Promise.resolve().then(() => setHydratedScope(userId));
      return;
    }

    let cancelled = false;
    let completed = false;
    loadedPrefsUserIdRef.current = userId;

    void fetchUserNotificationPrefs(user, client)
      .then((remotePrefs) => {
        if (!cancelled) {
          prefsRef.current = remotePrefs;
          setPrefs(remotePrefs);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        completed = true;
        if (!cancelled) {
          setHydratedScope(userId);
        }
      });

    return () => {
      cancelled = true;
      if (!completed && loadedPrefsUserIdRef.current === userId) {
        loadedPrefsUserIdRef.current = null;
      }
    };
  }, [
    isAuthLoading,
    isConfigured,
    onGuestReset,
    onUserHydrateStart,
    user,
    userId,
  ]);

  return {
    prefs,
    prefsRef,
    prefsHydrated,
    isSyncingPrefs,
    browserPermission,
    webPushSupported,
    webPushActive,
    webPushConfigStatus,
    webPushLastError,
    updatePrefs,
    setCategoryEnabled,
    toggleMuteAll,
    toggleConversationMute,
    isConversationMuted,
    resetPrefs,
    requestBrowserPermission,
  };
}
