// Contraste com bench/parallel.mjs: mesmas 4 requisições, uma de cada vez,
// na mesma sessão. A diferença de tempo é a multiplexação.
//
//   node bench/sequential.mjs
import http2 from 'node:http2';

const BASE = process.env.H2_URL ?? 'https://localhost:8443';
const PATHS = ['/style.css', '/app.js', '/icon.svg', '/style.css'];

const session = http2.connect(BASE, { rejectUnauthorized: false });
session.on('error', (e) => { console.error('erro de sessão:', e.message); process.exit(1); });

const t0 = performance.now();
const marcos = [];
for (const p of PATHS) {
  const n = await new Promise((resolve) => {
    const s = session.request({ ':path': p });
    let bytes = 0;
    s.on('error', () => resolve(0));
    s.on('data', (c) => (bytes += c.length));
    s.on('end', () => resolve(bytes));
  });
  marcos.push(`${p} ${Math.round(performance.now() - t0)}ms (${n}B)`);
}
const ms = Math.round(performance.now() - t0);

console.log(`4 requisições sequenciais na mesma sessão: ${ms} ms`);
console.log(`marcos: ${marcos.join(' → ')}`);
session.close();
