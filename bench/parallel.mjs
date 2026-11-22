// Mede multiplexação: N streams concorrentes na MESMA sessão h2.
// Requer o servidor de demo rodando (node server.mjs).
//
//   node bench/parallel.mjs
import http2 from 'node:http2';

const BASE = process.env.H2_URL ?? 'https://localhost:8443';
const PATHS = ['/style.css', '/app.js', '/icon.svg', '/style.css'];

const session = http2.connect(BASE, { rejectUnauthorized: false });
session.on('error', (e) => { console.error('erro de sessão:', e.message); process.exit(1); });

const t0 = performance.now();
const bytes = await Promise.all(PATHS.map((p) => new Promise((resolve) => {
  const s = session.request({ ':path': p });
  let n = 0;
  s.on('error', () => resolve(0));
  s.on('data', (c) => (n += c.length));
  s.on('end', () => resolve(n));
})));
const ms = Math.round(performance.now() - t0);

console.log(`${PATHS.length} streams paralelas em 1 sessão (ALPN=${session.alpnProtocol}): ${ms} ms`);
console.log(`bytes por stream: ${bytes.join(' + ')}`);
session.close();
