// A versão do app vem na URL de registro (/sw.js?v=0.1.38): cada release
// troca os caches de uma vez, sem misturar chunks de builds diferentes.
const CACHE_VERSION = (() => {
  try {
    const appVersion = new URL(self.location.href).searchParams.get("v");
    if (appVersion && /^[\w.-]{1,32}$/.test(appVersion)) {
      return `v3-${appVersion}`;
    }
  } catch {
    // Sem versão na URL: mantém o cache base.
  }
  return "v3";
})();
const CACHE_PREFIX = "codit-";
const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`;
const NEXT_STATIC_CACHE = `${CACHE_PREFIX}next-static-${CACHE_VERSION}`;
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([STATIC_CACHE, NEXT_STATIC_CACHE, SHELL_CACHE]);

const PRECACHE_URLS = [
  "/",
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/octopy-mark.svg",
  "/icons/octopy-default.png",
  "/icons/octopy-coding.png",
  "/icons/octopy-happy.png",
];

const BYPASS_PATH_PREFIXES = [
  "/api/",
  "/auth/",
  "/rest/v1/",
  "/storage/v1/",
  "/functions/v1/",
  "/realtime/v1/",
];

function isSupabaseHost(hostname) {
  const normalized = (hostname || "").toLowerCase();
  return (
    normalized.endsWith(".supabase.co") ||
    normalized.endsWith(".supabase.in") ||
    normalized === "supabase.co" ||
    normalized === "supabase.in"
  );
}

function shouldBypassCache(request, url) {
  if (request.method !== "GET") {
    return true;
  }

  if (url.origin !== self.location.origin || isSupabaseHost(url.hostname)) {
    return true;
  }

  if (
    request.headers &&
    (request.headers.has("authorization") || request.headers.has("apikey"))
  ) {
    return true;
  }

  return BYPASS_PATH_PREFIXES.some(
    (prefix) => url.pathname === prefix.slice(0, -1) || url.pathname.startsWith(prefix),
  );
}

function isCacheablePublicResponse(response) {
  if (!response || !response.ok || response.type !== "basic") {
    return false;
  }

  const cacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) {
    return false;
  }

  if (response.headers.has("Set-Cookie")) {
    return false;
  }

  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            const response = await fetch(new Request(url, { cache: "reload" }));
            if (isCacheablePublicResponse(response)) {
              await cache.put(url, response);
            }
          } catch {
            // Não aborta instalação se algum recurso opcional falhar temporariamente.
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter(
            (name) => name.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.has(name),
          )
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

async function handleNavigationRequest(request, url) {
  const shellCache = await caches.open(SHELL_CACHE);

  try {
    const response = await fetch(request);
    if (isCacheablePublicResponse(response)) {
      const contentType = (response.headers.get("Content-Type") || "").toLowerCase();
      if (contentType.includes("text/html")) {
        await shellCache.put(url.pathname, response.clone());
      }
    }
    return response;
  } catch {
    const cachedRoute = await shellCache.match(url.pathname);
    if (cachedRoute) {
      return cachedRoute;
    }

    const staticCache = await caches.open(STATIC_CACHE);
    const cachedOffline = await staticCache.match("/offline");
    if (cachedOffline) {
      return cachedOffline;
    }

    const cachedHome = await staticCache.match("/");
    if (cachedHome) {
      return cachedHome;
    }

    return new Response(
      "Você está sem conexão com a internet no momento. Reconecte-se para continuar no Codit.",
      {
        status: 503,
        statusText: "Service Unavailable",
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
        },
      },
    );
  }
}

async function handleStaleWhileRevalidate(event, request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then(async (response) => {
      if (isCacheablePublicResponse(response)) {
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch((error) => {
      if (cached) {
        return cached;
      }
      throw error;
    });

  if (cached) {
    event.waitUntil(networkPromise.catch(() => {}));
    return cached;
  }

  return networkPromise;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (shouldBypassCache(request, url)) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request, url));
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      handleStaleWhileRevalidate(event, request, NEXT_STATIC_CACHE),
    );
    return;
  }

  const isPublicStaticAsset =
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest";

  if (isPublicStaticAsset) {
    event.respondWith(handleStaleWhileRevalidate(event, request, STATIC_CACHE));
  }
});

function sanitizePushHref(rawHref) {
  // `/\host` vira `//host` no navegador: barra invertida nunca é link interno.
  if (
    typeof rawHref === "string" &&
    rawHref.startsWith("/") &&
    !rawHref.startsWith("//") &&
    !rawHref.includes("\\")
  ) {
    return rawHref.slice(0, 200);
  }
  return "/";
}

// O Safari (e todo navegador do iPhone) cancela a inscrição depois de três
// pushes sem aviso na tela: nele, até o aviso dispensável aparece e sai.
const MUST_SHOW_EVERY_PUSH = (() => {
  const agent = self.navigator?.userAgent ?? "";
  return /AppleWebKit/.test(agent) && !/Chrom|Android/.test(agent);
})();

