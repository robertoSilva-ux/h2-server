// Diagnóstico: conta sessões h2 (conexões TCP/TLS) versus streams.
// É a prova da multiplexação do lado do servidor — não depende de DevTools.
//
//   node server-count.mjs   →   https://localhost:8445
import http2 from 'node:http2';
import path from 'node:path';
import { readOrCreateCert } from './lib/cert.mjs';

const { key, cert } = readOrCreateCert(path.join(import.meta.dirname, 'certs'));

const routes = {
  '/': {
    type: 'text/html; charset=utf-8',
    body: `<!doctype html><meta charset="utf-8"><title>sessões vs streams</title>
<link rel="stylesheet" href="/a.css"><img src="/b.svg" width="40"><script src="/c.js"></script>
<p id="o"></p>`,
  },
  '/a.css': { type: 'text/css; charset=utf-8', body: 'body{font-family:system-ui;padding:2rem}#o{font-weight:600}' },
  '/b.svg': {
    type: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#059669"/></svg>',
  },
  '/c.js': {
    type: 'application/javascript; charset=utf-8',
    body: `document.getElementById('o').textContent='protocolo: '+performance.getEntriesByType('resource').map(e=>e.nextHopProtocol).join(',');`,
  },
};

let sessions = 0;
const streamsBySession = new WeakMap();

const server = http2.createSecureServer({ key, cert });

server.on('session', (session) => {
  const id = ++sessions;
  streamsBySession.set(session, { id, streams: 0 });
  console.log(`[sessão #${id}] aberta (ALPN=${session.alpnProtocol})`);
  session.on('close', () => console.log(`[sessão #${id}] fechada — total de ${sessions} sessão(ões) na execução`));
});

server.on('stream', (stream, { ':path': route = '/' }) => {
  stream.on('error', () => {});
  const s = streamsBySession.get(stream.session) ?? { id: '?', streams: 0 };
  s.streams++;
  const r = routes[route];
  console.log(`  stream ${String(s.streams).padStart(2)}  rota=${route.padEnd(12)} sessão #${s.id}`);

  const reply = () => {
    if (stream.destroyed) return;
    stream.respond(r ? { 'content-type': r.type } : { ':status': 404 });
    stream.end(r ? r.body : 'Not found');
  };
  route === '/' ? reply() : setTimeout(reply, 150);
});

server.listen(8445, '127.0.0.1', () => console.log('diagnóstico em https://localhost:8445  (recarregue a página e observe o log)'));
