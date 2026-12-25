import { isTauriDesktop } from "@/lib/desktop-updater";

/**
 * A pessoa está com o app na frente? No desktop vale o foco: com a janela
 * minimizada ou coberta, a página pode continuar se achando à vista.
 */
export function isAppInFront(): boolean {
  return (
    document.visibilityState === "visible" &&
    (!isTauriDesktop() || document.hasFocus())
  );
}

/** Chama `onFront` sempre que o app volta para a frente. */
export function onAppInFront(onFront: () => void): () => void {
  const check = () => {
    if (isAppInFront()) {
      onFront();
    }
  };
  const isDesktop = isTauriDesktop();
  document.addEventListener("visibilitychange", check);
  if (isDesktop) {
    window.addEventListener("focus", check);
  }
  return () => {
    document.removeEventListener("visibilitychange", check);
    if (isDesktop) {
      window.removeEventListener("focus", check);
    }
  };
}
