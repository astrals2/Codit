/**
 * Entrega de push: FCM HTTP v1 (Android) e Web Push VAPID (navegador), com
 * limpeza de tokens mortos. Separado de index.ts, que trata webhooks e rotas.
 */
import {
  buildFcmDataOnlyMessage,
  buildWebPushPayload,
  type PushMessageSpec,
  shouldHidePushPreview,
} from "./helpers.ts";
import {
  sendWebPushNotification,
  type VapidConfig,
  type WebPushSubscriptionRecord,
} from "./web-push.ts";
import { getGoogleAccessToken } from "./firebase-auth.ts";
import { deleteDeadPushTokens } from "./supabase-rest.ts";

function isUnregisteredFcmError(status: number, errorText: string): boolean {
  if (status === 404) {
    return true;
  }
  const upper = errorText.toUpperCase();
  if (
    upper.includes("UNREGISTERED") ||
    upper.includes("REGISTRATION-TOKEN-NOT-REGISTERED")
  ) {
    return true;
  }
  if (
    status === 400 &&
    upper.includes("INVALID_ARGUMENT") &&
    upper.includes("REGISTRATION TOKEN")
  ) {
    return true;
  }
  return false;
}

async function sendFcmToTokens(
  supabaseUrl: string,
  serviceKey: string,
  devices: Array<{ token: string; hidePreview: boolean }>,
  spec: PushMessageSpec,
): Promise<{ sent: number; failed: number; removed: number }> {
  const hidePreviewByToken = new Map(
    devices
      .filter(({ token }) => token.trim().length >= 20)
      .map(({ token, hidePreview }) => [token, hidePreview]),
  );
  if (hidePreviewByToken.size === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const { projectId, accessToken } = await getGoogleAccessToken();
  const fcmUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

  const deadTokens: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    Array.from(hidePreviewByToken, async ([deviceToken, hidePreview]) => {
      const payload = buildFcmDataOnlyMessage(deviceToken, spec, {
        hidePreview,
      });

      const res = await fetch(fcmUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        sent += 1;
        return;
      }

      failed += 1;
      const errText = await res.text().catch(() => "");
      if (isUnregisteredFcmError(res.status, errText)) {
        deadTokens.push(deviceToken);
      }
    }),
  );

  if (deadTokens.length > 0) {
    await deleteDeadPushTokens(supabaseUrl, serviceKey, deadTokens);
  }

  return { sent, failed, removed: deadTokens.length };
}

export interface PushDeviceRecord {
  user_id?: string;
  platform: string;
  token: string;
  p256dh?: string | null;
  auth_secret?: string | null;
}

function getOptionalVapidConfig(): VapidConfig | null {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() ?? "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim() ?? "";
  const subject =
    Deno.env.get("VAPID_SUBJECT")?.trim() || "https://codit-omega.vercel.app";
  if (!publicKey || !privateKey) {
    return null;
  }
  return { publicKey, privateKey, subject };
}

async function sendWebPushToDevices(
  supabaseUrl: string,
  serviceKey: string,
  devices: Array<{
    subscription: WebPushSubscriptionRecord;
    hidePreview: boolean;
  }>,
  spec: PushMessageSpec,
): Promise<{ sent: number; failed: number; removed: number }> {
  if (devices.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const vapid = getOptionalVapidConfig();
  if (!vapid) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const seen = new Set<string>();
  const uniqueDevices = devices.filter((item) => {
    const endpoint = item.subscription.endpoint.trim();
    if (!endpoint || seen.has(endpoint)) {
      return false;
    }
    seen.add(endpoint);
    return true;
  });

  const deadEndpoints: string[] = [];
  let sent = 0;
  let failed = 0;
  const urgency =
    spec.category === "voice_call" || spec.category === "message"
      ? "high"
      : "normal";

  await Promise.allSettled(
    uniqueDevices.map(async ({ subscription, hidePreview }) => {
      try {
        const payload = buildWebPushPayload(spec, { hidePreview });
        const result = await sendWebPushNotification(
          subscription,
          payload as unknown as Record<string, unknown>,
          vapid,
          {
            ttl: spec.ttl,
            urgency,
            topic: spec.tag,
          },
        );
        if (result.ok) {
          sent += 1;
          return;
        }
        failed += 1;
        if (result.expired) {
          deadEndpoints.push(subscription.endpoint);
        }
      } catch {
        failed += 1;
      }
    }),
  );

  if (deadEndpoints.length > 0) {
    await deleteDeadPushTokens(supabaseUrl, serviceKey, deadEndpoints);
  }

  return { sent, failed, removed: deadEndpoints.length };
}

export async function dispatchPushToDevices(
  supabaseUrl: string,
  serviceKey: string,
  devices: PushDeviceRecord[],
  spec: PushMessageSpec,
  prefsByUser?: Map<string, unknown>,
  singleUserPrefs?: unknown,
): Promise<{ sent: number; failed: number; removed: number }> {
  const androidTargets: Array<{ token: string; hidePreview: boolean }> = [];
  const webTargets: Array<{
    subscription: WebPushSubscriptionRecord;
    hidePreview: boolean;
  }> = [];

  for (const device of devices) {
    const hidePreview = shouldHidePushPreview(
      device.user_id && prefsByUser
        ? prefsByUser.get(device.user_id)
        : singleUserPrefs,
    );
    if (device.platform === "android") {
      androidTargets.push({ token: device.token, hidePreview });
    } else if (
      device.platform === "web" &&
      typeof device.p256dh === "string" &&
      device.p256dh.trim().length > 0 &&
      typeof device.auth_secret === "string" &&
      device.auth_secret.trim().length > 0
    ) {
      webTargets.push({
        subscription: {
          endpoint: device.token,
          p256dh: device.p256dh,
          auth: device.auth_secret,
        },
        hidePreview,
      });
    }
  }

  const [fcmResult, webResult] = await Promise.all([
    androidTargets.length > 0
      ? sendFcmToTokens(supabaseUrl, serviceKey, androidTargets, spec).catch(
          () => ({ sent: 0, failed: androidTargets.length, removed: 0 }),
        )
      : Promise.resolve({ sent: 0, failed: 0, removed: 0 }),
    webTargets.length > 0
      ? sendWebPushToDevices(supabaseUrl, serviceKey, webTargets, spec)
      : Promise.resolve({ sent: 0, failed: 0, removed: 0 }),
  ]);

  return {
    sent: fcmResult.sent + webResult.sent,
    failed: fcmResult.failed + webResult.failed,
    removed: fcmResult.removed + webResult.removed,
  };
}
