import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeSystemNotification,
  showSystemNotification,
} from "@/modules/notifications/system-notifications";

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
