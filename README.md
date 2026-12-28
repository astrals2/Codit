<div align="center">

<img src="public/icons/octopy-default.png" alt="Octopy, mascote do Codit" width="120" />

# Codit

**Aprenda a programar, crie projetos e colabore ao vivo no mesmo espaço.**

Trilhas com correção automática, estúdio de código no navegador, turmas e chamadas para programar junto.

[Experimentar sem conta](https://codit-omega.vercel.app/demo) · [Baixar](https://github.com/astrals2/Codit/releases/latest) · [Reportar vulnerabilidade](https://github.com/astrals2/Codit/security/advisories/new) · [Política de segurança](SECURITY.md)

`Web` · `PWA` · `Windows` · `Android`

</div>

---

## Sobre o projeto

O **Codit** é uma plataforma educacional e rede de estudos para quem quer aprender programação na prática. Em vez de apenas assistir aulas, você escreve, executa e compartilha código real, com o apoio de um tutor de IA e de uma comunidade de estudantes.

O projeto nasceu como TCC e evoluiu para um produto completo, disponível na web (PWA), no desktop (Windows, via Tauri) e no Android (via Capacitor).

## Principais recursos

### Sem criar conta
- **Demonstração** em `/demo`: quatro exemplos editáveis (página web, JavaScript, Python e SQL) que rodam no navegador
- **Primeiras lições** do tutorial e catálogo de trilhas
- Exemplo do painel do professor, com alunos inventados e identificados como tal

### Estúdio
- Editor **multiarquivo** com prévia ao lado, saída em tempo real, formatação e **histórico de versões**
- **Edição em dupla** no mesmo arquivo (Yjs)
- Projetos públicos com link próprio, curtidas, comentários e clonagem

### Trilhas
- Lições curtas com **casos de teste automáticos** e execução linha por linha
- XP, revisão espaçada, metas diárias, ligas e **certificado com código de verificação**
- **Octopy**, tutor de IA que orienta com perguntas em vez de entregar a resposta

### Turmas
- Código de convite, atribuição de trilhas com prazo e painel de progresso
- **Aula ao vivo:** quem pediu ajuda, quais testes falham e o código de cada aluno (o aluno pode desligar)
- Quiz ao vivo

### Mensagens e chamadas
- Conversas, grupos de até 10 pessoas, trechos de código e anexos
- **Voz, câmera e tela** por WebRTC, ponto a ponto, com bloqueio e denúncia

## Onde cada linguagem roda

| Execução | Linguagens | O que esperar |
| --- | --- | --- |
| No seu navegador | HTML, CSS, JavaScript, TypeScript, React | `iframe` isolado, sem acesso à sua conta |
| No seu navegador | Python (Pyodide), SQL (sql.js) | Worker isolado; o Python é baixado no primeiro uso |
| Servidor externo | Node.js, Java, C#, C++, Go, Rust, PHP | Precisa de conta e de um executor Judge0 ou Piston configurado nos segredos do Supabase. Sem ele o código pode ser editado e salvo, mas não roda |

## Tecnologias

| Camada | Tecnologias |
| --- | --- |
| Front-end | Next.js (export estático), React, TypeScript, Tailwind CSS |
| Back-end / Dados | Supabase (Postgres, Auth, Realtime, Edge Functions, RLS) |
| Execução de código | `iframe` sandbox (HTML/CSS/JS/React), Pyodide e sql.js em Worker, Judge0/Piston para o restante |
| Chamadas de voz | WebRTC com credenciais TURN temporárias (Cloudflare) |
| Notificações | Firebase (push) |
| Desktop | Tauri v2 |
| Mobile | Capacitor (Android) |
| Testes | Vitest, Playwright, testes de RLS |
| Deploy | Vercel |

## Segurança e privacidade

A segurança é tratada como requisito central do projeto. Detalhes completos em [SECURITY.md](SECURITY.md).

- **Zero segredos no cliente ou no Git:** chaves privadas ficam apenas no servidor e nos Supabase Secrets
- **Execução de código isolada:** HTML/CSS/JS em `iframe` com `sandbox="allow-scripts"` (sem `allow-same-origin`) e Python em Web Worker, ambos com limite de tempo e encerramento forçado
- **Isolamento por usuário:** Row-Level Security em todas as tabelas e canais Realtime privados
- **Moderação e LGPD:** bloqueio bilateral, denúncias, aceite versionado de privacidade, exportação dos dados da conta e exclusão completa da conta
- **Rate limit persistente** no Tutor IA
- **Credenciais TURN efêmeras** para chamadas
- **Android:** sessão armazenada com criptografia via `AndroidKeyStore` (AES-GCM)
- **Desktop:** atualizações validadas por assinatura Minisign

Encontrou uma vulnerabilidade? **Não abra uma issue pública.** Use o [GitHub Security Advisories](https://github.com/astrals2/Codit/security/advisories/new).

## Estrutura do repositório

```
Codit/
├── src/          # Aplicação Next.js (páginas, componentes, lógica)
├── public/       # Assets estáticos e ícones (incluindo o Octopy)
├── supabase/     # Migrações, políticas RLS e Edge Functions
├── src-tauri/    # App desktop (Tauri v2)
├── android/      # App Android (Capacitor)
├── sidecar/      # Serviços auxiliares
├── installer/    # Instalador do desktop
├── scripts/      # Scripts de automação
├── tests/        # Testes (Vitest, Playwright, RLS)
├── docs/         # Documentação adicional
└── .github/      # Workflows e configurações do GitHub
```

## Como rodar localmente

### Pré-requisitos
- Node.js 22 e npm
- [Supabase CLI](https://supabase.com/docs/guides/local-development) com Docker, ou um projeto no [Supabase](https://supabase.com)
- Para o desktop: [Rust](https://www.rust-lang.org/) e os pré-requisitos do [Tauri v2](https://v2.tauri.app/)
- Para o Android: Android Studio

### Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/astrals2/Codit.git
cd Codit

# 2. Instale as dependências
npm install

# 3. Configure as variáveis de ambiente
cp .env.example .env.local
# preencha os valores no arquivo .env.local

# 4. Inicie o servidor de desenvolvimento
npm run dev
```

O app ficará disponível em `http://localhost:3000`.

### Variáveis de ambiente

Use o arquivo [`.env.example`](.env.example) como referência. Variáveis privadas (service role, chaves de IA, Firebase, TURN) **nunca** devem usar o prefixo `NEXT_PUBLIC_` e devem ficar apenas no servidor ou nos Supabase Secrets.

## Testes

```bash
npm run typecheck     # tipos (TypeScript)
npm run lint          # análise estática (ESLint)
npm run test          # testes unitários (Vitest)
npm run test:rls      # políticas de acesso; pede o Supabase local rodando
npm run test:e2e      # ponta a ponta (Playwright); pede build e Supabase local
```

## Distribuição

| Plataforma | Requisito | Como obter |
| --- | --- | --- |
| Web / PWA | Navegador atualizado | [codit-omega.vercel.app](https://codit-omega.vercel.app) |
| Windows | Windows 10 ou 11, 64 bits | Instalador `x64-setup.exe` em [Releases](https://github.com/astrals2/Codit/releases/latest) |
| Android | Android 7 ou mais novo | `Codit-mobile.apk` em [Releases](https://github.com/astrals2/Codit/releases/latest) |

O instalador do Windows ainda não tem certificado Authenticode, então o SmartScreen pode pedir confirmação. As atualizações dentro do app são conferidas por assinatura Minisign. O Codit não está em lojas de aplicativos.

## Roadmap

- [x] Estúdio multi-arquivo com Sandbox isolado
- [x] Trilhas práticas, revisão espaçada, desafio diário e tutor Octopy
- [x] Comunidade, mensagens e chamadas WebRTC
- [ ] Mais linguagens e trilhas
- [ ] Publicação nas lojas de aplicativos
- [ ] Celular como câmera e microfone do computador nas chamadas

## Contribuindo

Contribuições são bem-vindas.

1. Faça um fork do projeto
2. Crie uma branch: `git checkout -b feature/minha-feature`
3. Faça commit das mudanças: `git commit -m "feat: minha feature"`
4. Envie para o seu fork: `git push origin feature/minha-feature`
5. Abra um Pull Request

Para problemas de segurança, siga a [política de segurança](SECURITY.md).

## Licença

Todos os direitos reservados. Veja [LICENSE](LICENSE) para os termos de uso e de contribuição.

## Autor

Feito por **[@astrals2](https://github.com/astrals2)**.

Se o projeto te ajudou ou te inspirou, deixe uma estrela no repositório.

---

<div align="center">
<sub>Codit · Estúdio de código, rede de estudos e mensagens em grupo.</sub>
</div>
