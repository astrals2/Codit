import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import type {
  NotificationRow,
  PublicProfileRow,
} from "@/lib/supabase/database.types";
import {
  detectMissingMigrationName,
  mapSupabaseDatabaseError,
} from "@/lib/supabase/errors";
import {
  createDefaultNotificationPreferences,
  isDefaultNotificationPreferences,
  NOTIFICATION_CATEGORY_CATALOG,
  NOTIFICATION_CATEGORY_KEYS,
  normalizeNotificationPreferences,
  shouldDeliverNotification,
  toDatabaseNotificationPrefs,
} from "@/modules/notifications/notification-schemas";
import {
  buildDailyReminderCopy,
  clearReadNotifications,
  computeNextDailyReminderDate,
  fetchUserNotificationPrefs,
  listUserNotifications,
  markAllNotificationsRead,
  NotificationServiceError,
  persistUserNotificationPrefs,
  readLocalNotificationPrefs,
  writeLocalNotificationPrefs,
} from "@/modules/notifications/notification-service";
import { hasStudiedToday, studyDayKey } from "@/modules/learning/study-day";
import {
  hasActiveAndroidPushRegistration,
  persistAndroidPushToken,
  unregisterCurrentAndroidPushDevice,
} from "@/modules/notifications/push-notification-service";
import {
  clearNativeAuthSession,
  startOrUpdateNativeCallNotification,
  stopNativeCallNotification,
  syncNativeAuthSession,
} from "@/lib/codit-native-bridge";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const CONV_A = "33333333-3333-4333-8333-333333333333";
const CONV_B = "44444444-4444-4444-8444-444444444444";
const NOTIF_1 = "55555555-5555-4555-8555-555555555555";

