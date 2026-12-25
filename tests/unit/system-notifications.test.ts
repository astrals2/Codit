import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeSystemNotification,
  showSystemNotification,
} from "@/modules/notifications/system-notifications";

const native = vi.hoisted(() => ({ isAndroid: false }));
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => native.isAndroid,
    getPlatform: () => (native.isAndroid ? "android" : "web"),
  },
  registerPlugin: () => ({}),
}));

class FakeNotification {
  static permission = "granted";
  static opened: FakeNotification[] = [];
  onclick: (() => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn(() => this.onclose?.());

  constructor(
    readonly title: string,
    readonly options: NotificationOptions,
  ) {
    FakeNotification.opened.push(this);
  }
}

const TAG = "call:44444444-4444-4444-8444-444444444444";
const LINK = "/mensagens?c=44444444-4444-4444-8444-444444444444";
let page: EventTarget & {
  focus: () => void;
  location: { assign: (href: string) => void };
};
let workerNotifications: Array<{ tag: string; close: () => void }>;

function showCall() {
  return showSystemNotification("Ana está ligando", null, LINK, {
    category: "voice_call",
    tag: TAG,
  });
}

describe("aviso do sistema no navegador", () => {
  beforeEach(() => {
    FakeNotification.opened = [];
    workerNotifications = [];
    page = Object.assign(new EventTarget(), {
      Notification: FakeNotification,
      focus: vi.fn(),
      location: { assign: vi.fn() },
    });
    vi.stubGlobal("window", page);
    vi.stubGlobal("document", { visibilityState: "hidden" });
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: async () => ({
          getNotifications: async ({ tag }: { tag: string }) =>
            workerNotifications.filter((item) => item.tag === tag),
        }),
      },
    });
  });

  afterEach(() => {
    native.isAndroid = false;
    closeSystemNotification(TAG);
    vi.unstubAllGlobals();
  });

  it("abre o link sem recarregar a página, que derrubaria a chamada", async () => {
    const onNavigate = vi.fn();
    page.addEventListener("codit:native-navigate", (event) =>
      onNavigate((event as CustomEvent).detail),
    );
    await showCall();
    FakeNotification.opened[0]?.onclick?.();
    expect(onNavigate).toHaveBeenCalledWith({ linkHref: LINK });
    expect(page.location.assign).not.toHaveBeenCalled();
    expect(page.focus).toHaveBeenCalled();
  });

  describe("com a prévia oculta", () => {
    const showMessage = (hidePreview: boolean) =>
      showSystemNotification("Ana Lima", "A prova é amanhã", LINK, {
        category: "message",
        conversationId: "44444444-4444-4444-8444-444444444444",
        conversationTitle: "Ana Lima",
        tag: "conv:1",
        actorId: "ana",
        actorName: "Ana Lima",
        actorUsername: "ana",
        actorAvatarUrl: "https://codit.test/ana.png",
        hidePreview,
      });

    it("não diz quem escreveu nem o quê", async () => {
      await showMessage(true);
      await showMessage(false);
      expect(
        FakeNotification.opened.map(({ title, options }) => [
          title,
          options.body,
        ]),
      ).toEqual([
        ["Codit", "Você recebeu uma nova mensagem."],
        ["Ana Lima", "A prova é amanhã"],
      ]);
    });

    it("no Android, nem a foto", async () => {
      native.isAndroid = true;
      const showRichNotification = vi.fn();
      Object.assign(page, { CoditNative: { showRichNotification } });
      await showMessage(true);
      const [payload] = showRichNotification.mock.calls[0] as [string];
      expect(payload).not.toMatch(/ana|prova/i);
      expect(JSON.parse(payload)).toMatchObject({
        title: "Codit",
        category: "message",
        linkHref: LINK,
        tag: "conv:1",
        hidePreview: true,
      });
    });
  });

  it("mantém a chamada na tela até ser atendida ou terminar", async () => {
    await showCall();
    const [call] = FakeNotification.opened;
    expect(call?.options).toMatchObject({ tag: TAG, requireInteraction: true });

    const workerClose = vi.fn();
    const otherClose = vi.fn();
    workerNotifications = [
      { tag: TAG, close: workerClose },
      { tag: "conv:outra", close: otherClose },
    ];
    closeSystemNotification(TAG);
    expect(call?.close).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(workerClose).toHaveBeenCalledTimes(1));
    expect(otherClose).not.toHaveBeenCalled();
  });
});
