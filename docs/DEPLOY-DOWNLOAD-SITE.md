# Site público apenas para baixar o Codit

O aplicativo completo continua sendo gerado por `npm run build` (exportação `out/`), comando usado pelo Tauri e Capacitor. Não altere esse comando, os canais do Supabase nem o atualizador do GitHub.

O novo site público é gerado por `npm run build:download-site` (Node 24+, npm ci), que compila uma exportação isolada do visitante e publica exclusivamente `download-out/`. O HTML inicial é estático, não carrega autenticação, banco, WebSocket ou scripts. `out/` não deve ser publicado por nenhum host público.

## Rotas permitidas

- `/`: downloads oficiais Windows/Android, versões GitHub.
- `/auth/native-callback`: retorno nativo Android, preservando deep links.
- `/auth/callback`, `/auth/nova-senha`, `/auth/recuperar-senha`: confirmação e recuperação.
- `/auth`, `/conectar`: autenticação técnica para a câmera/microfone do cliente móvel; não oferecidas na página inicial.
- `/sandbox-host`: ponte isolada do editor usada pelo cliente existente; manter CSP específica.
- `/privacidade`, `/termos`: documentos legais.
- As demais URLs recebem 404. Links de projetos públicos antigos deixam de abrir no navegador. Nenhum dado é deletado.
- O `sw.js` público encerra o antigo PWA e remove apenas seus caches de recursos, sem limpar armazenamento/autenticação dos clientes. O mesmo caminho no export nativo não muda.
- Downloads e atualizações continuam hospedados em GitHub Releases. Atualize `src/lib/release-downloads.ts` em releases novas.

## Publicação (não executada por esta branch)

1. Mantenha as variáveis públicas Supabase já configuradas no projeto; não copie segredos ao navegador.
2. A configuração desta branch em `vercel.json` estabelece **Other** (`framework:null`), build command `npm run build:download-site`, output directory `download-out` e `cleanUrls:true`. Preserve o domínio/callback exato, as variáveis existentes, o install command `npm ci` e Node 24. Os caminhos sem extensão são resolvidos pelo próprio host; não há index.html duplicado nas subrotas.
3. Use preview da branch e verifique URLs sem extensão, 404 das rotas antigas, redirecionamento OAuth a partir do APK, recuperação de senha, Connect com dois aparelhos e sandbox nativo. Mantenha as regras existentes de cabeçalhos em `vercel.json`. Não promova preview se houver falha.
4. A configuração da hospedagem anterior e o deployment anterior são pontos de rollback. Não desative nem remova o projeto, domínio, banco, ou SDK de autenticação. 
5. O endereço de contingência Cloudflare Pages precisa ser auditado separadamente para não deixar a antiga UI web acessível; configurar o mesmo artefato e regras equivalentes, sem afetar origem de callback existente.

Testes: `node --test scripts/test-download-site.mjs`; build real com `npm run build:download-site`. Os binários publicados não são alterados.
