import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PUBLIC_WEB_ORIGIN,
  SANDBOX_HOST_PATH as CSP_HOST_PATH,
} from "../../csp.config.mjs";
import { CODIT_PUBLIC_WEB_ORIGIN } from "@/modules/social/public-project-link";

const ROOT = path.resolve(__dirname, "../..");
const HTML = "<p>aluno</p>";
const NATIVE_HOST = `${CODIT_PUBLIC_WEB_ORIGIN}/sandbox-host`;

type Listener = (event: { source: unknown; data: unknown }) => void;

class FakeIframe {
  history: string[] = [];
  contentWindow = { postMessage: vi.fn() };
  private loadListeners = new Set<() => void>();

  set src(value: string) {
    this.history.push(value);
  }
  set srcdoc(value: string) {
    this.history.push(`srcdoc:${value}`);
  }
  removeAttribute() {}
  addEventListener(_type: string, listener: () => void) {
    this.loadListeners.add(listener);
  }
  removeEventListener(_type: string, listener: () => void) {
    this.loadListeners.delete(listener);
  }
  fireLoad() {
    for (const listener of [...this.loadListeners]) listener();
  }
}

const messageListeners = new Set<Listener>();
const fakeWindow = {
  addEventListener: (_type: string, listener: Listener) =>
    messageListeners.add(listener),
  removeEventListener: (_type: string, listener: Listener) =>
    messageListeners.delete(listener),
};

function hostReady(source: unknown) {
  for (const listener of [...messageListeners]) {
    listener({ source, data: { __coditSandboxHost: "ready" } });
  }
}

async function loadModule() {
  vi.resetModules();
  return import("@/modules/sandbox/sandbox-origin");
}

