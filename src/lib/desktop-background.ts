// Desktop em segundo plano: contraparte de `src-tauri/src/background.rs`.

import { isTauriDesktop } from "@/lib/desktop-updater";

const CLOSE_TO_TRAY_KEY = "codit:close-to-tray";
const TRAY_NOTICE_KEY = "codit:tray-notice-shown";

export interface DesktopCallAlertAction {
  action: "open" | "answer" | "decline";
  conversationId: string;
}

function readFlag(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem armazenamento, vale só até o app fechar.
  }
}

async function invokeDesktop(
  command: string,
  args: Record<string, unknown>,
): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke(command, args);
}

export function isCloseToTrayEnabled(): boolean {
  return readFlag(CLOSE_TO_TRAY_KEY) !== "off";
}

export async function setCloseToTray(enabled: boolean): Promise<void> {
  writeFlag(CLOSE_TO_TRAY_KEY, enabled ? "on" : "off");
  await invokeDesktop("set_close_to_tray", { enabled });
}

/** Aplica o idioma e a preferência deste aparelho; explica a bandeja na primeira vez. */
export async function startDesktopBackground({
  notice,
  menu,
}: {
  notice: { title: string; body: string };
  menu: { open: string; quit: string };
}): Promise<() => void> {
  if (!isTauriDesktop()) {
    return () => undefined;
  }
  await invokeDesktop("set_tray_labels", menu);
  await invokeDesktop("set_close_to_tray", { enabled: isCloseToTrayEnabled() });
  const { listen } = await import("@tauri-apps/api/event");
  return listen("codit:hidden-to-tray", () => {
    if (readFlag(TRAY_NOTICE_KEY)) {
      return;
    }
    writeFlag(TRAY_NOTICE_KEY, "1");
    void import("@tauri-apps/plugin-notification")
      .then(({ sendNotification }) => sendNotification(notice))
      .catch(() => undefined);
  });
}

/** Aviso fora da janela com Atender e Recusar. */
export function showDesktopCallAlert(alert: {
  title: string;
  body: string;
  conversationId: string;
}): Promise<void> {
  return invokeDesktop("show_call_alert", alert);
}

export async function listenToDesktopCallAlert(
  onAction: (detail: DesktopCallAlertAction) => void,
): Promise<() => void> {
  if (!isTauriDesktop()) {
    return () => undefined;
  }
  const { listen } = await import("@tauri-apps/api/event");
  return listen<DesktopCallAlertAction>("codit:call-alert", ({ payload }) =>
    onAction(payload),
  );
}
