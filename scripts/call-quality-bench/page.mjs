// Roda no navegador: duas conexões WebRTC reais, com os módulos de chamada do Codit.
import { applyScreenShareBitrateCap } from "@/modules/messaging/webrtc-media";
import { MediaWindowReader } from "@/modules/messaging/voice-call/media-window";
import { CallQualityController } from "@/modules/messaging/voice-call/quality-controller";
import {
  extractPeerDiagnosticsFromStats,
  readPeerMediaWindow,
} from "@/modules/messaging/voice-call/voice-call-diagnostics";

const WIDTH = 1920;
const HEIGHT = 1080;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fonte conhecida: 46 linhas de código, rolando (`motion`) ou quase paradas. */
function codeSource(motion) {
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  const context = canvas.getContext("2d");
  let tick = 0;
  const draw = () => {
    context.fillStyle = "#0d0e11";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.font = "20px monospace";
    for (let line = 0; line < 46; line += 1) {
      context.fillStyle = line % 3 ? "#eceef2" : "#f59e0b";
      const value = line * 7 + (motion ? tick : 0);
      context.fillText(
        `${line + tick} | const linha${line} = calcular(${value}, "texto ${(line * 13 + tick) % 97}"); // nota`,
        20,
        34 + line * 23,
      );
    }
    tick += 1;
  };
  draw();
  const timer = setInterval(draw, motion ? 33 : 500);
  return { canvas, stream: canvas.captureStream(30), stop: () => clearInterval(timer) };
}

/** Nitidez no fim: PSNR do quadro recebido contra a fonte (maior é melhor). */
function measurePsnr(source, received) {
  const pixels = (element) => {
    const context = new OffscreenCanvas(WIDTH, HEIGHT).getContext("2d");
    context.drawImage(element, 0, 0, WIDTH, HEIGHT);
    return context.getImageData(0, 0, WIDTH, HEIGHT).data;
  };
  const a = pixels(source);
  const b = pixels(received);
  let squared = 0;
  for (let i = 1; i < a.length; i += 4) squared += (a[i] - b[i]) ** 2;
  return 10 * Math.log10(255 ** 2 / Math.max(0.01, squared / (a.length / 4)));
}

window.runCase = async ({ adaptive, preset, motion, seconds }) => {
  const source = codeSource(motion);
  const track = source.stream.getVideoTracks()[0];
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const audioOut = audio.createMediaStreamDestination();
  tone.connect(audioOut);
  tone.start();

  const a = new RTCPeerConnection();
  const b = new RTCPeerConnection();
  // Cada candidato passa a apontar para o relé, que simula a rede.
  const relayTo = (side, target) => (event) => {
    const parts = event.candidate?.candidate.split(" ");
    if (!parts || parts[2]?.toLowerCase() !== "udp") return;
    void window.mapPort(side, Number(parts[5])).then((port) => {
      parts[5] = String(port);
      return target.addIceCandidate({ ...event.candidate.toJSON(), candidate: parts.join(" ") });
    });
  };
  a.onicecandidate = relayTo("a", b);
  b.onicecandidate = relayTo("b", a);
  const video = Object.assign(document.createElement("video"), { muted: true });
  const sound = new Audio();
  b.ontrack = ({ track: incoming }) => {
    const element = incoming.kind === "video" ? video : sound;
    element.srcObject = new MediaStream([incoming]);
    void element.play();
  };

  a.addTrack(audioOut.stream.getAudioTracks()[0], audioOut.stream);
  track.contentHint = "detail";
  const sender = a.addTrack(track, source.stream);
  await a.setLocalDescription();
  await b.setRemoteDescription(a.localDescription);
  await b.setLocalDescription();
  await a.setRemoteDescription(b.localDescription);
  await applyScreenShareBitrateCap(sender);

  const makeEntry = (screenSender) => ({
    remoteSessionId: "bench",
    cameraSender: null,
    screenSender,
    remoteScreenStream: null,
    lastDiagnostics: null,
    mediaWindow: new MediaWindowReader(),
  });
  const sending = makeEntry(sender);
  const receiving = makeEntry(null);
  const controller = new CallQualityController({
    peers: () => new Map([["bench", sending]]),
    localTrack: (kind) => (kind === "screen" ? track : null),
    preset: () => preset,
  });
  if (adaptive) await controller.apply();

  const rows = [];
  let previousAudio = null;
  for (let elapsed = 2; elapsed <= seconds; elapsed += 2) {
    await sleep(2000);
    const sentStats = await a.getStats();
    const diagnostics = extractPeerDiagnosticsFromStats(sentStats, {
      remoteUserId: "bench",
      remoteLabel: "bench",
      iceConnectionState: "connected",
      connectionState: "connected",
    });
    diagnostics.media = readPeerMediaWindow(sending, sentStats);
    sending.lastDiagnostics = diagnostics;
    const receivedStats = await b.getStats();
    const received = readPeerMediaWindow(receiving, receivedStats);
    const voice = [...receivedStats.values()].find(
      (entry) => entry.type === "inbound-rtp" && entry.kind === "audio",
    );
    if (received && diagnostics.media && previousAudio) {
      const delta = (key) => voice[key] - previousAudio[key];
      rows.push({
        capKbps: (sender.getParameters().encodings[0]?.maxBitrate ?? 0) / 1000,
        sentKbps: diagnostics.media.sent[0]?.kbps,
        lossPct: diagnostics.media.sendLossPct,
        rttMs: diagnostics.rttMs,
        height: received.received[0]?.height,
        fps: received.received[0]?.fps,
        freezes: received.received[0]?.freezes,
        voiceConcealedPct:
          (delta("concealedSamples") / Math.max(1, delta("totalSamplesReceived"))) * 100,
        voiceBufferMs:
          (delta("jitterBufferDelay") / Math.max(1, delta("jitterBufferEmittedCount"))) * 1000,
      });
    }
    previousAudio = voice;
    if (adaptive) await controller.tick();
  }
  source.stop();
  await sleep(1500);
  const psnr = measurePsnr(source.canvas, video);
  a.close();
  b.close();
  return { rows, psnr };
};
