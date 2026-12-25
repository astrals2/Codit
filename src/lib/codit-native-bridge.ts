import type { Session } from "@supabase/supabase-js";
import { getRuntimeSupabaseConfig } from "@/lib/supabase/config";

export interface NativeRichNotificationPayload {
  title: string;
  body?: string | null;
  category?: string;
  linkHref?: string | null;
  conversationId?: string | null;
  conversationTitle?: string | null;
  isGroup?: boolean;
  tag?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorUsername?: string | null;
  actorAvatarUrl?: string | null;
  hidePreview?: boolean;
}

export interface NativeOngoingCallPayload {
  conversationId: string;
  conversationTitle: string;
  isGroup: boolean;
  isMuted: boolean;
  cameraEnabled?: boolean;
  participantCount: number;
  startedAtMs: number;
  avatarUrl?: string | null;
  username?: string | null;
}

export interface NativeCallActionDetail {
  action?: "toggle-mute" | "hangup" | "return" | "answer" | "decline";
  conversationId?: string;
  linkHref?: string;
}

export interface NativeReplyEventDetail {
  conversationId?: string;
  content?: string;
  sentViaRest?: boolean;
}

export interface CoditNativeBridge {
  getInsets(): string;
  isScreenCaptureSupported?: () => boolean;
  startScreenCapture?: () => void;
  stopScreenCapture?: () => void;
  getScreenFrameSeq?: () => number;
  getScreenFrameDataUrl?: () => string;
  getScreenDimensions?: () => string;
  syncAuthSession?: (sessionJson: string) => void;
  getAuthSession?: () => string;
  clearAuthSession?: () => void;
  showRichNotification?: (payloadJson: string) => void;
  dismissNotificationTag?: (tag: string) => void;
  isNotificationShowing?: (tag: string) => boolean;
  startOrUpdateCallNotification?: (callJson: string) => void;
  stopCallNotification?: () => void;
  consumePendingNavigationHref?: () => string;
  consumePendingCallAnswer?: () => string;
  isBatteryUnrestricted?: () => boolean;
  openAppSettings?: () => void;
  /** Ícone sazonal do launcher; aplicado quando o app sai da tela. */
  setLauncherIcon?: (variant: "default" | "christmas") => void;
  /** Widget de estudo: JSON de `src/lib/native-widget.ts` (validado de novo no Java). */
  updateWidget?: (payloadJson: string) => void;
  clearWidget?: () => void;
  saveFile?: (
    requestId: string,
    fileName: string,
    mimeType: string,
    base64Data: string,
  ) => void;
}

const FILE_SAVE_RESULT_EVENT = "codit:native-file-save-result";

/** Pede ao Android o ícone do launcher (sem efeito fora do app nativo). */
export function setNativeLauncherIcon(variant: "default" | "christmas"): void {
  if (typeof window === "undefined") return;
  try {
    window.CoditNative?.setLauncherIcon?.(variant);
  } catch {
    // APK antigo sem o método: mantém o ícone atual.
  }
}

export type SaveFileResult = "saved" | "cancelled";

/**
 * Salva um arquivo gerado no cliente. O WebView do Android ignora
 * `<a download>` com `blob:`, então no app o arquivo vai para a ponte nativa,
 * que abre o seletor "Salvar como" do sistema.
 */
