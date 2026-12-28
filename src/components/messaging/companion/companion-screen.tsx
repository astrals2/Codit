"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { CompanionLive } from "@/components/messaging/companion/companion-live";
import { Button } from "@/components/ui/button";
import { SignInGate } from "@/components/ui/sign-in-gate";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  CompanionGuest,
  type CompanionGuestSnapshot,
} from "@/modules/messaging/companion/companion-guest";
import {
  describeCompanionDevice,
  normalizeCompanionCode,
} from "@/modules/messaging/companion/companion-protocol";
import {
  claimCompanionPairing,
  CompanionError,
  type CompanionErrorCode,
} from "@/modules/messaging/companion/companion-service";
import { companionTokenStore } from "@/modules/messaging/companion/companion-token";

const noToken = () => null;

function ConnectForm({
  accountName,
  onConnect,
}: {
  accountName: string;
  /** `null` quando conectou. */
  onConnect: (secret: string) => Promise<CompanionErrorCode | null>;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const token = useSyncExternalStore(
    companionTokenStore.subscribe,
    companionTokenStore.get,
    noToken,
  );
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const secret = token ?? normalizeCompanionCode(typed);
    if (!secret) {
      setError(t("connect.phone.codeInvalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const failure = await onConnect(secret);
    if (failure) {
      if (failure !== "unavailable") {
        companionTokenStore.clear();
      }
      setError(t(`connect.error.${failure}`));
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-sm text-[var(--text-secondary)]">
        {t("connect.phone.account", { name: accountName })}
      </p>
      {token ? (
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {t("connect.phone.scanned")}
        </p>
      ) : (
        <div className="space-y-1.5">
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            {t("connect.phone.codeLabel")}
          </label>
          <input
            id={inputId}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            placeholder="ABCD-2345"
            aria-describedby={`${inputId}-help`}
            className="min-h-12 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-lg tracking-[0.12em] text-[var(--text-primary)] uppercase placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          />
          <p id={`${inputId}-help`} className="text-xs text-[var(--text-muted)]">
            {t("connect.phone.codeHelp")}
          </p>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-[var(--status-error)]">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {t(busy ? "connect.phone.submitting" : "connect.phone.submit")}
      </Button>
    </form>
  );
}

/** Página do celular: confirma a conta, usa o código e vira fonte da chamada. */
export function CompanionScreen() {
  const { t } = useI18n();
  const enabled = useFeatureFlag("coditConnect");
  const { user, profile, isLoading } = useAuth();
  const guestRef = useRef<CompanionGuest | null>(null);
  const [live, setLive] = useState<{
    callTitle: string | null;
    snapshot: CompanionGuestSnapshot;
  } | null>(null);
  const userId = user?.id ?? null;

  // Sair da página ou da conta encerra a captura na hora.
  useEffect(
    () => () => {
      guestRef.current?.close();
      guestRef.current = null;
    },
    [userId],
  );

  async function connect(secret: string): Promise<CompanionErrorCode | null> {
    const client = getSupabaseClient();
    if (!client) {
      return "unavailable";
    }
    try {
      const claim = await claimCompanionPairing(
        client,
        secret,
        describeCompanionDevice(navigator.userAgent),
      );
      companionTokenStore.clear();
      const guest = new CompanionGuest({
        client,
        sessionId: claim.id,
        onChange: (snapshot) => {
          if (guestRef.current === guest) {
            setLive({ callTitle: claim.callTitle, snapshot });
          }
        },
      });
      guestRef.current = guest;
      guest.start();
      return null;
    } catch (error) {
      return error instanceof CompanionError ? error.code : "unavailable";
    }
  }

  function renderBody() {
    if (!enabled) {
      return (
        <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
          {t("connect.phone.unavailable")}
        </p>
      );
    }
    if (isLoading) {
      return (
        <div
          role="status"
          aria-label={t("common.loading")}
          className="h-40 animate-pulse rounded-lg bg-[var(--bg-surface)]"
        />
      );
    }
    if (!user) {
      return (
        <SignInGate
          title={t("connect.phone.signIn")}
          description={t("connect.phone.signInBody")}
        />
      );
    }
    if (live) {
      return (
        <CompanionLive
          callTitle={live.callTitle}
          snapshot={live.snapshot}
          onCamera={(on) => void guestRef.current?.setCamera(on)}
          onFlip={() => void guestRef.current?.flipCamera()}
          onMicrophone={(on) => void guestRef.current?.setMicrophone(on)}
          onDisconnect={() => guestRef.current?.close()}
          onRestart={() => {
            guestRef.current = null;
            setLive(null);
          }}
        />
      );
    }
    return (
      <ConnectForm
        accountName={profile?.username ? `@${profile.username}` : (user.email ?? "")}
        onConnect={connect}
      />
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-6 sm:py-10">
      <header className="space-y-2">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-balance text-[var(--text-primary)]">
          {t("connect.phone.title")}
        </h1>
        {live ? null : (
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("connect.phone.intro")}
          </p>
        )}
      </header>
      <TokenWatcher />
      {renderBody()}
    </main>
  );
}

/** Tira o segredo do endereço mesmo quando a pessoa ainda precisa entrar na conta. */
function TokenWatcher() {
  useSyncExternalStore(companionTokenStore.subscribe, companionTokenStore.get, noToken);
  return null;
}