describe("notifications preferences & delivery logic", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes camelCase and PostgreSQL snake_case preferences safely", () => {
    expect(NOTIFICATION_CATEGORY_KEYS).toHaveLength(11);
    expect(NOTIFICATION_CATEGORY_CATALOG).toHaveLength(11);

    const defaults = createDefaultNotificationPreferences();
    expect(isDefaultNotificationPreferences(defaults)).toBe(true);

    const fromSnake = normalizeNotificationPreferences({
      mute_all: false,
      toast_enabled: false,
      sound_enabled: true,
      browser_push_enabled: true,
      categories: {
        messages: true,
        voice_calls: false,
        project_likes: false,
        project_comments: true,
        friend_requests: true,
        friend_accepted: false,
        group_invites: true,
      },
      muted_conversation_ids: [CONV_A, CONV_A, "invalid-uuid"],
    });

    expect(fromSnake).toEqual({
      muteAll: false,
      toastEnabled: false,
      soundEnabled: true,
      browserPushEnabled: true,
      hidePushPreview: false,
      dailyReminderEnabled: false,
      dailyReminderTime: "19:00",
      quietHoursEnabled: false,
      quietHoursStart: "22:00",
      quietHoursEnd: "07:00",
      quietHoursTimezone: "UTC",
      categories: {
        messages: true,
        voice_calls: false,
        project_likes: false,
        project_comments: true,
        friend_requests: true,
        friend_accepted: false,
        group_invites: true,
        classrooms: true,
        achievements: true,
        duels: true,
        streaks: true,
      },
      mutedConversationIds: [CONV_A],
    });
    expect(isDefaultNotificationPreferences(fromSnake)).toBe(false);

    expect(toDatabaseNotificationPrefs(fromSnake)).toEqual({
      mute_all: false,
      toast_enabled: false,
      sound_enabled: true,
      browser_push_enabled: true,
      hide_push_preview: false,
      daily_reminder_enabled: false,
      daily_reminder_time: "19:00",
      quiet_hours_enabled: false,
      quiet_hours_start: "22:00",
      quiet_hours_end: "07:00",
      quiet_hours_timezone: "UTC",
      categories: {
        messages: true,
        voice_calls: false,
        project_likes: false,
        project_comments: true,
        friend_requests: true,
        friend_accepted: false,
        group_invites: true,
        classrooms: true,
        achievements: true,
        duels: true,
        streaks: true,
      },
      muted_conversation_ids: [CONV_A],
    });

    expect(normalizeNotificationPreferences("corrupted")).toEqual(defaults);
  });

  it("recusar o push neste aparelho não o desliga nos outros", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    });
    const accountPrefs = (browser_push_enabled: boolean) =>
      ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  notification_prefs: {
                    browser_push_enabled,
                    sound_enabled: false,
                  },
                },
                error: null,
              }),
            }),
          }),
        }),
      }) as unknown as CoditSupabaseClient;
    const user = { id: USER_A, user_metadata: {} };
    const withPush = (browserPushEnabled: boolean) =>
      normalizeNotificationPreferences({ browserPushEnabled });

    // O servidor filtra o envio por esta chave: só os aparelhos registrados recebem.
    expect(
      toDatabaseNotificationPrefs(withPush(false)).browser_push_enabled,
    ).toBe(true);

    // Aparelho novo começa com o que a conta usa.
    expect(
      (await fetchUserNotificationPrefs(user, accountPrefs(true)))
        .browserPushEnabled,
    ).toBe(true);

    for (const choice of [true, false]) {
      writeLocalNotificationPrefs(withPush(choice), USER_A);
      const fetched = await fetchUserNotificationPrefs(
        user,
        accountPrefs(!choice),
      );
      expect(fetched.browserPushEnabled).toBe(choice);
      expect(fetched.soundEnabled).toBe(false);
      expect(readLocalNotificationPrefs(USER_A)?.browserPushEnabled).toBe(
        choice,
      );
    }
    expect(isDefaultNotificationPreferences(withPush(true))).toBe(true);
  });

  it("normalizes quiet hours and rejects invalid timezones", () => {
    const parsed = normalizeNotificationPreferences({
      quiet_hours_enabled: true,
      quiet_hours_start: "23:30",
      quiet_hours_end: "99:99",
      quiet_hours_timezone: "Nope/Zone",
    });
    expect(parsed.quietHoursEnabled).toBe(true);
    expect(parsed.quietHoursStart).toBe("23:30");
    expect(parsed.quietHoursEnd).toBe("07:00");
    expect(parsed.quietHoursTimezone).toBe("UTC");
    expect(isDefaultNotificationPreferences(parsed)).toBe(false);
  });

  it("applies muteAll, category mutes, channel toggles and per-conversation mute", () => {
    const base = createDefaultNotificationPreferences();

    expect(shouldDeliverNotification(base, "project_like")).toEqual({
      allowFeed: true,
      allowBadge: true,
      allowToast: true,
      allowSound: true,
      allowBrowserPush: false,
    });

    // Mutar categoria específica silencia apenas aquela categoria.
    const likesMuted = normalizeNotificationPreferences({
      ...base,
      categories: { ...base.categories, project_likes: false, voice_calls: false },
      browserPushEnabled: true,
    });
    expect(shouldDeliverNotification(likesMuted, "project_like")).toEqual({
      allowFeed: false,
      allowBadge: false,
      allowToast: false,
      allowSound: false,
      allowBrowserPush: false,
    });
    expect(shouldDeliverNotification(likesMuted, "voice_call")).toEqual({
      allowFeed: false,
      allowBadge: false,
      allowToast: false,
      allowSound: false,
      allowBrowserPush: false,
    });
    expect(shouldDeliverNotification(likesMuted, "project_comment")).toEqual({
      allowFeed: true,
      allowBadge: true,
      allowToast: true,
      allowSound: true,
      allowBrowserPush: true,
    });

    // Silenciar conversa afeta apenas mensagens, chamadas e convite daquela conversa.
    const convMuted = normalizeNotificationPreferences({
      ...base,
      mutedConversationIds: [CONV_A],
      soundEnabled: false,
    });
    expect(
      shouldDeliverNotification(convMuted, "message", {
        conversationId: CONV_A,
      }),
    ).toEqual({
      allowFeed: false,
      allowBadge: false,
      allowToast: false,
      allowSound: false,
      allowBrowserPush: false,
    });
    expect(
      shouldDeliverNotification(convMuted, "message", {
        conversationId: CONV_B,
      }),
    ).toEqual({
      allowFeed: true,
      allowBadge: true,
      allowToast: true,
      allowSound: false,
      allowBrowserPush: false,
    });

    // muteAll bloqueia tudo independentemente das categorias individuais.
    const globalMuted = normalizeNotificationPreferences({
      ...base,
      muteAll: true,
      browserPushEnabled: true,
    });
    for (const cat of [
      "message",
      "voice_call",
      "project_like",
      "project_comment",
      "friend_request",
      "friend_accepted",
      "group_invite",
    ] as const) {
      expect(shouldDeliverNotification(globalMuted, cat)).toEqual({
        allowFeed: false,
        allowBadge: false,
        allowToast: false,
        allowSound: false,
        allowBrowserPush: false,
      });
    }
  });
});

