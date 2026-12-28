import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { ySyncAnnotation } from "y-codemirror.next";

/** Onde está o cursor da pessoa neste arquivo, ou `null` se ela está em outro. */
export function findPeerCursor(awareness: Awareness, yText: Y.Text, userId: string): number | null {
  if (!yText.doc) return null;
  for (const [clientId, state] of awareness.getStates()) {
    const head = state.cursor?.head;
    if (clientId === awareness.clientID || state.user?.userId !== userId || !head) continue;
    const position = Y.createAbsolutePositionFromRelativePosition(head, yText.doc);
    if (position?.type === yText) return position.index;
  }
  return null;
}

/** Leva a tela até o cursor do colega; qualquer gesto de quem segue devolve o controle. */
export function followPeer(options: {
  awareness: Awareness;
  yText: Y.Text;
  userId: string;
  onStop: () => void;
}) {
  const { awareness, yText, userId, onStop } = options;
  return ViewPlugin.fromClass(
    class {
      private frame = 0;
      private lastHead: number | null = null;

      constructor(private readonly view: EditorView) {
        awareness.on("change", this.schedule);
        this.schedule();
      }

      // O editor não aceita mudanças enquanto aplica outra: espera o próximo quadro.
      private schedule = () => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => {
          const head = findPeerCursor(awareness, yText, userId);
          if (head === null || head === this.lastHead || head > this.view.state.doc.length) return;
          this.lastHead = head;
          this.view.dispatch({ effects: EditorView.scrollIntoView(head, { y: "center" }) });
        });
      };

      update(update: ViewUpdate) {
        if (!update.docChanged) return;
        if (update.transactions.some((tr) => tr.docChanged && !tr.annotation(ySyncAnnotation))) {
          queueMicrotask(onStop);
          return;
        }
        // O cursor do colega costuma chegar antes do texto em que ele está.
        this.schedule();
      }

      destroy() {
        cancelAnimationFrame(this.frame);
        awareness.off("change", this.schedule);
      }
    },
    { eventHandlers: { mousedown: onStop, wheel: onStop, touchmove: onStop } },
  );
}
