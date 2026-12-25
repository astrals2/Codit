import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startIncomingRing } from "@/modules/messaging/voice-call/incoming-ring";
import {
  handleDesktopCallAlert,
  handleNativeCallAction,
} from "@/modules/messaging/voice-call/use-native-call-actions";
import { startIncomingCallRingtone } from "@/modules/messaging/webrtc-media";

vi.mock("@/modules/messaging/webrtc-media", () => ({
  startIncomingCallRingtone: vi.fn(),
}));

const CONV = "aaaaaaaa-0000-4000-8000-00000000000a";

function handlers() {
  return {
    toggleMute: vi.fn(),
    hangUp: vi.fn(),
    open: vi.fn(),
    answerPending: vi.fn(),
    decline: vi.fn(),
  };
}

describe("botões do aviso de chamada no desktop", () => {
  function setup(ringing: boolean) {
    const actions = {
      isRinging: vi.fn((id: string) => ringing && id === CONV),
      open: vi.fn(),
      answer: vi.fn(),
      decline: vi.fn(),
    };
    return actions;
  }

  it("atende e recusa enquanto a chamada toca", () => {
    const actions = setup(true);
    handleDesktopCallAlert({ action: "answer", conversationId: CONV }, actions);
    handleDesktopCallAlert(
      { action: "decline", conversationId: CONV },
      actions,
    );
    expect(actions.answer).toHaveBeenCalledWith(CONV);
    expect(actions.decline).toHaveBeenCalledWith(CONV);
    expect(actions.open).not.toHaveBeenCalled();
  });

  it("aviso antigo abre a conversa sem entrar nem recusar de novo", () => {
    const actions = setup(false);
    handleDesktopCallAlert({ action: "answer", conversationId: CONV }, actions);
    handleDesktopCallAlert(
      { action: "decline", conversationId: CONV },
      actions,
    );
    expect(actions.answer).not.toHaveBeenCalled();
    expect(actions.decline).not.toHaveBeenCalled();
    expect(actions.open).toHaveBeenCalledTimes(1);
    expect(actions.open).toHaveBeenCalledWith(`/mensagens?c=${CONV}`);
  });
});

describe("botões da chamada na notificação do Android", () => {
  it("recusa a conversa do aviso, mesmo com outra chamada em curso", () => {
    const actions = handlers();
    handleNativeCallAction(
      { action: "decline", conversationId: CONV },
      actions,
      "outra-conversa",
    );
    expect(actions.decline).toHaveBeenCalledWith(CONV);
    expect(actions.hangUp).not.toHaveBeenCalled();
  });

  it("não recusa nada sem saber a conversa", () => {
    const actions = handlers();
    handleNativeCallAction({ action: "decline" }, actions, CONV);
    expect(actions.decline).not.toHaveBeenCalled();
  });

  it("atender só acorda a página: a conversa vem do app, uma vez", () => {
    const actions = handlers();
    handleNativeCallAction(
      { action: "answer", conversationId: CONV },
      actions,
      null,
    );
    expect(actions.answerPending).toHaveBeenCalledTimes(1);
  });

  it("muta e encerra a chamada em curso", () => {
    const actions = handlers();
    handleNativeCallAction({ action: "toggle-mute" }, actions, CONV);
    handleNativeCallAction({ action: "hangup" }, actions, CONV);
    expect(actions.toggleMute).toHaveBeenCalledTimes(1);
    expect(actions.hangUp).toHaveBeenCalledTimes(1);
  });

  it("voltar só abre rotas do próprio app", () => {
    const actions = handlers();
    const open = (linkHref?: string) =>
      handleNativeCallAction({ action: "return", linkHref }, actions, CONV);
    open(`/mensagens?c=${CONV}`);
    open("//evil.example");
    open("/\\evil.example");
    open("https://evil.example");
    open();
    expect(actions.open.mock.calls).toEqual(
      Array.from({ length: 5 }, () => [`/mensagens?c=${CONV}`]),
    );
  });

  it("ignora evento sem ação", () => {
    const actions = handlers();
    handleNativeCallAction(undefined, actions, CONV);
    handleNativeCallAction({}, actions, CONV);
    expect(Object.values(actions).every((fn) => !fn.mock.calls.length)).toBe(
      true,
    );
  });
});

describe("toque de chamada recebida", () => {
  const stopTone = vi.fn();
  const isNotificationShowing = vi.fn();

  function setApp(visibilityState: "visible" | "hidden", isAndroid: boolean) {
    vi.stubGlobal("window", {
      CoditNative: isAndroid
        ? { getInsets: () => "", isNotificationShowing }
        : undefined,
    });
    vi.stubGlobal("document", { visibilityState });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(startIncomingCallRingtone).mockReset().mockReturnValue(stopTone);
    stopTone.mockReset();
    isNotificationShowing.mockReset().mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("toca na hora com o app na tela", () => {
    setApp("visible", true);
    const stop = startIncomingRing(CONV);
    expect(startIncomingCallRingtone).toHaveBeenCalledTimes(1);
    stop();
    expect(stopTone).toHaveBeenCalledTimes(1);
  });

  it("toca na hora com a aba oculta fora do Android", () => {
    setApp("hidden", false);
    startIncomingRing(CONV);
    expect(startIncomingCallRingtone).toHaveBeenCalledTimes(1);
  });

  it("deixa só o aviso do sistema tocando com o app fora da tela", () => {
    setApp("hidden", true);
    startIncomingRing(CONV);
    vi.advanceTimersByTime(60_000);
    expect(isNotificationShowing).toHaveBeenCalledWith(`call:${CONV}`);
    expect(startIncomingCallRingtone).not.toHaveBeenCalled();
  });

  it("toca na hora num app antigo, que não sabe dizer se o aviso apareceu", () => {
    setApp("hidden", true);
    vi.stubGlobal("window", { CoditNative: { getInsets: () => "" } });
    startIncomingRing(CONV);
    expect(startIncomingCallRingtone).toHaveBeenCalledTimes(1);
  });

  it("toca mesmo assim quando o aviso do sistema não aparece", () => {
    setApp("hidden", true);
    isNotificationShowing.mockReturnValue(false);
    const stop = startIncomingRing(CONV);
    vi.advanceTimersByTime(5_000);
    expect(startIncomingCallRingtone).toHaveBeenCalledTimes(1);
    stop();
    expect(stopTone).toHaveBeenCalledTimes(1);
  });

  it("não começa a tocar depois de atendida ou recusada", () => {
    setApp("hidden", true);
    isNotificationShowing.mockReturnValue(false);
    startIncomingRing(CONV)();
    vi.advanceTimersByTime(60_000);
    expect(startIncomingCallRingtone).not.toHaveBeenCalled();
  });
});
