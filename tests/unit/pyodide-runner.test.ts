import { afterEach, describe, expect, it, vi } from "vitest";
import { LESSON_RUNNER_SOURCE } from "@/modules/learning/assert-runner";
import {
  PYODIDE_BOOTSTRAP_ERROR_MESSAGE,
  PYODIDE_EXECUTION_TIMEOUT_MS,
  PYODIDE_MAX_OUTPUT_BYTES,
  PYODIDE_SANDBOX_SOURCE,
  PYODIDE_SLEEP_BUDGET_MS,
  runPythonCode,
  runPythonLessonAssertions,
  truncateOutputToByteLimit,
  type PyodideLoadProgress,
  type PyodideWorkerLike,
  type RunPythonProgramOptions,
} from "@/modules/sandbox/pyodide-runner";

class FakeWorker implements PyodideWorkerLike {
  terminated = false;
  postedMessages: unknown[] = [];
  private listeners: Record<
    "message" | "error",
    Set<(event: MessageEvent | ErrorEvent) => void>
  > = {
    message: new Set(),
    error: new Set(),
  };

  constructor(
    private readonly onPost?: (msg: Record<string, unknown>, worker: FakeWorker) => void,
  ) {}

  postMessage(message: unknown): void {
    this.postedMessages.push(message);
    if (this.onPost && message && typeof message === "object") {
      this.onPost(message as Record<string, unknown>, this);
    }
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(
    type: "message" | "error",
    listener: (event: MessageEvent | ErrorEvent) => void,
  ): void {
    this.listeners[type].add(listener);
  }

  removeEventListener(
    type: "message" | "error",
    listener: (event: MessageEvent | ErrorEvent) => void,
  ): void {
    this.listeners[type].delete(listener);
  }

  emitMessage(data: unknown): void {
    const event = { data } as MessageEvent;
    for (const listener of this.listeners.message) {
      listener(event);
    }
  }
}

describe("pyodide-runner (Web Worker + watchdog 5s RN-202)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("terminates worker in 5s when Python code enters an infinite loop (RN-202)", async () => {
    vi.useFakeTimers();
    let createdWorker: FakeWorker | null = null;
    const stages: PyodideLoadProgress[] = [];

    const promise = runPythonCode("while True:\n    pass", {
      onProgress: (p) => stages.push(p),
      workerFactory: () => {
        createdWorker = new FakeWorker((msg, worker) => {
          worker.emitMessage({
            type: "progress",
            runId: msg.runId,
            stage: "running",
            percent: 100,
            label: "Executando código Python...",
          });
          // Simula loop infinito: nunca envia resposta final.
        });
        return createdWorker;
      },
    });

    expect(PYODIDE_EXECUTION_TIMEOUT_MS).toBe(5000);
    expect(createdWorker).not.toBeNull();
    expect(createdWorker!.terminated).toBe(false);

    await vi.advanceTimersByTimeAsync(4999);
    expect(createdWorker!.terminated).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;

    expect(createdWorker!.terminated).toBe(true);
    expect(result.timedOut).toBe(true);
    expect(result.executionMs).toBe(5000);
    expect(result.runtimeError).toContain("5s");
    expect(stages.some((s) => s.stage === "error")).toBe(true);
  });

  function startProgram(options: RunPythonProgramOptions = {}) {
    vi.useFakeTimers();
    let worker!: FakeWorker;
    const result = runPythonCode("código", {
      ...options,
      workerFactory: () => {
        worker = new FakeWorker();
        return worker;
      },
    });
    const { runId } = worker.postedMessages[0] as { runId: string };
    worker.emitMessage({ type: "progress", runId, stage: "running", percent: 100, label: "" });
    const emit = (type: string, value: unknown) =>
      worker.emitMessage({ source: PYODIDE_SANDBOX_SOURCE, runId, type, value });
    return { worker, runId, emit, result };
  }

  it("mostra o que já saiu, ao vivo e quando o tempo acaba", async () => {
    const onOutput = vi.fn();
    const { emit, result } = startProgram({ onOutput });
    emit("output", "um\n");
    emit("output", "\u001b[31mdois\u001b[m\n");
    await vi.advanceTimersByTimeAsync(50);
    expect(onOutput.mock.calls).toEqual([["um\ndois\n"]]);
    await vi.advanceTimersByTimeAsync(PYODIDE_EXECUTION_TIMEOUT_MS);
    expect(await result).toMatchObject({ timedOut: true, stdout: "um\ndois\n" });
  });

  it("time.sleep não conta como laço infinito, até o limite", async () => {
    const { worker, emit, result } = startProgram();
    emit("sleep", 10_000);
    await vi.advanceTimersByTimeAsync(14_900);
    expect(worker.terminated).toBe(false);
    emit("sleep", 3_600_000);
    await vi.advanceTimersByTimeAsync(PYODIDE_SLEEP_BUDGET_MS - 10_000 + 100);
    expect(await result).toMatchObject({ timedOut: true });
  });

  it("devolve a pergunta do input() e aproveita o interpretador", async () => {
    const { worker, runId, emit, result } = startProgram({ answers: ["Ana"], seed: 3 });
    expect(worker.postedMessages[0]).toMatchObject({ answers: ["Ana"], seed: 3, live: true });
    emit("output", "Idade: ");
    emit("input", "Idade: ");
    worker.emitMessage({
      source: PYODIDE_SANDBOX_SOURCE,
      runId,
      stdout: "Idade: ",
      stderr: "",
      executionMs: 2,
      runtimeError: null,
      question: "Idade: ",
    });
    expect(await result).toMatchObject({ question: "Idade: ", runtimeError: null });
    expect(worker.terminated).toBe(false);
  });

  it("se o programa engolir a pausa, devolve a pergunta e troca o interpretador", async () => {
    const { worker, emit, result } = startProgram({ answers: [] });
    emit("output", "Idade: ");
    emit("input", "Idade: ");
    await vi.advanceTimersByTimeAsync(400);
    expect(await result).toMatchObject({ question: "Idade: ", stdout: "Idade: ", timedOut: false });
    expect(worker.terminated).toBe(true);
  });

  it("parar o programa guarda o que já saiu", async () => {
    const controller = new AbortController();
    const { worker, emit, result } = startProgram({ signal: controller.signal });
    emit("output", "1\n");
    controller.abort();
    expect(await result).toMatchObject({
      stdout: "1\n",
      stderr: "Programa interrompido.",
      runtimeError: null,
    });
    expect(worker.terminated).toBe(true);
  });

  it("troca o interpretador que quebrou", async () => {
    const { worker, runId, result } = startProgram();
    worker.emitMessage({
      source: PYODIDE_SANDBOX_SOURCE,
      runId,
      stdout: "",
      stderr: "fatal",
      executionMs: 2,
      runtimeError: "fatal",
      crashed: true,
    });
    await result;
    expect(worker.terminated).toBe(true);
  });

  it("truncates stdout/stderr strictly at 16 KB max", async () => {
    const hugeStdout = "A".repeat(PYODIDE_MAX_OUTPUT_BYTES + 2048);

    const result = await runPythonCode('print("A" * 20000)', {
      workerFactory: () =>
        new FakeWorker((msg, worker) => {
          worker.emitMessage({
            source: PYODIDE_SANDBOX_SOURCE,
            runId: msg.runId,
            stdout: hugeStdout,
            stderr: "",
            truncated: false,
            executionMs: 12,
            runtimeError: null,
          });
        }),
    });

    expect(result.timedOut).toBe(false);
    expect(result.truncated).toBe(true);
    expect(new TextEncoder().encode(result.stdout).byteLength).toBeLessThanOrEqual(
      PYODIDE_MAX_OUTPUT_BYTES,
    );
  });

  it("reuses AssertRunSummary contract and emits progress stages for Python lessons", async () => {
    const progressEvents: PyodideLoadProgress[] = [];

    const summary = await runPythonLessonAssertions(
      "def dobro(n):\n    return n * 2",
      [
        {
          id: "c1",
          label: "dobro(4) == 8",
          expression: "dobro(4)",
          expected: 8,
        },
      ],
      {
        onProgress: (p) => progressEvents.push(p),
        workerFactory: () =>
          new FakeWorker((msg, worker) => {
            worker.emitMessage({
              type: "progress",
              runId: msg.runId,
              stage: "downloading",
              percent: 25,
              label: "Baixando runtime Python (Pyodide)...",
            });
            worker.emitMessage({
              type: "progress",
              runId: msg.runId,
              stage: "running",
              percent: 100,
              label: "Executando testes em Python...",
            });
            worker.emitMessage({
              source: LESSON_RUNNER_SOURCE,
              runId: msg.runId,
              executionMs: 18,
              runtimeError: null,
              consoleLines: ["ok"],
              results: [
                {
                  id: "c1",
                  label: "dobro(4) == 8",
                  expression: "dobro(4)",
                  passed: true,
                  expectedFormatted: "8",
                  actualFormatted: "8",
                },
              ],
            });
          }),
      },
    );

    expect(summary.passed).toBe(true);
    expect(summary.passedCount).toBe(1);
    expect(summary.totalCount).toBe(1);
    expect(progressEvents.map((e) => e.stage)).toEqual([
      "downloading",
      "running",
    ]);
  });

  it("truncateOutputToByteLimit respects UTF-8 byte length", () => {
    const sample = "é".repeat(10_000); // 20_000 bytes em UTF-8
    const out = truncateOutputToByteLimit(sample, 16 * 1024);
    expect(out.truncated).toBe(true);
    expect(new TextEncoder().encode(out.text).byteLength).toBeLessThanOrEqual(
      16 * 1024,
    );
  });

  it("does not time out at 5s while Python environment is still bootstrapping", async () => {
    vi.useFakeTimers();
    let workerRef: FakeWorker | null = null;
    let capturedRunId = "";

    const promise = runPythonCode('print("oi")', {
      timeoutMs: 5000,
      bootstrapTimeoutMs: 20000,
      workerFactory: () => {
        workerRef = new FakeWorker((msg) => {
          capturedRunId = String(msg.runId);
        });
        return workerRef;
      },
    });

    // Passam 10s (> 5s de execução) antes mesmo de o worker responder
    await vi.advanceTimersByTimeAsync(10000);
    expect(workerRef!.terminated).toBe(false);

    workerRef!.emitMessage({
      type: "progress",
      runId: capturedRunId,
      stage: "running",
      percent: 100,
      label: "Executando código Python...",
    });
    workerRef!.emitMessage({
      source: PYODIDE_SANDBOX_SOURCE,
      runId: capturedRunId,
      stdout: "oi\n",
      stderr: "",
      truncated: false,
      executionMs: 15,
      runtimeError: null,
    });

    const result = await promise;
    expect(result.timedOut).toBe(false);
    expect(result.bootstrapError).toBe(false);
    expect(result.stdout).toBe("oi\n");
  });

  it("returns dedicated bootstrapError when Python initialization times out", async () => {
    vi.useFakeTimers();
    let workerRef: FakeWorker | null = null;

    const promise = runPythonCode('print("oi")', {
      timeoutMs: 5000,
      bootstrapTimeoutMs: 12000,
      workerFactory: () => {
        workerRef = new FakeWorker();
        return workerRef;
      },
    });

    await vi.advanceTimersByTimeAsync(12000);
    const result = await promise;

    expect(workerRef!.terminated).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(result.bootstrapError).toBe(true);
    expect(result.runtimeError).toBe(PYODIDE_BOOTSTRAP_ERROR_MESSAGE);
  });

  it("returns dedicated bootstrap message when lesson assertions bootstrap times out", async () => {
    vi.useFakeTimers();
    let workerRef: FakeWorker | null = null;

    const promise = runPythonLessonAssertions(
      "x = 1",
      [{ id: "c1", label: "x == 1", expression: "x", expected: 1 }],
      {
        timeoutMs: 5000,
        bootstrapTimeoutMs: 10000,
        workerFactory: () => {
          workerRef = new FakeWorker();
          return workerRef;
        },
      },
    );

    await vi.advanceTimersByTimeAsync(10000);
    const summary = await promise;

    expect(workerRef!.terminated).toBe(true);
    expect(summary.timedOut).toBe(false);
    expect(summary.passed).toBe(false);
    expect(summary.runtimeError).toBe(PYODIDE_BOOTSTRAP_ERROR_MESSAGE);
  });
});
