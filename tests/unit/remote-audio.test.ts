import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  followOutputDevice,
  keepAudioPlaying,
  keepContextRunning,
} from "@/modules/messaging/voice-call/remote-audio";

class FakeAudioElement extends EventTarget {
  paused = true;
  blocked = false;
  plays = 0;

  async play() {
    this.plays += 1;
    if (this.blocked) {
      throw new DOMException("no gesture", "NotAllowedError");
    }
    this.paused = false;
  }

  /** O sistema parou o som (ligação do celular, foco de áudio). */
  interrupt() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
}

class FakeOutputs extends EventTarget {
  constructor(private ids: string[]) {
    super();
  }

  change(ids: string[]) {
    this.ids = ids;
    this.dispatchEvent(new Event("devicechange"));
  }

  enumerateDevices = async () =>
    this.ids.map((deviceId) => ({ kind: "audiooutput", deviceId }));
}

let page: EventTarget & { hidden: boolean };

describe("áudio dos amigos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", page);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("toca assim que a pessoa interage, se o navegador barrou antes", async () => {
    const element = new FakeAudioElement();
    element.blocked = true;
    const stop = keepAudioPlaying(element as unknown as HTMLAudioElement);
    await vi.advanceTimersByTimeAsync(0);
    expect(element.paused).toBe(true);

    element.blocked = false;
    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(0);
    expect(element.paused).toBe(false);
    stop();
  });

  it("volta a tocar depois de pausado pelo sistema", async () => {
    const element = new FakeAudioElement();
    const stop = keepAudioPlaying(element as unknown as HTMLAudioElement);
    element.interrupt();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(element.paused).toBe(false);

    element.blocked = true;
    element.interrupt();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(element.paused).toBe(true);
    element.blocked = false;
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(element.paused).toBe(false);

    stop();
    element.interrupt();
    await vi.advanceTimersByTimeAsync(5_000);
    window.dispatchEvent(new Event("pointerdown"));
    expect(element.paused).toBe(true);
  });

  it("retoma o amplificador suspenso", async () => {
    const context = Object.assign(new EventTarget(), {
      state: "suspended",
      resume: vi.fn(async () => {
        context.state = "running";
      }),
    });
    const stop = keepContextRunning(context as unknown as AudioContext);
    expect(context.resume).toHaveBeenCalledTimes(1);
    context.state = "interrupted";
    context.dispatchEvent(new Event("statechange"));
    expect(context.state).toBe("running");
    stop();
  });

  it("usa a saída padrão enquanto o fone escolhido está fora", async () => {
    const outputs = new FakeOutputs(["Caixa", "Fone"]);
    vi.stubGlobal("navigator", { mediaDevices: outputs });
    const setSinkId = vi.fn<(deviceId: string) => Promise<void>>(
      async () => undefined,
    );
    const stop = followOutputDevice({ setSinkId }, "Fone");
    await vi.advanceTimersByTimeAsync(0);
    expect(setSinkId).toHaveBeenLastCalledWith("Fone");

    outputs.change(["Caixa"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(setSinkId).toHaveBeenLastCalledWith("");

    outputs.change(["Caixa", "Fone"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(setSinkId).toHaveBeenLastCalledWith("Fone");

    stop();
    const calls = setSinkId.mock.calls.length;
    outputs.change(["Caixa"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(setSinkId).toHaveBeenCalledTimes(calls);
  });

  it("cai para a saída padrão se a escolhida recusar", async () => {
    vi.stubGlobal("navigator", { mediaDevices: new FakeOutputs(["Fone"]) });
    const setSinkId = vi.fn(async (deviceId: string) => {
      if (deviceId) {
        throw new DOMException("gone", "NotFoundError");
      }
    });
    const stop = followOutputDevice({ setSinkId }, "Fone");
    await vi.advanceTimersByTimeAsync(0);
    expect(setSinkId.mock.calls).toEqual([["Fone"], [""]]);
    stop();
  });
});
