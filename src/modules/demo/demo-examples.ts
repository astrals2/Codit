import type { SandboxLanguage } from "@/lib/supabase/database.types";
import type { AppLocale } from "@/modules/i18n/locale-catalog";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

/**
 * Exemplos da demonstração sem conta (`/demo`). Todos rodam no aparelho da
 * pessoa, nos mesmos executores isolados do Estúdio. O código muda de idioma
 * porque nomes e textos fazem parte do exemplo.
 */

export type DemoExampleId = "web" | "javascript" | "python" | "sql";
export type DemoRunner = "page" | "javascript" | "python" | "sql";

export interface DemoOutcome {
  files: SandboxProjectFiles;
  /** Texto impresso; vazio na página web. */
  output: string;
}

export interface DemoExample {
  id: DemoExampleId;
  language: SandboxLanguage;
  runner: DemoRunner;
  entryFile: string;
  title: Record<AppLocale, string>;
  goal: Record<AppLocale, string>;
  hint: Record<AppLocale, string>;
  success: Record<AppLocale, string>;
  files: Record<AppLocale, SandboxProjectFiles>;
  isGoalReached: (outcome: DemoOutcome) => boolean;
}

const SCOREBOARD_CSS = `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-content: center;
  gap: 20px;
  background: #14342b;
  color: #f6f1e4;
  font-family: system-ui, sans-serif;
}

h1 {
  margin: 0;
  text-align: center;
  font-size: 22px;
}

main {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}

.team {
  width: 140px;
  padding: 16px;
  text-align: center;
  border: 2px solid #3d6b5b;
  border-radius: 8px;
}

.team output {
  display: block;
  margin: 8px 0 12px;
  font-size: 48px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.team button {
  width: 100%;
  min-height: 44px;
  border: 0;
  border-radius: 6px;
  background: #f2b84b;
  color: #14342b;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
`;

function scoreboardHtml(copy: {
  lang: string;
  title: string;
  home: string;
  away: string;
  button: string;
}): string {
  const team = (name: string) => `      <section class="team">
        <h2>${name}</h2>
        <output>0</output>
        <button type="button">${copy.button}</button>
      </section>`;
  return `<!doctype html>
<html lang="${copy.lang}">
  <head>
    <meta charset="UTF-8" />
    <title>${copy.title}</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <h1>${copy.title}</h1>
    <main>
${team(copy.home)}
${team(copy.away)}
    </main>
    <script src="script.js"></script>
  </body>
</html>
`;
}

