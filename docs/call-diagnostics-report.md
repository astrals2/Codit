# Diagnóstico WebRTC, Arquitetura `voice-call/*` & Matriz SFU (Épico 6)

## 1. Arquitetura Modular de Chamadas (`src/modules/messaging/`)

Após a modularização do Épico 8, o subsistema de voz, vídeo e compartilhamento de tela está dividido em responsabilidades isoladas:

| Arquivo | Responsabilidade Técnica |
| :--- | :--- |
| `voice-call-provider.tsx` | Contexto React global montado no `RootLayout`, expondo estado da chamada ativa/em toque e ações para `CallStagePanel` e `GlobalCallOverlay`. |
| `voice-call-manager.ts` | Fachada coordenadora do ciclo de vida da sessão (`join`, `leave`, mute, câmera, screen share, cleanup e emissão do resumo de telemetria). |
| `voice-call/voice-call-signaling.ts` | Canal Realtime privado `codit:call:<conversationId>`, fila de sinais pré-presence, confirmação de envio e entrega de `hangup`. |
| `voice-call/voice-call-peer-mesh.ts` | Gerenciamento das conexões `RTCPeerConnection` mesh, negociação polite-peer (`isPolitePeer`), ICE candidates bufferizados e watchdog de renegociação/ICE restart (até 4 tentativas). |
| `voice-call/voice-call-media.ts` & `webrtc-media.ts` | Aquisição/troca de faixas de microfone, câmera (`user`/`environment`) e compartilhamento de tela (`getDisplayMedia` na Web/Tauri ou `ScreenCaptureService` `MediaProjection` via `window.CoditNative` no Android). |
| `voice-call/voice-call-diagnostics.ts` & `call-telemetry.ts` | Coleta periódica de `RTCPeerConnection.getStats()`, classificação de candidatos ICE (`host`, `srflx`, `prflx`, `relay`), protocolos (`udp`/`tcp`/`tls`), RTT, jitter, perda de pacotes, agregador `aggregateCallTelemetryEvents()` e persistência zero-PII. |
| `voice-call/use-call-inbox-channel.ts` & `use-call-ringing.ts` | Escuta de `call:incoming` / `call:timeout` / `call:cancelled` em `codit:user-inbox:<uid>` e sincronização com `CallForegroundService` (`4101`) no Android. |
| `supabase/functions/turn-credentials/index.ts` | Gera `iceServers` temporários (TTL `4h`) na API TURN da Cloudflare (`CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_KEY_API_TOKEN`), filtrando URLs na porta `:53`. |

---

## 2. Telemetria Instrumentada (Zero PII)

`call-telemetry.ts` grava diagnósticos em `public.error_events` (e 1 alerta por categoria crítica em `public.client_error_logs`), **sem qualquer dado pessoal** (zero `userId`, `conversationId`, `@username`, e-mail, IP, SDP ou credenciais TURN):

- **`webrtc:call_summary`** (emitido 1x em `leaveCall()` quando houve peer remoto ou erro de TURN/sinalização):
  `is_group`, `max_peers`, `connected_peers`, `failed_peers`, `duration_s`, `has_turn_configured`, `turn_fetch_status`, `turn_server_count`, `any_using_turn`, `relay_peer_count`, `srflx_peer_count`, `host_peer_count`, `prflx_peer_count`, `relay_protocols`, `avg_connect_ms`, `max_rtt_ms`, `max_packet_loss_pct`, `max_jitter_ms`, `watchdog_restarts`, `watchdog_exhausted`, `signal_send_failures`, `signaling_errors`, `camera_used`, `screen_share_used`, `platform`.
- **Eventos de falha categorizados (`problem_type = 'webrtc:<categoria>'`):**
  - `webrtc:turn_fetch_failed` — `turn-credentials` retornou `503` (`turn_not_configured`), `502` (`turn_provider_error`), `504` (`turn_provider_timeout`), `401` (`unauthorized`), `empty` ou falha de rede.
  - `webrtc:ice_failed_no_turn` / `webrtc:ice_failed_no_relay` / `webrtc:ice_failed_with_turn` — falha ICE segmentada por disponibilidade e uso efetivo de relay TURN.
  - `webrtc:watchdog_exhausted` — 4 tentativas de renegociação/ICE restart esgotadas sem atingir `connected`.
  - `webrtc:signaling_channel_error` / `webrtc:signal_send_failed` — falhas no canal Realtime privado `codit:call:<conversationId>`.

