import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAppInFront, onAppInFront } from "@/lib/app-visibility";
import {
  isCloseToTrayEnabled,
  setCloseToTray,
  startDesktopBackground,
} from "@/lib/desktop-background";
import { isIsolatedToolWindowPath } from "@/lib/navigation";
import {
  shouldRaiseSystemAlert,
  showSystemNotification,
} from "@/modules/notifications/system-notifications";

const { invoke, listeners, sendNotification } = vi.hoisted(() => ({
  invoke: vi.fn(async () => undefined),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
  sendNotification: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    name: string,
    handler: (event: { payload: unknown }) => void,
  ) => {
    listeners.set(name, handler);
    return () => listeners.delete(name);
  },
}));
vi.mock("@tauri-apps/plugin-notification", () => ({
  isPermissionGranted: async () => true,
  sendNotification,
}));

const CONV = "44444444-4444-4444-8444-444444444444";
const NOTICE = { title: "O Codit continua aberto", body: "Fica na bandeja." };
const MENU = { open: "Open Codit", quit: "Quit Codit" };
const start = () => startDesktopBackground({ notice: NOTICE, menu: MENU });

function setPage(options: {
  desktop: boolean;
  visible?: boolean;
  focused?: boolean;
}) {
  const store = new Map<string, string>();
  const page = Object.assign(new EventTarget(), {
    ...(options.desktop ? { __TAURI_INTERNALS__: {} } : {}),
  });
  const doc = Object.assign(new EventTarget(), {
    visibilityState: options.visible === false ? "hidden" : "visible",
    hasFocus: () => options.focused ?? true,
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  return { page, doc };
}

describe("desktop em segundo plano", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("não conta como à frente a janela sem foco, que pode estar minimizada", () => {
    setPage({ desktop: true, focused: false });
    expect(isAppInFront()).toBe(false);
    setPage({ desktop: true, focused: true });
    expect(isAppInFront()).toBe(true);
    // No navegador, a aba à vista ao lado do editor continua valendo.
    setPage({ desktop: false, focused: false });
    expect(isAppInFront()).toBe(true);
  });

  it("percebe a volta da janela pelo foco", () => {
    const options = { desktop: true, focused: false };
    const { page } = setPage(options);
    const onFront = vi.fn();
    const stop = onAppInFront(onFront);
    page.dispatchEvent(new Event("focus"));
    expect(onFront).not.toHaveBeenCalled();
    options.focused = true;
    page.dispatchEvent(new Event("focus"));
    expect(onFront).toHaveBeenCalledTimes(1);
    stop();
    page.dispatchEvent(new Event("focus"));
    expect(onFront).toHaveBeenCalledTimes(1);
  });

  it("avisa mensagem com a janela sem foco só no desktop", () => {
    expect(shouldRaiseSystemAlert("message", "visible", false, true)).toBe(
      true,
    );
    expect(shouldRaiseSystemAlert("message", "visible", true, true)).toBe(
      false,
    );
    expect(shouldRaiseSystemAlert("message", "visible", false, false)).toBe(
      false,
    );
  });

  it("chamada usa o aviso com Atender e Recusar; mensagem, o comum", async () => {
    setPage({ desktop: true, focused: false });
    await showSystemNotification(
      "Ana está ligando",
      "Toque para atender",
      `/mensagens?c=${CONV}`,
      {
        category: "voice_call",
        conversationId: CONV,
      },
    );
    expect(invoke).toHaveBeenCalledWith("show_call_alert", {
      title: "Ana está ligando",
      body: "Toque para atender",
      conversationId: CONV,
    });
    expect(sendNotification).not.toHaveBeenCalled();
    await showSystemNotification("Ana", "Oi", `/mensagens?c=${CONV}`, {
      category: "message",
      conversationId: CONV,
    });
    expect(sendNotification).toHaveBeenCalledWith({
      title: "Ana",
      body: "Oi",
      extra: { linkHref: `/mensagens?c=${CONV}` },
    });
  });

  it("fica na bandeja por padrão e obedece a quem desliga", async () => {
    setPage({ desktop: true });
    expect(isCloseToTrayEnabled()).toBe(true);
    await setCloseToTray(false);
    expect(isCloseToTrayEnabled()).toBe(false);
    expect(invoke).toHaveBeenLastCalledWith("set_close_to_tray", {
      enabled: false,
    });
    invoke.mockClear();
    (await start())();
    expect(invoke).toHaveBeenCalledWith("set_close_to_tray", {
      enabled: false,
    });
    expect(invoke).toHaveBeenCalledWith("set_tray_labels", MENU);
  });

  it("explica a bandeja só na primeira vez que a janela fecha", async () => {
    setPage({ desktop: true });
    const stop = await start();
    listeners.get("codit:hidden-to-tray")?.({ payload: null });
    listeners.get("codit:hidden-to-tray")?.({ payload: null });
    await vi.waitFor(() =>
      expect(sendNotification).toHaveBeenCalledWith(NOTICE),
    );
    expect(sendNotification).toHaveBeenCalledTimes(1);
    stop();
    expect(listeners.size).toBe(0);
  });

  it("não faz nada fora do desktop", async () => {
    setPage({ desktop: false });
    (await start())();
    expect(invoke).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it("janela destacada do estúdio não toca a chamada junto com a principal", () => {
    expect(isIsolatedToolWindowPath("/projetos/janela")).toBe(true);
    expect(isIsolatedToolWindowPath("/projetos/ferramentas/")).toBe(true);
    expect(isIsolatedToolWindowPath("/projetos")).toBe(false);
  });
});
