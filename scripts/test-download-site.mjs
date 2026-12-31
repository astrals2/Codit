import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { assembleDownloadSite, landingHtml, TECHNICAL_ROUTES, RETIRE_SW } from './build-download-site.mjs';
import { PUBLIC_RELEASE } from '../src/lib/release-downloads.ts';

test('landing uses only official installers; no old web app, script or telemetry', () => {
  const html = landingHtml();
  assert.ok(html.includes(PUBLIC_RELEASE.windows.href));
  assert.ok(html.includes(PUBLIC_RELEASE.android.href));
  assert.ok(html.includes(PUBLIC_RELEASE.version));
  assert.doesNotMatch(html, /<script|supabase|href="\/(auth|projetos|trilhas|conta|admin)/);
  assert.match(landingHtml(PUBLIC_RELEASE,true), /noindex/);
});

test('download artifact is fail-closed and does not mutate native export', () => {
  const fixture = mkdtempSync(join(tmpdir(),'codit-download-'));
  const source = join(fixture,'out'), target = join(fixture,'download-out');
  const files = ['_next/static/chunks/asset.js','icons/octopy-mark.svg','fonts/inter.woff2','sandbox-host.html','index.html','admin.html','projetos.html','projetos/index.html','auth/unallowed.html','pyodide/runtime.wasm','sw.js', ...TECHNICAL_ROUTES.map(r=>r+'.html')];
  try {
    for(const file of files) {
      mkdirSync(dirname(join(source,file)),{recursive:true});
      writeFileSync(join(source,file),file);
    }
    assembleDownloadSite(source,target);
    assert.match(readFileSync(join(target,'index.html'),'utf8'),/Baixar para Windows/);
    for(const route of TECHNICAL_ROUTES) {
      assert.equal(readFileSync(join(target,route+'.html'),'utf8'),route+'.html');
      assert.equal(existsSync(join(target,route,'index.html')), false);
    }
    for(const unexpected of ['admin.html','projetos.html','projetos','auth/unallowed.html','pyodide','manifest.webmanifest']) assert.equal(existsSync(join(target,unexpected)),false,unexpected);
    assert.equal(readFileSync(join(source,'index.html'),'utf8'),'index.html');
    assert.equal(readFileSync(join(source,'sw.js'),'utf8'),'sw.js');
    assert.equal(readFileSync(join(target,'sw.js'),'utf8'),RETIRE_SW);
    rmSync(join(source,'auth/native-callback.html'));
    assert.throws(()=>assembleDownloadSite(source,target),/Missing required technical route/);
    assert.ok(existsSync(join(target,'index.html')));
  } finally { rmSync(fixture,{recursive:true,force:true}); }
});

test('Vercel repository overrides framework detection and preserves exact sandbox CSP', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.framework, null);
  assert.equal(config.buildCommand,'npm run build:download-site');
  assert.equal(config.outputDirectory,'download-out');
  assert.equal(config.cleanUrls,true);
  const sandbox = config.headers.find(rule => rule.source === '/sandbox-host');
  assert.match(sandbox.headers.find(header => header.key === 'Content-Security-Policy').value,/sandbox allow-scripts/);
  assert.match(sandbox.headers.find(header => header.key === 'Content-Security-Policy').value,/frame-ancestors 'self' tauri:\/\/localhost/);
});
