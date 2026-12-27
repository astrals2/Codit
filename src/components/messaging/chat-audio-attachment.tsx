"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  formatAudioDuration,
  sanitizeAudioWaveform,
} from "@/modules/messaging/messaging-schemas";
import { getSignedChatAttachmentUrl } from "@/modules/messaging/messaging-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

const PLAYBACK_RATES = [1, 1.5, 2] as const;
const FALLBACK_WAVEFORM = [
  24, 38, 54, 42, 68, 76, 48, 34, 62, 82, 58, 44, 72, 64, 38, 52, 74, 60, 40,
  56, 66, 46, 32, 48,
];
const AUDIO_PLAY_EVENT = "codit:audio-play";

export interface ChatAudioAttachmentProps {
  storagePath?: string | undefined;
  srcUrl?: string | undefined;
  durationMs?: number | undefined;
  waveform?: number[] | undefined;
  isOwn?: boolean;
}

export function ChatAudioAttachment({
  storagePath,
  srcUrl,
  durationMs,
  waveform,
  isOwn = false,
}: ChatAudioAttachmentProps) {
  const { t } = useI18n();
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [totalDurationSec, setTotalDurationSec] = useState<number>(
    typeof durationMs === "number" &&
      Number.isFinite(durationMs) &&
      durationMs > 0
      ? durationMs / 1000
      : 0,
  );
  const [rateIndex, setRateIndex] = useState(0);

  const resolvedUrl = srcUrl ?? signedUrl;

  const bars = useMemo(() => {
    const clean = sanitizeAudioWaveform(waveform);
    return clean.length > 0 ? clean : FALLBACK_WAVEFORM;
  }, [waveform]);

  useEffect(() => {
    if (srcUrl || !storagePath) {
      return;
    }

    let cancelled = false;
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    void getSignedChatAttachmentUrl(storagePath, client)
      .then((url) => {
        if (!cancelled) {
          if (url) {
            setSignedUrl(url);
            setFailed(false);
          } else {
            setFailed(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [storagePath, srcUrl]);

  useEffect(() => {
    const handleOtherPlay = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail !== playerId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener(AUDIO_PLAY_EVENT, handleOtherPlay);
    return () => {
      window.removeEventListener(AUDIO_PLAY_EVENT, handleOtherPlay);
    };
  }, [playerId]);

  const playbackRate = PLAYBACK_RATES[rateIndex] ?? 1;

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !resolvedUrl) {
      return;
    }

    if (!audio.paused) {
      audio.pause();
      return;
    }

    try {
      setPlaybackError(false);
      audio.playbackRate = playbackRate;
      window.dispatchEvent(
        new CustomEvent<string>(AUDIO_PLAY_EVENT, { detail: playerId }),
      );
      await audio.play();
    } catch {
      setIsPlaying(false);
      setPlaybackError(true);
    }
  };

  const handleCycleRate = () => {
    const nextIndex = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIndex);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIndex] ?? 1;
    }
  };

  const handleSeekRatio = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    const effectiveDuration =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : totalDurationSec;
    if (effectiveDuration <= 0) {
      return;
    }
    const clamped = Math.max(0, Math.min(1, ratio));
    const targetSec = clamped * effectiveDuration;
    audio.currentTime = targetSec;
    setCurrentTimeSec(targetSec);
  };

  const progress =
    totalDurationSec > 0
      ? Math.max(0, Math.min(1, currentTimeSec / totalDurationSec))
      : 0;

  const displayTimeMs =
    isPlaying || currentTimeSec > 0
      ? currentTimeSec * 1000
      : totalDurationSec * 1000;

  if (failed || (!storagePath && !srcUrl)) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border-subtle)]/70 px-3 py-2 text-xs opacity-80">
        {t("chatAudioAttachment.audioUnavailable")}
      </div>
    );
  }

  return (
    <div
      className={`flex min-w-[230px] max-w-xs items-center gap-2.5 rounded-xl border px-3 py-2 ${
        isOwn
          ? "border-white/20 bg-black/15 text-[var(--accent-primary-fg)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
      }`}
    >
      {resolvedUrl ? (
        <audio
          ref={audioRef}
          src={resolvedUrl}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTimeSec(0);
          }}
          onLoadedMetadata={(event) => {
            const dur = event.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) {
              setTotalDurationSec(dur);
            }
          }}
          onTimeUpdate={(event) => {
            const current = event.currentTarget.currentTime;
            if (Number.isFinite(current)) {
              setCurrentTimeSec(current);
            }
          }}
          onError={() => {
            setIsPlaying(false);
            setPlaybackError(true);
          }}
        />
      ) : null}

      <button
        type="button"
        disabled={!resolvedUrl}
        onClick={() => void handleTogglePlay()}
        aria-label={
          isPlaying ? t("chatAudioAttachment.pauseVoiceMessage") : t("chatAudioAttachment.playVoiceMessage")
        }
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
          isOwn
            ? "bg-white/20 text-[var(--accent-primary-fg)] hover:bg-white/30"
            : "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] hover:opacity-90"
        }`}
      >
        {isPlaying ? (
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        ) : (
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86a1 1 0 0 0-1.5.86Z" />
          </svg>
        )}
      </button>

      <div className="min-w-0 flex-1 space-y-1">
        <div
          role="slider"
          tabIndex={0}
          aria-label={t("chatAudioAttachment.voiceMessageProgress")}
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDurationSec)}
          aria-valuenow={Math.round(currentTimeSec)}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            if (rect.width > 0) {
              handleSeekRatio((event.clientX - rect.left) / rect.width);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") {
              event.preventDefault();
              handleSeekRatio(progress + 0.1);
            } else if (event.key === "ArrowLeft") {
              event.preventDefault();
              handleSeekRatio(progress - 0.1);
            }
          }}
          className="flex h-7 cursor-pointer items-center gap-[2px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
        >
          {bars.map((amplitude, idx) => {
            const barRatio = (idx + 0.5) / bars.length;
            const active = barRatio <= progress;
            const heightPct = Math.max(18, Math.min(100, amplitude));
            return (
              <span
                key={idx}
                aria-hidden="true"
                style={{ height: `${heightPct}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  active
                    ? isOwn
                      ? "bg-white"
                      : "bg-[var(--accent-primary)]"
                    : isOwn
                      ? "bg-white/35"
                      : "bg-[var(--border-subtle)]"
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-mono tabular-nums opacity-85">
            {playbackError
              ? t("chatAudioAttachment.formatNotSupported")
              : `${formatAudioDuration(displayTimeMs)}${
                  totalDurationSec > 0 && (isPlaying || currentTimeSec > 0)
                    ? ` / ${formatAudioDuration(totalDurationSec * 1000)}`
                    : ""
                }`}
          </span>

          <button
            type="button"
            onClick={handleCycleRate}
            aria-label={t("chatAudioAttachment.playbackSpeedPlaybackratex", { playbackRate })}
            className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
              isOwn
                ? "bg-white/15 text-[var(--accent-primary-fg)] hover:bg-white/25"
                : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--border-subtle)]/60"
            }`}
          >
            {playbackRate}x
          </button>
        </div>
      </div>
    </div>
  );
}
