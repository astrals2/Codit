# Codit Next: relatório final

Data: 2026-12-27 · branch `claude/modest-shannon-y6vyg5`, a partir de `1a8d8f0` · versão oficial continua `0.1.61`.
Andamento por item, com arquivos e aceite: [[CODIT_NEXT_EXECUTION]].

## 1. Recomendação

| Decisão | Resposta | Por quê |
| --- | --- | --- |
| Beta fechado, 10 a 20 pessoas | **Go, com três condições** | Tudo passa no banco local, e as jornadas de visitante, aluno, dupla e turma foram percorridas de ponta a ponta |
| Produção aberta | **No-go por enquanto** | Faltam o beta, chamadas em aparelhos reais e a primeira abertura mais rápida no celular |
| Ligar Codit Connect e qualidade adaptativa | **No-go** | Nenhum celular físico foi usado; ficam atrás de flags desligadas |
| Lojas de aplicativos | **No-go** | O APK está assinado com chave de depuração e o instalador Windows não tem assinatura Authenticode |

**Condições do beta:**
1. ~~Aplicar as cinco migrações (seção 4).~~ Feito em 2026-12-27, com autorização de quem é dono do projeto.
2. Conferir a branch na prévia. A Vercel já cria uma a cada envio, com login obrigatório. **Não conferi a que banco ela está ligada**: veja isso antes de usar, porque pode ser o de produção.
3. Fazer uma chamada de 5 minutos entre dois aparelhos reais, um deles em rede móvel.

As cinco migrações estão em produção. O site novo foi publicado no mesmo dia, por decisão de quem é dono do projeto, antes do beta e do teste em aparelhos reais. Nenhuma cobrança foi criada.

## 2. Estado por item

**P0: pronto e testado, no banco local**
- Demonstração sem conta que executa código de verdade. O rascunho só vira projeto depois que a pessoa confirma.
- Catálogo de trilhas, uma lição de amostra e uma turma demonstrativa, com aviso de que os alunos são inventados.
- Home nova, títulos e sitemap honestos, README e SECURITY corrigidos.
- Pergunta de objetivo na primeira visita e nivelamento corrigido no servidor.
- Telas com conta em inglês, com um teste que barra texto fixo novo.
- A API não lista mais perfis para quem não tem conta.
- Material de divulgação em `docs/marketing/`, sem publicar. O vídeo tem roteiro, mas não foi gravado.

**P1: pronto e testado**
- Projeto em dupla sem perda de trabalho, seguir o colega e saída imediata de quem perde o acesso.
- Quem é removido do grupo sai da chamada em andamento.
- Aproximar, arrastar e destacar a tela compartilhada.
- Dicas escritas nas lições, sem depender de IA.
- Turma do começo ao fim: criar, entrar, acompanhar e pedir ajuda.
- Falhas do servidor sem carregamento infinito nem mensagem falsa.
- Trecho recebido no chat vira projeto, e código de outra pessoa só roda quando alguém manda.
- Trazer só um trecho de uma versão antiga.

**P1: pronto, falta aparelho real (`NEEDS_DEVICE_TEST`)**
- Codit Connect, qualidade adaptativa e escolha de câmera com prévia. Os dois primeiros têm flag desligada.

**P1: não feito**
- Passar uma chamada inteira do computador para o celular e voltar.
- Captura de tela nativa no Android; continua o caminho antigo, por imagens JPEG.
- Som do sistema na tela compartilhada e anotações sobre ela.
- Alternar quem dirige na dupla, comentários por linha, convite por link com validade e papel de leitor.
- Sugerir mudanças para outra pessoa aprovar. Trazer trechos de versões antigas cobre só o trabalho próprio.
- Octopy dentro do estúdio e modo de explicar para o Octopy.

**P2: não iniciado, como o pedido manda**
- Replay, Lab, Remote Desk, Octopy Bridge, Showcase, transcrição e SFU dependem de evidência de uso que ainda não existe.

