import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

interface FakeResponse {
  ok: boolean;
  type: string;
  status: number;
  body: string;
  headers: Headers;
  clone: () => FakeResponse;
}

function createFakeResponse(
  body: string,
  options: {
    ok?: boolean;
    type?: string;
    status?: number;
    headers?: Record<string, string>;
  } = {},
): FakeResponse {
  const headers = new Headers(options.headers);
  const resp: FakeResponse = {
    ok: options.ok ?? true,
    type: options.type ?? "basic",
    status: options.status ?? 200,
    body,
    headers,
    clone: () => createFakeResponse(body, options),
  };
  return resp;
}

function loadServiceWorkerHarness(
  fetchMock: ReturnType<typeof vi.fn>,
  swUrl?: string,
  userAgent = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36",
) {
  const swPath = path.resolve(process.cwd(), "public/sw.js");
  const source = readFileSync(swPath, "utf8");

  const stores = new Map<string, Map<string, FakeResponse>>();
  const listeners = new Map<string, (event: unknown) => void>();

  function getStore(name: string) {
    let store = stores.get(name);
    if (!store) {
      store = new Map();
      stores.set(name, store);
    }
    return store;
  }

  function toKey(req: string | { url: string }) {
    return typeof req === "string" ? req : req.url;
  }

  const cachesMock = {
    open: vi.fn(async (name: string) => {
      const store = getStore(name);
      return {
        match: async (req: string | { url: string }) =>
          store.get(toKey(req)) ?? undefined,
        put: async (req: string | { url: string }, res: FakeResponse) => {
          store.set(toKey(req), res);
        },
      };
    }),
    keys: vi.fn(async () => Array.from(stores.keys())),
    delete: vi.fn(async (name: string) => stores.delete(name)),
    match: vi.fn(async (req: string | { url: string }) => {
      const key = toKey(req);
      for (const store of stores.values()) {
        if (store.has(key)) {
          return store.get(key);
        }
      }
      return undefined;
    }),
  };

  const selfMock = {
    navigator: { userAgent },
    location: swUrl
      ? { origin: "https://codit.app", href: swUrl }
      : { origin: "https://codit.app" },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      listeners.set(type, handler);
    },
    skipWaiting: vi.fn(async () => {}),
    registration: {
      showNotification: vi.fn(async () => {}),
      getNotifications: vi.fn(async () => [] as Array<{ close: () => void }>),
    },
    clients: {
      claim: vi.fn(async () => {}),
      matchAll: vi.fn(
        async () =>
          [] as Array<{
            url: string;
            focused?: boolean;
            visibilityState?: string;
            focus?: () => Promise<void>;
            postMessage?: (msg: unknown) => void;
          }>,
      ),
      openWindow: vi.fn(async () => {}),
    },
  };

  const context = vm.createContext({
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    URL,
    Headers,
    Request: class FakeRequest {
      url: string;
      method = "GET";
      headers = new Headers();
      constructor(url: string) {
        this.url = url;
      }
    },
    Response: class FakeFallbackResponse {
      body: string;
      status: number;
      headers: Headers;
      constructor(body: string, init?: { status?: number; headers?: Record<string, string> }) {
        this.body = body;
        this.status = init?.status ?? 200;
        this.headers = new Headers(init?.headers);
      }
    },
  });

  vm.runInContext(source, context);

  return { listeners, stores, cachesMock, selfMock };
}