---

## 3. Queries SQL de Auditoria Operacional (Supabase SQL Editor)

Execute com permissão administrativa (`service_role` / SQL Editor) para auditar os últimos 30 dias:

### 3.1 Taxa de falha e uso real de TURN (DM vs. Grupo)

```sql
SELECT
  CASE WHEN (context_json->>'is_group')::boolean THEN 'grupo' ELSE 'dm' END AS call_type,
  COUNT(*) AS sessions,
  COUNT(*) FILTER (
    WHERE COALESCE((context_json->>'failed_peers')::int, 0) > 0
       OR COALESCE((context_json->>'watchdog_exhausted')::int, 0) > 0
       OR COALESCE((context_json->>'signaling_errors')::int, 0) > 0
  ) AS failed_sessions,
  ROUND(
    100.0 * COUNT(*) FILTER (
      WHERE COALESCE((context_json->>'failed_peers')::int, 0) > 0
         OR COALESCE((context_json->>'watchdog_exhausted')::int, 0) > 0
         OR COALESCE((context_json->>'signaling_errors')::int, 0) > 0
    ) / NULLIF(COUNT(*), 0),
    1
  ) AS failure_rate_pct,
  ROUND(
    100.0 * COUNT(*) FILTER (WHERE (context_json->>'has_turn_configured')::boolean) / NULLIF(COUNT(*), 0),
    1
  ) AS turn_configured_pct,
  ROUND(
    100.0 * COUNT(*) FILTER (WHERE (context_json->>'any_using_turn')::boolean) / NULLIF(COUNT(*), 0),
    1
  ) AS turn_used_pct,
  ROUND(AVG((context_json->>'avg_connect_ms')::numeric), 0) AS avg_connect_ms,
  MAX((context_json->>'max_rtt_ms')::int) AS worst_rtt_ms,
  MAX((context_json->>'max_packet_loss_pct')::numeric) AS worst_loss_pct
FROM public.error_events
WHERE problem_type = 'webrtc:call_summary'
  AND created_at >= NOW() - INTERVAL '30 days'
GROUP BY 1
ORDER BY 1;
```

### 3.2 Top pontos de falha e saúde do `turn-credentials`

```sql
SELECT
  problem_type,
  context_json->>'turn_fetch_status' AS turn_fetch_status,
  context_json->>'candidate_type' AS candidate_type,
  context_json->>'relay_protocol' AS relay_protocol,
  context_json->>'platform' AS platform,
  COUNT(*) AS occurrences
FROM public.error_events
WHERE problem_type LIKE 'webrtc:%'
  AND problem_type <> 'webrtc:call_summary'
  AND created_at >= NOW() - INTERVAL '30 days'
GROUP BY 1, 2, 3, 4, 5
ORDER BY occurrences DESC
LIMIT 25;
```

### 3.3 Distribuição de candidatos ICE (`host` / `srflx` / `prflx` / `relay`)

```sql
SELECT
  SUM(COALESCE((context_json->>'host_peer_count')::int, 0)) AS host_peers,
  SUM(COALESCE((context_json->>'srflx_peer_count')::int, 0)) AS srflx_peers,
  SUM(COALESCE((context_json->>'prflx_peer_count')::int, 0)) AS prflx_peers,
  SUM(COALESCE((context_json->>'relay_peer_count')::int, 0)) AS relay_peers,
  SUM(COALESCE((context_json->>'unknown_candidate_peer_count')::int, 0)) AS unknown_peers
FROM public.error_events
WHERE problem_type = 'webrtc:call_summary'
  AND created_at >= NOW() - INTERVAL '30 days';
```

---

## 4. Matriz de Decisão Go / No-Go para Etapa 2 (SFU Gerenciado)

