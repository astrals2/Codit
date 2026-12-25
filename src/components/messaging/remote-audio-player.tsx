"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import {
  followOutputDevice,
  keepAudioPlaying,
  keepContextRunning,
} from "@/modules/messaging/voice-call/remote-audio";
import { voicePrefsStore } from "@/modules/settings/voice-settings";

/** Som de um participante da chamada, em qualquer tela do app. */
export function RemoteAudioPlayer({
  stream,
  deafened,
}: {
  stream: MediaStream;
  deafened: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const boostGainRef = useRef<GainNode | null>(null);
  const prefs = voicePrefsStore.useValue();
  // Acima de 100% o volume nativo do elemento não amplifica: usa um GainNode.
  const boosted = prefs.outputVolume > 100;

  useEffect(() => {
    const element = audioRef.current;
    if (!element) {
      return;
    }
    element.srcObject = stream;
    const stopPlaying = keepAudioPlaying(element);

    return () => {
      stopPlaying();
      element.srcObject = null;
    };
  }, [stream]);

  useEffect(() => {
    const element = audioRef.current;
    if (element) {
      element.volume = Math.min(1, prefs.outputVolume / 100);
      element.muted = deafened || boosted;
    }
    if (boostGainRef.current) {
      boostGainRef.current.gain.value = deafened ? 0 : prefs.outputVolume / 100;
    }
  }, [deafened, boosted, prefs.outputVolume]);

  useEffect(() => {
    const element = audioRef.current;
    return element
      ? followOutputDevice(element, prefs.outputDeviceId)
      : undefined;
  }, [prefs.outputDeviceId]);

  // deafened e volume mudam pelo efeito acima via boostGainRef; aqui só o valor inicial.
  const readInitialGain = useEffectEvent(() =>
    deafened ? 0 : voicePrefsStore.read().outputVolume / 100,
  );

  useEffect(() => {
    if (!boosted || typeof AudioContext === "undefined") {
      return;
    }
    const context = new AudioContext();
    const stopFollowing = followOutputDevice(context, prefs.outputDeviceId);
    const gain = context.createGain();
    gain.gain.value = readInitialGain();
    context.createMediaStreamSource(stream).connect(gain);
    gain.connect(context.destination);
    const stopResuming = keepContextRunning(context);
    boostGainRef.current = gain;

    return () => {
      boostGainRef.current = null;
      stopFollowing();
      stopResuming();
      void context.close().catch(() => undefined);
    };
  }, [stream, boosted, prefs.outputDeviceId]);

  return (
    <audio ref={audioRef} autoPlay playsInline muted={deafened || boosted} />
  );
}
