"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitProblemToast } from "@/lib/app-toast";
import { CURRENT_APP_VERSION } from "@/lib/app-updater";
import { getAuthPlatform } from "@/lib/native-oauth";
import { createProblemDetails } from "@/lib/problem-details";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { CURRENT_PRIVACY_VERSION } from "@/modules/auth/auth-schemas";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { recordErrorTelemetryDecision } from "@/modules/settings/privacy-settings";
import { deleteOwnAccount } from "@/modules/privacy/delete-account";
import {
  isPrivacyPolicyUpdate,
  needsPrivacyConsent,
  recordPrivacyConsent,
  resolveConsentChannel,
} from "@/modules/privacy/privacy-consent-service";

function isUnblockedConsentPath(pathname: string | null): boolean {
  if (!pathname) {
    return false;
  }
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return (
    normalized === "/privacidade" ||
    normalized === "/termos" ||
    normalized === "/certificado" ||
    normalized === "/auth" ||
    normalized.startsWith("/auth/")
  );
}

export function PrivacyConsentGate() {
  const pathname = usePathname();
  const router = useRouter();
  const isOnline = useIsOnline();
  const { user, profile, isLoading, refreshProfile, signOut } = useAuth();
  const { t } = useI18n();

  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [deleteStep, setDeleteStep] = useState(false);
  const [confirmUsername, setConfirmUsername] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareErrorReports, setShareErrorReports] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);

  const shouldShow =
    !isLoading &&
    Boolean(user) &&
    Boolean(profile) &&
    !isUnblockedConsentPath(pathname) &&
    needsPrivacyConsent(profile, CURRENT_PRIVACY_VERSION);

  useDialogA11y({
    open: shouldShow,
    containerRef: dialogRef,
  });

  if (!shouldShow || !profile) {
    return null;
  }

  const isUpdate = isPrivacyPolicyUpdate(profile, CURRENT_PRIVACY_VERSION);
  const normalizedExpected = profile.username.toLowerCase();
  const normalizedTyped = confirmUsername
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
  const canConfirmDelete =
    normalizedExpected.length > 0 && normalizedTyped === normalizedExpected;

  async function handleAccept() {
    if (!isOnline) {
      setError(t("privacyConsent.offlineError"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setError(t("privacyConsent.genericError"));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const channel = resolveConsentChannel({
        profile,
        user,
        platform: getAuthPlatform(),
      });
      await recordPrivacyConsent(
        {
          version: CURRENT_PRIVACY_VERSION,
          channel,
          appVersion: CURRENT_APP_VERSION,
        },
        client,
      );
      recordErrorTelemetryDecision(shareErrorReports, CURRENT_PRIVACY_VERSION);
      await refreshProfile();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("privacyConsent.genericError");
      setError(message);
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.dev/problems/privacy-consent-failed",
          status: 500,
          title: t("privacyConsent.genericError"),
          detail: message,
        }),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    setError(null);
    try {
      await signOut();
      router.push("/auth");
    } finally {
      setSigningOut(false);
    }
  }

  async function handleDeleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline) {
      setError(t("privacyConsent.offlineError"));
      return;
    }
    const client = getSupabaseClient();
    if (!client || !user) {
      setError(t("privacyConsent.deleteError"));
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      await deleteOwnAccount(user.id, confirmUsername, client);
      await signOut().catch(() => undefined);
      router.push("/");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("privacyConsent.deleteError");
      setError(message);
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.dev/problems/account-delete-failed",
          status: 500,
          title: t("privacyConsent.deleteError"),
          detail: message,
        }),
      );
      setDeleting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="codit-privacy-consent-title"
      data-testid="privacy-consent-dialog"
      className="codit-safe-modal fixed inset-0 z-[70] flex items-center justify-center bg-black/70 px-4 backdrop-blur-xs"
    >
      <div
        ref={dialogRef}
        className="relative z-10 w-full max-w-md space-y-5 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 shadow-2xl"
      >
        {!deleteStep ? (
          <>
            <div className="flex items-start gap-3">
              <OctopyBadge size={44} decorative />
              <div className="min-w-0 flex-1 space-y-1">
                <h2
                  id="codit-privacy-consent-title"
                  className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
                >
                  {isUpdate
                    ? t("privacyConsent.dialogTitleUpdate")
                    : t("privacyConsent.dialogTitleFirst")}
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
                  {isUpdate
                    ? t("privacyConsent.dialogDescriptionUpdate", {
                        version: CURRENT_PRIVACY_VERSION,
                      })
                    : t("privacyConsent.dialogDescriptionFirst", {
                        version: CURRENT_PRIVACY_VERSION,
                      })}
                </p>
              </div>
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
              >
                {error}
              </p>
            ) : null}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={shareErrorReports}
                onChange={(event) => setShareErrorReports(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
              />
              <span>
                <span className="block font-semibold text-[var(--text-primary)]">
                  {t("privacyConsent.shareErrors")}
                </span>
                {t("privacyConsent.shareErrorsHint")}
              </span>
            </label>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                disabled={submitting || signingOut || !isOnline}
                onClick={() => void handleAccept()}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {submitting
                  ? t("privacyConsent.accepting")
                  : t("privacyConsent.acceptButton")}
              </button>

              <Link
                href="/privacidade"
                className="inline-flex min-h-10 w-full items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
              >
                {t("privacyConsent.readPolicy")}
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
              <button
                type="button"
                disabled={submitting || signingOut}
                onClick={() => void handleSignOut()}
                className="font-semibold text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline disabled:opacity-60"
              >
                {t("privacyConsent.signOutButton")}
              </button>

              <button
                type="button"
                disabled={submitting || signingOut}
                onClick={() => {
                  setError(null);
                  setConfirmUsername("");
                  setDeleteStep(true);
                }}
                className="font-semibold text-[var(--status-error)] underline-offset-2 hover:underline disabled:opacity-60"
              >
                {t("privacyConsent.deleteAccountLink")}
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => void handleDeleteAccount(event)}
            className="space-y-4"
          >
            <div className="space-y-1">
              <h2
                id="codit-privacy-consent-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                {t("privacyConsent.deleteTitle")}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {t("privacyConsent.deleteDescription")}
              </p>
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
              >
                {error}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="codit-consent-delete-username"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                {t("privacyConsent.deleteConfirmLabel", {
                  username: profile.username,
                })}
              </label>
              <input
                id="codit-consent-delete-username"
                type="text"
                value={confirmUsername}
                onChange={(event) => setConfirmUsername(event.target.value)}
                placeholder={`@${profile.username}`}
                className="min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--status-error)] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setError(null);
                  setDeleteStep(false);
                }}
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)]"
              >
                {t("privacyConsent.deleteBack")}
              </button>
              <button
                type="submit"
                disabled={deleting || !canConfirmDelete || !isOnline}
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[var(--status-error)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--status-error)] disabled:opacity-50"
              >
                {deleting
                  ? t("privacyConsent.deleting")
                  : t("privacyConsent.deleteConfirmButton")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