export async function saveFile(
  fileName: string,
  blob: Blob,
): Promise<SaveFileResult> {
  const bridge = window.CoditNative;
  if (typeof bridge?.saveFile !== "function") {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return "saved";
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  const requestId = crypto.randomUUID();
  const mimeType = blob.type.split(";")[0] || "application/octet-stream";
  const failure = "Não foi possível salvar o arquivo no aparelho.";

  return new Promise((resolve, reject) => {
    function handleResult(event: Event) {
      const { detail } = event as CustomEvent<{
        requestId?: string;
        status?: string;
      }>;
      if (detail?.requestId !== requestId) return;
      window.removeEventListener(FILE_SAVE_RESULT_EVENT, handleResult);
      if (detail.status === "saved" || detail.status === "cancelled") {
        resolve(detail.status);
      } else {
        reject(new Error(failure));
      }
    }

    window.addEventListener(FILE_SAVE_RESULT_EVENT, handleResult);
    try {
      bridge.saveFile!(requestId, fileName, mimeType, btoa(binary));
    } catch {
      window.removeEventListener(FILE_SAVE_RESULT_EVENT, handleResult);
      reject(new Error(failure));
    }
  });
}

declare global {
  interface Window {
    /** Injetado por `MainActivity` (Android/Capacitor). Ausente na Web, PWA e Tauri. */
    CoditNative?: CoditNativeBridge;
  }
}

export function syncNativeAuthSession(session: Session | null): void {
  if (typeof window === "undefined") {
    return;
  }
  const bridge = window.CoditNative;
  if (!bridge) {
    return;
  }

  if (!session?.access_token || !session.user?.id) {
    try {
      bridge.clearAuthSession?.();
    } catch {
      // noop
    }
    return;
  }

  const config = getRuntimeSupabaseConfig();
  if (!config) {
    return;
  }

  try {
    bridge.syncAuthSession?.(
      JSON.stringify({
        supabaseUrl: config.url,
        anonKey: config.anonKey,
        userId: session.user.id,
        accessToken: session.access_token,
        refreshToken: session.refresh_token ?? "",
        expiresAtSec: session.expires_at ?? 0,
      }),
    );
  } catch {
    // noop
  }
}

interface StoredAuthSession {
  expires_at?: number;
  user?: { id?: string };
}

interface NativeAuthSession {
  userId?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAtSec?: number;
}

/**
 * Responder pela notificação com o app fechado renova a sessão só no lado nativo.
 * A página voltaria com um token já trocado, e o Supabase encerra a sessão de quem
 * reusa um deles. Chamar antes de criar o cliente.
 */
export function adoptNewerNativeSession(storageKey: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const native = JSON.parse(
      window.CoditNative?.getAuthSession?.() || "null",
    ) as NativeAuthSession | null;
    const stored = JSON.parse(
      window.localStorage.getItem(storageKey) || "null",
    ) as StoredAuthSession | null;
    if (
      !native?.accessToken ||
      !native.refreshToken ||
      !native.expiresAtSec ||
      !stored ||
      stored.user?.id !== native.userId ||
      native.expiresAtSec <= (stored.expires_at ?? 0)
    ) {
      return;
    }
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        ...stored,
        access_token: native.accessToken,
        refresh_token: native.refreshToken,
        expires_at: native.expiresAtSec,
      }),
    );
  } catch {
    // Fica a sessão que a página já tinha.
  }
}

export function clearNativeAuthSession(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.CoditNative?.clearAuthSession?.();
  } catch {
    // noop
  }
}

export function showNativeRichNotification(
  payload: NativeRichNotificationPayload,
): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.CoditNative?.showRichNotification !== "function"
  ) {
    return false;
  }
  try {
    window.CoditNative.showRichNotification(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function dismissNativeNotificationTag(
  tag: string | null | undefined,
): void {
  if (!tag || typeof window === "undefined") {
    return;
  }
  try {
    window.CoditNative?.dismissNotificationTag?.(tag);
  } catch {
    // noop
  }
}

export function startOrUpdateNativeCallNotification(
  payload: NativeOngoingCallPayload,
): void {
  if (
    typeof window === "undefined" ||
    typeof window.CoditNative?.startOrUpdateCallNotification !== "function"
  ) {
    return;
  }
  try {
    window.CoditNative.startOrUpdateCallNotification(JSON.stringify(payload));
  } catch {
    // noop
  }
}

export function stopNativeCallNotification(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.CoditNative?.stopCallNotification?.();
  } catch {
    // noop
  }
}

export function consumeNativePendingNavigationHref(): string | null {
  if (
    typeof window === "undefined" ||
    typeof window.CoditNative?.consumePendingNavigationHref !== "function"
  ) {
    return null;
  }
  try {
    const href = window.CoditNative.consumePendingNavigationHref();
    return typeof href === "string" && href.trim().length > 0
      ? href.trim()
      : null;
  } catch {
    return null;
  }
}

/** Conversa em que a pessoa tocou em "Atender" na notificação; só entrega uma vez. */
export function consumeNativePendingCallAnswer(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.CoditNative?.consumePendingCallAnswer?.() || null;
  } catch {
    return null;
  }
}

/** `false` fora do Android ou com o Codit já em "Sem restrições". */
export function isNativeBatteryRestricted(): boolean {
  try {
    return window.CoditNative?.isBatteryUnrestricted?.() === false;
  } catch {
    return false;
  }
}

export function openNativeAppSettings(): void {
  try {
    window.CoditNative?.openAppSettings?.();
  } catch {
    // Aparelho sem essa tela.
  }
}