/** Conta os times do HTML sem montar a página (a contagem não executa nada). */
export function countScoreboardTeams(html: string): number {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  return (
    withoutComments.match(/<[a-z][^>]*\bclass\s*=\s*["'][^"']*\bteam\b[^"']*["'][^>]*>/gi) ?? []
  ).length;
}

function lastLine(output: string): string {
  return output.trim().split("\n").pop()?.trim() ?? "";
}

export const DEMO_EXAMPLES: readonly DemoExample[] = [
  {
    id: "web",
    language: "html_css_js",
    runner: "page",
    entryFile: "index.html",
    title: { "pt-BR": "Placar da partida", en: "Match scoreboard" },
    goal: {
      "pt-BR": "Coloque um terceiro time no placar. O script já cuida de todos os times.",
      en: "Add a third team to the scoreboard. The script already handles every team.",
    },
    hint: {
      "pt-BR": "Em index.html, copie um bloco <section class=\"team\"> inteiro e cole logo abaixo.",
      en: "In index.html, copy a whole <section class=\"team\"> block and paste it right below.",
    },
    success: {
      "pt-BR": "Três times no placar. Clique nos botões da página para ver o script contando.",
      en: "Three teams on the board. Click the buttons on the page to watch the script count.",
    },
    files: {
      "pt-BR": {
        "index.html": scoreboardHtml({
          lang: "pt-BR",
          title: "Placar da partida",
          home: "Casa",
          away: "Visita",
          button: "Marcar ponto",
        }),
        "styles.css": SCOREBOARD_CSS,
        "script.js": `// Cada time tem um placar e um botão.
for (const time of document.querySelectorAll(".team")) {
  const placar = time.querySelector("output");
  const botao = time.querySelector("button");

  botao.addEventListener("click", () => {
    placar.textContent = Number(placar.textContent) + 1;
  });
}
`,
      },
      en: {
        "index.html": scoreboardHtml({
          lang: "en",
          title: "Match scoreboard",
          home: "Home",
          away: "Away",
          button: "Add point",
        }),
        "styles.css": SCOREBOARD_CSS,
        "script.js": `// Each team has a score and a button.
for (const team of document.querySelectorAll(".team")) {
  const score = team.querySelector("output");
  const button = team.querySelector("button");

  button.addEventListener("click", () => {
    score.textContent = Number(score.textContent) + 1;
  });
}
`,
      },
    },
    isGoalReached: ({ files }) => countScoreboardTeams(files["index.html"] ?? "") >= 3,
  },
  {
    id: "javascript",
    language: "javascript",
    runner: "javascript",
    entryFile: "script.js",
    title: { "pt-BR": "Média das notas", en: "Grade average" },
    goal: {
      "pt-BR": "Inclua a nota 10 na lista e rode de novo. A média passa a ser 8.5.",
      en: "Add a grade of 10 to the list and run again. The average becomes 8.5.",
    },
    hint: {
      "pt-BR": "A lista está na primeira linha. Separe a nota nova com uma vírgula, antes do ].",
      en: "The list is on the first line. Separate the new grade with a comma, before the ].",
    },
    success: {
      "pt-BR": "Média 8.5. O laço somou a nota nova sem você mexer nele.",
      en: "Average 8.5. The loop added the new grade without any change to it.",
    },
    files: {
      "pt-BR": {
        "script.js": `const notas = [7, 9, 8];
let soma = 0;

for (const nota of notas) {
  soma += nota;
}

console.log("Média:", soma / notas.length);
`,
      },
      en: {
        "script.js": `const grades = [7, 9, 8];
let sum = 0;

for (const grade of grades) {
  sum += grade;
}

console.log("Average:", sum / grades.length);
`,
      },
    },
    isGoalReached: ({ output }) => /(^|[^\d.])8\.5($|[^\d])/.test(output),
  },
  {
    id: "python",
    language: "python",
    runner: "python",
    entryFile: "main.py",
    title: { "pt-BR": "Contador de iniciais", en: "First-letter counter" },
    goal: {
      "pt-BR": "Faça a última linha mostrar só quantas palavras começam com r. A resposta é 4.",
      en: "Make the last line show only how many words start with p. The answer is 6.",
    },
    hint: {
      "pt-BR": "contagem é um dicionário. Para ler um valor dele, use contagem[\"r\"].",
      en: "counts is a dictionary. To read one value from it, use counts[\"p\"].",
    },
    success: {
      "pt-BR": "São 4 palavras com r. Você leu um valor do dicionário pela chave.",
      en: "Six words start with p. You read a dictionary value by its key.",
    },
    files: {
      "pt-BR": {
        "main.py": `frase = "o rato roeu a roupa do rei"
contagem = {}

for palavra in frase.split():
    inicial = palavra[0]
    contagem[inicial] = contagem.get(inicial, 0) + 1

print(contagem)
`,
      },
      en: {
        "main.py": `phrase = "peter piper picked a peck of pickled peppers"
counts = {}

for word in phrase.split():
    first = word[0]
    counts[first] = counts.get(first, 0) + 1

print(counts)
`,
      },
    },
    isGoalReached: ({ files, output }) =>
      lastLine(output) === (/peter piper/.test(files["main.py"] ?? "") ? "6" : "4"),
  },
  {
    id: "sql",
    language: "sql",
    runner: "sql",
    entryFile: "query.sql",
    title: { "pt-BR": "Livros mais emprestados", en: "Most borrowed books" },
    goal: {
      "pt-BR": "Ordene a consulta do livro mais emprestado para o menos emprestado.",
      en: "Sort the query from the most borrowed book to the least borrowed.",
    },
    hint: {
      "pt-BR": "Antes do ponto e vírgula do SELECT, use ORDER BY com DESC.",
      en: "Before the semicolon of the SELECT, use ORDER BY with DESC.",
    },
    success: {
      "pt-BR": "Do mais para o menos emprestado. DESC inverte a ordem crescente.",
      en: "Most to least borrowed. DESC reverses the ascending order.",
    },
    files: {
      "pt-BR": {
        "query.sql": `CREATE TABLE livros (titulo TEXT, emprestimos INTEGER);

INSERT INTO livros VALUES
  ('Dom Casmurro', 12),
  ('O Cortiço', 5),
  ('Torto Arado', 19);

SELECT titulo, emprestimos
FROM livros;
`,
      },
      en: {
        "query.sql": `CREATE TABLE books (title TEXT, loans INTEGER);

INSERT INTO books VALUES
  ('Emma', 12),
  ('Dracula', 5),
  ('Frankenstein', 19);

SELECT title, loans
FROM books;
`,
      },
    },
    isGoalReached: ({ output }) => {
      const loans = output
        .trim()
        .split("\n")
        .map((line) => /\|\s*(\d+)\s*$/.exec(line)?.[1])
        .filter((value): value is string => value !== undefined);
      return loans.length >= 3 && loans[0] === "19" && loans.at(-1) === "5";
    },
  },
];

export function findDemoExample(id: string | null | undefined): DemoExample | null {
  return DEMO_EXAMPLES.find((example) => example.id === id) ?? null;
}
