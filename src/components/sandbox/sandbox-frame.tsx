"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type IframeHTMLAttributes,
} from "react";
import { loadSandboxDocument } from "@/modules/sandbox/sandbox-origin";

export interface SandboxFrameProps
  extends Omit<IframeHTMLAttributes<HTMLIFrameElement>, "src" | "srcDoc" | "sandbox"> {
  /** Documento completo a renderizar no sandbox isolado. */
  html: string;
}

/** `<iframe sandbox="allow-scripts">` na página isolada do código dos alunos (SEC-02). */
export const SandboxFrame = forwardRef<HTMLIFrameElement, SandboxFrameProps>(
  function SandboxFrame({ html, title, ...rest }, forwardedRef) {
    const innerRef = useRef<HTMLIFrameElement | null>(null);
    useImperativeHandle(forwardedRef, () => innerRef.current as HTMLIFrameElement);

    useEffect(() => {
      if (!innerRef.current) return undefined;
      return loadSandboxDocument(innerRef.current, html);
    }, [html]);

    return (
      <iframe
        ref={innerRef}
        title={title}
        sandbox="allow-scripts"
        {...rest}
      />
    );
  },
);
