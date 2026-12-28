# Codit Next: execução

Roteiro vivo da evolução pedida em "Codit Next". Um item só vira `VERIFIED` com comando ou teste que o prove.

**Estados:** `TODO`, `IN_PROGRESS`, `VERIFIED`, `BLOCKED` (depende do dono ou de aparelho físico).
**Limites:** nada aqui publica produção, aplica migração em produção, cria cobrança ou faz push na `master`.

**Relatório final:** [[CODIT_NEXT_REPORT]].

## Linha de base (commit `1a8d8f0`)

| Verificação | Resultado |
| --- | --- |
| `npx tsc --noEmit` | sem erros |
| `npx eslint` | 0 erros, 76 avisos |
| `npx vitest run` | 1735 de 1735 |
| `npm run test:rls` (Supabase local) | 22 de 22 |
| `npm run build` | ok |
| E2E Playwright (Supabase local) | 41 de 41 |

## P0

| ID | Escopo | Depende de | Aceite | Estado | Onde |
| --- | --- | --- | --- | --- | --- |
| P0-01 | Demonstração sem conta: 4 exemplos com execução local, meta, pista, voltar ao original | nada | Roda no navegador, sem escrita no banco, sem código na URL | `VERIFIED` | `src/components/demo/`, `src/modules/demo/` |
| P0-02 | Rascunho local e importação com confirmação depois do cadastro | P0-01 | Cadastro volta para `/demo`; projeto só nasce depois do "Salvar projeto" | `VERIFIED` | `guest-draft-import-card.tsx`, `post-auth-path.ts`, `tests/e2e/guest-demo.spec.ts` |
| P0-03 | Volta ao fluxo original depois do login e destino `next` seguro | nada | Destino externo recusado em todas as formas testadas | `VERIFIED` | `src/modules/auth/post-auth-path.ts` |
| P0-04 | Catálogo público de trilhas e lição de amostra | nada | Visitante vê trilhas publicadas e abre uma lição sem conta; o código volta depois do cadastro | `VERIFIED` | `tracks-overview.tsx`, `lesson-workbench.tsx`, `guest-lesson-code.ts`, `tests/e2e/guest-lesson.spec.ts` |
| P0-05 | Página pública de Turmas com sala demonstrativa rotulada | nada | Dados fictícios identificados como demonstração | `VERIFIED` | `classrooms-visitor-page.tsx`, `classroom-demo-board.tsx`, `src/modules/demo/demo-classroom.ts` |
| P0-06 | Home nova: promessa, demonstração, três caminhos, plataformas com tamanho real | P0-01 | Ação principal leva à demonstração; tamanhos conferidos na release | `VERIFIED` | `src/components/home/` (`home-content`, `home-studio`, `home-flows`, `home-platforms`, `home-dashboard`), `src/lib/release-downloads.ts` |
| P0-07 | SEO honesto: títulos, OG, canonical, sitemap só com páginas públicas | P0-04, P0-05 | Teste confere sitemap contra as rotas | `VERIFIED` | `src/app/layout.tsx`, `public/{sitemap.xml,robots.txt,manifest.webmanifest,og/codit.png}`, `tests/unit/public-pages.test.ts` |
| P0-08 | README com URLs e linguagens corretas | nada | Linguagens separadas por onde rodam | `VERIFIED` | `README.md`, `SECURITY.md` |
| P0-09 | Barreiras de visitante traduzidas | nada | Nenhum texto em português na tela em inglês | `VERIFIED` | `sign-in-gate.tsx`, usado em `/comunidade`, `/mensagens`, `/conta`, perfil e abas de `/trilhas` |
| P0-11 | Primeira visita com conta: pergunta de objetivo que dá para pular, painel e projetos recentes | P0-06 | A pergunta aparece uma vez e leva ao lugar certo | `VERIFIED` | `src/components/onboarding/goal-picker.tsx`, `src/modules/sandbox/recent-projects.ts` |
| P0-12 | Nivelamento corrigido no servidor para quem já programa: escolhe a linguagem, passa em 4 de 5 e abre o próximo nível | migração `20261230000003` | Sem XP, emblema, certificado nem gabarito; espera após erro; jornada só com teclado | `VERIFIED`; migração aplicada em produção em 2026-12-27 | `placement-picker.tsx`, `track-exam.tsx`, `tests/e2e/placement.spec.ts`, `tests/rls/` |
| P0-13 | Telas com conta em inglês, com trava contra texto fixo novo | nada | 25 rotas × 6 tamanhos sem estouro, axe limpo; a trava conta também palavras sem acento | `VERIFIED` (restam 236 trechos, quase todos nas abas de admin, e mensagens de erro de serviços) | `src/modules/i18n/`, `tests/unit/i18n-hardcoded-text.test.ts` |
| P0-14 | API sem listar perfis para quem não tem conta | migração `20261230000002` | RLS testada; 15 rotas de visitante sem leitura negada | `VERIFIED`; migração aplicada em produção em 2026-12-27 | `docs/Banco-Dados.md` |
| P0-15 | JavaScript inicial menor em `/trilhas` (816 para 571 KB) e sem salto de layout | nada | Medido em laboratório, mediana de 3 | `VERIFIED`; LCP de visitante ainda em 5,4 s na rede simulada | `editor-language.ts`, `tracks-overview.tsx` |
| P0-16 | Toque dado antes de a página carregar por completo não se perde | nada | Toque em 1,4 s vale quando o botão acorda, uma vez só | `VERIFIED` | `early-tap.ts`, `tests/e2e/early-tap.spec.ts` |
| P0-10 | Material de divulgação, sem publicar | P0-06 | 12 capturas reais, textos PT/EN, roteiro de 40 s, guia de beta, métricas só com totais | `VERIFIED` (vídeo não gravado) | `docs/marketing/` |
| P0-17 | Barras do celular legíveis sobre código e prévias, nos dois temas | nada | Contraste medido nos pixels | `VERIFIED` | `globals.css`, `tests/e2e/mobile-bars.spec.ts` |
| P0-18 | Arquivo longo rola na IDE e na demonstração, com roda e dedo | nada | Reproduzido também na versão original; 3 telas em 2 tamanhos | `VERIFIED` | `sandbox-code-editor.tsx`, `tests/e2e/editor-scroll.spec.ts` |
| P0-19 | Datas, "visto por último", presença, visibilidade e avisos do estúdio no idioma da tela | P0-09 | Dicionários com as mesmas chaves | `VERIFIED` (faltam validações de formulário, catálogos de estilo e admin) | `i18n-service.ts` (`readScreenLocale`) |

