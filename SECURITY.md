# Política de Segurança — Codit (`TCC-Codit`)

## Versões Suportadas

O projeto encontra-se ativo na branch `master` (`v0.1.27`). Correções de segurança são publicadas diretamente na linha principal e distribuídas via atualizador assinado (Desktop Tauri) e GitHub Releases (Android APK).

| Canal / Versão | Status | Suporte a Correções de Segurança |
| :--- | :--- | :--- |
| `master` / `v0.1.27` | Atual (estável) | Sim |
| Versões `<= 0.1.26` | Substituídas | Atualizar para `v0.1.27` |

## Como Reportar uma Vulnerabilidade

**Não abra issues públicas** para reportar falhas de segurança, vazamento de dados ou bypasses de isolamento.

1. Utilize o canal privado do **GitHub Security Advisories**:
   `https://github.com/astrals2/Codit/security/advisories/new`
2. Inclua passos de reprodução, camada afetada (Web/PWA, Edge Function, Sandbox/Pyodide, Tauri Desktop ou Android Capacitor), impacto potencial e versão analisada.

## Garantias e Controles Ativos (`v0.1.27`)

- **Zero segredos no cliente ou no Git:** chaves privadas (`FIREBASE_PRIVATE_KEY`, `PUSH_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER_API_KEY`, `CLOUDFLARE_TURN_KEY_API_TOKEN`) residem apenas no servidor/Supabase Secrets, nunca em `NEXT_PUBLIC_*`.
- **Execução de código 100% isolada em `iframe` opaco:** HTML/CSS/JS roda em `<iframe sandbox="allow-scripts">` sem `allow-same-origin` (watchdog `4s`), e Python (Pyodide WASM) roda em Web Worker isolado dentro de `iframe` opaco (`null` origin, sem acesso a `caches`/`indexedDB`) com terminação forçada em timeout (`5s`).
- **Isolamento estrito por `user_id` e Realtime privado:** todas as tabelas possuem Row-Level Security (`auth.uid()`), funções `SECURITY DEFINER` usam `SET search_path = public` com checagens explícitas anti-enumeração, e canais Supabase Realtime operam em modo privado (`codit_realtime_messages_*`).
- **Filtro de bloqueio em RPCs & Moderação/LGPD:** bloqueio bilateral imediato (`public.user_blocks`) aplicado em RPCs e Edge Functions (`public_portfolio`, `notify_incoming_call`, `send-push`), denúncias (`public.moderation_reports`), aceite versionado de privacidade (`/privacidade`), exportação portável (`export_my_account_data`) e exclusão completa de conta (`delete_my_account`).
- **Rate limit persistente do Tutor IA:** a Edge Function `lesson-ai-tutor` aplica controle de taxa persistente por usuário (`public.ai_tutor_rate_limits` via `consume_ai_tutor_rate_limit`, `6 req/min` e cooldown de `4s`, máx. `3` interações por lição).
- **Credenciais TURN temporárias:** chamadas WebRTC solicitam credenciais TURN efêmeras via Edge Function autenticada (`turn-credentials`), evitando exposição de credenciais permanentes no cliente.
- **Armazenamento seguro no Android (`NativeSessionStore`):** tokens de sessão no app Android são cifrados com `AndroidKeyStore` (AES-GCM), acompanhados de `Intent`s internos assinados e notificações com `VISIBILITY_PRIVATE`.
- **Atualizações assinadas no Desktop:** o Tauri v2 valida assinaturas criptográficas Minisign com a chave pública fixa em `src-tauri/tauri.conf.json`.
