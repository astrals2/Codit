"use client";

import { useCallback, useEffect, useState } from "react";
import {
  countMyAiUsage,
  listAiAssessments,
  listAiCredentials,
  revokeAiCredential,
  saveAiCredential,
  type AiAssessment,
  type AiCredential,
} from "@/modules/ai/ai-account-service";
import { PROVIDERS, type ProviderId } from "@/modules/ai/ai-schemas";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const BYOK_PROVIDERS = (Object.keys(PROVIDERS) as ProviderId[]).filter(
  (id) => PROVIDERS[id].byok,
);

const TRAINING = {
  yes: "aiAccount.usesTheDataForTraining",
  no: "aiAccount.saysItDoesNotUseThe",
  opt_out: "aiAccount.letsYouOptOutOfTraining",
  unconfirmed: "aiAccount.trainingUseNotConfirmedByThe",
} as const satisfies Record<string, TranslationKey>;

const FIELD =
  "rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-[var(--text-primary)]";

export function AiAccountPanel() {
  const { t } = useI18n();
  const [credentials, setCredentials] = useState<AiCredential[]>([]);
  const [usage, setUsage] = useState<Awaited<
    ReturnType<typeof countMyAiUsage>
  > | null>(null);
  const [assessments, setAssessments] = useState<AiAssessment[]>([]);
  const [provider, setProvider] = useState<ProviderId>("groq");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [keys, totals, reviews] = await Promise.all([
        listAiCredentials(),
        countMyAiUsage(),
        listAiAssessments(),
      ]);
      setCredentials(keys);
      setUsage(totals);
      setAssessments(reviews.filter((item) => item.status === "approved"));
      setError(null);
    } catch {
      setError(translateForScreen("aiAccount.aiFeaturesAreNotAvailableOn"));
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("aiAccount.couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const value = secret;
    if (value.trim().length < 16 || busy) return;
    // A chave sai do estado imediatamente e nunca volta do servidor.
    setSecret("");
    void run(() => saveAiCredential(provider, value));
  }

  return (
    <section
      aria-labelledby="ai-account-title"
      className="codit-panel space-y-4 p-5 sm:p-6"
    >
      <div>
        <h2
          id="ai-account-title"
          className="text-base font-semibold text-[var(--text-primary)]"
        >
          {t("aiAccount.artificialIntelligence")}
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("aiAccount.useYourOwnApiKeyIt")}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t("aiAccount.provider")}
          value={provider}
          onChange={(event) => setProvider(event.target.value as ProviderId)}
          className={FIELD}
        >
          {BYOK_PROVIDERS.map((id) => (
            <option key={id} value={id}>
              {PROVIDERS[id].label}
            </option>
          ))}
        </select>
        <input
          type="password"
          autoComplete="off"
          aria-label={t("aiAccount.apiKey")}
          placeholder={t("aiAccount.apiKey")}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              save();
            }
          }}
          className={`${FIELD} min-w-0 flex-1`}
        />
        <button
          type="button"
          disabled={busy || secret.trim().length < 16}
          onClick={save}
          className="rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-sm font-semibold text-[var(--accent-primary-fg)] disabled:opacity-50"
        >
          {t("aiAccount.saveKey")}
        </button>
      </div>

      {credentials.length ? (
        <ul className="divide-y divide-[var(--border-subtle)] text-sm">
          {credentials.map((item) => (
            <li
              key={item.provider}
              className="flex items-center justify-between gap-3 py-2"
            >
              <span className="text-[var(--text-primary)]">
                {PROVIDERS[item.provider].label}{" "}
                <span className="font-mono text-[var(--text-muted)]">
                  ••••{item.last4}
                </span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() => revokeAiCredential(item.provider))
                }
                className="text-sm font-semibold text-[var(--status-error)]"
              >
                {t("aiAccount.revoke")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {usage ? (
        <p className="text-sm text-[var(--text-secondary)]">
          {t("aiAccount.coditAllowance")} {usage.platformToday} {t("aiAccount.requestSToday")}{" "}
          {usage.platformMonth} {t("aiAccount.thisMonthWithYourKey")} {usage.ownKeyMonth} {t("aiAccount.thisMonthTokensThisMonth")} {usage.inputTokens} {t("aiAccount.input")}{" "}
          {usage.outputTokens} {t("aiAccount.output")}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {t("aiAccount.whoProcessesYourData")}
        </h3>
        {assessments.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            {t("aiAccount.noProviderHasBeenApprovedFor")}
          </p>
        ) : (
          <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
            {assessments.map((item) => (
              <li key={item.id}>
                <strong className="text-[var(--text-primary)]">
                  {item.provider}
                </strong>{" "}
                {t("aiAccount.plan")} {item.plan === "free" ? "gratuito" : "pago"}):{" "}
                {t(TRAINING[item.trainingUse as keyof typeof TRAINING] ?? TRAINING.unconfirmed)}. {t("aiAccount.retention")}{" "}
                {item.retention || t("aiAccount.notConfirmedByTheProvider")}. {t("aiAccount.region")}{" "}
                {item.regions || t("aiAccount.notConfirmedByTheProvider")}.{" "}
                {item.sources.map((url, index) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    fonte {index + 1}{" "}
                  </a>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-[var(--status-error)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}