describe("public/sw.js offline cache", () => {
  it("deletes old codit cache versions on activate and preserves v3 caches", async () => {
    const fetchMock = vi.fn();
    const { listeners, stores } = loadServiceWorkerHarness(fetchMock);

    stores.set("codit-static-v1", new Map());
    stores.set("codit-static-v2", new Map());
    stores.set("codit-static-v3", new Map());
    stores.set("codit-next-static-v3", new Map());
    stores.set("codit-shell-v3", new Map());
    stores.set("other-app-cache", new Map());

    const waitPromises: Promise<unknown>[] = [];
    listeners.get("activate")?.({
      waitUntil: (promise: Promise<unknown>) => waitPromises.push(promise),
    });
    await Promise.all(waitPromises);

    expect(stores.has("codit-static-v1")).toBe(false);
    expect(stores.has("codit-static-v2")).toBe(false);
    expect(stores.has("codit-static-v3")).toBe(true);
    expect(stores.has("codit-next-static-v3")).toBe(true);
    expect(stores.has("codit-shell-v3")).toBe(true);
    expect(stores.has("other-app-cache")).toBe(true);
  });

  it("versiona os caches pela versão do app na URL de registro", async () => {
    const fetchMock = vi.fn();
    const { listeners, stores } = loadServiceWorkerHarness(
      fetchMock,
      "https://codit.app/sw.js?v=0.1.38",
    );

    stores.set("codit-static-v3", new Map());
    stores.set("codit-static-v3-0.1.38", new Map());

    const waitPromises: Promise<unknown>[] = [];
    listeners.get("activate")?.({
      waitUntil: (promise: Promise<unknown>) => waitPromises.push(promise),
    });
    await Promise.all(waitPromises);

    expect(stores.has("codit-static-v3")).toBe(false);
    expect(stores.has("codit-static-v3-0.1.38")).toBe(true);
  });

  it("uses stale-while-revalidate for /_next/static/ assets", async () => {
    const assetUrl = "https://codit.app/_next/static/chunks/app.js";
    const freshResponse = createFakeResponse("console.log('v2');");
    const fetchMock = vi.fn(async () => freshResponse);
    const { listeners, stores } = loadServiceWorkerHarness(fetchMock);

    const nextCache = new Map<string, FakeResponse>();
    nextCache.set(assetUrl, createFakeResponse("console.log('v1');"));
    stores.set("codit-next-static-v3", nextCache);

    let responded: Promise<FakeResponse> | null = null;
    const backgroundTasks: Promise<unknown>[] = [];

    listeners.get("fetch")?.({
      request: {
        url: assetUrl,
        method: "GET",
        mode: "no-cors",
        headers: new Headers(),
      },
      respondWith: (promise: Promise<FakeResponse>) => {
        responded = promise;
      },
      waitUntil: (promise: Promise<unknown>) => {
        backgroundTasks.push(promise);
      },
    });

    expect(responded).not.toBeNull();
    const immediate = await responded!;
    expect(immediate.body).toBe("console.log('v1');");

    await Promise.all(backgroundTasks);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(stores.get("codit-next-static-v3")?.get(assetUrl)?.body).toBe(
      "console.log('v2');",
    );
  });

  it("never intercepts or caches Supabase, authenticated headers, /api/ or /auth/ requests", () => {
    const fetchMock = vi.fn();
    const { listeners } = loadServiceWorkerHarness(fetchMock);

    const blockedRequests = [
      {
        url: "https://xyzproject.supabase.co/rest/v1/profiles",
        method: "GET",
        mode: "cors",
        headers: new Headers({ Authorization: "Bearer token" }),
      },
      {
        url: "https://codit.app/_next/static/chunks/x.js",
        method: "GET",
        mode: "cors",
        headers: new Headers({ apikey: "anon-key" }),
      },
      {
        url: "https://codit.app/api/v1/health",
        method: "GET",
        mode: "cors",
        headers: new Headers(),
      },
      {
        url: "https://codit.app/auth/callback",
        method: "GET",
        mode: "navigate",
        headers: new Headers(),
      },
    ];

    for (const request of blockedRequests) {
      const respondWith = vi.fn();
      listeners.get("fetch")?.({
        request,
        respondWith,
        waitUntil: vi.fn(),
      });
      expect(respondWith).not.toHaveBeenCalled();
    }
  });

  it("serves cached shell or /offline when navigation fails offline", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    const { listeners, stores } = loadServiceWorkerHarness(fetchMock);

    const staticStore = new Map<string, FakeResponse>();
    staticStore.set("/offline", createFakeResponse("<html>Offline UI</html>"));
    stores.set("codit-static-v3", staticStore);

    let responded: Promise<FakeResponse> | null = null;
    listeners.get("fetch")?.({
      request: {
        url: "https://codit.app/trilhas",
        method: "GET",
        mode: "navigate",
        headers: new Headers(),
      },
      respondWith: (promise: Promise<FakeResponse>) => {
        responded = promise;
      },
      waitUntil: vi.fn(),
    });

    const result = await responded!;
    expect(result.body).toBe("<html>Offline UI</html>");
  });

  it("displays Web Push notifications and handles voice_call_cancel dismissal", async () => {
    const fetchMock = vi.fn();
    const { listeners, selfMock } = loadServiceWorkerHarness(fetchMock);

    const waitPromises: Promise<unknown>[] = [];
    listeners.get("push")?.({
      data: {
        json: () => ({
          title: "Ana Silva",
          body: "Vamos estudar?",
          linkHref: "/mensagens?c=conv-1",
          category: "message",
          tag: "conv:conv-1",
          conversationId: "conv-1",
        }),
      },
      waitUntil: (promise: Promise<unknown>) => waitPromises.push(promise),
    });
    await Promise.all(waitPromises);

    expect(selfMock.registration.showNotification).toHaveBeenCalledWith(
      "Ana Silva",
      expect.objectContaining({
        body: "Vamos estudar?",
        tag: "conv:conv-1",
        data: expect.objectContaining({ linkHref: "/mensagens?c=conv-1" }),
      }),
    );

    const closeMock = vi.fn();
    selfMock.registration.getNotifications.mockResolvedValueOnce([
      { close: closeMock },
    ]);
    selfMock.registration.showNotification.mockClear();

    const cancelWait: Promise<unknown>[] = [];
    listeners.get("push")?.({
      data: {
        json: () => ({
          title: "Chamada encerrada",
          body: "",
          linkHref: "/mensagens?c=conv-1",
          category: "voice_call_cancel",
          tag: "call:conv-1",
          silent: true,
        }),
      },
      waitUntil: (promise: Promise<unknown>) => cancelWait.push(promise),
    });
    await Promise.all(cancelWait);

    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(selfMock.registration.showNotification).not.toHaveBeenCalled();
  });

  describe("aviso de chamada encerrada e conversa já aberta", () => {
    const IPHONE =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
    const missed = {
      title: "Chamada perdida",
      body: "Ana ligou para você.",
      linkHref: "/mensagens?c=conv-1",
      category: "voice_call_cancel",
      tag: "call:conv-1",
    };

    async function push(
      payload: Record<string, unknown>,
      {
        userAgent,
        ringing = false,
        answeredElsewhere = false,
        viewing = false,
      }: {
        userAgent?: string;
        ringing?: boolean;
        answeredElsewhere?: boolean;
        viewing?: boolean;
      } = {},
    ) {
      const { listeners, selfMock } = loadServiceWorkerHarness(
        vi.fn(),
        undefined,
        userAgent,
      );
      const onScreen = new Map<
        string,
        { close: () => void; data?: { category: string } }
      >();
      const put = (label: string, category: string) =>
        onScreen.set(label, {
          close: () => void onScreen.delete(label),
          data: { category },
        });
      if (ringing) {
        put("toque", "voice_call");
      }
      if (answeredElsewhere) {
        put("Chamada atendida", "voice_call_cancel");
      }
      selfMock.registration.showNotification.mockImplementation(
        async (...args: unknown[]) => {
          const { body, data } = args[1] as {
            body: string;
            data: { category: string };
          };
          put(`${args[0]}: ${body}`, data.category);
        },
      );
      selfMock.registration.getNotifications.mockImplementation(async () => [
        ...onScreen.values(),
      ]);
      if (viewing) {
        selfMock.clients.matchAll.mockResolvedValue([
          {
            url: "https://codit.app/mensagens?c=conv-1",
            focused: true,
            visibilityState: "visible",
          },
        ]);
      }
      const waits: Promise<unknown>[] = [];
      listeners.get("push")?.({
        data: { json: () => payload },
        waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      });
      await Promise.all(waits);
      return {
        left: [...onScreen.keys()],
        showed: selfMock.registration.showNotification.mock.calls.length > 0,
      };
    }

    it("troca o toque por chamada perdida", async () => {
      expect(await push(missed, { ringing: true })).toEqual({
        left: ["Chamada perdida: Ana ligou para você."],
        showed: true,
      });
    });

    it("mostra a perdida a quem estava sem internet na hora do toque", async () => {
      expect(await push(missed)).toEqual({
        left: ["Chamada perdida: Ana ligou para você."],
        showed: true,
      });
    });

    it("não avisa quem já resolveu a chamada", async () => {
      const groupMissed = { ...missed, onlyIfRinging: true };
      expect(await push(groupMissed)).toEqual({ left: [], showed: false });
      expect(await push(groupMissed, { answeredElsewhere: true })).toEqual({
        left: ["Chamada atendida"],
        showed: false,
      });
    });

    // O Safari cancela a inscrição depois de três pushes sem aviso na tela.
    it("no iPhone sempre mostra algo, mesmo que saia em seguida", async () => {
      const onIphone = { userAgent: IPHONE };
      expect(
        await push(
          { ...missed, title: "Chamada encerrada", body: "", silent: true },
          { ...onIphone, ringing: true },
        ),
      ).toEqual({
        left: ["Chamada encerrada: Toque para abrir a conversa."],
        showed: true,
      });
      expect(
        await push({ ...missed, onlyIfRinging: true }, onIphone),
      ).toEqual({ left: [], showed: true });
      expect(
        await push(
          {
            title: "Ana",
            body: "Oi",
            linkHref: "/mensagens?c=conv-1",
            category: "message",
            tag: "conv:conv-1",
          },
          { ...onIphone, viewing: true },
        ),
      ).toEqual({ left: [], showed: true });
    });

    it("fora do iPhone, a conversa na tela segue sem aviso", async () => {
      expect(
        await push(
          {
            title: "Ana",
            body: "Oi",
            linkHref: "/mensagens?c=conv-1",
            category: "message",
            tag: "conv:conv-1",
          },
          { viewing: true },
        ),
      ).toEqual({ left: [], showed: false });
    });
  });

  it("opens safe target route on notificationclick and blocks external open redirects", async () => {
    const fetchMock = vi.fn();
    const { listeners, selfMock } = loadServiceWorkerHarness(fetchMock);

    const focusMock = vi.fn(async () => {});
    const postMessageMock = vi.fn();
    selfMock.clients.matchAll.mockResolvedValueOnce([
      {
        url: "https://codit.app/trilhas",
        focused: false,
        focus: focusMock,
        postMessage: postMessageMock,
      },
    ]);

    const closeNotification = vi.fn();
    const clickWait1: Promise<unknown>[] = [];
    listeners.get("notificationclick")?.({
      notification: {
        close: closeNotification,
        data: { linkHref: "/mensagens?c=conv-1" },
      },
      waitUntil: (promise: Promise<unknown>) => clickWait1.push(promise),
    });
    await Promise.all(clickWait1);

    expect(closeNotification).toHaveBeenCalledTimes(1);
    expect(postMessageMock).toHaveBeenCalledWith({
      type: "codit:notification-navigate",
      linkHref: "/mensagens?c=conv-1",
    });
    expect(focusMock).toHaveBeenCalledTimes(1);

    // Sem janela aberta e com URL maliciosa -> sanitiza para "/"
    selfMock.clients.matchAll.mockResolvedValueOnce([]);
    const clickWait2: Promise<unknown>[] = [];
    listeners.get("notificationclick")?.({
      notification: {
        close: vi.fn(),
        data: { linkHref: "https://evil.example/steal" },
      },
      waitUntil: (promise: Promise<unknown>) => clickWait2.push(promise),
    });
    await Promise.all(clickWait2);

    expect(selfMock.clients.openWindow).toHaveBeenCalledWith(
      "https://codit.app/",
    );
  });
});