describe("notifications service & Supabase error diagnostics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists prefs locally, guards cross-user updates, and handles pending DB migration", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
    });

    const prefs = normalizeNotificationPreferences({
      muteAll: false,
      categories: { project_likes: false },
    });

    writeLocalNotificationPrefs(prefs, USER_A);
    expect(readLocalNotificationPrefs(USER_A)?.categories.project_likes).toBe(
      false,
    );

    const mismatchedClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: USER_B } } },
          error: null,
        }),
      },
      from: vi.fn(),
    } as unknown as CoditSupabaseClient;

    await expect(
      persistUserNotificationPrefs(USER_A, prefs, mismatchedClient),
    ).rejects.toMatchObject({
      name: "NotificationServiceError",
      code: "AUTH_USER_MISMATCH",
    } satisfies Partial<NotificationServiceError>);

    // Caso 1: banco migrado com profiles.notification_prefs
    const eqUpdate = vi.fn().mockResolvedValue({ error: null, status: 200 });
    const update = vi.fn().mockReturnValue({ eq: eqUpdate });
    const migratedClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: USER_A } } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({ update }),
    } as unknown as CoditSupabaseClient;

    const saved = await persistUserNotificationPrefs(
      USER_A,
      prefs,
      migratedClient,
    );
    expect(saved.syncedToDb).toBe(true);
    expect(update).toHaveBeenCalledWith({
      notification_prefs: toDatabaseNotificationPrefs(prefs),
    });

    // Caso 2: coluna ausente (PGRST204) aciona fallback em user_metadata
    const updateUser = vi.fn().mockResolvedValue({ data: {}, error: null });
    const legacyClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: USER_A } } },
          error: null,
        }),
        updateUser,
      },
      from: vi.fn().mockReturnValue({
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({
            error: {
              code: "PGRST204",
              message:
                "Could not find the 'notification_prefs' column of 'profiles'",
            },
            status: 400,
          }),
        }),
      }),
    } as unknown as CoditSupabaseClient;

    const fallbackSaved = await persistUserNotificationPrefs(
      USER_A,
      prefs,
      legacyClient,
    );
    expect(fallbackSaved.syncedToDb).toBe(false);
    expect(updateUser).toHaveBeenCalledWith({
      data: {
        codit_notification_prefs: toDatabaseNotificationPrefs(prefs),
      },
    });

    // fetchUserNotificationPrefs prioriza DB quando disponível
    const fetchClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                notification_prefs: {
                  mute_all: true,
                  categories: { project_comments: false },
                },
              },
              error: null,
            }),
          }),
        }),
      }),
    } as unknown as CoditSupabaseClient;

    const fetched = await fetchUserNotificationPrefs(
      { id: USER_A, user_metadata: {} },
      fetchClient,
    );
    expect(fetched.muteAll).toBe(true);
    expect(fetched.categories.project_comments).toBe(false);
  });

  it("lists enriched notifications, handles missing table cleanly, and runs batch RPCs", async () => {
    const sampleRow: NotificationRow = {
      id: NOTIF_1,
      recipient_id: USER_A,
      actor_id: USER_B,
      category: "project_like",
      title: "Maria Oliveira curtiu seu projeto",
      body: "Calculadora JS",
      link_href: "/comunidade?project=123",
      entity_key: "like:123:" + USER_B,
      read_at: null,
      created_at: "2026-11-24T12:00:00.000Z",
    };

    const actorProfile: PublicProfileRow = {
      id: USER_B,
      username: "maria.dev",
      full_name: "Maria Oliveira",
      avatar_url: null,
      bio: null,
      github_username: null,
      headline: null,
      location: null,
      website_url: null,
      linkedin_url: null,
      banner_preset: "nebula",
      accent_theme: "violet",
      avatar_frame: "glow",
      octopy_companion: "coding",
      skills: [],
      created_at: "2026-11-24T10:00:00.000Z",
      updated_at: "2026-11-24T10:00:00.000Z",
    };

    const rpcMock = vi.fn().mockResolvedValue({ data: 2, error: null });
    const client = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: USER_A } } },
          error: null,
        }),
      },
      rpc: rpcMock,
      from: vi.fn((table: string) => {
        if (table === "notifications") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                order: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({
                    data: [sampleRow],
                    error: null,
                    status: 200,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockResolvedValue({
              data: [actorProfile],
              error: null,
              status: 200,
            }),
          }),
        };
      }),
    } as unknown as CoditSupabaseClient;

    const listed = await listUserNotifications(USER_A, { limit: 20 }, client);
    expect(listed.migrationMissing).toBe(false);
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.actor?.username).toBe("maria.dev");

    expect(await markAllNotificationsRead(USER_A, client)).toBe(2);
    expect(rpcMock).toHaveBeenCalledWith("mark_all_notifications_read");

    expect(await clearReadNotifications(USER_A, client)).toBe(2);
    expect(rpcMock).toHaveBeenCalledWith("clear_read_notifications");

    // Tabela ainda não criada -> migrationMissing = true sem lançar exceção
    const unmigratedClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue({
                data: null,
                error: {
                  code: "42P01",
                  message: 'relation "public.notifications" does not exist',
                },
                status: 404,
              }),
            }),
          }),
        }),
      }),
    } as unknown as CoditSupabaseClient;

    const missingResult = await listUserNotifications(
      USER_A,
      {},
      unmigratedClient,
    );
    expect(missingResult.migrationMissing).toBe(true);
    expect(missingResult.items).toEqual([]);
  });

  it("identifies missing notifications migration in Supabase errors", () => {
    const err = {
      code: "PGRST205",
      message: "Could not find the table 'public.notifications' in the schema cache",
    };

    expect(detectMissingMigrationName(err)).toBe(
      "20261124000004_add_notifications_system.sql",
    );
    expect(mapSupabaseDatabaseError(err)).toContain(
      "As notificações estão indisponíveis",
    );

    const pushErr = {
      code: "PGRST205",
      message: "Could not find the table 'public.push_devices' in the schema cache",
    };
    expect(detectMissingMigrationName(pushErr)).toBe(
      "20261125000001_add_android_push_notifications.sql",
    );
    expect(mapSupabaseDatabaseError(pushErr)).toContain(
      "As notificações no celular estão indisponíveis",
    );
  });

  it("persists and revokes Android push tokens safely without crashing on RPC errors", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });

    const rpcMock = vi.fn().mockResolvedValue({ data: null, error: null });
    const client = { rpc: rpcMock } as unknown as CoditSupabaseClient;

    expect(await persistAndroidPushToken("invalid-id", "short", client)).toBe(
      false,
    );
    expect(rpcMock).not.toHaveBeenCalled();
    expect(hasActiveAndroidPushRegistration()).toBe(false);

    const validToken = "fcm_token_android_codit_1234567890_abcdef";
    expect(await persistAndroidPushToken(USER_A, validToken, client)).toBe(
      true,
    );
    expect(rpcMock).toHaveBeenCalledWith("register_push_device", {
      p_token: validToken,
    });
    expect(hasActiveAndroidPushRegistration()).toBe(true);

    // Simula rejeição da RPC no logout sem quebrar por falta de .catch() no PostgrestBuilder.
    const failingClient = {
      rpc: vi.fn().mockRejectedValue(new Error("network offline")),
    } as unknown as CoditSupabaseClient;

    await expect(
      unregisterCurrentAndroidPushDevice(failingClient),
    ).resolves.toBeUndefined();
    expect(hasActiveAndroidPushRegistration()).toBe(false);
    expect(store.size).toBe(0);
  });

  it("syncs auth session and ongoing call controls with Android native bridge safely", () => {
    const syncAuthSession = vi.fn();
    const clearAuthSession = vi.fn();
    const startOrUpdateCallNotification = vi.fn();
    const stopCallNotification = vi.fn();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-123");
    vi.stubGlobal("window", {
      CoditNative: {
        getInsets: () => "0,0,0,0",
        syncAuthSession,
        clearAuthSession,
        startOrUpdateCallNotification,
        stopCallNotification,
      },
    });

    try {
      syncNativeAuthSession({
        access_token: "jwt-access",
        refresh_token: "jwt-refresh",
        expires_at: 1_900_000_000,
        user: { id: USER_A },
      } as never);

      expect(syncAuthSession).toHaveBeenCalledTimes(1);
      const syncedPayload = JSON.parse(syncAuthSession.mock.calls[0]?.[0] as string);
      expect(syncedPayload).toMatchObject({
        supabaseUrl: "https://example.supabase.co",
        anonKey: "anon-key-123",
        userId: USER_A,
        accessToken: "jwt-access",
        refreshToken: "jwt-refresh",
      });

      startOrUpdateNativeCallNotification({
        conversationId: CONV_A,
        conversationTitle: "Bruno",
        isGroup: false,
        isMuted: true,
        participantCount: 2,
        startedAtMs: 1_700_000_000_000,
        avatarUrl: "/icons/octopy-coding.png",
        username: "bruno",
      });
      expect(startOrUpdateCallNotification).toHaveBeenCalledTimes(1);
      expect(
        JSON.parse(startOrUpdateCallNotification.mock.calls[0]?.[0] as string),
      ).toMatchObject({
        conversationId: CONV_A,
        isMuted: true,
        avatarUrl: "/icons/octopy-coding.png",
      });

      stopNativeCallNotification();
      expect(stopCallNotification).toHaveBeenCalledTimes(1);

      clearNativeAuthSession();
      expect(clearAuthSession).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it("computes daily & streak reminder schedule and skips today when user already studied (C3)", () => {
    const now = new Date(2026, 11, 3, 14, 0, 0, 0);

    expect(hasStudiedToday(studyDayKey(now), now)).toBe(true);
    expect(hasStudiedToday("2026-12-01", now)).toBe(false);
    expect(hasStudiedToday(null, now)).toBe(false);

    // Ainda não estudou hoje e 19:00 está no futuro -> agenda para hoje 19:00
    const sameDay = computeNextDailyReminderDate("19:00", false, now);
    expect(sameDay.getDate()).toBe(3);
    expect(sameDay.getHours()).toBe(19);
    expect(sameDay.getMinutes()).toBe(0);

    // Já estudou hoje -> pula hoje e agenda para amanhã 19:00
    const skippedToday = computeNextDailyReminderDate("19:00", true, now);
    expect(skippedToday.getDate()).toBe(4);
    expect(skippedToday.getHours()).toBe(19);

    // Horário já passou hoje (09:30 < 14:00) -> agenda para amanhã 09:30
    const passedToday = computeNextDailyReminderDate("09:30", false, now);
    expect(passedToday.getDate()).toBe(4);
    expect(passedToday.getHours()).toBe(9);
    expect(passedToday.getMinutes()).toBe(30);

    expect(buildDailyReminderCopy(0).title).toContain("Codit");
    expect(buildDailyReminderCopy(5).title).toContain("5 dias");
    expect(buildDailyReminderCopy(1).title).toContain("1 dia");
  });
});
