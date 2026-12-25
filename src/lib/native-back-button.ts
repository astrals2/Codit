import { isCapacitorAndroid } from "@/lib/app-updater";

export interface BackButtonActions {
  /** Fecha o que estiver aberto por cima da tela; `false` se não há nada. */
  closeTopDialog: () => boolean;
  goBack: () => void;
  minimize: () => void;
}

export function handleBackButton(
  canGoBack: boolean,
  { closeTopDialog, goBack, minimize }: BackButtonActions,
): void {
  if (closeTopDialog()) {
    return;
  }
  if (canGoBack) {
    goBack();
  } else {
    minimize();
  }
}

/**
 * Sem ouvinte, o Capacitor engole o Voltar na primeira tela e a pessoa não sai do
 * app por ele. Minimizar mantém a chamada e os avisos funcionando.
 */
export async function listenToBackButton(
  closeTopDialog: () => boolean,
): Promise<() => void> {
  if (!isCapacitorAndroid()) {
    return () => {};
  }
  const { App } = await import("@capacitor/app");
  const handle = await App.addListener("backButton", ({ canGoBack }) =>
    handleBackButton(canGoBack, {
      closeTopDialog,
      goBack: () => window.history.back(),
      minimize: () => void App.minimizeApp(),
    }),
  );
  return () => void handle.remove();
}
