"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import {
  completeOAuthCallbackUrl,
  isPkceVerifierMissingError,
  parseOAuthCallbackUrl,
} from "@/lib/native-oauth";
import { getSupabaseClient } from "@/lib/supabase/client";
import { mapSupabaseAuthError } from "@/lib/supabase/errors";
import {
  consumePasswordRecoveryRequest,
  PASSWORD_RESET_PATH,
  resolvePostAuthDestination,
} from "@/modules/auth/password-recovery";
import { consumePostAuthPath } from "@/modules/auth/post-auth-path";
import { ensureProfile } from "@/modules/profiles/profile-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

export default function AuthCallbackPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusTitle, setStatusTitle] = useState<string>(
    t("page.finishingYourSignInSecurely"),
  );

  useEffect(() => {
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    // Native builds retain their original navigation. Public confirmation returns
    // to the download page, while recovery still opens the reset form.
    function continueTo(destination: string) {
      if (process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1") {
        const pathname = new URL(destination, window.location.origin).pathname;
        window.location.replace(pathname === "/conectar" || pathname === PASSWORD_RESET_PATH ? destination : "/");
      } else {
        router.replace(destination);
      }
    }

    async function completeCallback() {
      const currentHref =
        typeof window !== "undefined" ? window.location.href : "";
      const parsedCallback = parseOAuthCallbackUrl(currentHref);
      const destination = resolvePostAuthDestination({
        otpType:
          parsedCallback.kind === "token_hash" ? parsedCallback.type : null,
        recoveryRequested: consumePasswordRecoveryRequest(),
        returnPath: consumePostAuthPath(),
      });

      if (
        typeof window !== "undefined" &&
        (window.location.search || window.location.hash)
      ) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname,
        );
      }

      if (destination === PASSWORD_RESET_PATH) {
        setStatusTitle(translateForScreen("page.openingThePasswordChangeSecurely"));
      } else if (parsedCallback.kind === "token_hash") {
        setStatusTitle(translateForScreen("page.confirmingYourEmailSecurely"));
      }

      if (parsedCallback.kind === "error") {
        if (!cancelled) {
          setErrorMessage(parsedCallback.message);
        }
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        if (!cancelled) {
          setErrorMessage(
            translateForScreen("page.supabaseIsNotSetUpIn"),
          );
        }
        return;
      }

      // Token hash de e-mail sempre deve ser validado via verifyOtp, mesmo se
      // houver estado prévio no navegador.
      if (parsedCallback.kind === "token_hash") {
        try {
          const completed = await completeOAuthCallbackUrl(currentHref, client);
          if (cancelled) {
            return;
          }
          if (completed.user) {
            try {
              await ensureProfile(completed.user, client);
            } catch {
              // AuthProvider sincroniza em seguida se falhar aqui.
            }
            if (!cancelled) {
              continueTo(destination);
            }
            return;
          }
        } catch (callbackError) {
          if (!cancelled) {
            setErrorMessage(
              callbackError instanceof Error
                ? callbackError.message
                : translateForScreen("page.weCouldNotConfirmYourEmail"),
            );
          }
          return;
        }
      }

      const { data, error } = await client.auth.getSession();
      if (cancelled) {
        return;
      }

      if (error) {
        setErrorMessage(
          mapSupabaseAuthError(error, { operation: "callback.getSession" }),
        );
        return;
      }

      if (data.session?.user) {
        try {
          await ensureProfile(data.session.user, client);
        } catch {
          // Não bloqueia redirecionamento se o perfil sincronizar no provider.
        }
        if (!cancelled) {
          continueTo(destination);
        }
        return;
      }

      if (parsedCallback.kind === "code") {
        try {
          const completed = await completeOAuthCallbackUrl(currentHref, client);
          if (cancelled) {
            return;
          }
          if (completed.user) {
            try {
              await ensureProfile(completed.user, client);
            } catch {
              // Ignora erro não-fatal aqui; AuthProvider reportará se necessário.
            }
            if (!cancelled) {
              continueTo(destination);
            }
            return;
          }
        } catch (callbackError) {
          const fallbackSession = await client.auth.getSession();
          if (cancelled) {
            return;
          }
          if (fallbackSession.data.session?.user) {
            try {
              await ensureProfile(fallbackSession.data.session.user, client);
            } catch {
              // Não bloqueia redirecionamento.
            }
            if (!cancelled) {
              continueTo(destination);
            }
            return;
          }

          if (isPkceVerifierMissingError(callbackError)) {
            setErrorMessage(
              translateForScreen("page.ifYouClickedTheConfirmationLink"),
            );
          } else {
            setErrorMessage(
              callbackError instanceof Error
                ? callbackError.message
                : translateForScreen("page.weCouldNotConfirmTheReturning"),
            );
          }
          return;
        }
      }

      const authListener = client.auth.onAuthStateChange(
        (event, nextSession) => {
          if (cancelled) {
            return;
          }
          if (
            (event === "SIGNED_IN" ||
              event === "INITIAL_SESSION" ||
              event === "PASSWORD_RECOVERY") &&
            nextSession?.user
          ) {
            const nextDestination =
              event === "PASSWORD_RECOVERY" ? PASSWORD_RESET_PATH : destination;
            void (async () => {
              try {
                await ensureProfile(nextSession.user, client);
              } catch {
                // Ignora erro não-fatal aqui; AuthProvider reportará se necessário.
              }
              if (!cancelled) {
                continueTo(nextDestination);
              }
            })();
          }
        },
      );
      subscription = authListener.data.subscription;

      timeoutId = setTimeout(() => {
        if (!cancelled) {
          setErrorMessage(
            translateForScreen("page.weCouldNotConfirmTheReturning2"),
          );
        }
      }, 6000);
    }

    void completeCallback();

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      subscription?.unsubscribe();
    };
  }, [router]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center justify-center px-4 pt-[calc(2.5rem+var(--codit-safe-top))] pb-[calc(2.5rem+var(--codit-safe-bottom))] text-center">
      <div className="codit-panel w-full space-y-5 p-6 shadow-xs sm:p-8">
        <div className="flex justify-center">
          <OctopyBadge size={56} decorative={false} />
        </div>

        {errorMessage ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="inline-block rounded-lg bg-[var(--status-error)]/15 px-3 py-1 text-xs font-semibold text-[var(--status-error)]">
                {t("page.authenticationFailed")}
              </span>
              <h1 className="text-xl font-bold text-[var(--text-primary)]">
                {t("page.weCouldNotFinishSigningYou")}
              </h1>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                {errorMessage}
              </p>
            </div>

            <Link
              href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/" : "/auth"}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90"
            >
              {t("page.backToSignIn")}
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
            <h1 className="text-lg font-bold text-[var(--text-primary)]">{statusTitle}</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              {t("page.octopyIsGettingYourCoditProfile")}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
