"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CallAudioDevices } from "@/components/messaging/audio-device-list";
import {
  CallButton,
  callButtonClass,
  CallIcon,
  MicrophoneControl,
} from "@/components/messaging/call-controls";
import { DraggableCallPanel } from "@/components/messaging/draggable-call-panel";
import { RemoteAudioPlayer } from "@/components/messaging/remote-audio-player";
import { UserAvatar } from "@/components/social/user-avatar";
import { emitAppToast } from "@/lib/app-toast";
import { normalizePathname } from "@/lib/navigation";
import { CALL_RINGING_TIMEOUT_SECONDS } from "@/modules/messaging/messaging-schemas";
import { useVoiceCall } from "@/modules/messaging/voice-call-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const DEVICES_ID = "codit-floating-call-devices";

function formatCallDuration(startedAt: number, nowMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function GlobalCallOverlay() {
  const { t } = useI18n();
  const pathname = usePathname();
  const {
    activeCall,
    incomingCall,
    callError,
    isOutgoingRinging,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
    leaveVoiceCall,
    acceptIncomingCall,
    dismissIncomingCall,
    clearCallError,
  } = useVoiceCall();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [devicesOpen, setDevicesOpen] = useState(false);
  const isMessagesRoute = normalizePathname(pathname) === "/mensagens";

  // Em /mensagens o aviso aparece na própria tela; no resto do app sumia.
  useEffect(() => {
    if (callError && !isMessagesRoute) {
      emitAppToast({ tone: "warning", title: translateForScreen("globalCallOverlay.call"), detail: callError });
      clearCallError();
    }
  }, [callError, clearCallError, isMessagesRoute]);

  useEffect(() => {
    if (!activeCall && !incomingCall) {
      return;
    }
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [activeCall, incomingCall]);

  const showFloatingBar = Boolean(activeCall && !isMessagesRoute);
  const showIncomingBanner = Boolean(
    incomingCall && activeCall?.conversationId !== incomingCall.conversationId,
  );

  const incomingRemainingSeconds = (() => {
    if (!incomingCall) {
      return null;
    }
    const sentAtMs = Date.parse(incomingCall.sentAt);
    if (Number.isNaN(sentAtMs)) {
      return null;
    }
    const timeoutSec =
      incomingCall.timeoutSeconds ?? CALL_RINGING_TIMEOUT_SECONDS;
    const remaining = Math.ceil((sentAtMs + timeoutSec * 1000 - nowMs) / 1000);
    return Math.max(0, Math.min(timeoutSec, remaining));
  })();

  return (
    <>
      {/* Áudio WebRTC persistente entre rotas */}
      {activeCall ? (
        <div className="sr-only" aria-hidden="true">
          {Array.from(activeCall.remoteAudioStreams.entries()).map(
            ([peerId, stream]) => (
              <RemoteAudioPlayer
                key={peerId}
                stream={stream}
                deafened={activeCall.isDeafened}
              />
            ),
          )}
        </div>
      ) : null}

      {showIncomingBanner && incomingCall ? (
        <DraggableCallPanel
          storageKey="codit:incoming-call-position"
          label={t("globalCallOverlay.incomingCallDragItOrUse")}
          className="fixed inset-x-3 top-16 z-50 mx-auto w-auto max-w-xs sm:left-auto sm:right-4 sm:top-20 sm:w-full"
        >
          <div
            role="alertdialog"
            aria-labelledby="codit-incoming-call-title"
            aria-describedby="codit-incoming-call-desc"
            className="flex flex-col items-center rounded-2xl border border-white/10 codit-code-surface bg-[var(--bg-code)] px-4 py-5 text-white shadow-2xl"
          >
            <span className="relative inline-flex">
              <span
                aria-hidden="true"
                className="absolute -inset-1.5 rounded-full border-2 border-[var(--status-success)] motion-safe:animate-ping"
              />
              <UserAvatar
                name={incomingCall.callerName}
                username={incomingCall.callerUsername}
                avatarUrl={incomingCall.callerAvatarUrl}
                size="lg"
                className="relative rounded-full"
              />
            </span>
            <p
              id="codit-incoming-call-title"
              className="mt-3 max-w-full truncate text-base font-bold"
            >
              {incomingCall.isGroup
                ? incomingCall.conversationTitle
                : incomingCall.callerName}
            </p>
            <p
              id="codit-incoming-call-desc"
              className="max-w-full truncate text-xs text-white/70"
            >
              {incomingCall.hasVideo
                ? t("globalCallOverlay.incomingVideoCall")
                : t("globalCallOverlay.incomingVoiceCall")}
              {incomingCall.isGroup
                ? t("globalCallOverlay.fromUsername", { username: incomingCall.callerUsername })
                : ""}
              {incomingRemainingSeconds !== null
                ? ` · ${incomingRemainingSeconds}s`
                : ""}
            </p>
            <div className="mt-4 flex items-start justify-center gap-6">
              <CallButton
                icon="hangup"
                tone="danger"
                label={t("gamePlus.pair.decline")}
                caption={t("gamePlus.pair.decline")}
                onClick={dismissIncomingCall}
              />
              <CallButton
                icon="camera"
                label={t("globalCallOverlay.answerWithVideo")}
                caption={t("globalCallOverlay.video")}
                onClick={() => void acceptIncomingCall({ withVideo: true })}
              />
              <CallButton
                icon="phone"
                tone="accept"
                label={t("globalCallOverlay.answer")}
                caption={t("globalCallOverlay.answer")}
                onClick={() => void acceptIncomingCall({ withVideo: false })}
              />
            </div>
          </div>
        </DraggableCallPanel>
      ) : null}

      {/* Barra flutuante quando a chamada segue ativa fora de /mensagens */}
      {showFloatingBar && activeCall ? (
        <DraggableCallPanel>
          <div className="flex flex-col gap-2 rounded-2xl border border-white/10 codit-code-surface bg-[var(--bg-code)] p-2.5 text-white shadow-xl">
            <p className="flex min-w-0 items-center gap-2 px-1 text-xs">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isOutgoingRinging
                    ? "bg-[var(--accent-primary)] motion-safe:animate-pulse"
                    : "bg-[var(--status-success)]"
                }`}
              />
              <span className="min-w-0 flex-1 truncate font-semibold">
                {activeCall.conversationTitle}
              </span>
              <span className="font-mono tabular-nums text-white/70">
                {isOutgoingRinging
                  ? t("globalCallOverlay.calling")
                  : formatCallDuration(activeCall.startedAt, nowMs)}
              </span>
            </p>
            {!activeCall.hasMicrophone && activeCall.micWarning ? (
              <p
                role="status"
                className="w-0 min-w-full px-1 text-[11px] text-[var(--status-warning)]"
              >
                {activeCall.micWarning}
              </p>
            ) : null}
            {devicesOpen ? (
              <CallAudioDevices
                id={DEVICES_ID}
                microphoneLabel={activeCall.microphoneLabel}
              />
            ) : null}
            <div
              role="toolbar"
              aria-label={t("callStage.callControls")}
              className="flex items-center justify-center gap-2"
            >
              <MicrophoneControl
                hasMicrophone={activeCall.hasMicrophone}
                isMuted={activeCall.isMuted}
                onToggleMute={toggleMute}
                devicesId={DEVICES_ID}
                devicesOpen={devicesOpen}
                onToggleDevices={() => setDevicesOpen((open) => !open)}
              />
              <CallButton
                icon={activeCall.isDeafened ? "headphonesOff" : "headphones"}
                tone={activeCall.isDeafened ? "off" : "idle"}
                label={
                  activeCall.isDeafened
                    ? t("callStage.hearOthersAgain")
                    : t("callStage.muteIncomingSound")
                }
                onClick={toggleDeafen}
              />
              <CallButton
                icon={activeCall.isCameraEnabled ? "camera" : "cameraOff"}
                tone={activeCall.isCameraEnabled ? "on" : "idle"}
                label={
                  activeCall.isCameraEnabled ? t("callStage.turnCameraOff") : t("callStage.turnCameraOn")
                }
                onClick={() => void toggleCamera()}
              />
              {activeCall.isScreenSharing ? (
                <CallButton
                  icon="screen"
                  tone="on"
                  label={t("globalCallOverlay.stopScreen")}
                  onClick={() => void toggleScreenShare()}
                />
              ) : null}
              <Link
                href={`/mensagens?c=${encodeURIComponent(activeCall.conversationId)}`}
                aria-label={t("globalCallOverlay.backToTheConversation")}
                title={t("globalCallOverlay.backToTheConversation")}
                className={callButtonClass("idle")}
              >
                <CallIcon name="back" />
              </Link>
              <CallButton
                icon="hangup"
                tone="danger"
                wide
                label={t("callStage.endCall")}
                onClick={() => void leaveVoiceCall()}
              />
            </div>
          </div>
        </DraggableCallPanel>
      ) : null}
    </>
  );
}
