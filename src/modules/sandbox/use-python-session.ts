"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  runPythonCode,
  type PyodideExecResult,
  type PyodideLoadProgress,
} from "@/modules/sandbox/pyodide-runner";

export interface PythonProgram {
  code: string;
  files?: Record<string, string> | undefined;
  entryFile?: string | undefined;
}

interface RunningProgram extends PythonProgram {
  answers: readonly string[];
  seed: number;
  controller: AbortController;
}

interface PythonSessionState {
  scope: string;
  running: boolean;
  progress: PyodideLoadProgress | null;
  /** Saída ao vivo; ao recomeçar com uma resposta, a anterior fica até ser alcançada. */
  output: string;
  result: PyodideExecResult | null;
  answers: number;
}

function emptySession(scope: string): PythonSessionState {
  return {
    scope,
    running: false,
    progress: null,
    output: "",
    result: null,
    answers: 0,
  };
}

export interface PythonSession extends Omit<PythonSessionState, "scope"> {
  start: (program: PythonProgram) => void;
  answer: (text: string) => void;
  stop: () => void;
}

/**
 * Programa em Python com `input()`: quando ele pede uma resposta, para; com a
 * resposta, recomeça do início e segue até a próxima pergunta. Trocar de `scope`
 * (projeto ou linguagem) encerra o programa.
 */
export function usePythonSession(
  scope: string,
  onFinished: (result: PyodideExecResult) => void,
): PythonSession {
  const [state, setState] = useState(() => emptySession(scope));
  if (state.scope !== scope) setState(emptySession(scope));

  const programRef = useRef<RunningProgram | null>(null);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => {
    onFinishedRef.current = onFinished;
  });

  useEffect(
    () => () => {
      programRef.current?.controller.abort();
      programRef.current = null;
    },
    [scope],
  );

  const run = useCallback((program: RunningProgram, previousOutput: string) => {
    programRef.current = program;
    const update = (change: Partial<PythonSessionState>) => {
      if (programRef.current === program)
        setState((current) => ({ ...current, ...change }));
    };
    update({
      running: true,
      progress: null,
      output: previousOutput,
      answers: program.answers.length,
    });

    void runPythonCode(program.code, {
      files: program.files,
      entryFile: program.entryFile,
      answers: program.answers,
      seed: program.seed,
      signal: program.controller.signal,
      onProgress: (progress) => update({ progress }),
      onOutput: (output) => {
        if (output.length >= previousOutput.length) update({ output });
      },
    }).then((result) => {
      if (programRef.current !== program) return;
      update({ running: false, output: result.stdout, result });
      onFinishedRef.current(result);
    });
  }, []);

  const start = useCallback(
    (program: PythonProgram) => {
      programRef.current?.controller.abort();
      setState((current) => ({ ...current, result: null }));
      run(
        {
          ...program,
          answers: [],
          seed: Date.now(),
          controller: new AbortController(),
        },
        "",
      );
    },
    [run],
  );

  const answer = useCallback(
    (text: string) => {
      const program = programRef.current;
      if (!program) return;
      run(
        {
          ...program,
          answers: [...program.answers, text],
          controller: new AbortController(),
        },
        state.output,
      );
    },
    [run, state.output],
  );

  const stop = useCallback(() => programRef.current?.controller.abort(), []);

  return {
    running: state.running,
    progress: state.progress,
    output: state.output,
    result: state.result,
    answers: state.answers,
    start,
    answer,
    stop,
  };
}