## 3. Jornadas

| Jornada | Resultado |
| --- | --- |
| A. Visitante roda código, cria conta, importa, salva e recupera | Passa (`guest-demo.spec.ts`) |
| B. Aluno erra, abre dica, acerta e continua em outro navegador | Passa (`learning-journey.spec.ts`) |
| C. Duas contas: convite, edição, queda de rede, chamada, tela e remoção | Passa em navegadores na mesma máquina (`collab-*`, `voice-call`, `shared-screen`, `group-call-removal`) |
| D. Celular pareado por QR | Passa entre três navegadores (`companion.spec.ts`); falta celular físico |
| E. Professor e turma | Passa (`classroom-journey.spec.ts`) |
| F. Instalar e atualizar no Android e no Windows | **Não testada**. Nenhum arquivo nativo mudou nesta branch |

Erros testados: servidor com falha, servidor mudo, sem rede, rede lenta, sessão vencida, código de pareamento vencido e assistente de IA fora do ar. Não testados: 4G real e atualização interrompida.

## 4. Migrações

Testadas no banco local e **aplicadas em produção em 2026-12-27**. As funções no banco foram comparadas com os arquivos e são idênticas; as contagens de perfis e de progresso não mudaram. Cada arquivo traz no cabeçalho como desfazer.

| Migração | Efeito | Sem ela |
| --- | --- | --- |
| `20261230000001_companion_sessions` | Pareamento do Codit Connect | O Connect não funciona (flag já desligada) |
| `20261230000002_restrict_anonymous_reads` | Quem não tem conta deixa de ler perfis pela API | A API continua listando perfis |
| `20261230000003_track_placement` | Nivelamento | A tela de nivelamento diz "Mini prova não encontrada" |
| `20261230000004_collab_room_rotation` | Quem perde o acesso sai da sala do projeto | Quem foi removido pode continuar lendo até desconectar |
| `20261230000005_lesson_hints` | Dicas escritas, com a regra de XP no servidor | A seção de dicas não aparece |

**Ordem testada nos dois sentidos:**
- Versão antiga com o banco novo: **41 de 41** testes da versão antiga passam. Por isso as migrações vêm primeiro.
- Versão nova com o banco atual: 72 de 76 passam. Os 4 que falham são Connect, nivelamento, dicas e a saída imediata de quem é removido do projeto. A edição em dupla em si funciona.

**Efeito em quem já instalou:** aplicativos antigos perdem a edição ao vivo apenas nos projetos que já removeram alguém, até atualizar.

Decisão registrada: [[ADR-codit-connect]] (a mídia do celular passa pelo computador, que a repassa aos amigos).

## 5. Testes

| Comando | Antes | Agora |
| --- | --- | --- |
| `npx tsc --noEmit` | sem erros | sem erros |
| `npx eslint .` | 0 erros, 76 avisos | 0 erros, 80 avisos (os novos são só de tamanho de arquivo) |
| `npx vitest run` | 1735 de 1735 | **1915 de 1915** |
| `npm run test:rls` | 22 de 22 | **38 de 38** |
| Playwright, com axe | 41 de 41 | **77 de 77** |
| `npm run content:check` | não medido | 35 trilhas e 369 lições válidas |

O CI do GitHub não rodou: ele só dispara na `master` ou em pull request. `android-check` e `tauri-check` também não foram executados aqui.

**Aparência e acessibilidade:** 25 rotas em 6 tamanhos sem estouro lateral, zoom de 200%, português e inglês, tema claro e escuro, axe sem falhas graves. Com movimento reduzido, nenhuma animação roda em 8 rotas, com e sem conta; com a preferência normal são 43 ou mais, quase todas da neve de Natal. O contraste das barras do celular passou de 1,6:1 e 1:1 para pelo menos 4,5:1. Falta leitor de tela com uma pessoa usando.

## 6. Medições

Tudo em laboratório, na mesma máquina e com servidor local. Não são dados de usuários reais.

