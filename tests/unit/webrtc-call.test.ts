import { describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { parseIceServersPayload } from "@/modules/messaging/messaging-schemas";
import {
  computeCallFailureHint,
  extractPeerDiagnosticsFromStats,
  isPolitePeer,
  VoiceCallSessionManager,
  type VoiceCallSnapshot,
} from "@/modules/messaging/voice-call-manager";
import * as errorObservability from "@/lib/error-observability";
import {
  acquireCameraVideoStream,
  acquireScreenShareStream,
  acquireVoiceMicrophoneStream,
  canShareScreen,
  isAuthorizedCameraTrack,
  isAuthorizedScreenShareTrack,
  startOutgoingCallRingback,
  stopMediaStream,
} from "@/modules/messaging/webrtc-media";

function createFakeTrack(kind: "audio" | "video"): MediaStreamTrack {
  return {
    kind,
    readyState: "live",
    enabled: true,
    stop: vi.fn(),
    onended: null,
  } as unknown as MediaStreamTrack;
}

function createFakeStream(tracks: MediaStreamTrack[]): MediaStream {
  const internalTracks = [...tracks];
  return {
    getTracks: () => [...internalTracks],
    getAudioTracks: () => internalTracks.filter((t) => t.kind === "audio"),
    getVideoTracks: () => internalTracks.filter((t) => t.kind === "video"),
    removeTrack: vi.fn((target: MediaStreamTrack) => {
      const idx = internalTracks.indexOf(target);
      if (idx >= 0) {
        internalTracks.splice(idx, 1);
      }
    }),
  } as unknown as MediaStream;
}

describe("webrtc-media & voice-call-manager", () => {
  it("requests audio only (video: false) and strips any unauthorized video track (RN-504)", async () => {
    const audioTrack = createFakeTrack("audio");
    const unexpectedVideoTrack = createFakeTrack("video");
    const stream = createFakeStream([audioTrack, unexpectedVideoTrack]);

    const getUserMedia = vi.fn().mockResolvedValue(stream);

    const acquired = await acquireVoiceMicrophoneStream({ getUserMedia });
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    expect(unexpectedVideoTrack.stop).toHaveBeenCalledTimes(1);
    expect(acquired.getVideoTracks()).toHaveLength(0);
    expect(acquired.getAudioTracks()).toHaveLength(1);
    expect(isAuthorizedScreenShareTrack(unexpectedVideoTrack)).toBe(false);
  });

  it("captures screen share via getDisplayMedia without audio and marks track authorized (RN-505)", async () => {
    const screenTrack = createFakeTrack("video");
    const extraAudio = createFakeTrack("audio");
    const stream = createFakeStream([screenTrack, extraAudio]);

    const getDisplayMedia = vi.fn().mockResolvedValue(stream);

    const acquired = await acquireScreenShareStream({ getDisplayMedia });
    expect(getDisplayMedia).toHaveBeenCalledWith({
      video: {
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 15, max: 24 },
      },
      audio: false,
    });

    expect(extraAudio.stop).toHaveBeenCalledTimes(1);
    expect(acquired.getAudioTracks()).toHaveLength(0);
    expect(isAuthorizedScreenShareTrack(screenTrack)).toBe(true);

    stopMediaStream(acquired);
    expect(screenTrack.stop).toHaveBeenCalledTimes(1);
  });

  it("detects Android native screen capture bridge when getDisplayMedia is absent (RN-505)", () => {
    vi.stubGlobal("RTCPeerConnection", vi.fn());
    vi.stubGlobal("navigator", { mediaDevices: {} });
    vi.stubGlobal("window", {
      CoditNative: {
        getInsets: () => "0,0,0,0",
        isScreenCaptureSupported: () => true,
      },
    });

    try {
      expect(canShareScreen()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("prioritizes Android native MediaProjection bridge over WebView getDisplayMedia stub", async () => {
    const getDisplayMedia = vi
      .fn()
      .mockRejectedValue(new DOMException("Not supported", "NotReadableError"));

    let startedHandler: ((evt: Event) => void) | undefined;
    const startScreenCapture = vi.fn(() => {
      startedHandler?.({
        detail: { width: 540, height: 960 },
      } as unknown as Event);
    });
    const stopScreenCapture = vi.fn();

    vi.stubGlobal("RTCPeerConnection", vi.fn());
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    vi.stubGlobal("Image", class {});
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: vi.fn().mockReturnValue(99),
      clearInterval: vi.fn(),
      addEventListener: vi.fn((name: string, cb: (evt: Event) => void) => {
        if (name === "codit:native-screen-started") {
          startedHandler = cb;
        }
      }),
      removeEventListener: vi.fn(),
      CoditNative: {
        getInsets: () => "0,0,0,0",
        isScreenCaptureSupported: () => true,
        startScreenCapture,
        stopScreenCapture,
        getScreenFrameSeq: () => 0,
        getScreenFrameDataUrl: () => "",
      },
    });

    const fakeVideoTrack = createFakeTrack("video");
    const fakeStream = createFakeStream([fakeVideoTrack]);
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => ({
          fillStyle: "",
          fillRect: vi.fn(),
          drawImage: vi.fn(),
        }),
        captureStream: () => fakeStream,
      })),
    });

    try {
      const acquired = await acquireScreenShareStream({ getDisplayMedia });
      expect(startScreenCapture).toHaveBeenCalledTimes(1);
      expect(getDisplayMedia).not.toHaveBeenCalled();
      expect(isAuthorizedScreenShareTrack(acquired.getVideoTracks()[0])).toBe(
        true,
      );
      stopMediaStream(acquired);
      expect(stopScreenCapture).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["OverconstrainedError", "Invalid constraint"],
    ["AbortError", "Starting audioinput failed"],
    ["InvalidStateError", "The object is in an invalid state."],
  ])("explica em português a falha %s do navegador", async (name, message) => {
    const failure = new DOMException(message, name);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(failure),
        getDisplayMedia: vi.fn().mockRejectedValue(failure),
      },
    });
    const messageOf = (attempt: Promise<unknown>) =>
      attempt.then(
        () => "abriu",
        (error: Error) => error.message,
      );

    try {
      const microphone = await messageOf(acquireVoiceMicrophoneStream());
      const camera = await messageOf(acquireCameraVideoStream());
      const noDevice = name === "OverconstrainedError";
      expect(microphone).toMatch(
        noDevice
          ? /^Nenhum microfone conectado/
          : /iniciar a captura do microfone/,
      );
      expect(camera).toMatch(
        noDevice ? /^Nenhuma câmera conectada/ : /ativar a câmera/,
      );
      if (name !== "AbortError") {
        expect(await messageOf(acquireScreenShareStream())).toMatch(
          /iniciar o compartilhamento de tela/,
        );
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps call active in listen-only mode when microphone is missing/denied and recovers via retryMicrophone", async () => {
    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";

    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("No mic", "NotFoundError"))
      .mockResolvedValueOnce(createFakeStream([createFakeTrack("audio")]));

    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("RTCPeerConnection", vi.fn());

    const channelStub = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        cb?.("SUBSCRIBED");
        return channelStub;
      }),
      track: vi.fn().mockResolvedValue("ok"),
      untrack: vi.fn().mockResolvedValue("ok"),
      presenceState: vi.fn().mockReturnValue({}),
      send: vi.fn().mockResolvedValue("ok"),
    };

    const client = {
      channel: vi.fn().mockReturnValue(channelStub),
      removeChannel: vi.fn().mockResolvedValue("ok"),
    } as unknown as CoditSupabaseClient;

    try {
      const snapshots: VoiceCallSnapshot[] = [];
      const manager = new VoiceCallSessionManager({
        client,
        conversationId: convId,
        conversationTitle: "Bruno",
        isGroup: false,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB],
        onStateChange: (snapshot) => snapshots.push(snapshot),
      });

      await manager.start();

      const afterStart = snapshots[snapshots.length - 1];
      expect(afterStart?.status).toBe("connected");
      expect(afterStart?.hasMicrophone).toBe(false);
      expect(afterStart?.isMuted).toBe(true);
      expect(afterStart?.micWarning).toContain("Nenhum microfone conectado");
      expect(client.channel).toHaveBeenCalledWith(
        `codit:call:${convId}`,
        expect.objectContaining({
          config: expect.objectContaining({
            private: true,
          }),
        }),
      );

      const retried = await manager.retryMicrophone();
      expect(retried).toBe(true);

      const afterRetry = snapshots[snapshots.length - 1];
      expect(afterRetry?.hasMicrophone).toBe(true);
      expect(afterRetry?.isMuted).toBe(false);
      expect(afterRetry?.micWarning).toBeNull();

      await manager.leaveCall();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reopens the microphone when the headset track ends and keeps the mute state", async () => {
    vi.useFakeTimers();
    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";

    const endedListeners: Array<() => void> = [];
    const firstTrack = {
      ...createFakeTrack("audio"),
      addEventListener: (_type: string, listener: () => void) => {
        endedListeners.push(listener);
      },
    } as unknown as MediaStreamTrack;
    const secondTrack = createFakeTrack("audio");
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(createFakeStream([firstTrack]))
      .mockResolvedValueOnce(createFakeStream([secondTrack]));

    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("RTCPeerConnection", vi.fn());

    const channelStub = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        cb?.("SUBSCRIBED");
        return channelStub;
      }),
      track: vi.fn().mockResolvedValue("ok"),
      untrack: vi.fn().mockResolvedValue("ok"),
      presenceState: vi.fn().mockReturnValue({}),
      send: vi.fn().mockResolvedValue("ok"),
    };
    const client = {
      channel: vi.fn().mockReturnValue(channelStub),
      removeChannel: vi.fn().mockResolvedValue("ok"),
    } as unknown as CoditSupabaseClient;

    try {
      const snapshots: VoiceCallSnapshot[] = [];
      const manager = new VoiceCallSessionManager({
        client,
        conversationId: convId,
        conversationTitle: "Bruno",
        isGroup: false,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB],
        onStateChange: (snapshot) => snapshots.push(snapshot),
      });

      await manager.start();
      manager.toggleMute();
      expect(manager.hasEverConnected()).toBe(false);

      // Fone desligado: a trilha termina e o microfone é reaberto, ainda mudo.
      for (const listener of endedListeners) listener();
      await vi.advanceTimersByTimeAsync(600);

      expect(getUserMedia).toHaveBeenCalledTimes(2);
      const last = snapshots[snapshots.length - 1];
      expect(last?.hasMicrophone).toBe(true);
      expect(last?.isMuted).toBe(true);
      expect(secondTrack.enabled).toBe(false);

      await manager.leaveCall();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("deterministically resolves polite peer polarity", () => {
    const aPolite = isPolitePeer("user-a:1", "user-b:1");
    const bPolite = isPolitePeer("user-b:1", "user-a:1");
    expect(aPolite).toBe(true);
    expect(bPolite).toBe(false);
  });

  it("ignores WebRTC signaling from unauthorized non-members (RN-501 / RN-503)", async () => {
    const peerCtor = vi.fn();
    vi.stubGlobal("RTCPeerConnection", peerCtor);

    try {
      const convId = "11111111-1111-4111-8111-111111111111";
      const userA = "22222222-2222-4222-8222-222222222222";
      const userB = "33333333-3333-4333-8333-333333333333";
      const intruder = "44444444-4444-4444-8444-444444444444";

      const manager = new VoiceCallSessionManager({
        client: {} as CoditSupabaseClient,
        conversationId: convId,
        conversationTitle: "Estudo",
        isGroup: true,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB],
        onStateChange: vi.fn(),
      });

      await manager.handleIncomingSignalPayload({
        conversationId: convId,
        fromUserId: intruder,
        toUserId: userA,
        fromSessionId: "evil-session",
        kind: "offer",
        sdp: { type: "offer", sdp: "v=0..." },
      });

      expect(peerCtor).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("abre a câmera escolhida e volta para a padrão quando ela não está mais lá", async () => {
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(createFakeStream([createFakeTrack("video")]));
    await acquireCameraVideoStream({ getUserMedia }, "user", "cam-2");
    expect(getUserMedia.mock.calls[0]![0].video).toMatchObject({ deviceId: { exact: "cam-2" } });
    expect(getUserMedia.mock.calls[0]![0].video).not.toHaveProperty("facingMode");

    for (const name of ["OverconstrainedError", "NotFoundError"]) {
      const missing = vi
        .fn()
        .mockRejectedValueOnce(new DOMException("", name))
        .mockResolvedValueOnce(createFakeStream([createFakeTrack("video")]));
      const stream = await acquireCameraVideoStream({ getUserMedia: missing }, "user", "sumiu");
      expect(stream.getVideoTracks()).toHaveLength(1);
      expect(missing.mock.calls[1]![0].video).toMatchObject({ facingMode: "user" });
    }

    // Permissão negada não vira tentativa com outra câmera.
    const denied = vi.fn().mockRejectedValue(new DOMException("", "NotAllowedError"));
    await expect(acquireCameraVideoStream({ getUserMedia: denied }, "user", "cam-2")).rejects.toThrow(
      /Permissão de câmera negada/,
    );
    expect(denied).toHaveBeenCalledTimes(1);
  });

  it("captures optional camera video track without audio and signals video-track-state & call-timeout", async () => {
    const camTrack = createFakeTrack("video");
    const extraAudio = createFakeTrack("audio");
    const camStream = createFakeStream([camTrack, extraAudio]);
    const getUserMedia = vi.fn().mockResolvedValue(camStream);

    const acquired = await acquireCameraVideoStream({ getUserMedia }, "user");
    expect(getUserMedia).toHaveBeenCalledWith({
      video: {
        facingMode: "user",
        width: { ideal: 1280, max: 1920 },
        height: { ideal: 720, max: 1080 },
        frameRate: { ideal: 24, max: 30 },
      },
      audio: false,
    });
    expect(extraAudio.stop).toHaveBeenCalledTimes(1);
    expect(acquired.getAudioTracks()).toHaveLength(0);
    expect(isAuthorizedCameraTrack(camTrack)).toBe(true);
    expect(isAuthorizedScreenShareTrack(camTrack)).toBe(false);

    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";
    const onCallTimeout = vi.fn();

    const manager = new VoiceCallSessionManager({
      client: {} as CoditSupabaseClient,
      conversationId: convId,
      conversationTitle: "Bruno",
      isGroup: false,
      localUser: {
        userId: userA,
        username: "ana",
        fullName: "Ana",
        avatarUrl: null,
      },
      allowedMemberIds: [userA, userB],
      onStateChange: vi.fn(),
      onCallTimeout,
    });

    await manager.handleIncomingSignalPayload({
      conversationId: convId,
      fromUserId: userB,
      toUserId: userA,
      fromSessionId: "server-timeout",
      kind: "call-timeout",
      reason: "missed",
      timedOutAt: new Date().toISOString(),
    });

    // Timeout via codit:call: é ignorado (aceito apenas via codit:user-inbox:<uid> server-only).
    expect(onCallTimeout).not.toHaveBeenCalled();
  });

  it("blocks WebRTC signaling spoofing when sender is absent from presence or sessionId mismatches", async () => {
    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";
    const userC = "44444444-4444-4444-8444-444444444444";

    const handlers: { onPresenceSync?: () => void } = {};
    const peerInstances: Array<{
      close: ReturnType<typeof vi.fn>;
      setRemoteDescription: ReturnType<typeof vi.fn>;
    }> = [];
    const peerCtor = vi.fn().mockImplementation(function () {
      const instance = {
        signalingState: "stable",
        remoteDescription: null,
        localDescription: null,
        addTrack: vi.fn(),
        addTransceiver: vi.fn(),
        setRemoteDescription: vi.fn().mockResolvedValue(undefined),
        setLocalDescription: vi.fn().mockResolvedValue(undefined),
        addIceCandidate: vi.fn().mockResolvedValue(undefined),
        close: vi.fn(),
      };
      peerInstances.push(instance);
      return instance;
    });

    const presenceMap: Record<string, Array<Record<string, unknown>>> = {
      // Presença forjada (key !== userId) deve ser descartada.
      [userC]: [
        {
          userId: userB,
          username: "spoof",
          fullName: "Spoof",
          avatarUrl: null,
          sessionId: "spoof-session",
          muted: false,
          deafened: false,
          cameraEnabled: false,
          screenSharing: false,
          joinedAt: new Date().toISOString(),
        },
      ],
      [userB]: [
        {
          userId: userB,
          username: "bruno",
          fullName: "Bruno",
          avatarUrl: null,
          sessionId: "real-session-b",
          muted: false,
          deafened: false,
          cameraEnabled: false,
          screenSharing: false,
          joinedAt: new Date().toISOString(),
        },
      ],
    };

    const channelStub = {
      on: vi.fn(function (
        this: unknown,
        type: string,
        filter: { event?: string },
        cb: () => void,
      ) {
        if (type === "presence" && filter?.event === "sync") {
          handlers.onPresenceSync = cb;
        }
        return this;
      }),
      subscribe: vi.fn(function (this: unknown, cb?: (status: string) => void) {
        cb?.("SUBSCRIBED");
        return this;
      }),
      track: vi.fn().mockResolvedValue("ok"),
      untrack: vi.fn().mockResolvedValue("ok"),
      send: vi.fn().mockResolvedValue("ok"),
      presenceState: vi.fn(() => presenceMap),
    };

    const client = {
      channel: vi.fn().mockReturnValue(channelStub),
      removeChannel: vi.fn().mockResolvedValue("ok"),
    } as unknown as CoditSupabaseClient;

    vi.stubGlobal("RTCPeerConnection", peerCtor);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(new Error("no mic")),
      },
    });

    try {
      const manager = new VoiceCallSessionManager({
        client,
        conversationId: convId,
        conversationTitle: "Grupo",
        isGroup: true,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB, userC],
        onStateChange: vi.fn(),
      });

      await manager.start();
      handlers.onPresenceSync?.();

      // Apenas userB (com key === userId) foi aceito na presence.
      expect(manager.getSnapshot().participants.map((p) => p.userId)).toEqual([
        userA,
        userB,
      ]);
      expect(peerInstances).toHaveLength(1);

      // 1) Sinal de userC (membro do grupo, mas ausente de presence válida) é ignorado.
      await manager.handleIncomingSignalPayload({
        conversationId: convId,
        fromUserId: userC,
        toUserId: userA,
        fromSessionId: "spoof-session",
        kind: "offer",
        sdp: { type: "offer", sdp: "v=0..." },
      });
      expect(peerInstances).toHaveLength(1);

      // 2) Hangup forjado em nome de userB com sessionId divergente NÃO derruba o peer real.
      await manager.handleIncomingSignalPayload({
        conversationId: convId,
        fromUserId: userB,
        toUserId: userA,
        fromSessionId: "wrong-session-id",
        kind: "hangup",
      });
      expect(peerInstances[0]?.close).not.toHaveBeenCalled();

      // 3) Hangup com o sessionId autenticado na presence encerra o peer normalmente.
      await manager.handleIncomingSignalPayload({
        conversationId: convId,
        fromUserId: userB,
        toUserId: userA,
        fromSessionId: "real-session-b",
        kind: "hangup",
      });
      expect(peerInstances[0]?.close).toHaveBeenCalledTimes(1);

      await manager.leaveCall();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("switches camera facingMode (user <-> environment) and stops outgoing ringback cleanly", async () => {
    const frontTrack = createFakeTrack("video");
    const rearTrack = createFakeTrack("video");
    const frontStream = createFakeStream([frontTrack]);
    const rearStream = createFakeStream([rearTrack]);

    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(frontStream)
      .mockResolvedValueOnce(rearStream);

    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("RTCPeerConnection", vi.fn());

    const clearIntervalSpy = vi.fn();
    vi.stubGlobal("window", {
      setInterval: vi.fn().mockReturnValue(77),
      clearInterval: clearIntervalSpy,
    });

    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";

    try {
      const stopRingback = startOutgoingCallRingback(3200);
      stopRingback();
      expect(clearIntervalSpy).toHaveBeenCalledWith(77);

      const snapshots: VoiceCallSnapshot[] = [];
      const manager = new VoiceCallSessionManager({
        client: {} as CoditSupabaseClient,
        conversationId: convId,
        conversationTitle: "Bruno",
        isGroup: false,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB],
        onStateChange: (snapshot) => snapshots.push(snapshot),
      });

      const started = await manager.startCamera("user");
      expect(started).toBe(true);
      expect(snapshots[snapshots.length - 1]?.cameraFacingMode).toBe("user");
      expect(snapshots[snapshots.length - 1]?.isCameraEnabled).toBe(true);

      const switched = await manager.switchCamera();
      expect(switched).toBe(true);
      expect(frontTrack.stop).toHaveBeenCalledTimes(1);
      expect(snapshots[snapshots.length - 1]?.cameraFacingMode).toBe(
        "environment",
      );
      expect(snapshots[snapshots.length - 1]?.localCameraStream).toBe(
        rearStream,
      );

      await manager.leaveCall();
      expect(rearTrack.stop).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aplica a offer recebida antes do presence quando a sessão aparece", async () => {
    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";

    const handlers: { onPresenceSync?: () => void } = {};
    const peerInstances: Array<{
      setRemoteDescription: ReturnType<typeof vi.fn>;
    }> = [];
    const peerCtor = vi.fn().mockImplementation(function () {
      const instance = {
        signalingState: "stable",
        remoteDescription: null,
        localDescription: null,
        addTrack: vi.fn(),
        addTransceiver: vi.fn(),
        setRemoteDescription: vi.fn().mockResolvedValue(undefined),
        setLocalDescription: vi.fn().mockResolvedValue(undefined),
        addIceCandidate: vi.fn().mockResolvedValue(undefined),
        close: vi.fn(),
      };
      peerInstances.push(instance);
      return instance;
    });

    const presenceMap: Record<string, Array<Record<string, unknown>>> = {};

    const channelStub = {
      on: vi.fn(function (
        this: unknown,
        type: string,
        filter: { event?: string },
        cb: () => void,
      ) {
        if (type === "presence" && filter?.event === "sync") {
          handlers.onPresenceSync = cb;
        }
        return this;
      }),
      subscribe: vi.fn(function (this: unknown, cb?: (status: string) => void) {
        cb?.("SUBSCRIBED");
        return this;
      }),
      track: vi.fn().mockResolvedValue("ok"),
      untrack: vi.fn().mockResolvedValue("ok"),
      send: vi.fn().mockResolvedValue("ok"),
      presenceState: vi.fn(() => presenceMap),
    };

    const client = {
      channel: vi.fn().mockReturnValue(channelStub),
      removeChannel: vi.fn().mockResolvedValue("ok"),
    } as unknown as CoditSupabaseClient;

    vi.stubGlobal("RTCPeerConnection", peerCtor);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(new Error("no mic")),
      },
    });

    try {
      const manager = new VoiceCallSessionManager({
        client,
        conversationId: convId,
        conversationTitle: "Bruno",
        isGroup: false,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB],
        onStateChange: vi.fn(),
      });

      await manager.start();

      // Offer chega antes de B aparecer no presence: não aplica ainda.
      await manager.handleIncomingSignalPayload({
        conversationId: convId,
        fromUserId: userB,
        toUserId: userA,
        fromSessionId: "session-b",
        kind: "offer",
        sdp: { type: "offer", sdp: "v=0 offer-b" },
      });
      expect(peerInstances).toHaveLength(0);

      // B aparece no presence: a offer guardada é aplicada.
      presenceMap[userB] = [
        {
          userId: userB,
          username: "bruno",
          fullName: "Bruno",
          avatarUrl: null,
          sessionId: "session-b",
          muted: false,
          deafened: false,
          cameraEnabled: false,
          screenSharing: false,
          joinedAt: new Date().toISOString(),
        },
      ];
      handlers.onPresenceSync?.();

      await vi.waitFor(() => {
        expect(peerInstances).toHaveLength(1);
        expect(peerInstances[0]?.setRemoteDescription).toHaveBeenCalledWith(
          expect.objectContaining({ type: "offer", sdp: "v=0 offer-b" }),
        );
      });

      await manager.leaveCall();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("valida a resposta da Edge Function turn-credentials", () => {
    expect(
      parseIceServersPayload({
        iceServers: [
          { urls: ["stun:stun.cloudflare.com:3478"] },
          {
            urls: ["turn:turn.cloudflare.com:3478?transport=udp"],
            username: "u",
            credential: "c",
          },
        ],
      }),
    ).toEqual([
      { urls: ["stun:stun.cloudflare.com:3478"] },
      {
        urls: ["turn:turn.cloudflare.com:3478?transport=udp"],
        username: "u",
        credential: "c",
      },
    ]);
    expect(parseIceServersPayload({ iceServers: [] })).toBeNull();
    expect(
      parseIceServersPayload({ iceServers: [{ urls: "http://x" }] }),
    ).toBeNull();
    expect(parseIceServersPayload(null)).toBeNull();
  });

  it("extrai diagnosticos completos de getStats() incluindo relay, protocolo, jitter, perda e RTT", () => {
    const stats = [
      {
        id: "transport-1",
        type: "transport",
        selectedCandidatePairId: "pair-1",
      },
      {
        id: "pair-1",
        type: "candidate-pair",
        state: "succeeded",
        nominated: true,
        localCandidateId: "local-1",
        remoteCandidateId: "remote-1",
        currentRoundTripTime: 0.084,
      },
      {
        id: "local-1",
        type: "local-candidate",
        candidateType: "relay",
        protocol: "udp",
        relayProtocol: "tls",
      },
      {
        id: "remote-1",
        type: "remote-candidate",
        candidateType: "srflx",
        protocol: "udp",
      },
      {
        id: "in-audio",
        type: "inbound-rtp",
        packetsLost: 5,
        packetsReceived: 195,
        jitter: 0.0145,
      },
    ];

    const diag = extractPeerDiagnosticsFromStats(stats, {
      remoteUserId: "33333333-3333-4333-8333-333333333333",
      remoteLabel: "Bruno",
      iceConnectionState: "connected",
      connectionState: "connected",
      connectMs: 1230,
    });

    expect(diag).toMatchObject({
      candidateType: "relay",
      usingTurn: true,
      localProtocol: "udp",
      relayProtocol: "tls",
      packetsLost: 5,
      packetLossPct: 2.5,
      rttMs: 84,
      jitterMs: 14.5,
      connectMs: 1230,
    });

    expect(
      computeCallFailureHint(false, [
        { ...diag, iceConnectionState: "failed", usingTurn: false },
      ]),
    ).toContain("sem servidor TURN");
    expect(
      computeCallFailureHint(true, [
        { ...diag, iceConnectionState: "failed", usingTurn: false },
      ]),
    ).toContain("candidato TURN/relay");
    expect(
      computeCallFailureHint(true, [
        { ...diag, iceConnectionState: "failed", usingTurn: true },
      ]),
    ).toContain("TURN ativo");
  });

  it("registra telemetria sanitizada sem PII quando turn-credentials falha e ao encerrar chamada", async () => {
    const captureSpy = vi
      .spyOn(errorObservability, "captureErrorEvent")
      .mockResolvedValue(undefined);

    const convId = "11111111-1111-4111-8111-111111111111";
    const userA = "22222222-2222-4222-8222-222222222222";
    const userB = "33333333-3333-4333-8333-333333333333";

    const channelStub = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((cb?: (status: string) => void) => {
        cb?.("SUBSCRIBED");
        return channelStub;
      }),
      track: vi.fn().mockResolvedValue("ok"),
      untrack: vi.fn().mockResolvedValue("ok"),
      send: vi.fn().mockResolvedValue("ok"),
      presenceState: vi.fn().mockReturnValue({}),
    };

    const client = {
      channel: vi.fn().mockReturnValue(channelStub),
      removeChannel: vi.fn().mockResolvedValue("ok"),
      functions: {
        invoke: vi.fn().mockResolvedValue({
          data: null,
          error: { context: { status: 503 }, message: "turn_not_configured" },
        }),
      },
    } as unknown as CoditSupabaseClient;

    vi.stubGlobal("RTCPeerConnection", vi.fn());
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(new Error("no mic")),
      },
    });

    try {
      const manager = new VoiceCallSessionManager({
        client,
        conversationId: convId,
        conversationTitle: "Grupo Estudo",
        isGroup: true,
        localUser: {
          userId: userA,
          username: "ana",
          fullName: "Ana Silva",
          avatarUrl: null,
        },
        allowedMemberIds: [userA, userB],
        onStateChange: vi.fn(),
      });

      await manager.start();
      await manager.leaveCall();

      const problemTypes = captureSpy.mock.calls.map(
        (call) => call[0].problemType,
      );
      expect(problemTypes).toContain("webrtc:turn_fetch_failed");
      expect(problemTypes).toContain("webrtc:call_summary");

      const allSerialized = JSON.stringify(captureSpy.mock.calls);
      expect(allSerialized).not.toContain(convId);
      expect(allSerialized).not.toContain(userA);
      expect(allSerialized).not.toContain(userB);
      expect(allSerialized).not.toContain("Ana Silva");
    } finally {
      captureSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
