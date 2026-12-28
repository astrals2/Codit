# Textos

## Frase de posicionamento

> Aprenda a programar escrevendo código de verdade, sozinho ou com alguém, sem instalar nada.

Em inglês: *Learn to code by writing real code, alone or with someone, with nothing to install.*

## Uma linha

- **PT:** Trilhas com correção automática, estúdio de código no navegador e chamadas para programar junto.
- **EN:** Lessons that check your code, a studio in your browser, and calls to code together.

## Descrição curta (até 160 caracteres)

- **PT:** Rode HTML, JavaScript, Python e SQL no navegador, sem conta. Depois siga trilhas com correção automática e programe junto com colegas.
- **EN:** Run HTML, JavaScript, Python and SQL in your browser, no account needed. Then follow lessons that check your code and build with friends.

## Descrição longa

**PT**

O Codit é um espaço para aprender a programar fazendo. Abra a demonstração, mude o código e veja o resultado, sem criar conta.

Com uma conta gratuita, você segue trilhas curtas com testes automáticos, recebe dicas em etapas quando trava, guarda seus projetos e convida alguém para editar o mesmo arquivo com você. Professores criam turmas, passam trilhas com prazo e veem quem precisa de ajuda durante a aula.

Funciona no navegador, no Windows e no Android.

**EN**

Codit is a place to learn programming by doing it. Open the demo, change the code and see what happens, no account needed.

With a free account you follow short lessons with automatic tests, get step-by-step hints when you are stuck, save your projects and invite someone to edit the same file with you. Teachers create classes, assign tracks with deadlines and see who needs help during the lesson.

Works in the browser, on Windows and on Android.

## O que cada frase pode provar

| Afirmação | Onde conferir |
| --- | --- |
| Roda sem conta | `/demo`; `tests/e2e/guest-demo.spec.ts` |
| Quatro linguagens no navegador | `/demo`: página web, JavaScript, Python e SQL |
| Correção automática e dicas em etapas | `tests/e2e/learning-journey.spec.ts` (as dicas dependem da migração `20261230000005`) |
| Duas pessoas no mesmo arquivo | `tests/e2e/collab-project.spec.ts` |
| Professor vê quem pediu ajuda | `tests/e2e/classroom-journey.spec.ts` |

O conteúdo das lições está em português. Na divulgação em inglês, avise: *the interface is available in English; lesson content is in Portuguese.*
