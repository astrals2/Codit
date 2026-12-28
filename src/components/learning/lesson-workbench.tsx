"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MobileCodeToolbar } from "@/components/account/project-studio/mobile-code-toolbar";
import { LessonBlocksEditor } from "@/components/learning/interactive/lesson-blocks-editor";
import { LessonOrderEditor } from "@/components/learning/interactive/lesson-order-editor";
import {
  LessonSceneStage,
  type ProbeResult,
} from "@/components/learning/scenes/lesson-scene-stage";
import type { SceneStatus } from "@/components/learning/scenes/scene-base";
import { LiveSessionBanner } from "@/components/classroom/live-session-banner";
import { useClassroomLiveReporter } from "@/components/classroom/use-classroom-live-reporter";
import { importWithRetry } from "@/lib/lazy-import";
import { useStudyPresence } from "@/modules/profiles/use-study-presence";
import { AttemptReplayDialog } from "@/components/learning/attempt-replay-dialog";
import { DuelBanner } from "@/components/learning/duel-banner";
import { GhostRaceCard } from "@/components/learning/ghost-race-card";
import { LessonDiscussionPanel } from "@/components/learning/lesson-discussion-panel";
import { LessonHints } from "@/components/learning/lesson-hints";
import { LessonAiAssistant } from "@/components/learning/lesson-ai-assistant";
import { LessonMoreMenu } from "@/components/learning/lesson-more-menu";
import { LessonOctopyMood } from "@/components/learning/lesson-octopy-mood";
import { LessonGuestNotice } from "@/components/learning/lesson-guest-notice";
import { LessonUnsavedNotice } from "@/components/learning/lesson-unsaved-notice";
import { LessonVictoryCard, useBestAttemptMs } from "@/components/learning/lesson-victory-card";
import { useAttemptTimeline } from "@/components/learning/use-attempt-timeline";
import { activeHelpView, guardTimeline, helpAppliedKey, restoreOwnCode, type HelpView } from "@/modules/learning/help-view";
import { useCodeDuel } from "@/components/learning/use-code-duel";
import { StudyBuddyBanner } from "@/components/learning/study-buddy-banner";
import { useStudyBuddy } from "@/components/learning/use-study-buddy";
import { LessonExplainerStage } from "@/components/learning/lesson-explainer-stage";
import { LessonMarkdownBlocks } from "@/components/learning/lesson-markdown";
import type { CodeEditorLanguage } from "@/components/sandbox/editor-language";
import type { SandboxCodeEditorHandle } from "@/components/sandbox/sandbox-code-editor";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { SkeletonList } from "@/components/ui/skeleton";
import { emitAppToast } from "@/lib/app-toast";
import { celebrate } from "@/lib/feedback/celebrate";
import { uiFeedback } from "@/lib/feedback/ui-feedback";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { RecordLessonAttemptRpcResult } from "@/lib/supabase/database.types";
import { useAuth } from "@/modules/auth/auth-provider";
import { LessonHelpRequest } from "@/components/learning/lesson-help-request";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { getLessonHelpMessage } from "@/modules/messaging/messaging-attachments-service";
import type { AssertRunSummary } from "@/modules/learning/assert-runner";
import type { ExecutionTrace } from "@/modules/learning/execution-trace";
import { isTraceSupported } from "@/modules/learning/trace-support";
import { extractFailedCasesForAi } from "@/modules/learning/lesson-ai-tutor-service";
import {
  hasEmptyBlocks,
  parseLessonInteraction,
  resolveInteractiveCode,
} from "@/modules/learning/lesson-interaction";
import {
  extractFunctionSignature,
  splitLessonSections,
} from "@/modules/learning/lesson-markdown";
import type { PyodideLoadProgress } from "@/modules/sandbox/pyodide-runner";
import {
  getLessonLanguageMeta,
  normalizeLessonLanguage,
  runLessonForLanguage,
} from "@/modules/learning/lesson-language-runner";
import {
  getBadgeMeta,
  type RecordLessonAttemptInput,
} from "@/modules/learning/learning-schemas";
import { parseLessonExplainer } from "@/modules/learning/lesson-explainer";
import { consumeGuestLessonCode, saveGuestLessonCode } from "@/modules/learning/guest-lesson-code";
import { learningAuthHref, resolveTrackUnlock } from "@/modules/learning/track-unlock";
import { useTrackUnlock } from "@/modules/learning/use-track-unlock";
import {
  readLessonBundle,
  saveLessonBundle,
} from "@/modules/learning/lesson-offline-cache";
import {
  discardOfflineAttempt,
  enqueueOfflineAttempt,
  flushOfflineAttempts,
} from "@/modules/learning/offline-attempt-queue";
import {
  getLessonBySlug,
  LearningServiceError,
  recordLessonAttempt,
  type LessonDetailBundle,
} from "@/modules/learning/learning-service";
import { usePythonWarmup } from "@/modules/sandbox/use-python-warmup";
import { translateForScreen } from "@/modules/i18n/i18n-service";


// Editor do Estúdio carregado sob demanda: a lição abre rápido e ganha realce,
// números de linha, Tab que indenta e fechamento de parênteses (UX-06).
// O stepper usa execution-trace (parser do CodeMirror): só carrega com um rastreio aberto.
const TraceStepper = dynamic(
  () => importWithRetry(() => import("@/components/learning/trace-stepper")).then((mod) => mod.TraceStepper),
  { ssr: false },
);

const LessonCodeEditor = dynamic(
  () => importWithRetry(() => import("@/components/sandbox/sandbox-code-editor")).then((mod) => mod.SandboxCodeEditor),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[18rem] p-4 text-xs text-[var(--text-secondary)]">
        {translateForScreen("lessonWorkbench.loadingEditor")}
      </div>
    ),
  },
);

function toEditorLanguage(language: string): CodeEditorLanguage {
  if (language === "javascript" || language === "typescript" || language === "html") {
    return language;
  }
  return "plain";
}

const OFFLINE_RETRY_MS = 60_000;
/** Com cópia no aparelho, não faz sentido esperar mais que isto por um servidor lento. */
const SLOW_LESSON_MS = 4_000;

