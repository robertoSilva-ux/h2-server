# Medições — saídas reais

Ambiente: Fedora Linux 45 (`7.3.4-300.fc45.x86_64`), Node **v24.18.0**, curl **8.21.0** com
nghttp2 1.69.0. Servidores em `127.0.0.1`, certificado autoassinado gerado no primeiro boot.

## 1. Boot e certificado

```
$ node server.mjs
h2 em https://localhost:8443

$ ls certs
localhost-key.pem
localhost.pem

$ openssl x509 -in certs/localhost.pem -noout -subject -ext subjectAltName
subject=CN=localhost
X509v3 Subject Alternative Name:
    DNS:localhost, IP Address:127.0.0.1
```

## 2. curl: versão negociada, recusa de HTTP/1.1, 404

```
$ curl -sk --http2 --max-time 5 -o /dev/null -w 'proto=%{http_version} status=%{http_code}\n' https://localhost:8443/
proto=2 status=200

$ curl -sk --http1.1 --max-time 5 -o /dev/null -w 'status=%{http_code}\n' https://localhost:8443/
status=000
  exit=35          # imediato: "tlsv1 alert no application protocol" (alert 120)

$ echo | openssl s_client -connect 127.0.0.1:8443 -alpn h2       → ALPN protocol: h2
$ echo | openssl s_client -connect 127.0.0.1:8443 -alpn http/1.1 → No ALPN negotiated + alert 120

$ curl -sk --http2 --max-time 5 -o /dev/null -w 'status=%{http_code}\n' https://localhost:8443/nada
status=404
```

Observação: antes de remover `allowHTTP1`, o `curl --http1.1` não falhava — ficava pendurado até
timeout (exit 28), porque o ALPN aceitava `http/1.1` e não havia handler para responder.

## 3. Multiplexação: paralelo × sequencial

O servidor aplica 150 ms de atraso artificial a cada asset.

```
$ node bench/parallel.mjs
4 streams paralelas em 1 sessão (ALPN=h2): 171 ms
bytes por stream: 267 + 246 + 265 + 267

$ node bench/sequential.mjs
4 requisições sequenciais na mesma sessão: 625 ms
marcos: /style.css 166ms (267B) → /app.js 320ms (246B) → /icon.svg 472ms (265B) → /style.css 625ms (267B)
```

## 4. Estabilidade sob abort

```
$ for i in 1 2 3; do curl -sk --http2 --max-time 0.05 -o /dev/null https://localhost:8443/style.css; printf 'exit=%s ' $?; done
exit=28 exit=28 exit=28

$ curl -sk --http2 --max-time 5 -o /dev/null -w 'servidor vivo: status=%{http_code}\n' https://localhost:8443/
servidor vivo: status=200
```

Sem a guarda `if (stream.destroyed) return`, o primeiro abort derrubava o processo:

```
Error [ERR_HTTP2_INVALID_STREAM]: The stream has been destroyed
    at ServerHttp2Stream.respond (node:internal/http2/core:3007:13)
    at Timeout._onTimeout (server.mjs)
```

## 5. Sessões × streams (server-count.mjs, porta 8445)

```
$ curl -sk --http2 -o /dev/null https://localhost:8445/ https://localhost:8445/a.css \
                          https://localhost:8445/b.svg https://localhost:8445/c.js

[sessão #1] aberta (ALPN=h2)
  stream  1  rota=/            sessão #1
  stream  2  rota=/a.css       sessão #1
  stream  3  rota=/b.svg       sessão #1
  stream  4  rota=/c.js        sessão #1
[sessão #1] fechada — total de 1 sessão(ões) na execução
```

No navegador (abrir + 2 recargas): 1 sessão, 13 streams — `favicon.ico` no primeiro carregamento,
4 streams por recarga, **zero** conexões novas:

```
[sessão #1] aberta (ALPN=h2)
  stream  1  rota=/           sessão #1
  stream  2  rota=/a.css      sessão #1
  stream  3  rota=/c.js       sessão #1
  stream  4  rota=/b.svg      sessão #1
  stream  5  rota=/favicon.ico sessão #1
  stream  6..9  rota=/ (a.css, b.svg, c.js)   sessão #1
  ... stream 13  rota=/c.js   sessão #1
```

## 6. Conexão TCP no sistema operacional

Com a página carregada no Chrome (4 recursos + favicon):

```
$ ss -tn state established '( sport = :8443 )'
0  0  127.0.0.1:8443  127.0.0.1:46372
total=1
```

## 7. h2c (HTTP/2 sem TLS)

```
$ node h2c.mjs
h2c em http://127.0.0.1:8080

$ curl -s --http2-prior-knowledge --max-time 5 -w ' <- proto=%{http_version}\n' http://127.0.0.1:8080/rota-h2c
<h1>h2c</h1><p>rota /rota-h2c</p> <- proto=2

$ curl -s --http1.1 --max-time 5 -o /dev/null -w 'status=%{http_code}\n' http://127.0.0.1:8080/
status=000   # exit 1: conexão cai, o servidor espera o preface do h2
```

## 8. Navegador

`performance.getEntriesByType('resource')` na página do demo:

```json
{ "documento": "h2",
  "recursos": [ "style.css   nextHopProtocol=h2",
                "icon.svg    nextHopProtocol=h2",
                "app.js      nextHopProtocol=h2",
                "favicon.ico nextHopProtocol=h2" ] }
```

Texto impresso na própria página: `via -> style.css: h2 | icon.svg: h2 | app.js: h2`

Sobre a coluna *Connection ID* do DevTools: existe só no Chrome/Chromium, oculta por padrão, no fim
do menu de contexto do cabeçalho (depois de *Priority*). O Firefox 160 não tem essa coluna no painel
Rede — por isso a prova usada aqui é o contador do servidor (§5) e o `ss` (§6).