**Abertura** (mediana de 3, rede e processador simulados):

| Página | Maior elemento visível, antes → agora | JavaScript, antes → agora |
| --- | --- | --- |
| `/` | 1108 → 1140 ms | 550 → 749 KB |
| `/trilhas` | 5308 → 5444 ms | 819 → 571 KB |
| `/projetos` | 4256 → 4428 ms | 559 → 541 KB |
| `/demo` | página nova: 1104 ms | 873 KB |

- **Meta de 2,5 s não atingida** em `/trilhas` e `/projetos` para visitante, antes e agora.
- A home ficou mais pesada porque agora executa um estúdio de verdade. O bloqueio do processador subiu de 143 para 247 ms.
- No celular lento simulado, a página aparece em cerca de 1,2 s e responde ao toque por volta de 4,5 a 4,9 s. O toque dado nesse intervalo fica guardado e é atendido.
- Toque até a resposta: 168 ms em `/trilhas` e 144 ms ao digitar na lição. A meta era 200 ms.
- Salto de layout em `/demo`: 0,001. A meta era 0,1.

**Uso** (mediana de 5; as faixas se sobrepõem, então não há ganho nem perda a declarar):

| Ação | Antes | Agora |
| --- | --- | --- |
| Abrir projeto novo no estúdio | 800 ms | 901 ms |
| Executar JavaScript | 69 ms | 61 ms |
| Python, primeira execução | 2713 ms | 3139 ms |
| Python, execuções seguintes | 378 ms | 338 ms |
| Publicar e gravar | 216 ms | 259 ms |
| Chamada tocar no outro lado | 339 ms | 425 ms |
| Atender até ouvir | 482 ms | 527 ms |
| Memória com o estúdio aberto | 268 MB | 272 MB |

**Tela compartilhada** (rede simulada, uma rodada por caso): a 20 Mbps, a nitidez foi de 33,8 dB no modo atual, 37,5 dB no automático e 42,2 dB no modo de leitura de código. Com 7% de perda de pacotes o automático não melhorou a voz: a espera subiu de 34 para 123 ms. Esse é um dos motivos da flag desligada. Tabela completa em [[call-diagnostics-report]].

**Colaboração:** 6.000 sessões sorteadas com duas pessoas ficaram exatas. Com três pessoas, outras 6.000 não perderam nada, e 39 delas repetiram um trecho.

## 7. Antes e depois

Visitante sem conta, com o mesmo banco. Outras telas em `docs/marketing/capturas/`.

| Tela | Antes | Depois |
| --- | --- | --- |
| Home | ![Home antes](evidencias/home-computador-antes.jpg) | ![Home depois](evidencias/home-computador-depois.jpg) |
| Trilhas | ![Trilhas antes](evidencias/trilhas-computador-antes.jpg) | ![Trilhas depois](evidencias/trilhas-computador-depois.jpg) |
| Turmas | ![Turmas antes](evidencias/turmas-computador-antes.jpg) | ![Turmas depois](evidencias/turmas-computador-depois.jpg) |
| Home no celular | ![Home no celular antes](evidencias/home-celular-antes.jpg) | ![Home no celular depois](evidencias/home-celular-depois.jpg) |
| Trilhas no celular | ![Trilhas no celular antes](evidencias/trilhas-celular-antes.jpg) | ![Trilhas no celular depois](evidencias/trilhas-celular-depois.jpg) |
| Turmas no celular | ![Turmas no celular antes](evidencias/turmas-celular-antes.jpg) | ![Turmas no celular depois](evidencias/turmas-celular-depois.jpg) |

## 8. Riscos

