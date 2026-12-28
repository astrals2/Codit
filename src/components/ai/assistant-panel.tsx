"use client";

import { useEffect, useRef, useState } from "react";
import { ModelPicker } from "@/components/ai/model-picker";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import {
  listAiCatalog,
  listAiCredentials,
  recordAiPatchDecision,
  type AiCatalogEntry,
  type AiCredential,
} from "@/modules/ai/ai-account-service";
import {
  AiGatewayError,
  streamAssistant,
} from "@/modules/ai/ai-gateway-service";
import {
  describeAiError,
  type AiPatch,
  type AiSelection,
} from "@/modules/ai/ai-schemas";
import {
  MODEL_CHOICE_KEY,
  parseStoredChoice,
  splitReply,
} from "@/modules/ai/model-choice";
import { checkPatch, type PatchCheck } from "@/modules/ai/patch-apply";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

interface PendingPatch {
  id: number;
  patch: AiPatch;
  sentFiles: Record<string, string>;
  decision: "pending" | "applied" | "rejected";
  error: string | null;
}

interface Turn {
  id: number;
  role: "user" | "assistant";
  content: string;
  notes: string[];
}

export interface AssistantPanelProps {
  /** Só projetos salvos dão ferramentas ao assistente. */
  projectId: string | null;
  files: Record<string, string>;
  /** `null` quando a aplicação automática não é segura. */
  onApplyPatch:
    ((patch: AiPatch, kind: "update" | "create") => string | null) | null;
}

const BUTTON =
  "rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] disabled:opacity-50";
const PRIMARY =
  "rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] disabled:opacity-40";

const SUGGESTIONS: readonly TranslationKey[] = [
  "assistant.explainWhatThisProjectDoes",
  "assistant.lookForBugsInTheMain",
  "assistant.suggestASmallImprovement",
];

/** Escolha salva, se ainda estiver disponível para este usuário. */
function initialSelection(
  catalog: AiCatalogEntry[],
  credentials: AiCredential[],
): AiSelection | null {
  let saved: AiSelection | null = null;
  try {
    saved = parseStoredChoice(window.localStorage.getItem(MODEL_CHOICE_KEY));
  } catch {
    saved = null;
  }
  if (saved?.mode === "manual") {
    const { provider, model, tier } = saved;
    const available =
      tier === "byok"
        ? credentials.some((item) => item.provider === provider)
        : catalog.some((item) => item.modelId === model && item.tier === tier);
    if (available) return saved;
  }
  return catalog.length ? { mode: "auto" } : null;
}

function Reply({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      {splitReply(text).map((part, index) =>
        part.code ? (
          <div
            key={index}
            className="codit-code-surface overflow-hidden rounded-md border border-[var(--border-subtle)]"
          >
            <div className="flex justify-end border-b border-[var(--border-subtle)] px-2 py-0.5">
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(part.text)}
                className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {t("chat.action.copy")}
              </button>
            </div>
            <pre className="overflow-x-auto p-2 font-mono text-[11px]">
              {part.text}
            </pre>
          </div>
        ) : (
          <p
            key={index}
            className="whitespace-pre-wrap break-words leading-relaxed"
          >
            {part.text}
          </p>
        ),
      )}
    </div>
  );
}

const excludedKey = (projectId: string | null) =>
  `codit:ai-excluded:${projectId ?? "new"}`;

function readExcluded(projectId: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(excludedKey(projectId)) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter((p) => typeof p === "string")
      : [];
  } catch {
    return [];
  }
}

