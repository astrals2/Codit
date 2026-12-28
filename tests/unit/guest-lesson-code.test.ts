import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeGuestLessonCode,
  GUEST_LESSON_CODE_TTL_MS,
  saveGuestLessonCode,
} from "@/modules/learning/guest-lesson-code";

describe("código do visitante na lição", () => {
  const data = new Map<string, string>();

  beforeEach(() => {
    data.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
        removeItem: (key: string) => void data.delete(key),
      },
    });
  });

  it("volta uma única vez para a mesma lição", () => {
    saveGuestLessonCode("pp-variaveis", "let a = 1;", 10);
    expect(consumeGuestLessonCode("pp-variaveis", 20)).toBe("let a = 1;");
    expect(consumeGuestLessonCode("pp-variaveis", 30)).toBeNull();
  });

  it("não aparece em outra lição, mas espera a certa", () => {
    saveGuestLessonCode("pp-variaveis", "let a = 1;", 10);
    expect(consumeGuestLessonCode("pp-lacos", 20)).toBeNull();
    expect(consumeGuestLessonCode("pp-variaveis", 30)).toBe("let a = 1;");
  });

  it("vence em uma hora e ignora conteúdo inválido", () => {
    saveGuestLessonCode("pp-variaveis", "let a = 1;", 0);
    expect(consumeGuestLessonCode("pp-variaveis", GUEST_LESSON_CODE_TTL_MS + 1)).toBeNull();
    data.set("codit:guest-lesson:v1", "{");
    expect(consumeGuestLessonCode("pp-variaveis", 1)).toBeNull();
  });
});