## P1

| ID | Escopo | Depende de | Aceite | Estado | Onde |
| --- | --- | --- | --- | --- | --- |
| P1-01 | Qualidade adaptativa nas chamadas: indicador Boa/Instável/Fraca, presets, teto por número de pessoas | nada | Medido em WebRTC real com rede simulada; falta aparelho de verdade | `NEEDS_DEVICE_TEST` (flag `adaptiveCallQuality` desligada; o indicador vale para todos) | `src/modules/messaging/voice-call/{media-window,call-quality,quality-presets,quality-controller,quality-preference}.ts`, `call-diagnostics-panel.tsx`, `tests/e2e/voice-call.spec.ts` |
| P1-02 | Codit Connect: celular como câmera e microfone, atrás de flag desligada | migração `20261230000001` | Código de uso único, só hash no banco, RLS testada, chamada real entre três navegadores; falta aparelho de verdade | `NEEDS_DEVICE_TEST` (flag `coditConnect` desligada; migração aplicada em produção em 2026-12-27) | [[ADR-codit-connect]], `src/modules/messaging/companion/`, `src/components/messaging/companion/`, rota `/conectar`, `tests/e2e/companion.spec.ts` |
| P1-03 | Teste de aparelhos antes da chamada: câmera por aparelho com prévia, além do microfone, saída e processamento de som que já existiam; troca durante a chamada | nada | Prévia só pelo botão, nada fica aberto ao sair; troca conferida em chamada entre dois navegadores | `NEEDS_DEVICE_TEST` (só câmeras simuladas até aqui) | `camera-settings.tsx`, `audio-device-list.tsx`, `tests/e2e/camera-settings.spec.ts` |
| P1-04 | Projeto compartilhado sem perda de trabalho: escrever ao abrir, sem rede, com rede lenta, renomear e criar arquivos; quem perde o acesso sai da sala na hora | migração `20261230000004` para a troca de sala | Perdas reproduzidas antes da correção e refeitas depois; 12 mil sessões sorteadas sem trecho perdido (39 de 6 mil com três pessoas repetem um trecho); jornada com duas contas e um cliente modificado | `VERIFIED`; migração aplicada em produção em 2026-12-27 | `src/modules/sandbox/collab/`, `tests/unit/collab-*.test.ts`, `tests/e2e/collab-project.spec.ts`, `tests/rls/` |
| P1-05 | Aprender do começo ao fim (jornada B): dicas escritas em três níveis, sem depender de IA, com a regra de XP no servidor | migração `20261230000005` | Erra, abre dica, passa, progresso continua em outro navegador; 3 testes de RLS | `VERIFIED`; migração aplicada em produção em 2026-12-27 | `lesson-hints.tsx`, `tests/e2e/learning-journey.spec.ts` |
| P1-06 | Turma do começo ao fim (jornada E): criar, entrar, acompanhar e pedir ajuda; a lista do professor se atualiza sozinha | nada | Professor de outra turma não vê nada | `VERIFIED` | `classrooms-workspace.tsx`, `tests/e2e/classroom-journey.spec.ts` |
| P1-07 | Falhas do servidor: sem carregamento infinito, sem mensagem falsa e sem desconectar por rede ruim | nada | Banco com erro e banco mudo em 8 telas; token vencido com servidor de contas fora do ar | `VERIFIED` | `fetch-with-deadline.ts`, `stored-session.ts`, `tests/e2e/database-down.spec.ts` |
| P1-08 | Removido do grupo para de ouvir a chamada, mesmo com aplicativo modificado | nada | Reproduzido antes da correção; três contas em chamada real | `VERIFIED` | `use-call-inbox-channel.ts`, `tests/e2e/group-call-removal.spec.ts` |
| P1-09 | Aproximar, arrastar e destacar em janela a tela compartilhada | P1-02 | Duas contas, tela transmitida, pinça de dois dedos | `VERIFIED` (navegador; iPhone e APK: `NEEDS_DEVICE_TEST`) | `zoomable-screen.tsx`, `screen-zoom.ts`, `tests/e2e/shared-screen.spec.ts` |
| P1-10 | Sessão em dupla não cai ao trocar de arquivo; seguir o colega | P1-04 | Queda reproduzida antes; duas contas | `VERIFIED` | `follow-peer.ts`, `use-follow-peer.ts`, `tests/e2e/collab-follow.spec.ts` |
| P1-11 | Trecho do chat vira projeto privado; código recebido só roda por ação da pessoa | nada | Duas contas; nada executa antes de Executar | `VERIFIED` | `chat-code-project.ts`, `received-projects.ts`, `tests/e2e/received-code.spec.ts` |
| P1-12 | Trazer só um trecho de uma versão antiga; projeto JavaScript sem `index.html` volta a executar | nada | 2.000 pares de textos sorteados chegam à versão comparada; defeito da prévia reproduzido antes | `VERIFIED` | `sandbox-diff.ts`, `sandbox-files.ts`, `tests/e2e/version-part.spec.ts` |

## P2

Replay, Lab, Remote Desk, Octopy Bridge, Showcase, transcrição e SFU: `TODO`, só depois do núcleo e com evidência de uso.

## Como repetir os testes

```bash
npx supabase start                       # Postgres local com todas as migrações
npm run test:rls
npm run build && npm run test:e2e        # exige as NEXT_PUBLIC_SUPABASE_* locais no build
```