export function LessonWorkbench() {
  const searchParams = useSearchParams();
  const slug = searchParams.get("slug")?.trim() ?? "";
  const duelId = searchParams.get("duelo")?.trim() || null;
  const helpMessageId = searchParams.get("ajuda")?.trim() || null;
  const studyId = searchParams.get("estudo")?.trim() || null;

  const {
    user,
    isAdmin,
    isLoading: isAuthLoading,
    isConfigured,
    refreshProfile,
  } = useAuth();
  const { t } = useI18n();
  // Trocar de idioma não deve recarregar a lição (e apagar o código digitado).
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const userId = user?.id ?? null;

  const [bundle, setBundle] = useState<LessonDetailBundle | null>(null);
  usePythonWarmup(bundle?.lesson.language.toLowerCase() === "python");
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [testsOpen, setTestsOpen] = useState(false);
  const editorRef = useRef<SandboxCodeEditorHandle | null>(null);
  const consoleRef = useRef<HTMLElement | null>(null);
  const [running, setRunning] = useState(false);
  const [savingAttempt, setSavingAttempt] = useState(false);
  // Última tentativa que o servidor não registrou (`queuedId` nulo: ele recusou).
  const [unsaved, setUnsaved] = useState<{
    input: RecordLessonAttemptInput;
    reason: string;
    queuedId: string | null;
  } | null>(null);
  const [runSummary, setRunSummary] = useState<AssertRunSummary | null>(null);
  // Conta execuções para reiniciar a revelação dos casos a cada nova rodada.
  const [runSeq, setRunSeq] = useState(0);
  const testsSectionRef = useRef<HTMLElement | null>(null);
  const [pyodideProgress, setPyodideProgress] =
    useState<PyodideLoadProgress | null>(null);
  const [lastRpcResult, setLastRpcResult] =
    useState<RecordLessonAttemptRpcResult | null>(null);
  const [hintLevelUsed, setHintLevelUsed] = useState(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isOfflineCopy, setIsOfflineCopy] = useState(false);
  const [trace, setTrace] = useState<{
    caseId: string;
    label: string;
    expected: string;
    failed: boolean;
    code: string;
    value: ExecutionTrace;
    tutorSummary: string;
  } | null>(null);
  const [tracingCaseId, setTracingCaseId] = useState<string | null>(null);
  const [replayOpen, setReplayOpen] = useState(false);
  // Código de um amigo aberto por "Pedir ajuda": só leitura do progresso, nada é salvo.
  const [helpViewState, setHelpView] = useState<HelpView | null>(null);
  const helpView = activeHelpView(helpViewState, slug);
  const helpAppliedRef = useRef<string | null>(null);
  const helpViewRef = useRef<HelpView | null>(null);
  useEffect(() => {
    helpViewRef.current = helpViewState;
  }, [helpViewState]);
  // Remonta o editor de blocos/linhas quando o código volta ao inicial.
  const [editorKey, setEditorKey] = useState(0);
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const lessonContentMd = bundle?.lesson.content_md;
  const interaction = useMemo(() => parseLessonInteraction(lessonContentMd), [lessonContentMd]);
  const explainer = useMemo(() => parseLessonExplainer(lessonContentMd), [lessonContentMd]);
  // Lição com explicação animada: primeiro a explicação, depois a atividade.
  const [phaseByLesson, setPhaseByLesson] = useState<Record<string, "explain" | "activity">>({});

  const rawTimeline = useAttemptTimeline(bundle?.lesson.id ?? null, userId);
  const { start: startTimeline } = rawTimeline;
  // Em ?ajuda= o código é do amigo: nada dele vira tentativa do aluno.
  const timeline = guardTimeline(rawTimeline, Boolean(helpView));
  // Tela de vitória: tempo desta tentativa contra o melhor tempo aprovado anterior.
  const bestPreviousMs = useBestAttemptMs(userId, bundle?.lesson.id ?? null);
  const [victoryAttemptMs, setVictoryAttemptMs] = useState<number | null>(null);
  const codeRef = useRef(code);
  useEffect(() => {
    codeRef.current = code;
  }, [code]);
  const { duel, report: reportDuel } = useCodeDuel(duelId, userId);
  useStudyPresence(bundle?.lesson);
  const study = useStudyBuddy({ sessionId: helpView ? null : studyId, userId, lessonId: bundle?.lesson.id ?? null, code, starterCode: bundle?.lesson.starter_code ?? "", running, summary: runSummary, totalCases: bundle?.lesson.test_cases.length ?? 0 });
  const live = useClassroomLiveReporter({
    lessonId: bundle?.lesson.id ?? null,
    code,
    activity: running
      ? "running"
      : runSummary
        ? runSummary.passed
          ? "passed"
          : "failing"
        : bundle && code !== bundle.lesson.starter_code
          ? "typing"
          : "idle",
    passedCases: runSummary?.passedCount ?? 0,
    totalCases: bundle?.lesson.test_cases.length ?? 0,
    enabled: Boolean(userId && bundle && !helpView),
  });

  const trackUnlock = useTrackUnlock(userId, Boolean(bundle) && !isAuthLoading);
  const loading =
    Boolean(slug) &&
    isConfigured &&
    (isAuthLoading || loadedSlug !== slug || (Boolean(bundle) && !isOfflineCopy && !trackUnlock.loaded));

  useEffect(() => {
    if (!user) return;
    const userId = user.id;
    async function flush() {
      const client = getSupabaseClient();
      if (!client || !navigator.onLine) return;
      const sent = await flushOfflineAttempts(
        userId,
        (input) => recordLessonAttempt(input, client),
        window.localStorage,
        {
          // Recusa do servidor com a rede ativa (lição removida, dado inválido) não se resolve sozinha.
          isPermanentError: (error) =>
            error instanceof LearningServiceError && error.attemptFailure === "refused",
          isTemporaryError: (error) =>
            error instanceof LearningServiceError && error.attemptFailure === "temporary",
        },
      );
      if (sent > 0) {
        setUnsaved(null);
        emitAppToast({
          tone: "success",
          title: t("lesson.toast.synced"),
          detail: `${sent} tentativa(s) feitas offline foram salvas.`,
        });
        await refreshProfile();
      }
    }
    void flush();
    window.addEventListener("online", flush);
    const retryId = window.setInterval(flush, OFFLINE_RETRY_MS);
    return () => {
      window.removeEventListener("online", flush);
      window.clearInterval(retryId);
    };
  }, [user, refreshProfile, t]);

  useEffect(() => {
    if (!isConfigured || isAuthLoading || !slug) {
      return;
    }

    let cancelled = false;

    async function load() {
      const client = getSupabaseClient();
      if (!client) {
        await Promise.resolve();
        if (!cancelled) {
          setLoadedSlug(slug);
        }
        return;
      }

      let openedCopy = false;
      const openCopy = () => {
        const cached = cancelled ? null : readLessonBundle(slug, userId);
        if (!cached) return false;
        openedCopy = true;
        setIsOfflineCopy(true);
        setBundle(cached);
        setRunSummary(null);
        setUnsaved(null);
        setLastRpcResult(null);
        setHintLevelUsed(0);
        setErrorMessage(null);
        const initialCode = cached.progress?.best_code || cached.lesson.starter_code;
        setCode(initialCode);
        startTimeline(initialCode);
        setTrace(null);
        setLoadedSlug(slug);
        emitAppToast({
          tone: "info",
          title: tRef.current("lesson.toast.offlineCopy"),
          detail: tRef.current("lesson.toast.offlineCopyDetail"),
          durationMs: 4000,
        });
        return true;
      };
      const slowTimer = window.setTimeout(openCopy, SLOW_LESSON_MS);

      try {
        const result = await getLessonBySlug(slug, userId, client);
        if (cancelled) return;
        if (openedCopy) {
          // Já há código sendo escrito sobre a cópia; a versão nova fica para a próxima abertura.
          if (result) saveLessonBundle(result, userId);
          return;
        }
        setIsOfflineCopy(false);
        setBundle(result);
        setRunSummary(null);
        setUnsaved(null);
        setLastRpcResult(null);
        setHintLevelUsed(0);
        setErrorMessage(null);
        setTrace(null);
        if (result) {
          const guestCode =
            userId && !result.progress?.best_code ? consumeGuestLessonCode(slug) : null;
          if (guestCode) {
            emitAppToast({
              tone: "info",
              title: tRef.current("learning.guest.restoredTitle"),
              detail: tRef.current("learning.guest.restoredDetail"),
            });
          }
          const initialCode = resolveInteractiveCode(
            parseLessonInteraction(result.lesson.content_md),
            result.lesson.slug,
            guestCode || result.progress?.best_code || result.lesson.starter_code,
          );
          setCode(initialCode);
          setEditorKey((current) => current + 1);
          startTimeline(initialCode);
          // Guarda a lição aberta para estudar sem conexão (Android/PWA).
          saveLessonBundle(result, userId);
          const nextSlug = result.nextLessonSlug;
          if (nextSlug && !readLessonBundle(nextSlug, userId)) {
            // Pré-carrega a próxima lição para o estudo offline continuar.
            void getLessonBySlug(nextSlug, userId, client)
              .then((next) => {
                if (next) saveLessonBundle(next, userId);
              })
              .catch(() => undefined);
          }
        }
        setLoadedSlug(slug);
      } catch (err) {
        if (cancelled) return;
        if (openedCopy || openCopy()) return;
        setBundle(null);
        setErrorMessage(
          err instanceof Error
            ? err.message
            : tRef.current("lesson.loadFailed"),
        );
        setLoadedSlug(slug);
      } finally {
        window.clearTimeout(slowTimer);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [isAuthLoading, isConfigured, slug, userId, startTimeline, loadAttempt]);

  useEffect(() => {
    if (!userId || !helpMessageId || !bundle || bundle.lesson.slug !== slug) return;
    const appliedKey = helpAppliedKey(slug, helpMessageId);
    if (helpAppliedRef.current === appliedKey) return;
    helpAppliedRef.current = appliedKey;
    const client = getSupabaseClient();
    if (!client) return;
    void getLessonHelpMessage(helpMessageId, client)
      .then((payload) => {
        if (!payload) throw new Error("missing");
        if (payload.meta.lessonSlug !== bundle.lesson.slug) {
          emitAppToast({ tone: "info", title: tRef.current("chatPlus.help.otherLesson"), detail: "" });
          return;
        }
        const ownCode = activeHelpView(helpViewRef.current, slug)?.ownCode ?? codeRef.current;
        setCode(payload.code);
        setEditorKey((current) => current + 1);
        setRunSummary(null);
        setTrace(null);
        setHelpView({ senderName: payload.senderName, messageId: helpMessageId, slug, ownCode });
      })
      .catch(() => {
        emitAppToast({ tone: "warning", title: tRef.current("chatPlus.help.loadFailed"), detail: "" });
      });
  }, [helpMessageId, bundle, slug, userId]);

  function retryLoad() {
    setLoadedSlug(null);
    setLoadAttempt((n) => n + 1);
  }

  function handleBackToOwnCode() {
    if (!bundle) return;
    const own = restoreOwnCode(
      helpView?.ownCode ?? null,
      resolveInteractiveCode(
        interaction,
        bundle.lesson.slug,
        bundle.progress?.best_code || bundle.lesson.starter_code,
      ),
    );
    setCode(own);
    setEditorKey((current) => current + 1);
    timeline.recordChange(own);
    setRunSummary(null);
    setTrace(null);
    setHelpView(null);
  }

  const alreadyCompleted =
    bundle?.progress?.status === "completed" ||
    lastRpcResult?.status === "completed";

  async function saveAttempt(input: RecordLessonAttemptInput, queuedId?: string) {
    const client = getSupabaseClient();
    if (!client || !user) return;
    const keepInQueue = () => queuedId ?? enqueueOfflineAttempt(user.id, input);
    if (!navigator.onLine) {
      setUnsaved({ input, reason: t("lesson.toast.offline"), queuedId: keepInQueue() });
      emitAppToast({
        tone: "info",
        title: t("lesson.toast.offline"),
        detail: t("lesson.toast.offlineQueued"),
      });
      return;
    }
    setSavingAttempt(true);
    try {
      const rpcResult = await recordLessonAttempt(input, client);
      if (queuedId) discardOfflineAttempt(user.id, queuedId);
      setUnsaved(null);
      setLastRpcResult(rpcResult);
      if (duel?.status === "active" && duel.lesson_id === input.lessonId) {
        // Depois do registro: a vitória é conferida pela submissão no banco.
        void reportDuel(input.passedCases).catch(() => undefined);
      }
      if (!input.passed) return;
      if (rpcResult.xp_earned > 0) {
        const unlocked = rpcResult.newly_unlocked_badges.length > 0;
        uiFeedback(unlocked ? "levelUp" : "complete");
        celebrate({
          origin: testsSectionRef.current,
          size: unlocked ? "large" : "small",
        });
        // XP e sequência aparecem na tela de vitória; o toast fica só para emblemas novos.
        if (unlocked) {
          emitAppToast({
            tone: "success",
            title: t("lesson.toast.completed", { xp: rpcResult.xp_earned }),
            detail: t("lesson.toast.newBadge", {
              badges: rpcResult.newly_unlocked_badges
                .map((id) => getBadgeMeta(id).label)
                .join(", "),
            }),
          });
        }
      } else {
        emitAppToast({
          tone: "info",
          title: t("lesson.toast.allPassed"),
          detail: t("lesson.toast.alreadyDone"),
        });
      }
      await refreshProfile();
    } catch (err) {
      const refused = err instanceof LearningServiceError && err.attemptFailure === "refused";
      if (refused && queuedId) discardOfflineAttempt(user.id, queuedId);
      const reason =
        err instanceof LearningServiceError ? err.message : t("lesson.toast.saveFailedDetail");
      setUnsaved({ input, reason, queuedId: refused ? null : keepInQueue() });
      emitAppToast({ tone: "error", title: t("lesson.toast.saveFailed"), detail: reason });
    } finally {
      setSavingAttempt(false);
    }
  }

  async function handleRunTests() {
    if (!bundle || running) {
      return;
    }
    if (hasEmptyBlocks(interaction, code)) {
      emitAppToast({
        tone: "warning",
        title: t("lesson.blocks.fillFirst"),
        detail: t("lesson.blocks.hint"),
      });
      return;
    }

    setRunning(true);
    try {
      const isPython = bundle.lesson.language.toLowerCase() === "python";
      const summary = await runLessonForLanguage(
        bundle.lesson.language,
        code,
        bundle.lesson.test_cases,
        { onPyodideProgress: (progress) => setPyodideProgress(progress) },
      );
      setRunSummary(summary);
      setUnsaved(null);
      setRunSeq((current) => current + 1);
      // No celular a cena fica abaixo do enunciado: leva a pessoa até ela (UX-07).
      if (window.matchMedia("(max-width: 1023px)").matches) {
        // Com cena, o aluno vê primeiro a reação dela; sem cena, o resultado dos testes.
        window.requestAnimationFrame(() =>
          (sceneRef.current ?? consoleRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" }),
        );
      }
      uiFeedback(summary.passed ? "success" : "error");
      if (isPython) {
        setPyodideProgress(null);
      }
      // Antes de recordRun: aprovar reinicia o relógio da tentativa.
      if (summary.passed) setVictoryAttemptMs(timeline.elapsedMs());
      if (user) timeline.recordRun(summary, code);
      else saveGuestLessonCode(bundle.lesson.slug, code);

      if (summary.timedOut) {
        emitAppToast({
          tone: "warning",
          title: t("lesson.toast.timeout"),
          detail: isPython
            ? t("lesson.toast.timeoutPython")
            : t("lesson.toast.timeoutOther", {
                limit: getLessonLanguageMeta(bundle.lesson.language).timeoutLabel,
              }),
        });
      }

      if (user && !helpView) {
        await saveAttempt({
          lessonId: bundle.lesson.id,
          code,
          passed: summary.passed,
          passedCases: summary.passedCount,
          totalCases: summary.totalCount,
          executionMs: summary.executionMs,
          hintLevelUsed,
          failedCaseIds: summary.results.filter((r) => !r.passed).map((r) => r.id),
        });
      } else if (summary.passed && user) {
        emitAppToast({
          tone: "success",
          title: t("lesson.toast.allPassed"),
          detail: t("chatPlus.help.notSaved"),
        });
      }
    } catch (err) {
      emitAppToast({
        tone: "error",
        title: t("lesson.toast.runFailed"),
        detail: err instanceof Error ? err.message : t("lesson.unexpectedError"),
      });
    } finally {
      setRunning(false);
    }
  }

  function starterCode(): string {
    if (!bundle) return "";
    return resolveInteractiveCode(interaction, bundle.lesson.slug, bundle.lesson.starter_code);
  }

  function handleResetCode() {
    if (!bundle) return;
    const initial = starterCode();
    setCode(initial);
    setEditorKey((current) => current + 1);
    timeline.recordChange(initial);
    setRunSummary(null);
    setTrace(null);
  }

  function handleInteractiveChange(nextCode: string) {
    setCode(nextCode);
    timeline.recordChange(nextCode);
  }

  // Laboratório: roda a função do aluno com os valores escolhidos na cena.
  async function handleProbe(expression: string): Promise<ProbeResult> {
    if (!bundle) return { value: "", error: null };
    try {
      const summary = await runLessonForLanguage(
        bundle.lesson.language,
        code,
        [{ id: "lab", label: "lab", expression, expected: null }],
        { onPyodideProgress: (progress) => setPyodideProgress(progress) },
      );
      setPyodideProgress(null);
      const result = summary.results[0];
      const error = summary.runtimeError ?? result?.errorMessage ?? (summary.timedOut ? t("lesson.toast.timeout") : null);
      return { value: result?.actualFormatted ?? "", error };
    } catch (err) {
      return { value: "", error: err instanceof Error ? err.message : t("lesson.unexpectedError") };
    }
  }

  async function handleTraceCase(testCase: { id: string; label: string; expression: string }, expected: string, failed: boolean) {
    if (!bundle || tracingCaseId) return;
    setTracingCaseId(testCase.id);
    try {
      // O rastreio traz o parser do CodeMirror: só carrega quando a pessoa pede.
      const { runExecutionTrace, summarizeTraceForTutor } = await import(
        "@/modules/learning/execution-trace"
      );
      const value = await runExecutionTrace(bundle.lesson.language, code, testCase.expression);
      setTrace({
        caseId: testCase.id,
        label: testCase.label,
        expected,
        failed,
        code,
        value,
        tutorSummary: summarizeTraceForTutor(value, expected),
      });
    } catch (err) {
      emitAppToast({
        tone: "error",
        title: t("lesson.toast.traceFailed"),
        detail: err instanceof Error ? err.message : t("lesson.unexpectedError"),
      });
    } finally {
      setTracingCaseId(null);
    }
  }

  const signupHref = learningAuthHref(
    slug ? `/trilhas/licao?${searchParams.toString()}` : undefined,
  );

  // Duelo, ajuda e estudo em dupla envolvem outra pessoa: só com conta.
  if (isConfigured && !isAuthLoading && !user && (duelId || helpMessageId || studyId)) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("learning.gate.title")}
          description={t("learning.gate.detail")}
          action={{ label: t("learning.gate.cta"), href: signupHref }}
        />
      </main>
    );
  }

  if (!slug) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("lesson.noneSelected")}
          description={t("lesson.noneSelectedDetail")}
          action={{ label: t("lesson.seeTracks"), href: "/trilhas" }}
        />
      </main>
    );
  }

  if (loading) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <SkeletonList count={3} label={t("lesson.loading")} />
      </main>
    );
  }

  if (errorMessage || !bundle) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t(errorMessage ? "lesson.openFailed" : "lesson.notFound")}
          description={errorMessage ?? t("lesson.notFoundDetail")}
          action={
            errorMessage
              ? { label: t("common.retry"), onClick: retryLoad }
              : { label: t("lesson.backToTracks"), href: "/trilhas" }
          }
          secondaryAction={
            errorMessage ? { label: t("lesson.backToTracks"), href: "/trilhas" } : undefined
          }
        />
      </main>
    );
  }

  // Trilha bloqueada (tutorial ou nível anterior pendente). Duelo nesta lição passa.
  const duelOnLesson =
    duel?.lesson_id === bundle.lesson.id &&
    (duel.status === "pending" || duel.status === "active");
  const lessonLock = resolveTrackUnlock(trackUnlock.map, bundle.track.id);
  if (!lessonLock.isUnlocked && !duelOnLesson && !isAdmin) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t(user ? "lesson.locked.title" : "learning.guest.lockedTitle")}
          description={
            !user
              ? t("learning.guest.lockedDetail", { track: bundle.track.title })
              : lessonLock.lockReason === "tutorial"
                ? t("lesson.locked.tutorial", { track: bundle.track.title })
                : t("lesson.locked.previous", { track: bundle.track.title })
          }
          action={
            user
              ? {
                  label: t("lesson.locked.action"),
                  href: `/trilhas?trilha=${encodeURIComponent(bundle.track.slug)}`,
                }
              : { label: t("learning.guest.signup"), href: signupHref }
          }
          secondaryAction={
            user ? undefined : { label: t("learning.guest.openLessons"), href: "/trilhas" }
          }
        />
      </main>
    );
  }

  const phase =
    phaseByLesson[bundle.lesson.id] ?? (explainer && !alreadyCompleted ? "explain" : "activity");
  const showPhase = (next: "explain" | "activity") => {
    setPhaseByLesson((current) => ({ ...current, [bundle.lesson.id]: next }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const lessonLanguage = normalizeLessonLanguage(bundle.lesson.language);
  const languageMeta = getLessonLanguageMeta(lessonLanguage);
  const isPythonLesson = lessonLanguage === "python";
  const lessonSections = splitLessonSections(bundle.lesson.content_md);
  const functionSignature = extractFunctionSignature(
    bundle.lesson.starter_code,
    bundle.lesson.language,
  );
  const totalCases = bundle.lesson.test_cases.length;
  const passedCases = runSummary?.passedCount ?? 0;
  const progressPercent =
    runSummary && totalCases > 0
      ? Math.round((passedCases / totalCases) * 100)
      : 0;
  const failedCasesForAi = extractFailedCasesForAi(runSummary?.results);
  const traceSupported = isTraceSupported(lessonLanguage);
  const interactiveMode =
    interaction?.mode === "blocks" && interaction.blocks
      ? "blocks"
      : interaction?.mode === "order" && interaction.order
        ? "order"
        : "code";
  const blocksIncomplete = hasEmptyBlocks(interaction, code);
  const sceneStatus: SceneStatus = running
    ? "running"
    : runSummary
      ? runSummary.passed
        ? "success"
        : "fail"
      : "idle";

  return (
    <main className="flex w-full flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
      {/* Navegação superior da lição */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <LessonOctopyMood
            running={running}
            passed={runSummary ? runSummary.passed : null}
          />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Link
                href="/trilhas"
                className="font-medium text-[var(--accent-primary)] hover:underline"
              >
                {bundle.track.title}
              </Link>
              <span aria-hidden="true">/</span>
              <span>
                {t("lesson.number", { n: String(bundle.lesson.order_index).padStart(2, "0") })}
              </span>
            </div>
            <h1 className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-2xl">
              {bundle.lesson.title}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {explainer ? (
            <div
              role="group"
              aria-label={t("lesson.phase.label")}
              className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
            >
              {(["explain", "activity"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={phase === item}
                  onClick={() => showPhase(item)}
                  className={`inline-flex min-h-8 items-center rounded px-3 text-xs font-semibold transition-colors ${
                    phase === item
                      ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {item === "explain" ? t("lesson.phase.explain") : t("lesson.phase.activity")}
                </button>
              ))}
            </div>
          ) : null}
          {bundle.previousLessonSlug ? (
            <Link
              href={`/trilhas/licao?slug=${encodeURIComponent(bundle.previousLessonSlug)}`}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
            >
              {t("lesson.previous")}
            </Link>
          ) : null}
          {bundle.nextLessonSlug ? (
            <Link
              href={`/trilhas/licao?slug=${encodeURIComponent(bundle.nextLessonSlug)}`}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
            >
              {t("lesson.nextLesson")}
            </Link>
          ) : null}
          {userId ? (
            <LessonMoreMenu
              userId={userId}
              lessonTitle={bundle.lesson.title}
              lessonSlug={bundle.lesson.slug}
              lessonLanguage={bundle.lesson.language}
              getCode={() => codeRef.current}
            />
          ) : null}
        </div>
      </div>

      {helpView ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-3"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {t("chatPlus.help.viewing", { name: helpView.senderName })}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">{t("chatPlus.help.viewingDetail")}</p>
          </div>
          <button
            type="button"
            onClick={handleBackToOwnCode}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] sm:min-h-8"
          >
            {t("chatPlus.help.backToMine")}
          </button>
        </div>
      ) : null}
      {studyId ? <StudyBuddyBanner study={study} lessonId={bundle.lesson.id} /> : null}

      {live.session || (duel && userId) ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <LiveSessionBanner live={live} />
          {duel && userId && duel.lesson_id === bundle.lesson.id ? (
            <DuelBanner duel={duel} userId={userId} />
          ) : null}
        </div>
      ) : null}

      {phase === "explain" && explainer ? (
        <LessonExplainerStage
          key={bundle.lesson.id}
          explainer={explainer}
          onContinue={() => showPhase("activity")}
          continueLabel={t("lesson.phase.goToActivity")}
        />
      ) : (
      /* Área dividida: Tarefa + Casos de teste | Editor + Console */
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.15fr] lg:grid-rows-[auto_1fr]">
        {/* Objetivo: sempre visível */}
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <section
            aria-labelledby="lesson-instructions-title"
            className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            {/* Objetivo */}
            <div className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="lesson-instructions-title"
                  className="text-sm font-semibold text-[var(--text-primary)]"
                >
                  {t("lesson.section.goal")}
                </h2>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-primary)]">
                    {languageMeta.label}
                  </span>
                  {alreadyCompleted ? (
                    <span className="rounded-md border border-[var(--status-success)]/35 bg-[var(--status-success)]/10 px-2 py-0.5 font-medium text-[var(--status-success)]">
                      {t("learning.completedBadge")}
                    </span>
                  ) : (
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium text-[var(--text-secondary)]">
                      +{bundle.lesson.xp_reward} XP
                    </span>
                  )}
                </div>
              </div>

              {bundle.lesson.summary ? (
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {bundle.lesson.summary}
                </p>
              ) : null}

              {lessonSections.objectiveBlocks.length > 0 ? (
                <div className="mt-3">
                  <LessonMarkdownBlocks
                    blocks={lessonSections.objectiveBlocks}
                  />
                </div>
              ) : null}
            </div>

            {/* Regras, assinatura e extras: recolhidos (o código já mostra a assinatura) */}
            {lessonSections.rulesBlocks.length > 0 ||
            lessonSections.extraBlocks.length > 0 ||
            (functionSignature && interactiveMode === "code") ? (
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] sm:px-5 [&::-webkit-details-marker]:hidden">
                  {t("lesson.section.details")}
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--text-secondary)] transition-transform group-open:rotate-180" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </summary>
                <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
                  {functionSignature && interactiveMode === "code" ? (
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {t("lesson.section.signature")}
                      </p>
                      <div className="mt-1.5 overflow-x-auto rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-3.5 py-2.5 font-mono text-xs text-[var(--text-primary)]">
                        <code>{functionSignature}</code>
                      </div>
                    </div>
                  ) : null}
                  {lessonSections.rulesBlocks.length > 0 ? (
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {t("lesson.section.rules")}
                      </p>
                      <div className="mt-1.5">
                        <LessonMarkdownBlocks blocks={lessonSections.rulesBlocks} />
                      </div>
                    </div>
                  ) : null}
                  {lessonSections.extraBlocks.length > 0 ? (
                    <LessonMarkdownBlocks blocks={lessonSections.extraBlocks} />
                  ) : null}
                </div>
              </details>
            ) : null}
          </section>

        </div>

        {/* Cena e código: sempre visíveis */}
        <div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {interaction?.scene ? (
            <div ref={sceneRef} className="scroll-mt-28">
              <LessonSceneStage
                key={bundle.lesson.id}
                scene={interaction.scene}
                status={sceneStatus}
                progress={runSummary && runSummary.totalCount > 0 ? runSummary.passedCount / runSummary.totalCount : 0}
                passedCount={runSummary?.passedCount ?? 0}
                totalCount={runSummary?.totalCount ?? totalCases}
                runKey={runSeq}
                language={lessonLanguage}
                playground={interaction.playground}
                playgroundBlockedReason={blocksIncomplete ? t("lesson.lab.incomplete") : null}
                onProbe={handleProbe}
              />
            </div>
          ) : null}

          <section
            aria-label={t("lesson.editorLabel", { language: languageMeta.label })}
            className={`overflow-hidden rounded-lg border border-[var(--border-subtle)] text-[var(--text-primary)] ${
              interactiveMode === "code" ? "codit-code-surface bg-[var(--bg-code)]" : "bg-[var(--bg-surface)]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
              <div className="flex items-center gap-2 font-mono text-xs">
                <span title={languageMeta.label} className="inline-flex items-center">
                  <LanguageIcon language={lessonLanguage} size={18} />
                  <span className="sr-only">{languageMeta.label}</span>
                </span>
                <span className="text-[var(--text-primary)]">
                  {interactiveMode === "blocks"
                    ? t("lesson.mode.blocks")
                    : interactiveMode === "order"
                      ? t("lesson.mode.order")
                      : languageMeta.fileName}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetCode}
                  disabled={running}
                  aria-label={t("lesson.reset")}
                  title={t("lesson.reset")}
                  className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-[var(--border-strong)] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunTests()}
                  disabled={running || savingAttempt || blocksIncomplete}
                  title={blocksIncomplete ? t("lesson.blocks.fillFirst") : undefined}
                  className="inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                >
                  {running
                    ? t("lesson.running")
                    : savingAttempt
                      ? t("lesson.saving")
                      : t("lesson.runTests")}
                </button>
              </div>
            </div>

            {interactiveMode === "blocks" && interaction?.blocks ? (
              <LessonBlocksEditor
                key={`${bundle.lesson.id}-${editorKey}`}
                template={interaction.blocks.template}
                chips={interaction.blocks.chips}
                language={lessonLanguage}
                seed={bundle.lesson.slug}
                initialCode={code}
                disabled={running}
                onChange={(nextCode) => handleInteractiveChange(nextCode)}
              />
            ) : interactiveMode === "order" && interaction?.order ? (
              <LessonOrderEditor
                key={`${bundle.lesson.id}-${editorKey}`}
                lines={interaction.order.lines}
                language={lessonLanguage}
                seed={bundle.lesson.slug}
                initialCode={code}
                disabled={running}
                onChange={handleInteractiveChange}
              />
            ) : (
              <>
                <div
                  onPaste={(event) =>
                    timeline.recordPaste(event.clipboardData.getData("text").length)
                  }
                >
                  <LessonCodeEditor
                    ref={editorRef}
                    value={code}
                    language={toEditorLanguage(lessonLanguage)}
                    ariaLabel={t("lesson.solutionLabel", { language: languageMeta.label })}
                    minHeight="18rem"
                    onChange={(nextValue) => {
                      setCode(nextValue);
                      timeline.recordChange(nextValue);
                    }}
                    onRunShortcut={() => void handleRunTests()}
                  />
                </div>
                <MobileCodeToolbar
                  tabString="  "
                  onInsertText={(text, offset) => editorRef.current?.insertText(text, offset)}
                  onMoveCursor={(direction) => editorRef.current?.moveCursor(direction)}
                />
              </>
            )}
          </section>

          {trace ? (
            <TraceStepper
              key={`${trace.caseId}-${trace.value.executionMs}`}
              code={trace.code}
              trace={trace.value}
              caseLabel={trace.label}
              caseFailed={trace.failed}
              onClose={() => setTrace(null)}
            />
          ) : null}

          {/* O que falhou aparece logo abaixo do código; a lista completa fica em "Casos de teste" */}
          {runSummary && !runSummary.passed ? (
            <section
              ref={consoleRef}
              aria-label={t("lesson.mobileResults.label")}
              className="scroll-mt-28 space-y-2 rounded-lg border border-[var(--status-error)]/30 bg-[var(--bg-surface)] p-4"
            >
              <p
                className={`text-sm font-semibold ${
                  runSummary.passed ? "text-[var(--status-success)]" : "text-[var(--text-primary)]"
                }`}
              >
                {t("lesson.mobileResults.summary", {
                  passed: String(runSummary.passedCount),
                  total: String(runSummary.totalCount),
                })}
              </p>
              <ul className="space-y-2">
                {runSummary.results
                  .filter((res) => !res.passed)
                  .map((res) => (
                    <li key={res.id} className="space-y-0.5 text-xs">
                      <p className="font-medium text-[var(--text-primary)]">{res.label}</p>
                      <p className="overflow-x-auto font-mono text-[var(--status-error)]">
                        {res.errorMessage
                          ? t("lesson.case.error", { message: res.errorMessage })
                          : t("lesson.case.diff", {
                              expected: res.expectedFormatted,
                              actual: res.actualFormatted,
                            })}
                      </p>
                    </li>
                  ))}
              </ul>
              {userId && !helpView ? (
                <LessonHelpRequest
                  userId={userId}
                  lessonSlug={bundle.lesson.slug}
                  lessonTitle={bundle.lesson.title}
                  language={bundle.lesson.language}
                  code={code}
                  passed={runSummary.passedCount}
                  total={runSummary.totalCount}
                />
              ) : null}
            </section>
          ) : null}

          {/* Console: só aparece quando o código imprimiu algo */}
          {runSummary && runSummary.consoleLines.length > 0 ? (
            <section
              aria-label={t("lesson.console.label")}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                {isPythonLesson
                  ? t("lesson.console.python")
                  : lessonLanguage === "sql"
                    ? t("lesson.console.sql")
                    : t("lesson.console.js")}
              </p>
              <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] p-3 font-mono text-xs text-[var(--text-primary)]">
                {runSummary.consoleLines.join("\n")}
              </pre>
            </section>
          ) : null}

          {/* Primeira aprovação: tela de vitória. Repetir lição já concluída mantém o banner. */}
          {runSummary?.passed && lastRpcResult && lastRpcResult.xp_earned > 0 ? (
            <LessonVictoryCard
              key={`victory-${bundle.lesson.id}`}
              lessonId={bundle.lesson.id}
              lessonTitle={bundle.lesson.title}
              lessonSlug={bundle.lesson.slug}
              trackTitle={bundle.track.title}
              passedCount={runSummary.passedCount}
              xpEarned={lastRpcResult.xp_earned}
              currentStreak={lastRpcResult.current_streak}
              attemptMs={victoryAttemptMs}
              bestPreviousMs={bestPreviousMs}
              concepts={bundle.lesson.concepts ?? []}
              siblings={bundle.siblings}
              nextLessonSlug={bundle.nextLessonSlug}
            />
          ) : runSummary?.passed && unsaved ? (
            <LessonUnsavedNotice
              reason={unsaved.reason}
              queued={unsaved.queuedId !== null}
              saving={savingAttempt}
              nextLessonSlug={bundle.nextLessonSlug}
              onRetry={() => void saveAttempt(unsaved.input, unsaved.queuedId ?? undefined)}
            />
          ) : runSummary?.passed && !user ? (
            <LessonGuestNotice signupHref={signupHref} nextLessonSlug={bundle.nextLessonSlug} />
          ) : runSummary?.passed ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 p-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--status-success)]">
                  {t("lesson.done.title")}
                </p>
                <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">
                  {lastRpcResult
                    ? lastRpcResult.xp_earned > 0
                      ? t("lesson.done.xp", {
                          xp: lastRpcResult.xp_earned,
                          streak: t(
                            lastRpcResult.current_streak === 1
                              ? "learning.stats.dayOne"
                              : "learning.stats.dayMany",
                            { count: lastRpcResult.current_streak },
                          ),
                        })
                      : t("lesson.done.already")
                    : t("lesson.done.allPassed")}
                </p>
              </div>

              {bundle.nextLessonSlug ? (
                <Link
                  href={`/trilhas/licao?slug=${encodeURIComponent(bundle.nextLessonSlug)}`}
                  className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                >
                  {t("lesson.next")}
                </Link>
              ) : (
                <Link
                  href="/trilhas"
                  className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                >
                  {t("lesson.backToTracksShort")}
                </Link>
              )}
            </div>
          ) : null}

        </div>

        {/* Testes e extras: recolhidos até o aluno pedir */}
        <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-2 lg:self-start">
          {/* Status dos casos de teste */}
          <section
            ref={testsSectionRef}
            aria-labelledby="lesson-tests-title"
            className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <h2 id="lesson-tests-title" className="text-sm font-semibold text-[var(--text-primary)]">
              <button
                type="button"
                aria-expanded={testsOpen}
                aria-controls="lesson-tests-list"
                onClick={() => setTestsOpen((open) => !open)}
                className="flex min-h-12 w-full items-center gap-2 px-4 text-left transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <span>{t("lesson.section.cases")}</span>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--text-secondary)]">
                  {totalCases}
                </span>
                <span className="ml-auto">
                  {runSummary ? (
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        runSummary.passed
                          ? "border-[var(--status-success)]/35 bg-[var(--status-success)]/10 text-[var(--status-success)]"
                          : "border-[var(--status-error)]/35 bg-[var(--status-error)]/10 text-[var(--status-error)]"
                      }`}
                    >
                      {t("lesson.section.passedCount", {
                        passed: String(runSummary.passedCount),
                        total: String(runSummary.totalCount),
                      })}
                    </span>
                  ) : (
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      {t("lesson.section.awaiting")}
                    </span>
                  )}
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-[var(--text-secondary)] transition-transform ${testsOpen ? "rotate-180" : ""}`} aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
            </h2>
            <div className="space-y-3 px-4 empty:hidden [&:not(:empty)]:pb-4">

              {runSummary ? (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-700 ease-[var(--ease-out)] ${
                      runSummary.passed
                        ? "bg-[var(--status-success)]"
                        : "bg-[var(--status-error)]"
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              ) : null}

              {pyodideProgress && pyodideProgress.stage !== "ready" ? (
                <div
                  role="status"
                  className="space-y-1.5 rounded-lg border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-primary)]">
                    <span>{pyodideProgress.label}</span>
                    <span className="text-[var(--accent-primary)]">
                      {pyodideProgress.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                      style={{ width: `${pyodideProgress.percent}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {runSummary?.runtimeError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-3 font-mono text-xs text-[var(--status-error)]"
                >
                  {runSummary.runtimeError}
                </div>
              ) : null}
            </div>

            {testsOpen ? (
            <ul id="lesson-tests-list" className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
              {bundle.lesson.test_cases.map((tc, caseIndex) => {
                const res = runSummary?.results.find((r) => r.id === tc.id);
                // Os casos se revelam em sequência (70 ms entre eles, até 10).
                const revealDelay = `${Math.min(caseIndex, 10) * 70}ms`;
                const rowBg = !res
                  ? ""
                  : res.passed
                    ? "bg-[var(--status-success)]/5"
                    : "bg-[var(--status-error)]/5";

                return (
                  <li
                    key={tc.id}
                    className={`px-4 py-3 text-xs transition-colors duration-300 ${rowBg}`}
                  >
                    <div
                      key={res ? `run-${runSeq}` : "idle"}
                      className={`flex items-center justify-between gap-2 ${res && !res.passed ? "codit-shake" : ""}`}
                      style={
                        res && !res.passed
                          ? { animationDelay: `calc(${revealDelay} + 220ms)` }
                          : undefined
                      }
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {tc.label}
                      </span>
                      <span
                        style={res ? { animationDelay: revealDelay } : undefined}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${res ? "codit-pop" : ""} ${
                          !res
                            ? "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                            : res.passed
                              ? "border-[var(--status-success)]/35 bg-[var(--status-success)]/15 text-[var(--status-success)]"
                              : "border-[var(--status-error)]/35 bg-[var(--status-error)]/15 text-[var(--status-error)]"
                        }`}
                      >
                        {res?.passed ? (
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 16 16"
                            className="size-3"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path
                              d="M3.5 8.5 6.5 11.5 12.5 4.5"
                              pathLength={1}
                              className="codit-check-draw"
                              style={
                                {
                                  "--check-delay": `calc(${revealDelay} + 120ms)`,
                                } as React.CSSProperties
                              }
                            />
                          </svg>
                        ) : null}
                        {!res ? t("lesson.case.waiting") : res.passed ? t("lesson.case.passed") : t("lesson.case.failed")}
                      </span>
                    </div>
                    <p className="mt-1.5 overflow-x-auto font-mono text-xs text-[var(--text-secondary)]">
                      {tc.expression} === {JSON.stringify(tc.expected)}
                    </p>
                    {res && !res.passed ? (
                      <p className="mt-1 font-mono text-xs text-[var(--status-error)]">
                        {res.errorMessage
                          ? t("lesson.case.error", { message: res.errorMessage ?? "" })
                          : t("lesson.case.diff", {
                              expected: res.expectedFormatted,
                              actual: res.actualFormatted,
                            })}
                      </p>
                    ) : null}
                    {traceSupported ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleTraceCase(
                            tc,
                            res?.expectedFormatted ?? JSON.stringify(tc.expected),
                            Boolean(res && !res.passed),
                          )
                        }
                        disabled={tracingCaseId !== null || running}
                        aria-pressed={trace?.caseId === tc.id}
                        className="mt-2 inline-flex min-h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 font-mono text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 3.5v9l8-4.5z" />
                        </svg>
                        {tracingCaseId === tc.id ? t("lesson.case.tracing") : t("lesson.case.trace")}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            ) : null}
          </section>

          <LessonHints
            key={`hints-${bundle.lesson.id}`}
            lessonId={bundle.lesson.id}
            isAuthenticated={Boolean(user)}
            attempts={lastRpcResult?.attempts_count ?? bundle.progress?.attempts_count ?? 0}
            completed={alreadyCompleted}
          />

          <LessonAiAssistant
            key={bundle.lesson.slug}
            enunciado={bundle.lesson.content_md}
            codigoAtual={code}
            failedCases={failedCasesForAi}
            isAuthenticated={Boolean(user)}
            onHintLevelChange={setHintLevelUsed}
            traceSummary={
              trace && trace.code === code ? trace.tutorSummary : null
            }
            traceLabel={trace && trace.code === code ? trace.label : null}
          />
          {userId ? (
            <details className="group rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] open:border-transparent open:bg-transparent">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] group-open:mb-2 group-open:border group-open:border-[var(--border-subtle)] group-open:bg-[var(--bg-surface)] [&::-webkit-details-marker]:hidden">
                {t("lesson.section.history")}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--text-secondary)] transition-transform group-open:rotate-180" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
            <GhostRaceCard
              key={bundle.lesson.id}
              userId={userId}
              lessonId={bundle.lesson.id}
              latestRun={
                runSummary
                  ? {
                      passed: runSummary.passedCount,
                      total: runSummary.totalCount,
                      allPassed: runSummary.passed,
                    }
                  : null
              }
              onStart={() => {
                const initial = starterCode();
                setCode(initial);
                setEditorKey((current) => current + 1);
                startTimeline(initial);
                setRunSummary(null);
                setTrace(null);
              }}
              onOpenReplays={() => setReplayOpen(true)}
            />
            </details>
          ) : null}

          {userId ? (
            <LessonDiscussionPanel
              key={`discussion-${bundle.lesson.id}`}
              lessonId={bundle.lesson.id}
              userId={userId}
              isStaff={isAdmin}
              lessonPassed={alreadyCompleted}
            />
          ) : null}
        </div>
      </div>
      )}

      {userId ? (
        <AttemptReplayDialog
          open={replayOpen}
          onClose={() => setReplayOpen(false)}
          userId={userId}
          lessonId={bundle.lesson.id}
          title={t("lesson.replayTitle", { title: bundle.lesson.title })}
        />
      ) : null}
    </main>
  );
}