async function listNotifications(tag) {
  return typeof self.registration?.getNotifications === "function"
    ? self.registration.getNotifications({ tag })
    : [];
}

function parsePushPayload(event) {
  const fallback = {
    title: "Codit",
    body: "Você tem uma nova atualização no Codit.",
    linkHref: "/",
    category: "message",
    tag: "codit-notification",
    conversationId: "",
    callId: "",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
    requireInteraction: false,
    silent: false,
    onlyIfRinging: false,
  };

  if (!event || !event.data) {
    return fallback;
  }

  try {
    const parsed = event.data.json();
    if (!parsed || typeof parsed !== "object") {
      return fallback;
    }
    return {
      title:
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title.trim().slice(0, 140)
          : fallback.title,
      body: typeof parsed.body === "string" ? parsed.body.trim().slice(0, 240) : "",
      linkHref: sanitizePushHref(parsed.linkHref),
      category:
        typeof parsed.category === "string" && parsed.category.trim()
          ? parsed.category.trim()
          : fallback.category,
      tag:
        typeof parsed.tag === "string" && parsed.tag.trim()
          ? parsed.tag.trim().slice(0, 64)
          : fallback.tag,
      conversationId:
        typeof parsed.conversationId === "string" ? parsed.conversationId.trim() : "",
      callId: typeof parsed.callId === "string" ? parsed.callId.trim() : "",
      icon:
        typeof parsed.icon === "string" && parsed.icon.startsWith("/")
          ? parsed.icon
          : fallback.icon,
      badge:
        typeof parsed.badge === "string" && parsed.badge.startsWith("/")
          ? parsed.badge
          : fallback.badge,
      requireInteraction: parsed.requireInteraction === true,
      silent: parsed.silent === true,
      onlyIfRinging: parsed.onlyIfRinging === true,
    };
  } catch {
    try {
      const text = event.data.text();
      return {
        ...fallback,
        body: typeof text === "string" && text.trim() ? text.trim().slice(0, 240) : fallback.body,
      };
    } catch {
      return fallback;
    }
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const payload = parsePushPayload(event);

      let isRedundant = false;
      if (payload.category === "voice_call_cancel") {
        const ringing = (await listNotifications(payload.tag)).filter(
          (notification) => notification.data?.category !== "voice_call_cancel",
        );
        ringing.forEach((notification) => notification.close());
        isRedundant = payload.onlyIfRinging && ringing.length === 0;
        if (payload.silent || !payload.body) {
          if (!MUST_SHOW_EVERY_PUSH) {
            return;
          }
          payload.body = "Toque para abrir a conversa.";
        }
      }

      if (self.clients && typeof self.clients.matchAll === "function") {
        const windowClients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        const targetUrl = new URL(payload.linkHref, self.location.origin);
        const alreadyViewing = windowClients.some((client) => {
          if (!client.focused && client.visibilityState !== "visible") {
            return false;
          }
          try {
            const clientUrl = new URL(client.url);
            return (
              clientUrl.origin === targetUrl.origin &&
              clientUrl.pathname === targetUrl.pathname &&
              clientUrl.search === targetUrl.search
            );
          } catch {
            return false;
          }
        });
        if (alreadyViewing && payload.category !== "voice_call") {
          isRedundant = true;
        }
      }
      if (isRedundant && !MUST_SHOW_EVERY_PUSH) {
        return;
      }

      await self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: payload.icon,
        badge: payload.badge,
        tag: payload.tag,
        renotify: payload.category === "voice_call",
        requireInteraction: payload.requireInteraction,
        silent: payload.silent,
        data: {
          linkHref: payload.linkHref,
          category: payload.category,
          conversationId: payload.conversationId,
          callId: payload.callId,
        },
      });
      if (isRedundant) {
        for (const notification of await listNotifications(payload.tag)) {
          notification.close();
        }
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const linkHref = sanitizePushHref(event.notification?.data?.linkHref);
  const targetUrl = new URL(linkHref, self.location.origin).href;

  event.waitUntil(
    (async () => {
      if (self.clients && typeof self.clients.matchAll === "function") {
        const windowClients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        for (const client of windowClients) {
          try {
            const clientUrl = new URL(client.url);
            if (clientUrl.origin === self.location.origin) {
              if (typeof client.postMessage === "function") {
                client.postMessage({
                  type: "codit:notification-navigate",
                  linkHref,
                });
              }
              if (typeof client.focus === "function") {
                await client.focus();
              }
              return;
            }
          } catch {
            // Continua procurando outro client compatível.
          }
        }
      }

      if (self.clients && typeof self.clients.openWindow === "function") {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      if (!self.clients || typeof self.clients.matchAll !== "function") {
        return;
      }
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (typeof client.postMessage === "function") {
          client.postMessage({ type: "codit:web-push-subscription-changed" });
        }
      }
    })(),
  );
});
