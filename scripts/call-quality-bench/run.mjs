// Compara o envio de tela fixo com o adaptativo em redes simuladas.
//
//   npx --yes esbuild@0.28.2 scripts/call-quality-bench/page.mjs --bundle --format=iife \
//     --alias:@=./src --define:process.env='{}' --outfile=/tmp/bench-page.js
//   node scripts/call-quality-bench/run.mjs /tmp/bench-page.js
//
// Uma rodada por caso: serve para ver efeitos grandes, não diferenças pequenas.
import dgram from "node:dgram";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { chromium } from "@playwright/test";

const SECONDS = 18;
const NETWORKS = {
  "boa (20 Mbps, 30 ms)": { kbps: 20_000, delayMs: 15, lossPct: 0 },
  "curta (900 kbps, 60 ms)": { kbps: 900, delayMs: 30, lossPct: 0 },
  "com perda (7%, 60 ms)": { kbps: 4_000, delayMs: 30, lossPct: 7 },
};
const MODES = [
  { name: "fixo", adaptive: false, preset: "auto" },
  { name: "auto", adaptive: true, preset: "auto" },
  { name: "text", adaptive: true, preset: "text" },
  { name: "saver", adaptive: true, preset: "saver" },
];
const QUEUE_MS = 200;

const pageScript = readFileSync(process.argv[2], "utf8");
const address = Object.values(networkInterfaces())
  .flat()
  .find((item) => item.family === "IPv4" && !item.internal).address;

/** Relé UDP com banda, fila, atraso e perda entre as duas conexões. */
async function createLink({ kbps, delayMs, lossPct }) {
  const sockets = {};
  const realPort = {};
  const busyUntil = { a: 0, b: 0 };
  const other = { a: "b", b: "a" };
  for (const side of ["a", "b"]) {
    const socket = dgram.createSocket("udp4");
    sockets[side] = socket;
    await new Promise((resolve) => socket.bind(0, address, resolve));
    socket.on("message", (packet, remote) => {
      const from = other[side];
      realPort[from] = remote.port;
      if (!realPort[side] || Math.random() * 100 < lossPct) return;
      const now = performance.now();
      const start = Math.max(now, busyUntil[from]);
      if (start - now > QUEUE_MS) return;
      busyUntil[from] = start + (packet.length * 8) / kbps;
      setTimeout(() => {
        try {
          sockets[from].send(packet, realPort[side], address, () => undefined);
        } catch {
          // O caso terminou com pacotes ainda na fila.
        }
      }, busyUntil[from] - now + delayMs);
    });
  }
  return {
    mapPort: (side, port) => {
      realPort[side] = port;
      return sockets[side].address().port;
    },
    close: () => Object.values(sockets).forEach((socket) => socket.close()),
  };
}

const server = createServer((_request, response) => {
  response.setHeader("content-type", "text/html");
  response.end("<body></body>");
}).listen(0);
await new Promise((resolve) => server.on("listening", resolve));

async function runCase(networkName, mode) {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: [
      "--no-sandbox",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const link = await createLink(NETWORKS[networkName]);
  try {
    const page = await browser.newPage();
    await page.exposeFunction("mapPort", link.mapPort);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.addScriptTag({ content: pageScript });
    const { rows, psnr } = await page.evaluate((options) => window.runCase(options), {
      ...mode,
      motion: true,
      seconds: SECONDS,
    });
    const settled = rows.slice(Math.floor(rows.length / 2));
    const mean = (key) => {
      const values = settled.map((row) => row[key]).filter((value) => typeof value === "number");
      return values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
    };
    return {
      rede: networkName,
      modo: mode.name,
      kbps: mean("sentKbps"),
      linhas: settled.at(-1)?.height,
      fps: mean("fps"),
      psnr: Math.round(psnr * 10) / 10,
      rttMs: mean("rttMs"),
      vozOcultaPct: mean("voiceConcealedPct"),
      esperaVozMs: mean("voiceBufferMs"),
    };
  } finally {
    link.close();
    await browser.close();
  }
}

const results = [];
for (const network of Object.keys(NETWORKS)) {
  // Dois por vez: mais que isso e o processador passa a ser o limite medido.
  for (let index = 0; index < MODES.length; index += 2) {
    results.push(
      ...(await Promise.all(MODES.slice(index, index + 2).map((mode) => runCase(network, mode)))),
    );
  }
}
console.table(results);
server.close();
