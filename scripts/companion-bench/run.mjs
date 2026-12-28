// Compara os dois caminhos possíveis do Codit Connect em Chromium real, sem rede:
//   relay:  celular -> computador -> amigos  (o computador repassa as faixas)
//   direct: celular -> cada amigo
// Uso: node scripts/companion-bench/run.mjs [amigos]
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const friends = Number(process.argv[2] ?? 3);
const SECONDS = 8;

/** Roda dentro da página: desenha o relógio nos quadros e lê do outro lado. */
async function measure({ mode, friends, seconds }) {
  const link = async (from, to, prepare) => {
    from.onicecandidate = (e) => e.candidate && to.addIceCandidate(e.candidate);
    to.onicecandidate = (e) => e.candidate && from.addIceCandidate(e.candidate);
    prepare();
    await from.setLocalDescription();
    await to.setRemoteDescription(from.localDescription);
    await to.setLocalDescription();
    await from.setRemoteDescription(to.localDescription);
  };
  const received = (pc, kind) =>
    new Promise((resolve) =>
      pc.addEventListener("track", (e) => e.track.kind === kind && resolve(e.track)),
    );
  const pair = () => [new RTCPeerConnection(), new RTCPeerConnection()];

  // 24 faixas pretas ou brancas = 24 bits de `performance.now()`.
  const BITS = 24;
  const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
  const paint = canvas.getContext("2d");
  const cell = canvas.width / BITS;
  const timer = setInterval(() => {
    const now = Math.floor(performance.now());
    paint.fillStyle = `hsl(${now % 360} 40% 50%)`;
    paint.fillRect(0, 200, canvas.width, 520);
    for (let bit = 0; bit < BITS; bit += 1) {
      paint.fillStyle = (now >> bit) & 1 ? "#fff" : "#000";
      paint.fillRect(bit * cell, 0, cell + 1, 200);
    }
  }, 1000 / 24);
  const camera = canvas.captureStream(24).getVideoTracks()[0];
  const microphone = (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];

  let video = camera;
  let audio = microphone;
  let mute = (muted) => (microphone.enabled = !muted);
  if (mode === "relay") {
    const [phone, desktop] = pair();
    const tracks = Promise.all([received(desktop, "video"), received(desktop, "audio")]);
    await link(phone, desktop, () => {
      phone.addTrack(camera);
      phone.addTrack(microphone);
    });
    const [remoteVideo, remoteAudio] = await tracks;
    video = remoteVideo.clone();
    // Uma faixa remota só alimenta o Web Audio se algum elemento a consumir.
    const sink = Object.assign(new Audio(), { muted: true, srcObject: new MediaStream([remoteAudio]) });
    void sink.play();
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    context.createMediaStreamSource(new MediaStream([remoteAudio])).connect(destination);
    audio = destination.stream.getAudioTracks()[0];
    mute = (muted) => (audio.enabled = !muted);
    window.keep = [phone, sink, context];
  }

  const outputs = [];
  for (let i = 0; i < friends; i += 1) {
    const [sender, friend] = pair();
    const tracks = Promise.all([received(friend, "video"), received(friend, "audio")]);
    let videoSender;
    await link(sender, friend, () => {
      videoSender = sender.addTrack(video);
      sender.addTrack(audio);
    });
    const params = videoSender.getParameters();
    params.encodings[0].maxBitrate = 1_500_000;
    await videoSender.setParameters(params);
    const [remoteVideo, remoteAudio] = await tracks;
    // O áudio só é decodificado (e medido) se alguém o tocar.
    const speaker = Object.assign(new Audio(), { srcObject: new MediaStream([remoteAudio]) });
    void speaker.play();
    const element = Object.assign(document.createElement("video"), {
      muted: true,
      srcObject: new MediaStream([remoteVideo]),
    });
    void element.play();
    outputs.push({ friend, element, speaker });
  }

  const probe = Object.assign(document.createElement("canvas"), { width: BITS * 4, height: 4 });
  const read = probe.getContext("2d", { willReadFrequently: true });
  const latencies = [];
  let frames = 0;
  const { element, friend } = outputs[0];
  const onFrame = () => {
    frames += 1;
    read.drawImage(element, 0, 0, element.videoWidth, element.videoHeight / 5, 0, 0, BITS * 4, 4);
    const pixels = read.getImageData(0, 2, BITS * 4, 1).data;
    let sent = 0;
    for (let bit = 0; bit < BITS; bit += 1) if (pixels[(bit * 4 + 2) * 4] > 127) sent |= 1 << bit;
    const latency = performance.now() - sent;
    if (latency >= 0 && latency < 2000) latencies.push(latency);
    element.requestVideoFrameCallback(onFrame);
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const energy = async () => {
    const report = [...(await friend.getStats()).values()].find(
      (item) => item.type === "inbound-rtp" && item.kind === "audio",
    );
    return report?.totalAudioEnergy ?? 0;
  };
  const energyOver = async (ms) => {
    const before = await energy();
    await wait(ms);
    return (await energy()) - before;
  };

  await wait(3000);
  await window.cpuStart();
  element.requestVideoFrameCallback(onFrame);
  const heard = await energyOver(seconds * 1000);
  const cpu = await window.cpuStop();
  const width = element.videoWidth;
  mute(true);
  await wait(1000);
  const heardMuted = await energyOver(2000);
  clearInterval(timer);
  latencies.sort((a, b) => a - b);
  return {
    mode,
    fps: +(frames / seconds).toFixed(1),
    width,
    latencyMs: Math.round(latencies[Math.floor(latencies.length / 2)] ?? -1),
    p95Ms: Math.round(latencies[Math.floor(latencies.length * 0.95)] ?? -1),
    cpuPct: cpu,
    audioEnergy: +heard.toFixed(4),
    audioEnergyMuted: +heardMuted.toFixed(6),
  };
}

/** Tempo de CPU (user + sys) do navegador e dos filhos, em ms. */
function cpuMs(rootPid) {
  const { readdirSync } = createRequire(import.meta.url)("node:fs");
  const stat = new Map();
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
      stat.set(Number(pid), { parent: Number(fields[1]), ms: (Number(fields[11]) + Number(fields[12])) * 10 });
    } catch {
      // O processo terminou entre listar e ler.
    }
  }
  const belongs = (pid) => pid === rootPid || (stat.has(pid) && belongs(stat.get(pid).parent));
  return [...stat].reduce((sum, [pid, item]) => sum + (belongs(pid) ? item.ms : 0), 0);
}

for (const mode of ["direct", "relay"]) {
  const server = await chromium.launchServer({
    executablePath: process.env.CHROMIUM_PATH,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
    ],
  });
  const browser = await chromium.connect(server.wsEndpoint());
  const page = await browser.newPage();
  await page.route("https://bench.codit.invalid/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>bench</title>" }),
  );
  await page.goto("https://bench.codit.invalid/");
  let started = { cpu: 0, at: 0 };
  await page.exposeFunction("cpuStart", () => {
    started = { cpu: cpuMs(server.process().pid), at: Date.now() };
  });
  await page.exposeFunction("cpuStop", () =>
    Math.round(((cpuMs(server.process().pid) - started.cpu) / (Date.now() - started.at)) * 100),
  );
  console.log(JSON.stringify({ friends, ...(await page.evaluate(measure, { mode, friends, seconds: SECONDS })) }));
  await browser.close();
  await server.close();
}
