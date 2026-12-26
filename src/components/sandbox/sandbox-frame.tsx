"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type IframeHTMLAttributes,
} from "react";
import {
  parseSandboxReplayMessage,
  withSandboxReplay,
  type SandboxReplay,
} from "@/modules/sandbox/guest";
import { loadSandboxDocument, resolveSandboxHosts } from "@/modules/sandbox/sandbox-origin";

export interface SandboxFrameProps
  extends Omit<IframeHTMLAttributes<HTMLIFrameElement>, "src" | "srcDoc" | "sandbox"> {
  /**
   * Documento completo a renderizar no sandbox isolado. Muda a cada execução; vazio
   * enquanto o próximo é montado, e até lá o atual continua na tela.
   */
  html: string;
  /**
   * Muda quando a pessoa manda executar. Enquanto é a mesma, uma nova execução
   * (a prévia automática) reaproveita as respostas já dadas a `prompt()` e afins.
   */
  dialogSession?: number | undefined;
  /** O documento vai rodar de novo com a resposta que a pessoa deu. */
  onRestart?: (() => void) | undefined;
  /** O documento chegou ao iframe: o que travar daqui em diante é o código. */
  onDelivered?: (() => void) | undefined;
}

interface FrameRun {
  html: string;
  dialogSession: number | undefined;
  /** Identifica o iframe: um novo por execução, sem criar histórico de navegação. */
  serial: number;
  document: string;
  replay: SandboxReplay | null;
  refocus: boolean;
}

function startRun(
  html: string,
  dialogSession: number | undefined,
  replay: SandboxReplay | null,
  serial: number,
): FrameRun {
  return {
    html,
    dialogSession,
    serial,
    replay,
    document: withSandboxReplay(html, replay),
    refocus: false,
  };
}

/** Execução pedida pela pessoa: pergunta tudo de novo, mas mantém o `localStorage`. */
function withoutAnswers(replay: SandboxReplay | null): SandboxReplay | null {
  return replay && { ...replay, seed: null, answers: [] };
}

/** `<iframe sandbox="allow-scripts">` na página isolada do código dos alunos (SEC-02). */
export const SandboxFrame = forwardRef<HTMLIFrameElement, SandboxFrameProps>(
  function SandboxFrame(
    { html, title, dialogSession, onRestart, onDelivered, ...rest },
    forwardedRef,
  ) {
    const innerRef = useRef<HTMLIFrameElement | null>(null);
    useImperativeHandle(forwardedRef, () => innerRef.current as HTMLIFrameElement);

    const [run, setRun] = useState(() => startRun(html, dialogSession, null, 0));
    if (html && (run.html !== html || run.dialogSession !== dialogSession)) {
      const replay = run.dialogSession === dialogSession ? run.replay : withoutAnswers(run.replay);
      setRun(startRun(html, dialogSession, replay, run.serial + 1));
    }

    const callbacksRef = useRef({ onRestart, onDelivered });
    useEffect(() => {
      callbacksRef.current = { onRestart, onDelivered };
    });

    useEffect(() => {
      function handleMessage(event: MessageEvent) {
        const iframe = innerRef.current;
        if (!iframe || event.source !== iframe.contentWindow) return;
        const message = parseSandboxReplayMessage(event.data);
        if (!message) return;
        const refocus = document.activeElement === iframe;
        if (message.restart) callbacksRef.current.onRestart?.();
        setRun((current) =>
          message.restart
            ? {
                ...startRun(current.html, current.dialogSession, message.replay, current.serial + 1),
                refocus,
              }
            : { ...current, replay: message.replay },
        );
      }

      window.addEventListener("message", handleMessage);
      return () => window.removeEventListener("message", handleMessage);
    }, []);

    const { document: frameDocument, serial, refocus } = run;
    useEffect(() => {
      const iframe = innerRef.current;
      if (!iframe || !frameDocument) return undefined;
      if (refocus) iframe.focus();
      return loadSandboxDocument(iframe, frameDocument, resolveSandboxHosts(), () =>
        callbacksRef.current.onDelivered?.(),
      );
    }, [frameDocument, serial, refocus]);

    return (
      <iframe
        key={serial}
        ref={innerRef}
        title={title}
        sandbox="allow-scripts"
        {...rest}
      />
    );
  },
);
