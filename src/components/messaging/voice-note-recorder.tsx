"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { emitProblemToast } from "@/lib/app-toast";
import { createProblemDetails } from "@/lib/problem-details";
import {
  formatAudioDuration,
  MAX_CHAT_AUDIO_DURATION_MS,
  validateChatAudioFile,
} from "@/modules/messaging/messaging-schemas";
import {
  canRecordVoiceMessage,
  startVoiceRecording,
  type ActiveVoiceRecording,
  type VoiceRecordingResult,
} from "@/modules/messaging/voice-recorder";
import { ChatAudioAttachment } from "@/components/messaging/chat-audio-attachment";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface VoiceNoteRecorderProps {
  disabled?: boolean;
  sending?: boolean;
  onCancel: () => void;
  onSend: (recording: VoiceRecordingResult) => Promise<void>;
}

export function VoiceNoteRecorder({
  disabled = false,
  sending = false,
  onCancel,
  onSend,
}: VoiceNoteRecorderProps) {
  const { t } = useI18n();
  const activeRef = useRef<ActiveVoiceRecording | null>(null);
  const [phase, setPhase] = useState<
    "starting" | "recording" | "preview" | "error"
  >("starting");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [liveBars, setLiveBars] = useState<number[]>([]);
  const [preview, setPreview] = useState<VoiceRecordingResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const revokePreviewUrl = (url: string | null) => {
    if (url) {
      URL.revokeObjectURL(url);
    }
  };

  const applyCompletedRecording = (result: VoiceRecordingResult) => {
    const check = validateChatAudioFile({
      type: result.mimeType,
      size: result.blob.size,
      durationMs: result.durationMs,
    });
    if (!check.ok) {
      setErrorMessage(check.message);
      setPhase("error");
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.dev/problems/invalid-audio",
          title: t("voiceNoteRecorder.invalidAudio"),
          status: 400,
          detail: check.message,
        }),
      );
      return;
    }
    setPreviewUrl((prev) => {
      revokePreviewUrl(prev);
      return URL.createObjectURL(result.blob);
    });
    setPreview(result);
    setPhase("preview");
  };

  const launchRecording = async (isCancelled?: () => boolean) => {
    if (!canRecordVoiceMessage()) {
      const msg =
        t("voiceNoteRecorder.yourBrowserOrDeviceDoesNot");
      if (!isCancelled?.()) {
        setErrorMessage(msg);
        setPhase("error");
      }
      return;
    }

    try {
      const active = await startVoiceRecording({
        maxDurationMs: MAX_CHAT_AUDIO_DURATION_MS,
        onTick: (ms, level) => {
          setElapsedMs(ms);
          setLiveBars((prev) => [...prev.slice(-23), level]);
        },
        onAutoStop: (result) => {
          activeRef.current = null;
          applyCompletedRecording(result);
        },
        onError: (err) => {
          activeRef.current = null;
          setErrorMessage(err.message);
          setPhase("error");
        },
      });
      if (isCancelled?.()) {
        active.cancel();
        return;
      }
      activeRef.current = active;
      setPhase("recording");
    } catch (error) {
      if (isCancelled?.()) {
        return;
      }
      const detail =
        error instanceof Error
          ? error.message
          : t("voiceNoteRecorder.couldNotAccessTheMicrophone");
      setErrorMessage(detail);
      setPhase("error");
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.dev/problems/microphone-permission",
          title: t("voiceNoteRecorder.microphonePermission"),
          status: 403,
          detail,
        }),
      );
    }
  };

  const beginRecording = async () => {
    activeRef.current?.cancel();
    activeRef.current = null;
    setPreview(null);
    setPreviewUrl((prev) => {
      revokePreviewUrl(prev);
      return null;
    });
    setElapsedMs(0);
    setLiveBars([]);
    setErrorMessage(null);
    setPhase("starting");
    await launchRecording();
  };

  // Grava ao abrir; o efeito roda só na montagem.
  const startRecordingOnMount = useEffectEvent((isCancelled: () => boolean) =>
    launchRecording(isCancelled),
  );

  useEffect(() => {
    let unmounted = false;
    void Promise.resolve().then(() => startRecordingOnMount(() => unmounted));
    return () => {
      unmounted = true;
      activeRef.current?.cancel();
      activeRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      revokePreviewUrl(previewUrl);
    };
  }, [previewUrl]);

  const handleStopRecording = async () => {
    const active = activeRef.current;
    if (!active) {
      return;
    }
    activeRef.current = null;
    try {
      const result = await active.stop();
      applyCompletedRecording(result);
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message
          : t("voiceNoteRecorder.couldNotFinishTheRecording");
      setErrorMessage(detail);
      setPhase("error");
    }
  };

  const handleCancelAll = () => {
    activeRef.current?.cancel();
    activeRef.current = null;
    onCancel();
  };

  const handleSendClick = async () => {
    if (!preview || sending || disabled) {
      return;
    }
    await onSend(preview);
  };

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 p-3">
      {phase === "starting" || phase === "recording" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-danger"
            />
            <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              {formatAudioDuration(elapsedMs)} /{" "}
              {formatAudioDuration(MAX_CHAT_AUDIO_DURATION_MS)}
            </span>
            <div
              aria-hidden="true"
              className="flex h-6 flex-1 items-center gap-[2px] overflow-hidden"
            >
              {(liveBars.length > 0 ? liveBars : [18, 22, 16, 20]).map(
                (lvl, idx) => (
                  <span
                    key={idx}
                    style={{ height: `${Math.max(16, Math.min(100, lvl))}%` }}
                    className="w-1 rounded-full bg-[var(--accent-primary)]/80"
                  />
                ),
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCancelAll}
              className="inline-flex min-h-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              disabled={phase !== "recording"}
              onClick={() => void handleStopRecording()}
              className="inline-flex min-h-8 items-center justify-center rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-primary-fg)] disabled:opacity-50"
            >
              {t("voiceNoteRecorder.stopAndListen")}
            </button>
          </div>
        </div>
      ) : phase === "preview" && preview && previewUrl ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ChatAudioAttachment
              srcUrl={previewUrl}
              durationMs={preview.durationMs}
              waveform={preview.waveform}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={sending}
                onClick={handleCancelAll}
                className="inline-flex min-h-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void beginRecording()}
                className="inline-flex min-h-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-50"
              >
                {t("voiceNoteRecorder.recordAgain")}
              </button>
              <button
                type="button"
                disabled={disabled || sending}
                onClick={() => void handleSendClick()}
                className="inline-flex min-h-8 items-center justify-center rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-primary-fg)] disabled:opacity-50"
              >
                {sending ? t("chat.outbox.sending") : t("voiceNoteRecorder.sendAudio")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-danger">
            {errorMessage ?? t("voiceNoteRecorder.couldNotRecord")}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCancelAll}
              className="inline-flex min-h-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t("common.close")}
            </button>
            <button
              type="button"
              onClick={() => void beginRecording()}
              className="inline-flex min-h-8 items-center justify-center rounded-full bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-primary-fg)]"
            >
              {t("common.retry")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
