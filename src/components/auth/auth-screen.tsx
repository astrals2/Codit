"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import {
  cancelDesktopOAuth,
  subscribeCapacitorBrowserFinished,
} from "@/lib/native-oauth";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import {
  consumePostAuthPath,
  rememberPostAuthPath,
  toSafeInternalPath,
} from "@/modules/auth/post-auth-path";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  getFieldErrors,
  loginSchema,
  signUpSchema,
  type LoginInput,
  type SignUpInput,
} from "@/modules/auth/auth-schemas";
import {
  AuthServiceError,
  EMAIL_RESEND_MAX_ATTEMPTS,
  getEmailResendStatus,
  resendSignUpConfirmationEmail,
  signInWithEmail,
  signInWithOAuthProvider,
  type OAuthLoginProvider,
  signUpWithEmail,
} from "@/modules/auth/auth-service";
import { PASSWORD_RESET_REQUEST_PATH } from "@/modules/auth/password-recovery";
import { CURRENT_PRIVACY_VERSION } from "@/modules/auth/auth-schemas";
import { recordErrorTelemetryDecision } from "@/modules/settings/privacy-settings";

type AuthMode = "login" | "signup";

function subscribeModeQuery(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  window.addEventListener("popstate", onStoreChange);
  return () => {
    window.removeEventListener("popstate", onStoreChange);
  };
}

function getModeQuerySnapshot(): AuthMode | null {
  if (typeof window === "undefined") {
    return null;
  }

  const mode = new URLSearchParams(window.location.search).get("mode");
  if (mode === "signup" || mode === "login") {
    return mode;
  }
  return null;
}

function readNextParam(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("next");
}

