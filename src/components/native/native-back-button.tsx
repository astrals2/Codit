"use client";

import { useEffect } from "react";
import { closeTopDialog } from "@/hooks/use-dialog-a11y";
import { listenToBackButton } from "@/lib/native-back-button";

/** Voltar do Android: fecha o que está aberto, volta uma tela ou minimiza o app. */
export function NativeBackButton() {
  useEffect(() => {
    const listening = listenToBackButton(closeTopDialog).catch(
      () => () => undefined,
    );
    return () => void listening.then((stop) => stop());
  }, []);
  return null;
}
