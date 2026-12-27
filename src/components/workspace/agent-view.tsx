"use client";

import { useEffect, useRef, useState } from "react";
import {
  desktopBridge,
  type AgentEvent,
  type AgentInfo,
  type AuthorizedFolder,
} from "@/modules/workspace/desktop-bridge";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

type Approval = Extract<AgentEvent, { kind: "approval" }>;

const BUTTON =
  "rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] disabled:opacity-50";
const FIELD =
  "min-w-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] text-[var(--text-primary)]";
const MAX_OUTPUT_CHARS = 60_000;

export function AgentView({ scope }: { scope: string }) {
  const { t } = useI18n();
  const [folder, setFolder] = useState<AuthorizedFolder | null>(() =>
    desktopBridge.folderFor(scope),
  );
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [agentId, setAgentId] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [output, setOutput] = useState("");
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [modulesDir, setModulesDir] = useState("");
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<string | null>(null);
  const resumeKeyRef = useRef("");

  const append = (text: string) =>
    setOutput((prev) => (prev + text).slice(-MAX_OUTPUT_CHARS));
  const send = (message: Record<string, unknown>) =>
    desktopBridge.sendAgent(message).catch((err: unknown) => {
      setError(String(err));
      setBusy(false);
    });

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    desktopBridge
      .watchAgent((message) => {
        if (message.type === "detected") {
          setAgents(message.agents);
          setAgentId(
            (current) =>
              current || (message.agents.find((a) => a.available)?.id ?? ""),
          );
          return;
        }
        const reset = () => {
          sessionRef.current = null;
          setSessionId(null);
          setApprovals([]);
          setBusy(false);
        };
        if (message.type === "exit") {
          reset();
          return setError(translateForScreen("agent.theAgentsComponentStopped"));
        }
        if (message.sessionId !== sessionRef.current) return;
        const event = message.event;
        if (event.kind === "text") append(event.text);
        else if (event.kind === "approval") setApprovals((p) => [...p, event]);
        else if (event.kind === "session") {
          window.localStorage.setItem(resumeKeyRef.current, event.resumeId);
        } else if (event.kind === "done") {
          setBusy(false);
          append("\n");
        } else if (event.kind === "error") {
          setBusy(false);
          setError(event.message);
        } else if (event.kind === "closed") reset();
      })
      .then((unsubscribe) => {
        if (cancelled) return unsubscribe();
        stop = unsubscribe;
        void desktopBridge
          .sendAgent({ type: "detect" })
          .catch((err) => setError(String(err)));
        void desktopBridge.agentModulesDir().then(setModulesDir);
      })
      .catch((err: unknown) => setError(String(err)));
    return () => {
      cancelled = true;
      stop?.();
      const open = sessionRef.current;
      if (open)
        void desktopBridge
          .sendAgent({ type: "close", sessionId: open })
          .catch(() => undefined);
    };
  }, []);

  function start(resume: boolean) {
    if (!folder || !agentId) return;
    const id = crypto.randomUUID();
    sessionRef.current = id;
    resumeKeyRef.current = `codit:agent-resume:${scope}:${agentId}:${folder.path}`;
    setSessionId(id);
    setOutput("");
    setError(null);
    const resumeId = resume
      ? (window.localStorage.getItem(resumeKeyRef.current) ?? undefined)
      : undefined;
    void send({
      type: "start",
      sessionId: id,
      agent: agentId,
      folderId: folder.id,
      resumeId,
    });
  }

  function submit() {
    const prompt = draft.trim();
    if (!prompt || busy || !sessionId) return;
    setDraft("");
    setError(null);
    setBusy(true);
    append(`\n> ${prompt}\n`);
    void send({ type: "send", sessionId, prompt });
  }

  function decide(item: Approval, allow: boolean) {
    setApprovals((prev) => prev.filter((a) => a.requestId !== item.requestId));
    void send({ type: "approve", sessionId, requestId: item.requestId, allow });
  }

  const unavailable = agents.filter((agent) => !agent.available);

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs text-[var(--text-primary)]">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] p-2">
        <button
          type="button"
          disabled={sessionId !== null}
          onClick={() =>
            void desktopBridge.pickFolder(scope).then((f) => f && setFolder(f))
          }
          className={BUTTON}
        >
          {folder ? `Pasta: ${folder.name}` : t("agent.chooseFolder")}
        </button>
        <select
          aria-label={t("agent.agent")}
          value={agentId}
          disabled={sessionId !== null}
          onChange={(event) => setAgentId(event.target.value)}
          className={FIELD}
        >
          <option value="">{t("agent.selectTheAgent")}</option>
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id} disabled={!agent.available}>
              {agent.label}
              {agent.available ? "" : t("agent.unavailable")}
            </option>
          ))}
        </select>
        {sessionId ? (
          <button
            type="button"
            onClick={() => void send({ type: "close", sessionId })}
            className={BUTTON}
          >
            {t("agent.end")}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={!folder || !agentId}
              onClick={() => start(false)}
              className={BUTTON}
            >
              {t("agent.start")}
            </button>
            <button
              type="button"
              disabled={!folder || !agentId}
              onClick={() => start(true)}
              className={BUTTON}
            >
              {t("agent.resume")}
            </button>
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {sessionId === null ? (
          <div className="space-y-1 text-[var(--text-secondary)]">
            <p>
              {t("agent.agentsRunOnYourComputerWith")}
            </p>
            {unavailable.map((agent) => (
              <p key={agent.id}>
                {agent.label}: {agent.reason}
              </p>
            ))}
            {unavailable.length && modulesDir ? (
              <p className="break-all font-mono text-[11px]">
                {t("agent.agentsFolder")} {modulesDir}
              </p>
            ) : null}
          </div>
        ) : null}
        <pre
          aria-live="polite"
          className="whitespace-pre-wrap break-words font-mono text-[11px]"
        >
          {output}
        </pre>
      </div>

      {approvals.map((item) => (
        <div
          key={item.requestId}
          role="group"
          aria-label={t("agent.approvalRequest")}
          className="shrink-0 border-t border-[var(--accent-primary)] bg-[var(--bg-elevated)] p-2"
        >
          <p className="break-all font-mono text-[11px]">{item.summary}</p>
          <p className="text-[11px] text-[var(--text-muted)]">em {item.cwd}</p>
          <details>
            <summary className="cursor-pointer text-[11px]">{t("studio.mobile.details")}</summary>
            <pre className="max-h-28 overflow-auto whitespace-pre-wrap text-[11px]">
              {item.detail}
            </pre>
          </details>
          <div className="mt-1 flex gap-1.5">
            <button
              type="button"
              onClick={() => decide(item, true)}
              className={BUTTON}
            >
              {t("connect.allow")}
            </button>
            <button
              type="button"
              onClick={() => decide(item, false)}
              className={BUTTON}
            >
              {t("gamePlus.pair.decline")}
            </button>
          </div>
        </div>
      ))}

      {error ? (
        <p
          role="alert"
          className="shrink-0 px-2 py-1 text-[var(--status-error)]"
        >
          {error}
        </p>
      ) : null}
      <div className="flex shrink-0 gap-1.5 border-t border-[var(--border-subtle)] p-2">
        <textarea
          aria-label={t("agent.taskForTheAgent")}
          rows={2}
          value={draft}
          disabled={!sessionId}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            event.stopPropagation();
            submit();
          }}
          className={`${FIELD} flex-1 resize-none`}
        />
        {busy ? (
          <button
            type="button"
            onClick={() => void send({ type: "cancel", sessionId })}
            className={BUTTON}
          >
            {t("common.cancel")}
          </button>
        ) : (
          <button
            type="button"
            disabled={!sessionId || !draft.trim()}
            onClick={submit}
            className={BUTTON}
          >
            {t("messageComposer.send")}
          </button>
        )}
      </div>
    </div>
  );
}