/** Destino depois do login neste mesmo documento. */
function readPostAuthPath(): string {
  const path = toSafeInternalPath(readNextParam());
  if (process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1") {
    return path && /^\/conectar(?:[?#]|$)/.test(path) ? path : "/conectar";
  }
  return path ?? "/conta";
}

function getServerModeQuerySnapshot(): AuthMode | null {
  return null;
}

function GitHubIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
      fill="currentColor"
    >
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28a12 12 0 0 0 0 10.76l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.28 6.62l4 3.1c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AuthScreen() {
  const router = useRouter();
  const isOnline = useIsOnline();
  const { user, profile, isLoading, isConfigured, authError, signOut } =
    useAuth();
  const { t } = useI18n();

  const urlMode = useSyncExternalStore(
    subscribeModeQuery,
    getModeQuerySnapshot,
    getServerModeQuerySnapshot,
  );
  const [selectedMode, setSelectedMode] = useState<AuthMode | null>(null);
  const mode: AuthMode = selectedMode ?? urlMode ?? "login";

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [shareErrorReports, setShareErrorReports] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof LoginInput | keyof SignUpInput, string>>
  >({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<
    string | null
  >(null);
  const [alreadyRegisteredNotice, setAlreadyRegisteredNotice] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [resendRemainingAttempts, setResendRemainingAttempts] = useState<number>(
    EMAIL_RESEND_MAX_ATTEMPTS,
  );
  const [resendingEmail, setResendingEmail] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendSuccess, setResendSuccess] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState<
    "email" | OAuthLoginProvider | "signout" | null
  >(null);
  const [oauthProvider, setOAuthProvider] =
    useState<OAuthLoginProvider>("google");
  const [externalAuthPlatform, setExternalAuthPlatform] = useState<
    "desktop" | "mobile" | null
  >(null);
  const [dismissedAuthError, setDismissedAuthError] = useState<string | null>(
    null,
  );

  const mobileFinishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const hasActiveAuthError =
    Boolean(authError) && authError !== dismissedAuthError;
  const isWaitingExternalOAuth =
    externalAuthPlatform !== null && !user && !hasActiveAuthError;
  const effectiveAction =
    (submittingAction === "google" || submittingAction === "github") &&
    hasActiveAuthError
      ? null
      : submittingAction;
  const isBusy = effectiveAction !== null || isWaitingExternalOAuth;
  const actionsDisabled = isBusy || !isConfigured || !isOnline;

  useEffect(() => {
    if (resendCountdown <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setResendCountdown((current) => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [resendCountdown]);

  useEffect(() => {
    if (externalAuthPlatform !== "mobile") {
      return;
    }

    let cancelled = false;
    let cleanup: () => void = () => {};

    void subscribeCapacitorBrowserFinished(() => {
      if (cancelled) {
        return;
      }

      if (mobileFinishTimerRef.current !== null) {
        clearTimeout(mobileFinishTimerRef.current);
      }

      mobileFinishTimerRef.current = setTimeout(() => {
        if (!cancelled) {
          setExternalAuthPlatform(null);
          setSubmittingAction((current) =>
            current === "google" || current === "github" ? null : current,
          );
        }
      }, 1500);
    }).then((unlisten) => {
      if (cancelled) {
        unlisten();
      } else {
        cleanup = unlisten;
      }
    });

    return () => {
      cancelled = true;
      if (mobileFinishTimerRef.current !== null) {
        clearTimeout(mobileFinishTimerRef.current);
        mobileFinishTimerRef.current = null;
      }
      cleanup();
    };
  }, [externalAuthPlatform]);

  function syncResendUiState(targetEmail: string) {
    const status = getEmailResendStatus(targetEmail);
    setPendingConfirmationEmail(targetEmail);
    setResendRemainingAttempts(status.remainingAttempts);
    setResendCountdown(status.retryAfterSeconds);
  }

  function switchMode(nextMode: AuthMode) {
    setSelectedMode(nextMode);
    setFieldErrors({});
    setFormError(null);
    setSuccessMessage(null);
    setAlreadyRegisteredNotice(false);
    setResendError(null);
    setResendSuccess(null);
  }

  async function handleCancelExternalWait() {
    if (mobileFinishTimerRef.current !== null) {
      clearTimeout(mobileFinishTimerRef.current);
      mobileFinishTimerRef.current = null;
    }

    if (externalAuthPlatform === "desktop") {
      await cancelDesktopOAuth();
    }

    setExternalAuthPlatform(null);
    setSubmittingAction(null);
  }

  async function handleResendConfirmation() {
    if (!pendingConfirmationEmail) {
      return;
    }
    setResendError(null);
    setResendSuccess(null);

    if (!isOnline) {
      setResendError(
        t("auth.error.offlineResend"),
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setResendError(
        t("page.supabaseIsNotSetUpIn"),
      );
      return;
    }

    setResendingEmail(true);
    try {
      const result = await resendSignUpConfirmationEmail(
        pendingConfirmationEmail,
        client,
      );
      setResendCountdown(result.cooldownSeconds);
      setResendRemainingAttempts(result.remainingAttempts);
      setResendSuccess(
        t("auth.resend.sent", { email: pendingConfirmationEmail }),
      );
    } catch (error) {
      const latest = getEmailResendStatus(pendingConfirmationEmail);
      setResendCountdown(latest.retryAfterSeconds);
      setResendRemainingAttempts(latest.remainingAttempts);
      setResendError(
        error instanceof Error
          ? error.message
          : t("auth.error.resend"),
      );
    } finally {
      setResendingEmail(false);
    }
  }

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setSuccessMessage(null);
    setAlreadyRegisteredNotice(false);
    setResendError(null);
    setResendSuccess(null);
    setDismissedAuthError(authError);

    if (!isOnline) {
      setFormError(
        t("auth.error.offlineForm"),
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setFormError(
        t("page.supabaseIsNotSetUpIn"),
      );
      return;
    }

    if (mode === "login") {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        setFieldErrors(getFieldErrors(parsed.error));
        return;
      }

      setSubmittingAction("email");
      try {
        await signInWithEmail(parsed.data, client);
        router.push(readPostAuthPath());
      } catch (error) {
        setFormError(
          error instanceof Error
            ? error.message
            : t("auth.error.signIn"),
        );
        if (
          error instanceof AuthServiceError &&
          error.code?.toLowerCase() === "email_not_confirmed"
        ) {
          syncResendUiState(parsed.data.email);
        }
      } finally {
        setSubmittingAction(null);
      }
      return;
    }

    const parsed = signUpSchema.safeParse({
      fullName,
      username,
      email,
      password,
      confirmPassword,
      acceptedTerms,
    });
    if (!parsed.success) {
      setFieldErrors(getFieldErrors(parsed.error));
      return;
    }

    setSubmittingAction("email");
    // A confirmação por e-mail volta por /auth/callback, sem o `next` da URL.
    rememberPostAuthPath(readNextParam());
    recordErrorTelemetryDecision(shareErrorReports, CURRENT_PRIVACY_VERSION);
    try {
      const result = await signUpWithEmail(parsed.data, client);
      if (result.alreadyRegistered) {
        setAlreadyRegisteredNotice(true);
        syncResendUiState(parsed.data.email);
        setPassword("");
        setConfirmPassword("");
      } else if (result.needsEmailConfirmation) {
        syncResendUiState(parsed.data.email);
        setSuccessMessage(
          t("auth.signup.created", { email: parsed.data.email }),
        );
        setPassword("");
        setConfirmPassword("");
      } else {
        consumePostAuthPath();
        router.push(readPostAuthPath());
      }
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : t("auth.error.signUp"),
      );
    } finally {
      setSubmittingAction(null);
    }
  }

  async function handleOAuthLogin(provider: OAuthLoginProvider) {
    const providerLabel = provider === "github" ? "GitHub" : "Google";
    setFieldErrors({});
    setFormError(null);
    setSuccessMessage(null);
    setDismissedAuthError(authError);

    if (!isOnline) {
      setFormError(
        t("auth.error.offlineOAuth", { provider: providerLabel }),
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setFormError(
        t("page.supabaseIsNotSetUpIn"),
      );
      return;
    }

    setOAuthProvider(provider);
    setSubmittingAction(provider);
    rememberPostAuthPath(readNextParam());
    try {
      const result = await signInWithOAuthProvider(provider, client);
      if (result.mode === "external_desktop") {
        setExternalAuthPlatform("desktop");
        setSubmittingAction(null);
      } else if (result.mode === "external_mobile") {
        setExternalAuthPlatform("mobile");
        setSubmittingAction(null);
      }
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : t("auth.error.oauth", { provider: providerLabel }),
      );
      setExternalAuthPlatform(null);
      setSubmittingAction(null);
    }
  }

  async function handleSignOut() {
    setFormError(null);
    setSubmittingAction("signout");
    try {
      await signOut();
      setSuccessMessage(t("auth.signedOut"));
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : t("auth.error.signOut"),
      );
    } finally {
      setSubmittingAction(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <main className="grid flex-1 items-start gap-8 lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:gap-12">
        {/* Identidade acolhedora à esquerda (sem caixa pesada) */}
        <section
          aria-labelledby="octopy-welcome-title"
          className="order-2 space-y-6 py-2 lg:order-1"
        >
          <div className="flex items-center gap-4">
            <OctopyBadge
              size={60}
              variant="happy"
              decorative={false}
              className="shrink-0 rounded-2xl shadow-sm"
            />
            <div>
              <h1
                id="octopy-welcome-title"
                className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl"
              >
                {mode === "login"
                  ? t("auth.hero.loginTitle")
                  : t("auth.hero.signupTitle")}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {t("auth.hero.tagline")}
              </p>
            </div>
          </div>

          <p className="max-w-[54ch] border-l-2 border-[var(--accent-primary)]/50 pl-4 text-sm leading-relaxed text-[var(--text-primary)]/90">
            {mode === "login"
              ? t("auth.hero.loginBody")
              : t("auth.hero.signupBody")}
          </p>

          <ul className="space-y-2.5 text-sm text-[var(--text-secondary)]">
            <li className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
              />
              <span>{t("auth.hero.point1")}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
              />
              <span>{t("auth.hero.point2")}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
              />
              <span>{t("auth.hero.point3")}</span>
            </li>
          </ul>
        </section>

        {/* Formulário limpo */}
        <section
          aria-label={t("auth.titleSignIn")}
          className="codit-panel order-1 p-5 shadow-xs sm:p-7 lg:order-2"
        >
          {!isConfigured ? (
            <div
              role="status"
              className="mb-4 rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
            >
              <p className="font-semibold">{t("authScreen.supabaseSetupPending")}</p>
              <p className="mt-1 text-[var(--text-secondary)]">
                {t("authScreen.add")}{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  NEXT_PUBLIC_SUPABASE_URL
                </code>{" "}
                e{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  NEXT_PUBLIC_SUPABASE_ANON_KEY
                </code>{" "}
                em <code className="font-mono">.env.local</code> {t("authScreen.toTurnOnSignIn")}
              </p>
            </div>
          ) : null}

          {!isOnline ? (
            <div
              role="status"
              className="mb-4 rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
            >
              {t("auth.offlineBanner")}
            </div>
          ) : null}

          {authError ? (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
            >
              {authError}
            </div>
          ) : null}

          {isLoading ? (
            <div className="space-y-4 py-8 text-center">
              <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
              <p className="text-sm text-[var(--text-secondary)]">
                {t("auth.checkingSession")}
              </p>
            </div>
          ) : user ? (
            <div className="space-y-5 py-2">
              <div className="space-y-1.5">
                <span className="inline-flex items-center rounded-lg bg-accent-soft px-2.5 py-1 text-xs font-semibold text-[var(--accent-primary-hover)]">
                  {t("auth.session.active")}
                </span>
                <h2 className="text-xl font-bold text-[var(--text-primary)]">
                  {t("auth.session.hello", { name: profile?.full_name || user.email || "" })}
                </h2>
                <p className="text-sm text-[var(--text-secondary)]">
                  {t("auth.session.signedInAs")}{" "}
                  <span className="font-medium text-[var(--text-primary)]">
                    {user.email}
                  </span>
                  .
                </p>
              </div>

              {successMessage ? (
                <p
                  role="status"
                  className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  {successMessage}
                </p>
              ) : null}

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Link
                  href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/conectar" : "/projetos"}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90"
                >
                  {process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "Conectar aparelho" : t("auth.session.openProjects")}
                </Link>
                <Link
                  href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/" : "/conta"}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                >
                  {process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "Baixar o Codit" : t("auth.goToProfile")}
                </Link>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={effectiveAction === "signout"}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {effectiveAction === "signout"
                    ? t("auth.signingOut")
                    : t("auth.signOut")}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div
                role="tablist"
                aria-label={t("auth.modeSwitch")}
                className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "login"}
                  onClick={() => switchMode("login")}
                  className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                    mode === "login"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("auth.signIn")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "signup"}
                  onClick={() => switchMode("signup")}
                  className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                    mode === "signup"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("auth.signUp")}
                </button>
              </div>

              {isWaitingExternalOAuth ? (
                <div
                  role="status"
                  className="space-y-3 rounded-xl border border-[var(--accent-primary)]/40 bg-accent-soft/50 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
                >
                  <p className="font-semibold text-[var(--accent-primary-hover)]">
                    {t("auth.oauth.waiting")}
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    {t("auth.oauth.waitingBody", { provider: oauthProvider === "github" ? "GitHub" : "Google" })}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCancelExternalWait()}
                    className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                  >
                    {t("auth.oauth.cancel")}
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => void handleOAuthLogin("google")}
                disabled={actionsDisabled}
                className="inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <GoogleIcon />
                <span>
                  {effectiveAction === "google"
                    ? t("auth.submitting")
                    : isWaitingExternalOAuth
                      ? t("auth.submitting")
                      : t("auth.continueWithGoogle")}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleOAuthLogin("github")}
                disabled={actionsDisabled}
                className="inline-flex min-h-11 w-full items-center justify-center gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <GitHubIcon />
                <span>
                  {effectiveAction === "github"
                    ? t("auth.submitting")
                    : t("auth.continueWithGitHub")}
                </span>
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="grow border-t border-[var(--border-subtle)]" />
                <span className="mx-3 shrink-0 text-xs text-[var(--text-secondary)]">
                  {t("auth.orWithEmail")}
                </span>
                <div className="grow border-t border-[var(--border-subtle)]" />
              </div>

              <form
                onSubmit={(event) => void handleEmailSubmit(event)}
                noValidate
                className="space-y-4"
              >
                {mode === "signup" ? (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="codit-auth-fullname"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {t("auth.fullNameLabel")}
                      </label>
                      <input
                        id="codit-auth-fullname"
                        name="fullName"
                        type="text"
                        autoComplete="name"
                        placeholder={t("auth.fullNamePlaceholder")}
                        value={fullName}
                        onChange={(event) => setFullName(event.target.value)}
                        aria-invalid={Boolean(fieldErrors.fullName)}
                        aria-describedby={
                          fieldErrors.fullName
                            ? "codit-auth-fullname-error"
                            : undefined
                        }
                        className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
                      />
                      {fieldErrors.fullName ? (
                        <p
                          id="codit-auth-fullname-error"
                          className="text-xs font-medium text-[var(--status-error)]"
                        >
                          {fieldErrors.fullName}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="codit-auth-username"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {t("authScreen.usernameInTheCommunityOptional")}
                      </label>
                      <div
                        data-field-shell
                        className="flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 focus-within:border-[var(--accent-primary)]"
                      >
                        <span
                          aria-hidden="true"
                          className="pr-1 font-mono text-sm text-[var(--text-secondary)]"
                        >
                          @
                        </span>
                        <input
                          id="codit-auth-username"
                          name="username"
                          type="text"
                          autoComplete="username"
                          placeholder={t("auth.username.placeholder")}
                          value={username}
                          onChange={(event) => setUsername(event.target.value)}
                          aria-invalid={Boolean(fieldErrors.username)}
                          aria-describedby={
                            fieldErrors.username
                              ? "codit-auth-username-error"
                              : "codit-auth-username-hint"
                          }
                          className="w-full bg-transparent py-2.5 font-mono text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none sm:text-sm"
                        />
                      </div>
                      {!fieldErrors.username ? (
                        <p
                          id="codit-auth-username-hint"
                          className="text-[11px] text-[var(--text-secondary)]"
                        >
                          {t("auth.username.hint")}
                        </p>
                      ) : (
                        <p
                          id="codit-auth-username-error"
                          className="text-xs font-medium text-[var(--status-error)]"
                        >
                          {fieldErrors.username}
                        </p>
                      )}
                    </div>
                  </>
                ) : null}

                <div className="space-y-1.5">
                  <label
                    htmlFor="codit-auth-email"
                    className="block text-xs font-semibold text-[var(--text-primary)]"
                  >
                    {t("auth.emailLabel")}
                  </label>
                  <input
                    id="codit-auth-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder={t("auth.emailPlaceholder")}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={
                      fieldErrors.email ? "codit-auth-email-error" : undefined
                    }
                    className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
                  />
                  {fieldErrors.email ? (
                    <p
                      id="codit-auth-email-error"
                      className="text-xs font-medium text-[var(--status-error)]"
                    >
                      {fieldErrors.email}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="codit-auth-password"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      {t("auth.passwordLabel")}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      className="text-xs font-medium text-[var(--accent-primary-hover)] hover:underline"
                    >
                      {showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                    </button>
                  </div>
                  <input
                    id="codit-auth-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    placeholder={
                      mode === "login"
                        ? t("auth.password.placeholderLogin")
                        : t("auth.password.placeholderSignup")
                    }
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={
                      fieldErrors.password
                        ? "codit-auth-password-error"
                        : mode === "signup"
                          ? "codit-auth-password-hint"
                          : undefined
                    }
                    className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
                  />
                  {mode === "login" ? (
                    <Link
                      href={
                        email.trim()
                          ? `${PASSWORD_RESET_REQUEST_PATH}?email=${encodeURIComponent(email.trim())}`
                          : PASSWORD_RESET_REQUEST_PATH
                      }
                      className="inline-flex min-h-6 items-center text-xs font-medium text-[var(--accent-primary-hover)] underline-offset-4 hover:underline"
                    >
                      {t("auth.forgotPassword")}
                    </Link>
                  ) : null}
                  {mode === "signup" && !fieldErrors.password ? (
                    <p
                      id="codit-auth-password-hint"
                      className="text-[11px] text-[var(--text-secondary)]"
                    >
                      {t("auth.password.hint")}
                    </p>
                  ) : null}
                  {fieldErrors.password ? (
                    <p
                      id="codit-auth-password-error"
                      className="text-xs font-medium text-[var(--status-error)]"
                    >
                      {fieldErrors.password}
                    </p>
                  ) : null}
                </div>

                {mode === "signup" ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="codit-auth-confirm-password"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
                      {t("auth.confirmPasswordLabel")}
                    </label>
                    <input
                      id="codit-auth-confirm-password"
                      name="confirmPassword"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder={t("auth.confirmPasswordPlaceholder")}
                      value={confirmPassword}
                      onChange={(event) =>
                        setConfirmPassword(event.target.value)
                      }
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      aria-describedby={
                        fieldErrors.confirmPassword
                          ? "codit-auth-confirm-password-error"
                          : undefined
                      }
                      className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
                    />
                    {fieldErrors.confirmPassword ? (
                      <p
                        id="codit-auth-confirm-password-error"
                        className="text-xs font-medium text-[var(--status-error)]"
                      >
                        {fieldErrors.confirmPassword}
                      </p>
                    ) : null}

                    <div className="space-y-1 pt-1">
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <input
                          id="codit-auth-accept-terms"
                          name="acceptedTerms"
                          type="checkbox"
                          checked={acceptedTerms}
                          onChange={(event) =>
                            setAcceptedTerms(event.target.checked)
                          }
                          aria-invalid={Boolean(fieldErrors.acceptedTerms)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
                        />
                        <span>
                          {t("auth.termsPrefix")}{" "}
                          <Link
                            href="/privacidade"
                            className="font-semibold text-[var(--accent-primary-hover)] underline"
                          >
                            {t("auth.termsLink")}
                          </Link>{" "}
                          {t("auth.termsAnd")}{" "}
                          <Link
                            href="/termos"
                            className="font-semibold text-[var(--accent-primary-hover)] underline"
                          >
                            {t("auth.termsOfUseLink")}
                          </Link>
                          .
                        </span>
                      </label>
                      {fieldErrors.acceptedTerms ? (
                        <p className="text-xs font-medium text-[var(--status-error)]">
                          {fieldErrors.acceptedTerms}
                        </p>
                      ) : null}
                      <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <input
                          name="shareErrorReports"
                          type="checkbox"
                          checked={shareErrorReports}
                          onChange={(event) =>
                            setShareErrorReports(event.target.checked)
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
                        />
                        <span>{t("auth.shareErrors")}</span>
                      </label>
                    </div>
                  </div>
                ) : null}

                {formError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {formError}
                  </p>
                ) : null}

                {successMessage ? (
                  <p
                    role="status"
                    className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {successMessage}
                  </p>
                ) : null}

                {alreadyRegisteredNotice && pendingConfirmationEmail ? (
                  <div
                    role="status"
                    className="space-y-2.5 rounded-xl border border-[var(--status-warning)]/45 bg-[var(--status-warning)]/10 px-3.5 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
                  >
                    <p className="font-semibold">
                      {t("auth.registered.title")}
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      {t("auth.registered.body", { email: pendingConfirmationEmail })}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => switchMode("login")}
                        className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
                      >
                        {t("auth.registered.goLogin")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResendConfirmation()}
                        disabled={
                          resendingEmail ||
                          resendCountdown > 0 ||
                          resendRemainingAttempts <= 0 ||
                          !isOnline ||
                          !isConfigured
                        }
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {resendingEmail
                          ? t("auth.resend.sending")
                          : resendCountdown > 0
                            ? t("auth.resend.countdown", { seconds: resendCountdown })
                            : t("auth.resend.short")}
                      </button>
                    </div>
                  </div>
                ) : null}

                {pendingConfirmationEmail && !alreadyRegisteredNotice ? (
                  <div
                    role="status"
                    className="space-y-2.5 rounded-xl border border-[var(--accent-primary)]/35 bg-accent-soft/35 px-3.5 py-3 text-xs leading-relaxed text-[var(--text-primary)]"
                  >
                    <p className="font-semibold text-[var(--accent-primary-hover)]">
                      {t("auth.confirm.title", { email: pendingConfirmationEmail })}
                    </p>
                    <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)]">
                      <li>
                        {t("auth.confirm.tip1")}
                      </li>
                      <li>
                        {t("auth.confirm.tip2")}
                      </li>
                    </ul>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleResendConfirmation()}
                        disabled={
                          resendingEmail ||
                          resendCountdown > 0 ||
                          resendRemainingAttempts <= 0 ||
                          !isOnline ||
                          !isConfigured
                        }
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {resendingEmail
                          ? t("auth.resend.sending")
                          : resendCountdown > 0
                            ? t("auth.resend.countdown", { seconds: resendCountdown })
                            : resendRemainingAttempts <= 0
                              ? t("auth.resend.limit")
                              : t("auth.resend.full")}
                      </button>
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {t("auth.resend.remaining", { left: resendRemainingAttempts, max: EMAIL_RESEND_MAX_ATTEMPTS })}
                      </span>
                    </div>
                  </div>
                ) : null}

                {resendError ? (
                  <p
                    role="alert"
                    className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {resendError}
                  </p>
                ) : null}

                {resendSuccess ? (
                  <p
                    role="status"
                    className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {resendSuccess}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={actionsDisabled}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {effectiveAction === "email"
                    ? t("auth.submitting")
                    : mode === "login"
                      ? t("auth.submitSignIn")
                      : t("auth.submitSignUp")}
                </button>
              </form>

            </div>
          )}
        </section>
      </main>
    </div>
  );
}