export function AssistantPanel({
  projectId,
  files,
  onApplyPatch,
}: AssistantPanelProps) {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<AiCatalogEntry[]>([]);
  const [credentials, setCredentials] = useState<AiCredential[]>([]);
  const [selected, setSelected] = useState<AiSelection | null>(null);
  const [excluded, setExcluded] = useState<string[]>(() =>
    readExcluded(projectId),
  );
  const [turns, setTurns] = useState<Turn[]>([]);
  const [patches, setPatches] = useState<PendingPatch[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextId = useRef(1);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listAiCatalog(), listAiCredentials()])
      .then(([models, keys]) => {
        if (cancelled) return;
        setCatalog(models);
        setCredentials(keys);
        setSelected(initialSelection(models, keys));
      })
      .catch(() => {
        if (!cancelled)
          setError(translateForScreen("assistant.couldNotLoadTheAvailableModels"));
      });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, []);

  function choose(next: AiSelection) {
    setSelected(next);
    setError(null);
    try {
      window.localStorage.setItem(MODEL_CHOICE_KEY, JSON.stringify(next));
    } catch {
      // A escolha vale só nesta sessão quando o armazenamento falha.
    }
  }

  function toggleExcluded(path: string) {
    setExcluded((prev) => {
      const next = prev.includes(path)
        ? prev.filter((p) => p !== path)
        : [...prev, path];
      try {
        window.localStorage.setItem(
          excludedKey(projectId),
          JSON.stringify(next),
        );
      } catch {
        // Preferência apenas da sessão quando o armazenamento falha.
      }
      return next;
    });
  }

  async function send() {
    const content = draft.trim();
    if (!content || busy) return;
    if (!selected) {
      setError(t("assistant.pickAModelBeforeSending"));
      return;
    }
    setError(null);
    setBusy(true);
    setDraft("");
    const question: Turn = {
      id: nextId.current++,
      role: "user",
      content,
      notes: [],
    };
    const answerId = nextId.current++;
    const history = [...turns, question];
    setTurns([
      ...history,
      { id: answerId, role: "assistant", content: "", notes: [] },
    ]);
    const update = (patch: (turn: Turn) => Turn) =>
      setTurns((prev) =>
        prev.map((turn) => (turn.id === answerId ? patch(turn) : turn)),
      );
    const note = (text: string) =>
      update((t) => ({ ...t, notes: [...t.notes, text] }));
    const sentFiles = { ...files };
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamAssistant(
        {
          // O servidor aceita até 20 mensagens; mantém só o fim da conversa.
          messages: history
            .filter((turn) => turn.content.trim())
            .slice(-12)
            .map((turn) => ({ role: turn.role, content: turn.content })),
          selection: selected,
          projectId,
          // Inclui exclusões marcadas em outra conversa aberta.
          excludedPaths: [
            ...new Set([...excluded, ...readExcluded(projectId)]),
          ],
        },
        (event) => {
          if (event.type === "delta") {
            update((t) => ({ ...t, content: t.content + event.text }));
          } else if (event.type === "meta") {
            note(`${event.provider} · ${event.model}`);
          } else if (event.type === "fallback") {
            note(`Modelo trocado: ${event.from} falhou, usando ${event.to}.`);
          } else if (event.type === "tool") {
            note(`${event.name}${event.target ? `: ${event.target}` : ""}`);
          } else if (event.type === "patch") {
            const id = nextId.current++;
            setPatches((prev) => [
              ...prev,
              {
                id,
                patch: event.patch,
                sentFiles,
                decision: "pending",
                error: null,
              },
            ]);
          } else if (event.type === "usage") {
            note(
              t("assistant.inputInputTokensOutputOutputTokens", { input: event.inputTokens, output: event.outputTokens }),
            );
          } else if (event.type === "error") {
            setError(describeAiError(event.code));
          }
        },
        { signal: controller.signal },
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof AiGatewayError
            ? err.message
            : describeAiError("network"),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function decide(item: PendingPatch, apply: boolean) {
    let failure: string | null = null;
    if (apply) {
      const state: PatchCheck = checkPatch(item.sentFiles, files, item.patch);
      failure =
        state === "conflict"
          ? t("assistant.theFileChangedSinceYouAsked")
          : (onApplyPatch?.(item.patch, state) ?? null);
    }
    setPatches((prev) =>
      prev.map((p) =>
        p.id === item.id
          ? {
              ...p,
              error: failure,
              decision: failure ? "pending" : apply ? "applied" : "rejected",
            }
          : p,
      ),
    );
    if (!failure && projectId) {
      void recordAiPatchDecision(projectId, item.patch.path, apply).catch(
        () => undefined,
      );
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs text-[var(--text-primary)]">
      <div className="shrink-0 border-b border-[var(--border-subtle)] p-2">
        <ModelPicker
          catalog={catalog}
          credentials={credentials}
          value={selected}
          onChange={choose}
        />
      </div>

      <div
        aria-live="polite"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
      >
        {turns.length === 0 ? (
          <div className="flex flex-col items-center gap-2 pt-6 text-center">
            <OctopyBadge size={48} variant="happy" />
            <p className="text-sm font-semibold">{t("assistant.iMOctopy")}</p>
            <p className="max-w-56 text-[var(--text-secondary)]">
              {projectId
                ? t("assistant.askAboutThisProjectIRead")
                : t("assistant.saveTheProjectSoICan")}
            </p>
            <div className="mt-1 flex w-full flex-col gap-1.5">
              {SUGGESTIONS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDraft(t(key))}
                  className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-left text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {turns.map((turn) =>
          turn.role === "user" ? (
            <div key={turn.id} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-[var(--accent-soft)] px-3 py-2">
                {turn.content}
              </p>
            </div>
          ) : (
            <div key={turn.id} className="flex gap-2">
              <OctopyBadge size={22} variant="coding" className="shrink-0" />
              <div className="min-w-0 flex-1 pt-0.5">
                {turn.content ? (
                  <Reply text={turn.content} />
                ) : (
                  <p className="text-[var(--text-muted)]">
                    {busy ? t("assistant.thinking") : t("assistant.noAnswer")}
                  </p>
                )}
                {turn.notes.length ? (
                  <p className="mt-1.5 break-words font-mono text-[11px] text-[var(--text-muted)]">
                    {turn.notes.join(" · ")}
                  </p>
                ) : null}
              </div>
            </div>
          ),
        )}
        {patches.map((item) => (
          <div
            key={item.id}
            className="rounded-md border border-[var(--accent-primary)]/50 p-2"
          >
            <p className="font-mono text-[11px]">{item.patch.path}</p>
            <p className="text-[var(--text-secondary)]">{item.patch.summary}</p>
            <details className="mt-1">
              <summary className="cursor-pointer text-[11px]">
                {t("assistant.compareContent")}
              </summary>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">{t("assistant.current")}</p>
              <pre className="max-h-32 overflow-auto codit-code-surface p-2 text-[11px]">
                {files[item.patch.path] ?? t("assistant.newFile")}
              </pre>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {t("assistant.proposed")}
              </p>
              <pre className="max-h-32 overflow-auto codit-code-surface p-2 text-[11px]">
                {item.patch.content}
              </pre>
            </details>
            {item.error ? (
              <p role="alert" className="mt-1 text-[var(--status-error)]">
                {item.error}
              </p>
            ) : null}
            {item.decision === "pending" ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={!onApplyPatch}
                  onClick={() => decide(item, true)}
                  className={PRIMARY}
                >
                  {t("chat.wallpaper.apply")}
                </button>
                <button
                  type="button"
                  onClick={() => decide(item, false)}
                  className={BUTTON}
                >
                  {t("gamePlus.pair.decline")}
                </button>
                {!onApplyPatch ? (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {t("assistant.inACollaborativeSessionCopyThe")}
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {item.decision === "applied" ? t("assistant.applied") : t("assistant.rejected")}
              </p>
            )}
          </div>
        ))}
      </div>

      {error ? (
        <p
          role="alert"
          className="mx-2 shrink-0 rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-2.5 py-1.5"
        >
          {error}
        </p>
      ) : null}
      <div className="shrink-0 space-y-1.5 p-2">
        <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 focus-within:border-[var(--accent-primary)]">
          <textarea
            aria-label={t("assistant.messageToTheAssistant")}
            value={draft}
            rows={2}
            maxLength={8000}
            placeholder={t("assistant.askOctopy")}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey) return;
              event.preventDefault();
              event.stopPropagation();
              void send();
            }}
            className="block w-full resize-none bg-transparent px-1.5 py-1 text-xs text-[var(--text-primary)] outline-none focus-visible:outline-none!"
          />
          <div className="flex items-center justify-between gap-2 pl-1.5">
            <span className="text-[11px] text-[var(--text-muted)]">
              {t("assistant.shiftEnterAddsALine")}
            </span>
            {busy ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className={BUTTON}
              >
                {t("assistant.stop")}
              </button>
            ) : (
              <button
                type="button"
                disabled={!draft.trim()}
                onClick={() => void send()}
                className={PRIMARY}
              >
                {t("messageComposer.send")}
              </button>
            )}
          </div>
        </div>
        <details className="text-[11px] text-[var(--text-muted)]">
          <summary className="cursor-pointer">
            {t("assistant.whatIsSentToTheProvider")}
            {excluded.length ? t("assistant.countFileSLeftOut", { count: excluded.length }) : ""}
          </summary>
          <p className="mt-1">
            {t("assistant.yourMessageAndExcerptsOfThe")}
          </p>
          <ul className="mt-1 max-h-24 overflow-y-auto">
            {Object.keys(files).map((path) => (
              <li key={path}>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={excluded.includes(path)}
                    onChange={() => toggleExcluded(path)}
                  />
                  {t("assistant.doNotSend")} {path}
                </label>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}