- **Tamanho da entrega:** mais de 330 arquivos em uma branch. Vale revisar por commit; cada um é um assunto.
- **Sinais de quem já está na sala:** o Realtime confere o acesso só na entrada. Quem é removido de uma conversa com a tela aberta ainda percebe que há mensagem nova e recebe a sinalização da chamada, que inclui endereços de rede. Não recebe texto nem som. Detalhes em [[Fluxos-Criticos]].
- **Chave do APK:** está assinado com a chave "Android Debug". Perder essa chave impede atualizar quem já instalou, e a Play Store a recusa.
- **Senhas vazadas:** a proteção do Supabase Auth contra senhas já vazadas está desligada em produção.
- **Funções com privilégio elevado:** o verificador do Supabase lista 26 executáveis sem conta e 169 com conta (depois das migrações). São avisos para revisar, não falhas comprovadas.
- **Inglês incompleto:** abas de administração, mensagens de validação, catálogos de estilo e conquistas seguem em português. O conteúdo das lições também.
- **Licença:** o arquivo `LICENSE` nomeia `siriuszzz17`. Só quem é dono do projeto pode confirmar.

## 9. Custos e o que depende de credencial ou aparelho

- Nenhum serviço pago novo. A única dependência nova é `uqr`, que desenha o QR Code no próprio navegador.
- Em grupo, cada pessoa envia uma cópia do vídeo por participante. A decisão sobre SFU, que traria custo por tráfego, espera a telemetria do beta.
- Repasse TURN, IA, avisos por push e execução remota de linguagens dependem dos segredos já existentes no Supabase. **Não foram testados com serviço real.**
- Precisam de aparelho: Codit Connect, câmera traseira, 4G, chamada longa e bateria, compartilhamento no Android, iPhone, instalação e atualização.

## 10. Como repetir, homologar e publicar

**Repetir aqui:**
```bash
npm ci && npx supabase start
npx tsc --noEmit && npx eslint . && npx vitest run
npm run test:rls
npm run build && npm run test:e2e   # build com as NEXT_PUBLIC_SUPABASE_* locais
```

**Homologar:**
1. Abrir um pull request para o CI rodar os cinco trabalhos.
2. Criar um projeto Supabase de teste e aplicar as migrações: `npx supabase link` e `npx supabase db push`.
3. Apontar as variáveis de prévia da Vercel para esse projeto e percorrer as jornadas A, B, C e E.
4. Em dois aparelhos, ligar as flags só no navegador do teste: `localStorage["codit.features"] = "coditConnect,adaptiveCallQuality"`.

**Publicar, quando aprovado:**
1. Fazer um backup do banco de produção.
2. As migrações já estão aplicadas. Abrir o site atual e conferir login, projeto e mensagem.
3. Confirmar que não há migração pendente com `npx supabase db push --dry-run`.
4. Então juntar a branch e publicar o site.
5. Se algo der errado, voltar o site para a publicação anterior. O banco novo atende à versão antiga, então não é preciso desfazer as migrações.

## 11. Mudanças para o próximo lançamento

**Novo:** demonstração sem conta, trilhas e turma de exemplo abertas, home com estúdio, nivelamento, dicas nas lições, zoom e janela da tela compartilhada, seguir colega, código do chat vira projeto, trazer trecho de versão antiga, escolha de câmera com prévia, indicador da conexão, telas em inglês.

**Corrigido:** perda de trabalho em dupla, sessão que caía ao trocar de arquivo, pessoa removida que seguia na chamada, editor que não rolava em arquivo longo, projeto JavaScript sem `index.html` que não executava, barras ilegíveis no celular, carregamento sem fim com o servidor fora do ar, perfis listados pela API sem conta.

**Desligado por padrão:** Codit Connect e qualidade adaptativa.

## 12. Próximos passos

1. Aplicar as condições da seção 1 e rodar o beta com `docs/marketing/guia-beta.md`.
2. Testar o Codit Connect e a qualidade adaptativa em aparelhos.
3. Reduzir a primeira abertura para visitante em `/trilhas` e `/projetos`.
4. Criar a chave de lançamento do Android e decidir a assinatura do Windows.
5. Escolher o restante do P1 pelo que o beta mostrar.
