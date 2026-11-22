// Variante mínima: h2c (HTTP/2 sem TLS, "prior knowledge"), 9 linhas de lógica.
// Serve para laboratório com curl; NENHUM navegador fala h2c.
//
//   node h2c.mjs
//   curl --http2-prior-knowledge http://127.0.0.1:8080/
import http2 from 'node:http2';

const server = http2.createServer();   // sem TLS, sem allowHTTP1

server.on('stream', (stream, { ':path': route = '/' }) => {
  stream.respond({ 'content-type': 'text/html; charset=utf-8' });
  stream.end(`<h1>h2c</h1><p>rota ${route}</p>`);
});

server.listen(8080, '127.0.0.1', () => console.log('h2c em http://127.0.0.1:8080'));
