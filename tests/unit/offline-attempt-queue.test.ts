import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  countOfflineAttempts,
  discardOfflineAttempt,
  enqueueOfflineAttempt,
  flushOfflineAttempts,
  MAX_QUEUED_ATTEMPTS,
} from "@/modules/learning/offline-attempt-queue";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, value),
  };
}

const LESSON_ID = "5f0f9f3e-7c4a-4a6e-9a55-2f4b8d1a0c11";
const attempt = (code: string) => ({
  lessonId: LESSON_ID,
  code,
  passed: true,
  passedCases: 3,
  totalCases: 3,
  executionMs: 10,
  hintLevelUsed: 0,
});

describe("offline-attempt-queue", () => {
  let storage: Storage;
  beforeEach(() => {
    storage = memoryStorage();
  });

  it("enfileira e conta por usuário", () => {
    enqueueOfflineAttempt("u1", attempt("a"), storage);
    enqueueOfflineAttempt("u2", attempt("b"), storage);
    expect(countOfflineAttempts("u1", storage)).toBe(1);
    expect(countOfflineAttempts("u2", storage)).toBe(1);
  });

  it("limita o tamanho da fila", () => {
    for (let i = 0; i < MAX_QUEUED_ATTEMPTS + 5; i += 1) {
      enqueueOfflineAttempt("u1", attempt(`c${i}`), storage);
    }
    expect(countOfflineAttempts("u1", storage)).toBe(MAX_QUEUED_ATTEMPTS);
  });

  it("reenvia em ordem e esvazia a fila do usuário", async () => {
    enqueueOfflineAttempt("u1", attempt("a"), storage);
    enqueueOfflineAttempt("u1", attempt("b"), storage);
    enqueueOfflineAttempt("u2", attempt("x"), storage);
    const send = vi.fn().mockResolvedValue({});
    expect(await flushOfflineAttempts("u1", send, storage)).toBe(2);
    expect(send.mock.calls.map((c) => c[0].code)).toEqual(["a", "b"]);
    expect(countOfflineAttempts("u1", storage)).toBe(0);
    expect(countOfflineAttempts("u2", storage)).toBe(1);
  });

  it("para no primeiro erro e mantém o resto", async () => {
    enqueueOfflineAttempt("u1", attempt("a"), storage);
    enqueueOfflineAttempt("u1", attempt("b"), storage);
    const send = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("rede"));
    expect(await flushOfflineAttempts("u1", send, storage)).toBe(1);
    expect(countOfflineAttempts("u1", storage)).toBe(1);
  });

  it("ignora conteúdo corrompido", () => {
    storage.setItem("codit:offline-lesson-attempts:v1", "{nope");
    expect(countOfflineAttempts("u1", storage)).toBe(0);
  });
});

describe("offline-attempt-queue: falhas", () => {
  it("descarta erro definitivo e segue para a próxima", async () => {
    const storage = memoryStorageForFailures();
    enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    enqueueOfflineAttempt("u1", attemptForFailures("b"), storage);
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("lição removida"))
      .mockResolvedValueOnce({});
    const sent = await flushOfflineAttempts("u1", send, storage, {
      isPermanentError: () => true,
    });
    expect(sent).toBe(1);
    expect(countOfflineAttempts("u1", storage)).toBe(0);
  });

  it("descarta a tentativa após 3 falhas transitórias", async () => {
    const storage = memoryStorageForFailures();
    enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    const send = vi.fn().mockRejectedValue(new Error("rede"));
    await flushOfflineAttempts("u1", send, storage);
    await flushOfflineAttempts("u1", send, storage);
    expect(countOfflineAttempts("u1", storage)).toBe(1);
    await flushOfflineAttempts("u1", send, storage);
    expect(countOfflineAttempts("u1", storage)).toBe(0);
  });

  it("falha temporária não gasta tentativas: o resultado espera o servidor voltar", async () => {
    const storage = memoryStorageForFailures();
    enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    const send = vi.fn().mockRejectedValue(new Error("Espere alguns minutos"));
    for (let i = 0; i < 6; i += 1) {
      await flushOfflineAttempts("u1", send, storage, {
        isTemporaryError: () => true,
      });
    }
    expect(countOfflineAttempts("u1", storage)).toBe(1);
    send.mockResolvedValue({});
    expect(await flushOfflineAttempts("u1", send, storage)).toBe(1);
  });

  it("não perde o que entra na fila durante o envio", async () => {
    const storage = memoryStorageForFailures();
    enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    const send = vi.fn(async () => {
      if (send.mock.calls.length === 1)
        enqueueOfflineAttempt("u1", attemptForFailures("b"), storage);
    });
    expect(await flushOfflineAttempts("u1", send, storage)).toBe(1);
    expect(countOfflineAttempts("u1", storage)).toBe(1);
    expect(await flushOfflineAttempts("u1", send, storage)).toBe(1);
    expect(countOfflineAttempts("u1", storage)).toBe(0);
  });

  it("dois envios ao mesmo tempo não mandam a tentativa em dobro", async () => {
    const storage = memoryStorageForFailures();
    enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    const send = vi.fn(() => new Promise((resolve) => setTimeout(resolve, 5)));
    const results = await Promise.all([
      flushOfflineAttempts("u1", send, storage),
      flushOfflineAttempts("u1", send, storage),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.reduce((sum, sent) => sum + sent, 0)).toBe(1);
  });

  it("remove da fila só a tentativa já salva por outro caminho", () => {
    const storage = memoryStorageForFailures();
    const first = enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    enqueueOfflineAttempt("u1", attemptForFailures("a"), storage);
    discardOfflineAttempt("u2", first, storage);
    expect(countOfflineAttempts("u1", storage)).toBe(2);
    discardOfflineAttempt("u1", first, storage);
    expect(countOfflineAttempts("u1", storage)).toBe(1);
  });
});

function memoryStorageForFailures(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, value),
  };
}

function attemptForFailures(code: string) {
  return {
    lessonId: "5f0f9f3e-7c4a-4a6e-9a55-2f4b8d1a0c11",
    code,
    passed: false,
    passedCases: 0,
    totalCases: 1,
    executionMs: 1,
    hintLevelUsed: 0,
  };
}