beforeEach(() => {
  vi.useFakeTimers();
  messageListeners.clear();
  vi.stubGlobal("window", fakeWindow);
  vi.stubEnv("NEXT_PUBLIC_SANDBOX_ORIGIN", undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("página isolada do código dos alunos (SEC-02)", () => {
  it("na web usa a página do próprio site e entrega o documento quando ela responde", async () => {
    const { loadSandboxDocument } = await loadModule();
    const iframe = new FakeIframe();
    loadSandboxDocument(iframe as unknown as HTMLIFrameElement, HTML);
    expect(iframe.history).toEqual(["/sandbox-host"]);

    hostReady({});
    expect(iframe.contentWindow.postMessage).not.toHaveBeenCalled();
    hostReady(iframe.contentWindow);
    hostReady(iframe.contentWindow);
    expect(iframe.contentWindow.postMessage).toHaveBeenCalledTimes(1);
    expect(iframe.contentWindow.postMessage).toHaveBeenCalledWith(
      { __coditSandboxDocument: HTML },
      "*",
    );
    expect(messageListeners.size).toBe(0);
  });

  it("na web espera uma rede lenta: com a CSP estrita o srcdoc nunca rodaria", async () => {
    const { loadSandboxDocument } = await loadModule();
    const iframe = new FakeIframe();
    loadSandboxDocument(iframe as unknown as HTMLIFrameElement, HTML);
    vi.advanceTimersByTime(20_000);
    expect(iframe.history).toEqual(["/sandbox-host"]);
    hostReady(iframe.contentWindow);
    expect(iframe.contentWindow.postMessage).toHaveBeenCalledTimes(1);
  });

  it("no app nativo usa a página do site e, se ela não existir, roda embutido na hora", async () => {
    vi.stubGlobal("window", { ...fakeWindow, __TAURI_INTERNALS__: {} });
    const { loadSandboxDocument } = await loadModule();
    const iframe = new FakeIframe();
    loadSandboxDocument(iframe as unknown as HTMLIFrameElement, HTML);
    expect(iframe.history).toEqual([NATIVE_HOST]);

    iframe.fireLoad();
    vi.advanceTimersByTime(400);
    expect(iframe.history).toEqual([NATIVE_HOST, `srcdoc:${HTML}`]);

    const next = new FakeIframe();
    loadSandboxDocument(next as unknown as HTMLIFrameElement, HTML);
    expect(next.history).toEqual([`srcdoc:${HTML}`]);

    vi.advanceTimersByTime(6 * 60_000);
    const later = new FakeIframe();
    loadSandboxDocument(later as unknown as HTMLIFrameElement, HTML);
    expect(later.history).toEqual([NATIVE_HOST]);
  });

  it("no Android sem resposta do site também roda embutido, dentro do limite de 4 s das lições", async () => {
    vi.stubGlobal("window", {
      ...fakeWindow,
      Capacitor: { isNativePlatform: () => true },
    });
    const { loadSandboxDocument } = await loadModule();
    const iframe = new FakeIframe();
    loadSandboxDocument(iframe as unknown as HTMLIFrameElement, HTML);
    vi.advanceTimersByTime(2_000);
    expect(iframe.history).toEqual([NATIVE_HOST, `srcdoc:${HTML}`]);
  });

  it("domínio separado fora do ar cai para a página do próprio site", async () => {
    vi.stubEnv("NEXT_PUBLIC_SANDBOX_ORIGIN", "https://sandbox.codit.test");
    const { loadSandboxDocument } = await loadModule();
    const iframe = new FakeIframe();
    loadSandboxDocument(iframe as unknown as HTMLIFrameElement, HTML);
    iframe.fireLoad();
    vi.advanceTimersByTime(400);
    expect(iframe.history).toEqual([
      "https://sandbox.codit.test/",
      "/sandbox-host",
    ]);
  });

  it('"off" usa srcdoc e cancelar evita a entrega', async () => {
    const { loadSandboxDocument } = await loadModule();
    const cancelled = new FakeIframe();
    loadSandboxDocument(cancelled as unknown as HTMLIFrameElement, HTML)();
    hostReady(cancelled.contentWindow);
    expect(cancelled.contentWindow.postMessage).not.toHaveBeenCalled();

    vi.stubEnv("NEXT_PUBLIC_SANDBOX_ORIGIN", "off");
    const inline = new FakeIframe();
    loadSandboxDocument(inline as unknown as HTMLIFrameElement, HTML);
    expect(inline.history).toEqual([`srcdoc:${HTML}`]);
  });

  it("cliente e CSP usam o mesmo caminho e a mesma origem do site", async () => {
    const { SANDBOX_HOST_PATH } = await loadModule();
    expect(SANDBOX_HOST_PATH).toBe(CSP_HOST_PATH);
    expect(PUBLIC_WEB_ORIGIN).toBe(CODIT_PUBLIC_WEB_ORIGIN);
  });
});

describe("public/sandbox-host.html", () => {
  const page = readFileSync(
    path.join(ROOT, "public/sandbox-host.html"),
    "utf8",
  );
  const script = /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? "";

  function openHost(origin: string, framed = true) {
    const listeners = new Set<Listener>();
    const parent = { postMessage: vi.fn() };
    const written: string[] = [];
    const self: Record<string, unknown> = {
      origin,
      addEventListener: (_type: string, listener: Listener) =>
        listeners.add(listener),
      removeEventListener: (_type: string, listener: Listener) =>
        listeners.delete(listener),
    };
    self.parent = framed ? parent : self;
    const document = {
      open: vi.fn(),
      write: (html: string) => written.push(html),
      close: vi.fn(),
    };
    new Function("window", "document", script)(self, document);
    const send = (source: unknown, data: unknown) => {
      for (const listener of [...listeners]) listener({ source, data });
    };
    return { parent, written, send };
  }

  it("avisa que está pronta e escreve só o primeiro documento enviado pelo app", () => {
    const { parent, written, send } = openHost("null");
    expect(parent.postMessage).toHaveBeenCalledWith(
      { __coditSandboxHost: "ready" },
      "*",
    );
    send({}, { __coditSandboxDocument: "de outra janela" });
    send(parent, { __coditSandboxDocument: 1 });
    expect(written).toEqual([]);
    send(parent, { __coditSandboxDocument: HTML });
    send(parent, { __coditSandboxDocument: "segundo" });
    expect(written).toEqual([HTML]);
  });

  it("fora do iframe isolado não aceita nada: o código nunca roda na origem do app", () => {
    for (const host of [
      openHost("https://codit-omega.vercel.app"),
      openHost("null", false),
    ]) {
      expect(host.parent.postMessage).not.toHaveBeenCalled();
      host.send(host.parent, { __coditSandboxDocument: HTML });
      expect(host.written).toEqual([]);
    }
  });

  it("sandbox-host/ (domínio separado, opcional) publica a mesma página", () => {
    expect(
      readFileSync(path.join(ROOT, "sandbox-host/index.html"), "utf8"),
    ).toBe(page);
  });
});
