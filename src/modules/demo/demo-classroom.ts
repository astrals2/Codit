import type { LiveBoardState } from "@/modules/classroom/classroom-live-service";
import type { AppLocale } from "@/modules/i18n/locale-catalog";

/**
 * Sala de exemplo da página pública de Turmas. Os alunos são inventados e a tela
 * diz isso; os números de testes são os que cada código realmente alcança.
 */
export interface DemoStudent {
  username: string;
  name: string;
  state: Extract<LiveBoardState, "help" | "failing" | "working" | "passed">;
  passed: number;
  /** `null`: o aluno desligou o compartilhamento do código. */
  code: string | null;
  helpMessage?: string;
}

export interface DemoClassroom {
  lesson: string;
  functionName: string;
  students: readonly DemoStudent[];
}

/** Entrada e resultado esperado da lição "somar só os pares". */
export const DEMO_CLASSROOM_CASES: readonly { input: number[]; expected: number }[] = [
  { input: [1, 2, 3, 4], expected: 6 },
  { input: [2, 2], expected: 4 },
  { input: [1, 3], expected: 0 },
  { input: [], expected: 0 },
];

export const DEMO_CLASSROOM: Record<AppLocale, DemoClassroom> = {
  "pt-BR": {
    lesson: "Somar os números pares",
    functionName: "somarPares",
    students: [
      {
        username: "bia",
        name: "Bia",
        state: "help",
        passed: 2,
        helpMessage: "Meu resultado é sempre zero, não achei o motivo.",
        code: `function somarPares(numeros) {
  let soma = 0;
  for (const numero of numeros) {
    if (numero / 2 === 0) {
      soma += numero;
    }
  }
  return soma;
}`,
      },
      {
        username: "caio",
        name: "Caio",
        state: "failing",
        passed: 1,
        code: `function somarPares(numeros) {
  let soma = 0;
  for (const numero of numeros) {
    if (numero % 2 === 0) {
      soma += numero;
    }
    return soma;
  }
}`,
      },
      { username: "duda", name: "Duda", state: "working", passed: 0, code: null },
      {
        username: "enzo",
        name: "Enzo",
        state: "passed",
        passed: 4,
        code: `function somarPares(numeros) {
  return numeros
    .filter((numero) => numero % 2 === 0)
    .reduce((soma, numero) => soma + numero, 0);
}`,
      },
    ],
  },
  en: {
    lesson: "Add up the even numbers",
    functionName: "sumEven",
    students: [
      {
        username: "bia",
        name: "Bia",
        state: "help",
        passed: 2,
        helpMessage: "My result is always zero and I can't find out why.",
        code: `function sumEven(numbers) {
  let total = 0;
  for (const number of numbers) {
    if (number / 2 === 0) {
      total += number;
    }
  }
  return total;
}`,
      },
      {
        username: "caio",
        name: "Caio",
        state: "failing",
        passed: 1,
        code: `function sumEven(numbers) {
  let total = 0;
  for (const number of numbers) {
    if (number % 2 === 0) {
      total += number;
    }
    return total;
  }
}`,
      },
      { username: "duda", name: "Duda", state: "working", passed: 0, code: null },
      {
        username: "enzo",
        name: "Enzo",
        state: "passed",
        passed: 4,
        code: `function sumEven(numbers) {
  return numbers
    .filter((number) => number % 2 === 0)
    .reduce((total, number) => total + number, 0);
}`,
      },
    ],
  },
};
