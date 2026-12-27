# ADR: Codit Connect (celular como câmera e microfone do computador)

- **Data:** 2026-12-27. **Estado:** aceito, atrás da flag `coditConnect`, desligada.
- **Falta para ligar:** teste em aparelho real (`NEEDS_DEVICE_TEST`, lista no fim) e a migração `20261230000001` em produção.

## Decisão

O celular manda a mídia só para o computador, por uma ligação WebRTC própria. O computador repassa as faixas nas conexões que já tem com os amigos. O celular não entra na sala.

| | Celular → computador → amigos (escolhida) | Celular → cada amigo |
| --- | --- | --- |
| Envios do celular | 1 | 1 por amigo (até 9) |
| Participantes na sala | 1 | 2 sessões da mesma conta |
| Regra que troca a sessão quando a conta entra em outro aparelho | intacta | precisaria de exceção |
| Trocar de fonte | `replaceTrack` no computador | renegociar com todos |
| Latência do vídeo, mediana (3 amigos) | 42 ms | 29 ms |
| CPU total do teste (3 amigos) | 48% de um núcleo | 36% de um núcleo |

Medido com `node scripts/companion-bench/run.mjs 3`, uma execução, Chromium sem rede entre as pontas e os três papéis na mesma máquina. Serve para comparar os caminhos, não para prever um celular em 4G.

O custo é aceito porque o repasse soma cerca de 13 ms e um vídeo recodificado, contra vários envios simultâneos saindo do celular.

## Segurança

1. `create_companion_session` exige participar da conversa. Devolve token de 256 bits (QR), código de 8 caracteres e uma chave que só o computador recebe. O banco guarda só os hashes. Vale 3 minutos e um pareamento por conta.
2. `claim_companion_session` só aceita a **mesma conta**, uma vez. Código certo em outra conta responde igual a código inexistente. Cinco erros em 10 minutos bloqueiam.
3. `approve_companion_session` exige a chave do computador: o celular não se aprova sozinho. A autorização vence em 4 horas.
4. O canal `codit:companion:<id>` é privado, só para o dono e só enquanto a sessão vale.
5. O computador ignora ofertas antes da aprovação e sinais de qualquer aparelho que não o que usou o código. Os dois lados conferem a cada minuto se a sessão foi encerrada no servidor.
6. O token vai no fragmento do endereço (`#t=`), que não chega ao servidor, e sai da barra e do histórico quando a página abre.

A marca de faixa autorizada (`WeakSet`) continua, mas é a última camada: a faixa do celular só existe para o gerenciador com o pareamento aprovado e a ligação de pé.

## Consentimento e captura

- São dois consentimentos: permitir no computador e ligar cada fonte no celular.
- Usar o microfone do celular solta o do computador. O estado de mudo não muda na troca.
- Quando o celular sai, cai ou é revogado, a câmera desliga e a pessoa fica muda, com aviso. Nada do computador religa sozinho, nem ao plugar um fone.
- Sair da tela no celular para a captura. Ela só volta com um toque.
- O celular não toca o áudio da chamada.

## Limites conhecidos

- **Eco:** o cancelamento de eco do celular não conhece o som do alto-falante do computador. A tela recomenda fones.
- Recarregar a página do celular exige código novo.
- O link abre no navegador. Abrir direto no aplicativo Android e um leitor de QR interno não foram feitos.
- Transferir a chamada inteira entre aparelhos é outro recurso e não foi alterado.

## Falta testar em aparelho real

Android Chrome e aplicativo Android; iPhone Safari; câmera traseira e frontal; bloqueio de tela e ligação telefônica no meio; 4G com o computador em Wi-Fi (TURN); troca de Wi-Fi para 4G; eco com e sem fones; aquecimento e bateria em 30 minutos; aplicativo desktop como computador principal.

## Desfazer

Com a flag desligada nada aparece. A migração só acrescenta: o cabeçalho lista o que remover.
