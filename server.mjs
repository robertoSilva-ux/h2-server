// Demo HTTP/2 (RFC 9113): entrega HTML + CSS + JS + SVG por streams concorrentes
// sobre UMA única sessão TLS/TCP. Sem ALPN http/1.1: só h2.
//
//   node server.mjs   →   https://localhost:8443
import http2 from 'node:http2';
import path from 'node:path';
import { readOrCreateCert } from './lib/cert.mjs';

const { key, cert } = readOrCreateCert(path.join(import.meta.dirname, 'certs'));

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Demo HTTP/2 Multiplexação</title><link rel="stylesheet" href="/style.css"></head>
<body><div class="card"><span class="badge">HTTP/2 ATIVO</span>
<h1>Multiplexação sobre Conexão Única</h1>
<p>HTML, CSS, JS e SVG na mesma sessão TLS/TCP.</p>
<img src="/icon.svg" alt="Ícone H2" width="64" height="64">
<p id="conn-info"></p></div><script src="/app.js"></script></body></html>`;

// Uma única tabela rota → resposta: '/' deixa de ser caso especial.
const routes = {
  '/': { type: 'text/html; charset=utf-8', body: html },
  '/style.css': {
    type: 'text/css; charset=utf-8',
    body: `body{font-family:system-ui,sans-serif;margin:2rem;background:#111827;color:#f9fafb}
.card{border:1px solid #374151;border-radius:8px;padding:1.5rem;max-width:640px}
.badge{display:inline-block;padding:.25rem .6rem;border-radius:4px;background:#059669;font-weight:600}`,
  },
  '/app.js': {
    type: 'application/javascript; charset=utf-8',
    body: `addEventListener('DOMContentLoaded',()=>{
  const p=performance.getEntriesByType('resource').map(e=>\`\${e.name.split('/').pop()}: \${e.nextHopProtocol}\`);
  document.getElementById('conn-info').textContent='via -> '+(p.join(' | ')||'DevTools');
});`,
  },
  '/icon.svg': {
    type: 'image/svg+xml',
    body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
<rect width="64" height="64" rx="12" fill="#2563eb"/>
<text x="32" y="40" font-size="22" font-family="sans-serif" font-weight="bold" fill="#fff" text-anchor="middle">H2</text></svg>`,
  },
};

// Sem allowHTTP1: o ALPN só oferece h2 e cliente HTTP/1.1 é recusado no handshake
// (alert 120 "no application protocol") em vez de ficar pendurado.
const server = http2.createSecureServer({ key, cert });

server.on('stream', (stream, { ':path': route = '/' }) => {
  stream.on('error', () => {});           // reset/abort do cliente: erro async não derruba o processo
  const r = routes[route];

  const reply = () => {
    if (stream.destroyed) return;         // cliente desistiu durante o atraso
    stream.respond(r ? { 'content-type': r.type } : { ':status': 404 });  // 200 é o default
    stream.end(r ? r.body : 'Not found');
  };

  // Atraso só nos assets: é a janela que torna a intercalação visível.
  route === '/' ? reply() : setTimeout(reply, 150);
});

server.listen(8443, '127.0.0.1', () => console.log('h2 em https://localhost:8443'));
