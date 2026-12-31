/**
 * The native apps still use the complete Next.js export (out/).
 * The public host receives ONLY this explicitly allowed static artifact.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { PUBLIC_RELEASE, formatDownloadSize } from '../src/lib/release-downloads.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TECHNICAL_ROUTES = ['auth', 'auth/recuperar-senha', 'auth/native-callback', 'auth/callback', 'auth/nova-senha', 'conectar', 'privacidade', 'termos'];
export const RETIRE_SW = `self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (/^codit-(?:static|next-static|shell)-/.test(key)) await caches.delete(key);
  }
  await self.clients.claim();
  await self.registration.unregister();
})()));`;

export function landingHtml(release = PUBLIC_RELEASE, notFound = false) {
  const version = release.version;
  return `<!doctype html><html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${notFound ? 'Página não disponível | Codit' : 'Codit — Baixe o aplicativo'}</title>
<meta name="description" content="Baixe o aplicativo oficial do Codit para Windows ou Android. Aprenda, programe e colabore.">
<meta name="theme-color" content="#101117">${notFound ? '<meta name="robots" content="noindex">' : ''}
<link rel="icon" href="/icons/octopy-mark.svg" type="image/svg+xml"><link rel="stylesheet" href="/download.css"></head>
<body><header><a class="brand" href="/"><img src="/icons/octopy-mark.svg" alt="">Codit</a><span class="label">VERSÃO ${version}</span></header>
<main><section class="hero"><div><div class="eyebrow">Codit para Windows e Android</div>
<h1>${notFound ? 'O Codit está<br><span>no aplicativo.</span>' : 'Seu código.<br><span>Seu espaço.</span>'}</h1><p>Aprenda a programar, crie projetos e colabore com outras pessoas. A experiência completa do Codit agora está disponível apenas no aplicativo.</p></div>
<div class="visual"><img src="/icons/octopy-default.png" alt="Octopy, o mascote do Codit"><span class="label">O seu companheiro de programação</span></div></section>
<section class="cards" aria-label="Instaladores oficiais">
<article class="card"><span class="eyebrow">Computador</span><h2>Windows</h2><p>Instalador para computadores Windows de 64 bits.</p><span class="tag">.exe · ${formatDownloadSize(release.windows.bytes,'pt-BR')}</span><a class="button" href="${release.windows.href}">Baixar para Windows ↓</a></article>
<article class="card"><span class="eyebrow">Celular e tablet</span><h2>Android</h2><p>Instale diretamente no seu dispositivo Android.</p><span class="tag">.apk · ${formatDownloadSize(release.android.bytes,'pt-BR')}</span><a class="button" href="${release.android.href}">Baixar para Android ↓</a></article></section>
<p class="note">Arquivos oficiais hospedados no GitHub. <a href="https://github.com/astrals2/Codit/releases">Ver versões e notas de atualização.</a></p><div class="divider"></div></main>
<footer><span>Codit © Astral</span><nav aria-label="Links legais"><a href="/privacidade">Privacidade</a><a href="/termos">Termos de uso</a><a href="https://github.com/astrals2/Codit">GitHub</a></nav></footer></body></html>`;
}

function copy(source, target, relative, required = true) {
  const from = join(source, relative), to = join(target, relative);
  if (!existsSync(from)) {
    if (required) throw new Error('Missing required export file: ' + relative);
    return;
  }
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
}

export function assembleDownloadSite(source, target) {
  if (resolve(source) === resolve(target)) throw new Error('Never overwrite native export');
  const staging = target + '.staging';
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  for (const asset of ['_next/static', 'icons', 'fonts', 'sandbox-host.html']) copy(source, staging, asset);
  for (const optional of ['.well-known', 'favicon.ico', 'og/codit.png']) copy(source, staging, optional, false);
  for (const route of TECHNICAL_ROUTES) {
    if (!existsSync(join(source, route + '.html')) && !existsSync(join(source, route, 'index.html'))) {
      throw new Error('Missing required technical route: ' + route);
    }
    copy(source, staging, route + '.html', false);
    copy(source, staging, route + '.txt', false);
    // /auth has technical child routes: copy only its own Next route segments.
    if (route === 'auth') {
      for (const name of ['__next.auth', '__next.auth.__PAGE__.txt', '__next._tree.txt', '__next._head.txt', '__next._index.txt', '__next._full.txt', '__next._root.txt', 'index.html']) copy(source, staging, route + '/' + name, false);
    } else copy(source, staging, route, false);
    // Directory index support on static hosts even without cleanUrls.
    if (existsSync(join(staging, route + '.html')) && !existsSync(join(staging, route, 'index.html'))) {
      mkdirSync(join(staging, route), { recursive: true });
      cpSync(join(staging, route + '.html'), join(staging, route, 'index.html'));
    }
  }
  mkdirSync(join(staging,'sandbox-host'), { recursive: true });
  cpSync(join(staging,'sandbox-host.html'), join(staging,'sandbox-host','index.html'));
  writeFileSync(join(staging,'index.html'), landingHtml());
  writeFileSync(join(staging,'404.html'), landingHtml(PUBLIC_RELEASE,true));
  writeFileSync(join(staging,'download.css'), readFileSync(join(repo,'download-site','style.css')));
  writeFileSync(join(staging,'sw.js'), RETIRE_SW);
  writeFileSync(join(staging,'robots.txt'),'User-agent: *\nDisallow: /auth/\nDisallow: /conectar\nDisallow: /sandbox-host\n');
  rmSync(target, { recursive: true, force: true });
  cpSync(staging,target,{recursive:true});
  rmSync(staging,{recursive:true,force:true});
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run','build'], {
    cwd:repo, stdio:'inherit', shell:process.platform === 'win32',
    env:{...process.env, CODIT_BUILD_TARGET:'static', CODIT_SELF_HOST_PYODIDE:'0', NEXT_PUBLIC_CODIT_DOWNLOAD_ONLY:'1'}
  });
  if (result.status !== 0) throw new Error('Next static export failed (' + result.status + ')');
  assembleDownloadSite(join(repo,'out'),join(repo,'download-out'));
  console.log('Download-only artifact ready: download-out/');
}
