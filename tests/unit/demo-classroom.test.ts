import { describe, expect, it } from "vitest";
import { DEMO_CLASSROOM, DEMO_CLASSROOM_CASES } from "@/modules/demo/demo-classroom";

describe("sala de exemplo", () => {
  for (const [locale, classroom] of Object.entries(DEMO_CLASSROOM)) {
    for (const student of classroom.students.filter((item) => item.code !== null)) {
      it(`${locale}: o placar de ${student.name} é o que o código alcança`, () => {
        const run = new Function(`${student.code}; return ${classroom.functionName};`)() as (
          input: number[],
        ) => unknown;
        const passed = DEMO_CLASSROOM_CASES.filter((item) => run(item.input) === item.expected);
        expect(passed).toHaveLength(student.passed);
      });
    }
  }
});