| Resultado Auditado na Etapa 1 | Recomendação (`aggregateCallTelemetryEvents`) | Ação Técnica |
| :--- | :--- | :--- |
| `< 20` sessões totais e `< 10` sessões de grupo | `insufficient_data` | Manter coleta em produção/homologação antes de adicionar complexidade de SFU. |
| `turn_configured_pct < 80%` | `fix_turn_first` | Configurar/corrigir `CLOUDFLARE_TURN_KEY_ID` e `CLOUDFLARE_TURN_KEY_API_TOKEN` na Edge Function `turn-credentials` antes de avaliar SFU. |
| `turn_configured_pct >= 80%` e grupos com `failure_rate_pct <= 10%`, `worst_loss_pct <= 5%`, `worst_rtt_ms <= 300ms` | `keep_mesh` | Manter topologia WebRTC mesh atual (custo operacional zero de SFU). |
| `turn_configured_pct >= 80%` e grupos com `failure_rate_pct > 10%` ou `worst_loss_pct > 5%` ou `worst_rtt_ms > 300ms` | `evaluate_sfu` | Submeter aprovação explícita para a **Etapa 2** (SFU LiveKit Cloud apenas para grupos `isGroup === true`, preservando mesh P2P em DMs 1:1). |

### Plano Arquitetural da Etapa 2 (Apenas se `evaluate_sfu` for aprovado)
- **Escopo:** Somente chamadas de grupo (`isGroup === true`); DMs 1:1 permanecem em WebRTC mesh direto.
- **Segurança:** Nova Edge Function `livekit-token` validando JWT + `is_active_chat_member` + ausência de `user_blocks`, emitindo token HS256 com TTL de `15 min` via secrets server-side (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`).
- **Fallback Transparente:** Se `livekit-token` retornar `503`/timeout, o cliente cai automaticamente para `VoiceCallSessionManager` mesh preservando `notify_incoming_call`, `call_sessions` (`60s`), `CallForegroundService` e captura de tela Android.

---

## 5. Navegação
[[INDEX]] · [[Backend]] · [[Fluxos-Criticos]] · [[Capacitor-Android]] · [[Banco-Dados]] · [[STATE]]

## Qualidade adaptativa (2026-12-27)

- **Medição por janela:** `MediaWindowReader` compara duas leituras de `getStats()` (a cada 2,5 s). O indicador da chamada usa a pior conexão: perda, latência, variação, travadas e limite de rede ou processador.
- **Limite de rede:** o Chrome responde `bandwidth` também quando quem segura é o teto do próprio Codit ou nos primeiros segundos. Só contamos como internet fraca depois de 20 s e com a meta do codificador abaixo da metade do teto.
- **Ajuste (flag `adaptiveCallQuality`, desligada):** cada preset define envio total, dividido pelo número de pessoas. O teto cai 30% depois de duas leituras com perda **e** latência subindo, e volta em passos de 15% depois de quatro leituras boas. Perda sem fila não derruba o teto: na medição, enviar menos não a reduziu.
- **Diagnóstico copiado:** não leva nome, identificador, endereço IP nem SDP.

Tela 1080p com código rolando, duas conexões WebRTC reais no Chromium, rede simulada por relé UDP, uma rodada por caso (`scripts/call-quality-bench/run.mjs`):

| Rede | Modo | kbps | Linhas | fps | PSNR (dB) | Espera da voz (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| 20 Mbps, 30 ms | fixo (hoje) | 1204 | 1080 | 14,8 | 33,8 | 37 |
| 20 Mbps, 30 ms | Automática | 2010 | 1080 | 15 | 37,5 | 39 |
| 20 Mbps, 30 ms | Código e leitura | 3009 | 1080 | 15 | 42,2 | 39 |
| 20 Mbps, 30 ms | Econômica | 601 | 720 | 10 | 23,6 | 30 |
| 900 kbps, 60 ms | fixo (hoje) | 485 | 1080 | 4,3 | 25,2 | 124 |
| 900 kbps, 60 ms | Automática | 627 | 1080 | 6,3 | 33,4 | 115 |
| 900 kbps, 60 ms | Econômica | 598 | 720 | 10 | 23,5 | 48 |
| 7% de perda | fixo (hoje) | 1183 | 1080 | 5 | 33,4 | 34 |
| 7% de perda | Automática | 3103 | 1080 | 15 | 26,9 | 123 |

O caso com perda varia muito entre rodadas e não mostra ganho para a voz. Faltam medir: grupo de 4 ou mais, Android, câmera real, processador e bateria.
