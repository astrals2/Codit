"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import type {
  AiCatalogEntry,
  AiCredential,
} from "@/modules/ai/ai-account-service";
import { listByokModels } from "@/modules/ai/ai-gateway-service";
import {
  looksLikeApiKey,
  PROVIDERS,
  TIER_LABELS,
  type AiSelection,
  type ProviderId,
} from "@/modules/ai/ai-schemas";
import { chatModels } from "@/modules/ai/model-choice";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const MAX_PER_PROVIDER = 40;

interface ModelPickerProps {
  catalog: AiCatalogEntry[];
  credentials: AiCredential[];
  value: AiSelection | null;
  onChange: (value: AiSelection) => void;
}

interface Option {
  label: string;
  hint?: string;
  selection: AiSelection;
}

interface Group {
  title: string;
  note?: string;
  options: Option[];
}

function describe(value: AiSelection | null, catalog: AiCatalogEntry[]) {
  if (!value) return { title: "Escolher modelo", detail: "" };
  if (value.mode === "auto") {
    return { title: translateForScreen("common.languageSystem"), detail: translateForScreen("modelPicker.coditCatalog") };
  }
  const entry = catalog.find(
    (item) => item.modelId === value.model && item.tier === value.tier,
  );
  return {
    title: entry?.displayName ?? value.model,
    detail:
      value.tier === "byok"
        ? translateForScreen("modelPicker.providerYourKey", { provider: PROVIDERS[value.provider].label })
        : TIER_LABELS[value.tier],
  };
}

export function ModelPicker({
  catalog,
  credentials,
  value,
  onChange,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const current = describe(value, catalog);

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-left transition-colors hover:border-[var(--border-strong)]"
      >
        <span className="min-w-0">
          <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
            {current.title}
          </span>
          {current.detail ? (
            <span className="block truncate text-[11px] text-[var(--text-muted)]">
              {current.detail}
            </span>
          ) : null}
        </span>
        <span aria-hidden="true" className="text-[var(--text-muted)]">
          ▾
        </span>
      </button>
      {open ? (
        <PickerList
          catalog={catalog}
          credentials={credentials}
          value={value}
          onClose={() => setOpen(false)}
          onPick={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function PickerList({
  catalog,
  credentials,
  value,
  onPick,
  onClose,
}: Omit<ModelPickerProps, "onChange"> & {
  onPick: (value: AiSelection) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  useDialogA11y({
    open: true,
    containerRef,
    onClose,
    initialFocusRef: searchRef,
  });

  useEffect(() => {
    let cancelled = false;
    for (const { provider } of credentials) {
      listByokModels(provider)
        .then((list) => {
          if (!cancelled) setModels((prev) => ({ ...prev, [provider]: list }));
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : translateForScreen("modelPicker.failed");
          setFailures((prev) => ({ ...prev, [provider]: message }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [credentials]);

  const secret = looksLikeApiKey(query.trim());
  const needle = secret ? "" : query.trim();
  const matches = (text: string) =>
    text.toLowerCase().includes(needle.toLowerCase());

  const free: Option[] = [
    ...(catalog.length && matches(t("modelPicker.automatic"))
      ? [
          {
            label: t("common.languageSystem"),
            hint: t("modelPicker.picksByTypeOfRequest"),
            selection: { mode: "auto" as const },
          },
        ]
      : []),
    ...catalog
      .filter((entry) => matches(`${entry.displayName} ${entry.modelId}`))
      .map((entry) => ({
        label: entry.displayName,
        hint: TIER_LABELS[entry.tier],
        selection: {
          mode: "manual" as const,
          provider: entry.provider,
          model: entry.modelId,
          tier: entry.tier,
        },
      })),
  ];

  const own = (provider: ProviderId, model: string): AiSelection => ({
    mode: "manual",
    provider,
    model,
    tier: "byok",
  });

  const groups: Group[] = [
    { title: t("modelPicker.freeOnCodit"), options: free },
    ...credentials.map(({ provider }) => {
      const list = chatModels(models[provider] ?? [], needle);
      const options: Option[] = list
        .slice(0, MAX_PER_PROVIDER)
        .map((model) => ({ label: model, selection: own(provider, model) }));
      // Permite um modelo que o provedor não listou.
      if (needle && !list.includes(needle) && !/\s/.test(needle)) {
        options.push({
          label: `Usar “${needle}”`,
          selection: own(provider, needle),
        });
      }
      const note =
        failures[provider] ??
        (models[provider] ? undefined : t("modelPicker.loadingModels"));
      return {
        title: t("modelPicker.yourKeyProvider", { provider: PROVIDERS[provider].label }),
        ...(note ? { note } : {}),
        options,
      };
    }),
  ];

  const selected = (option: Option) =>
    JSON.stringify(option.selection) === JSON.stringify(value);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label={t("modelPicker.modelChoice")}
      className="absolute inset-x-0 top-full z-20 mt-1 flex max-h-80 flex-col overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg"
    >
      <input
        ref={searchRef}
        aria-label={t("modelPicker.searchModel")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // O painel vive dentro do formulário do projeto.
          event.preventDefault();
          const first = groups.flatMap((group) => group.options)[0];
          if (!secret && first) onPick(first.selection);
        }}
        placeholder={t("modelPicker.searchModel")}
        autoComplete="off"
        className="shrink-0 border-b border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
      />
      <div className="min-h-0 overflow-y-auto p-1">
        {secret ? (
          <p
            role="alert"
            className="p-2 text-[11px] text-[var(--status-error)]"
          >
            {t("modelPicker.thatLooksLikeAnApiKey")}
          </p>
        ) : (
          groups.map((group) =>
            group.options.length || group.note ? (
              <div key={group.title} className="pb-1">
                <p className="px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  {group.title}
                </p>
                {group.note ? (
                  <p className="px-2 pb-1 text-[11px] text-[var(--text-secondary)]">
                    {group.note}
                  </p>
                ) : null}
                {group.options.map((option) => (
                  <button
                    key={`${option.label} ${option.hint ?? ""}`}
                    type="button"
                    aria-pressed={selected(option)}
                    onClick={() => onPick(option.selection)}
                    className={`block w-full rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-[var(--bg-elevated)] ${
                      selected(option)
                        ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="block truncate">{option.label}</span>
                    {option.hint ? (
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        {option.hint}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null,
          )
        )}
        {!catalog.length && !credentials.length ? (
          <p className="p-2 text-[11px] text-[var(--text-secondary)]">
            {t("modelPicker.noModelsAvailableYetSaveYour")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
