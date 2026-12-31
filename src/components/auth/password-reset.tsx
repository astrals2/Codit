"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { getFieldErrors, passwordResetSchema } from "@/modules/auth/auth-schemas";
import {
  requestPasswordReset,
  updatePasswordAfterRecovery,
} from "@/modules/auth/auth-service";
import { PASSWORD_RESET_REQUEST_PATH } from "@/modules/auth/password-recovery";
import { useI18n } from "@/modules/i18n/i18n-provider";

const INPUT_CLASS =
  "min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm";
const PRIMARY_BUTTON_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-60";
const LINK_CLASS =
  "inline-flex min-h-6 items-center text-sm font-medium text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline";

function ResetShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-[70dvh] w-full max-w-md flex-col justify-center px-4 py-10">
      <section
        aria-labelledby="codit-reset-title"
        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8"
      >
        <OctopyBadge className="h-10 w-10" />
        <h1
          id="codit-reset-title"
          className="mt-4 font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
        >
          {title}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
          {subtitle}
        </p>
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}

function ErrorText({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-sm font-medium text-[var(--status-error)]">
      {children}
    </p>
  );
}

/** `/auth/recuperar-senha`: pede o e-mail e envia o link. */
export function PasswordResetRequest() {
  const { t } = useI18n();
  const isOnline = useIsOnline();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(() => searchParams.get("email") ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await requestPasswordReset(email);
      setSentTo(email.trim());
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : t("passwordReset.couldNotSendTheLinkRight"),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (sentTo) {
    return (
      <ResetShell
        title={t("auth.resetSentTitle")}
        subtitle={t("auth.resetSentDetail", { email: sentTo })}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/auth" className={LINK_CLASS}>
            {t("auth.backToSignIn")}
          </Link>
          <button
            type="button"
            onClick={() => setSentTo(null)}
            className={LINK_CLASS}
          >
            {t("auth.resetSendAgain")}
          </button>
        </div>
      </ResetShell>
    );
  }

  return (
    <ResetShell title={t("auth.titleReset")} subtitle={t("auth.subtitleReset")}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="codit-reset-email"
            className="block text-sm font-semibold text-[var(--text-primary)]"
          >
            {t("auth.emailLabel")}
          </label>
          <input
            id="codit-reset-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder={t("auth.emailPlaceholder")}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "codit-reset-email-error" : undefined}
            className={INPUT_CLASS}
          />
          {error ? <ErrorText id="codit-reset-email-error">{error}</ErrorText> : null}
        </div>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={isSubmitting || !isOnline || !email.trim()}
          className={PRIMARY_BUTTON_CLASS}
        >
          {isSubmitting ? t("auth.submitting") : t("auth.submitReset")}
        </button>
        <Link href="/auth" className={LINK_CLASS}>
          {t("auth.backToSignIn")}
        </Link>
      </div>
    </ResetShell>
  );
}

/** `/auth/nova-senha`: define a nova senha na sessão aberta pelo link. */
export function PasswordResetForm() {
  const { t } = useI18n();
  const isOnline = useIsOnline();
  const { session, isLoading } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<"password" | "confirmPassword", string>>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);

  async function submit() {
    if (isSubmitting) return;
    const parsed = passwordResetSchema.safeParse({ password, confirmPassword });
    if (!parsed.success) {
      setFieldErrors(getFieldErrors(parsed.error));
      return;
    }
    setFieldErrors({});
    setError(null);
    setIsSubmitting(true);
    try {
      await updatePasswordAfterRecovery({ password, confirmPassword });
      setSaved(true);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : t("passwordReset.couldNotSaveTheNewPassword"),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (saved) {
    return (
      <ResetShell
        title={t("auth.newPasswordSavedTitle")}
        subtitle={t("auth.newPasswordSavedDetail")}
      >
        <Link href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/" : "/trilhas"} className={PRIMARY_BUTTON_CLASS}>
          {process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "Baixar o Codit" : t("auth.continueLearning")}
        </Link>
      </ResetShell>
    );
  }

  if (isLoading) {
    return (
      <ResetShell title={t("auth.newPasswordTitle")} subtitle={t("auth.submitting")}>
        <div aria-hidden="true" className="h-11 animate-pulse rounded-md bg-[var(--bg-elevated)] motion-reduce:animate-none" />
      </ResetShell>
    );
  }

  if (!session) {
    return (
      <ResetShell
        title={t("auth.resetLinkInvalidTitle")}
        subtitle={t("auth.resetLinkInvalidDetail")}
      >
        <Link href={PASSWORD_RESET_REQUEST_PATH} className={PRIMARY_BUTTON_CLASS}>
          {t("auth.requestNewLink")}
        </Link>
      </ResetShell>
    );
  }

  const submitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <ResetShell
      title={t("auth.newPasswordTitle")}
      subtitle={t("auth.newPasswordSubtitle")}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="codit-new-password"
              className="block text-sm font-semibold text-[var(--text-primary)]"
            >
              {t("auth.newPasswordLabel")}
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((current) => !current)}
              aria-pressed={showPassword}
              className="min-h-6 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
            </button>
          </div>
          <input
            id="codit-new-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={submitOnEnter}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              fieldErrors.password ? "codit-new-password-error" : "codit-new-password-hint"
            }
            className={INPUT_CLASS}
          />
          {fieldErrors.password ? (
            <ErrorText id="codit-new-password-error">{fieldErrors.password}</ErrorText>
          ) : (
            <p id="codit-new-password-hint" className="text-xs text-[var(--text-secondary)]">
              {t("auth.passwordRules")}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="codit-new-password-confirm"
            className="block text-sm font-semibold text-[var(--text-primary)]"
          >
            {t("auth.confirmPasswordLabel")}
          </label>
          <input
            id="codit-new-password-confirm"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            onKeyDown={submitOnEnter}
            aria-invalid={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={
              fieldErrors.confirmPassword ? "codit-new-password-confirm-error" : undefined
            }
            className={INPUT_CLASS}
          />
          {fieldErrors.confirmPassword ? (
            <ErrorText id="codit-new-password-confirm-error">
              {fieldErrors.confirmPassword}
            </ErrorText>
          ) : null}
        </div>
        {error ? <ErrorText id="codit-new-password-submit-error">{error}</ErrorText> : null}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={isSubmitting || !isOnline}
          className={PRIMARY_BUTTON_CLASS}
        >
          {isSubmitting ? t("auth.submitting") : t("auth.submitNewPassword")}
        </button>
        <Link href={process.env.NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY === "1" ? "/conectar" : "/conta"} className={LINK_CLASS}>
          {t("auth.skipPasswordChange")}
        </Link>
      </div>
    </ResetShell>
  );
}
