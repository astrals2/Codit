"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isAuthRetryableFetchError, type Session, type User } from "@supabase/supabase-js";
import {
  clearNativeAuthSession,
  syncNativeAuthSession,
} from "@/lib/codit-native-bridge";
import { clearWidgetSnapshot } from "@/lib/native-widget";
import { isTauriDesktop } from "@/lib/desktop-updater";
import {
  cancelDesktopOAuth,
  clearNativeOAuthFlow,
  closeCapacitorOAuthBrowser,
  completeOAuthCallbackUrl,
  hasActiveNativeOAuthFlow,
  isCapacitorNative,
  isGitHubReturnUrl,
  isNativeHandoffPath,
  isSupportedNativeCallbackUrl,
  parseOAuthCallbackUrl,
  subscribeCapacitorOAuthCallback,
  subscribeDesktopOAuthCallback,
} from "@/lib/native-oauth";
import { getSupabaseClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { ProfileRow } from "@/lib/supabase/database.types";
import { mapSupabaseAuthError } from "@/lib/supabase/errors";
import { signOutUser } from "@/modules/auth/auth-service";
import { invalidateStreakPairsCache } from "@/modules/gamification/pair-streak-service";
import {
  canManageAdmins as checkCanManageAdmins,
  isAdmin as checkIsAdmin,
  isFounder as checkIsFounder,
} from "@/modules/auth/role-guards";
import { unregisterCurrentAndroidPushDevice } from "@/modules/notifications/push-notification-service";
import { unregisterCurrentWebPushDevice } from "@/modules/notifications/web-push-service";
import { ensureProfile, ProfileServiceError } from "@/modules/profiles/profile-service";
import {
  consumePasswordRecoveryRequest,
  hasPendingPasswordRecoveryRequest,
  resolvePostAuthDestination,
} from "@/modules/auth/password-recovery";
import { consumePostAuthPath } from "@/modules/auth/post-auth-path";
import { isSessionExpired, readStoredSession } from "@/modules/auth/stored-session";
import { translateForScreen } from "@/modules/i18n/i18n-service";

/** Tempo que a abertura espera a renovação antes de mostrar a tela com a sessão guardada. */
const SLOW_RENEWAL_MS = 4_000;

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: ProfileRow | null;
  isFounder: boolean;
  isAdmin: boolean;
  canManageAdmins: boolean;
  isLoading: boolean;
  isConfigured: boolean;
  authError: string | null;
  refreshProfile: () => Promise<ProfileRow | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const skipAuthInit = isNativeHandoffPath(pathname);
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(
    configured && !skipAuthInit,
  );
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (isLoading) {
      return;
    }
    syncNativeAuthSession(session);
  }, [isLoading, session]);

  const syncUserProfile = useCallback(async (targetUser: User | null) => {
    if (!targetUser) {
      setProfile(null);
      return null;
    }

    const client = getSupabaseClient();
    if (!client) {
      return null;
    }

    try {
      const ensured = await ensureProfile(targetUser, client);
      setProfile(ensured);
      setAuthError(null);
      return ensured;
    } catch (error) {
      if (error instanceof ProfileServiceError) {
        setAuthError(error.message);
      } else {
        setAuthError(
          "Sessão autenticada, mas não foi possível sincronizar o perfil no banco de dados.",
        );
      }
      return null;
    }
  }, []);

  useEffect(() => {
    if (skipAuthInit) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let cancelled = false;
    let unsubDesktop: () => void = () => {};
    let unsubCapacitor: () => void = () => {};

    async function handleNativeCallbackUrl(rawUrl: string) {
      if (!client || cancelled) {
        return;
      }
      // Retorno da conexão com o GitHub (não é login): conclui com o JWT atual.
      if (isGitHubReturnUrl(rawUrl)) {
        if (isCapacitorNative()) {
          await closeCapacitorOAuthBrowser();
        }
        if (isTauriDesktop()) {
          await cancelDesktopOAuth();
        }
        const { completeGitHubConnectFromUrl } = await import(
          "@/modules/github/github-service"
        );
        await completeGitHubConnectFromUrl(rawUrl);
        return;
      }
      if (!isSupportedNativeCallbackUrl(rawUrl)) {
        return;
      }

      const parsed = parseOAuthCallbackUrl(rawUrl);
      if (
        parsed.kind === "code" &&
        !hasActiveNativeOAuthFlow() &&
        !hasPendingPasswordRecoveryRequest()
      ) {
        return;
      }
      const destination = resolvePostAuthDestination({
        otpType: parsed.kind === "token_hash" ? parsed.type : null,
        recoveryRequested: consumePasswordRecoveryRequest(),
        returnPath: consumePostAuthPath(),
      });

      if (isCapacitorNative()) {
        await closeCapacitorOAuthBrowser();
      }

      setIsLoading(true);
      setAuthError(null);

      try {
        const result = await completeOAuthCallbackUrl(rawUrl, client);
        clearNativeOAuthFlow();
        // O servidor local segue ouvindo até aqui (um callback forjado não o derruba).
        if (isTauriDesktop()) {
          void cancelDesktopOAuth();
        }
        if (cancelled) {
          return;
        }

        if (result.session || result.user) {
          void client.realtime.setAuth(result.session?.access_token ?? null);
          setSession(result.session);
          setUser(result.user);
          if (result.user) {
            await syncUserProfile(result.user);
          }
          if (!cancelled && pathnameRef.current !== destination) {
            router.replace(destination);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setAuthError(
            error instanceof Error
              ? error.message
              : "Não foi possível concluir o login externo.",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    async function loadInitialSession() {
      if (!client) {
        return;
      }

      // Token vencido e servidor de contas sem resposta: a sessão continua guardada, então a
      // pessoa segue conectada e o que já foi baixado abre. O cliente tenta renovar sozinho.
      const stored = readStoredSession();
      const keepStoredSession = () => {
        if (cancelled || !stored) return;
        setSession(stored);
        setUser(stored.user);
        setAuthError(translateForScreen("auth.keptSignedIn"));
        setIsLoading(false);
      };
      const slowTimer =
        stored && isSessionExpired(stored)
          ? setTimeout(keepStoredSession, navigator.onLine ? SLOW_RENEWAL_MS : 0)
          : undefined;

      try {
        const { data, error } = await client.auth.getSession();
        if (cancelled) {
          return;
        }

        if (error && stored && isAuthRetryableFetchError(error)) {
          keepStoredSession();
          return;
        }
        if (error) {
          setAuthError(mapSupabaseAuthError(error));
          setSession(null);
          setUser(null);
          setProfile(null);
          setIsLoading(false);
          return;
        }

        setSession(data.session);

        let activeSession = data.session;
        const expiresAtMs = activeSession?.expires_at
          ? activeSession.expires_at * 1000
          : null;
        const isExpiringOrExpired =
          expiresAtMs !== null && expiresAtMs <= Date.now() + 30_000;
        const browserOnline =
          typeof navigator === "undefined" ? true : navigator.onLine;

        if (activeSession && isExpiringOrExpired && browserOnline) {
          const refreshed = await client.auth.refreshSession();
          if (cancelled) {
            return;
          }
          if (stored && isAuthRetryableFetchError(refreshed.error)) {
            keepStoredSession();
            return;
          }
          if (refreshed.error || !refreshed.data.session) {
            await client.auth.signOut({ scope: "local" }).catch(() => undefined);
            setAuthError("Sua sessão expirou. Entre novamente para continuar.");
            setSession(null);
            setUser(null);
            setProfile(null);
            setIsLoading(false);
            return;
          }
          activeSession = refreshed.data.session;
          setSession(activeSession);
        }

        setSession(activeSession);
        void client.realtime.setAuth(activeSession?.access_token ?? null);
        setUser(activeSession?.user ?? null);

        if (activeSession?.user) {
          await syncUserProfile(activeSession.user);
        } else {
          setProfile(null);
        }
      } catch (error) {
        if (!cancelled) {
          setAuthError(mapSupabaseAuthError(error));
        }
      } finally {
        clearTimeout(slowTimer);
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadInitialSession();

    void subscribeDesktopOAuthCallback((url) => {
      void handleNativeCallbackUrl(url);
    }).then((cleanup) => {
      if (cancelled) {
        cleanup();
      } else {
        unsubDesktop = cleanup;
      }
    });

    void subscribeCapacitorOAuthCallback((url) => {
      void handleNativeCallbackUrl(url);
    }).then((cleanup) => {
      if (cancelled) {
        cleanup();
      } else {
        unsubCapacitor = cleanup;
      }
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, nextSession) => {
      // Início sem sessão pode ser só falta de rede; `loadInitialSession` sabe a diferença.
      if (cancelled || (event === "INITIAL_SESSION" && !nextSession)) {
        return;
      }

      void client.realtime.setAuth(nextSession?.access_token ?? null);
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (nextSession?.user) {
        void syncUserProfile(nextSession.user);
      } else {
        setProfile(null);
      }

      setIsLoading(false);
    });

    return () => {
      cancelled = true;
      unsubDesktop();
      unsubCapacitor();
      subscription.unsubscribe();
    };
  }, [router, skipAuthInit, syncUserProfile]);

  // Perfil que não carregou ao abrir volta sozinho quando a rede ou a pessoa volta.
  const isProfileMissing = Boolean(user) && !profile && !isLoading;
  useEffect(() => {
    if (!isProfileMissing) return;
    const retry = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void syncUserProfile(user);
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [isProfileMissing, syncUserProfile, user]);

  const refreshProfile = useCallback(async () => {
    return syncUserProfile(user);
  }, [syncUserProfile, user]);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    clearNativeAuthSession();
    clearWidgetSnapshot();
    invalidateStreakPairsCache();
    await Promise.allSettled([
      unregisterCurrentAndroidPushDevice(client),
      unregisterCurrentWebPushDevice(client),
    ]);
    await signOutUser(client);
    setSession(null);
    setUser(null);
    setProfile(null);
    setAuthError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      session,
      profile,
      isFounder: checkIsFounder(profile),
      isAdmin: checkIsAdmin(profile),
      canManageAdmins: checkCanManageAdmins(profile),
      isLoading,
      isConfigured: configured,
      authError,
      refreshProfile,
      signOut,
    }),
    [
      user,
      session,
      profile,
      isLoading,
      configured,
      authError,
      refreshProfile,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth deve ser utilizado dentro de <AuthProvider>.");
  }
  return context;
}
