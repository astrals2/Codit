"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Botões redondos de chamada: só ícone, nome acessível e dica ao passar o mouse. */

export type CallIconName =
  | "mic"
  | "micOff"
  | "headphones"
  | "headphonesOff"
  | "camera"
  | "cameraOff"
  | "screen"
  | "flip"
  | "hangup"
  | "phone"
  | "signal"
  | "collapse"
  | "expand"
  | "back";

const HANGUP =
  "M12 9c-3.6 0-6.9 1-9.3 2.9a1.7 1.7 0 0 0-.2 2.4l1.6 1.9a1.6 1.6 0 0 0 2 .4l2.4-1.2a1.6 1.6 0 0 0 .9-1.5v-1.6a11.6 11.6 0 0 1 5.2 0v1.6a1.6 1.6 0 0 0 .9 1.5l2.4 1.2a1.6 1.6 0 0 0 2-.4l1.6-1.9a1.7 1.7 0 0 0-.2-2.4C18.9 10 15.6 9 12 9Z";
const MIC =
  "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3";
const HEADPHONES =
  "M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z";
const CAMERA =
  "m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 10.5M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z";
const SLASH = "M3 3l18 18";

const PATHS: Record<CallIconName, string> = {
  mic: MIC,
  micOff: `${MIC}${SLASH}`,
  headphones: HEADPHONES,
  headphonesOff: `${HEADPHONES}${SLASH}`,
  camera: CAMERA,
  cameraOff: `${CAMERA}${SLASH}`,
  screen:
    "M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 21h8M12 17v4M12 13V7M9 10l3-3 3 3",
  flip: "M21 12a9 9 0 0 0-15.7-6L3 8M3 3v5h5M3 12a9 9 0 0 0 15.7 6L21 16M16 16h5v5",
  hangup: HANGUP,
  phone:
    "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z",
  signal: "M5 20v-4M10 20v-8M15 20V8M20 20V4",
  collapse: "m6 15 6-6 6 6",
  expand: "m6 9 6 6 6-6",
  back: "M15 3h6v6M21 3l-8 8M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5",
};

export function CallIcon({
  name,
  size = 20,
}: {
  name: CallIconName;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={name === "hangup" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export type CallTone = "idle" | "off" | "on" | "danger" | "accept";

const TONES: Record<CallTone, string> = {
  idle: "bg-white/10 text-white hover:bg-white/20",
  off: "bg-[var(--status-error)]/20 text-[var(--status-error)] hover:bg-[var(--status-error)]/30",
  on: "bg-white text-neutral-900 hover:bg-white/85",
  danger: "bg-[var(--status-error)] text-white hover:bg-[var(--status-error)]",
  accept:
    "bg-[var(--status-success)] text-white hover:bg-[var(--status-success)]",
};

export function callButtonClass(tone: CallTone, wide = false): string {
  return `inline-flex h-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-50 ${
    wide ? "w-16" : "w-11"
  } ${TONES[tone]}`;
}

/** Microfone com a seta que abre a escolha de aparelhos sem sair da chamada. */
export function MicrophoneControl({
  hasMicrophone,
  isMuted,
  onToggleMute,
  devicesId,
  devicesOpen,
  onToggleDevices,
}: {
  hasMicrophone: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  devicesId: string;
  devicesOpen: boolean;
  onToggleDevices: () => void;
}) {
  const { t } = useI18n();
  const off = !hasMicrophone || isMuted;
  const devicesLabel = t("callControls.changeMicrophoneOrAudioOutput");
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-white/10">
      <button
        type="button"
        aria-label={devicesLabel}
        title={devicesLabel}
        aria-expanded={devicesOpen}
        aria-controls={devicesOpen ? devicesId : undefined}
        onClick={onToggleDevices}
        className="inline-flex h-11 w-8 items-center justify-center rounded-l-full text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <CallIcon name={devicesOpen ? "expand" : "collapse"} size={16} />
      </button>
      <CallButton
        icon={off ? "micOff" : "mic"}
        tone={off ? "off" : "idle"}
        label={
          !hasMicrophone
            ? t("callControls.noMicrophoneTryAgain")
            : isMuted
              ? t("sidebarUser.unmuteMicrophone")
              : t("sidebarUser.muteMicrophone")
        }
        onClick={onToggleMute}
      />
    </span>
  );
}

export function CallButton({
  icon,
  label,
  onClick,
  tone = "idle",
  wide,
  disabled,
  pressed,
  caption,
}: {
  icon: CallIconName;
  label: string;
  onClick: () => void;
  tone?: CallTone;
  wide?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  caption?: ReactNode;
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={callButtonClass(tone, wide)}
    >
      <CallIcon name={icon} />
    </button>
  );
  if (!caption) return button;
  return (
    <span className="flex flex-col items-center gap-1">
      {button}
      <span aria-hidden="true" className="text-[11px] text-white/80">
        {caption}
      </span>
    </span>
  );
}
