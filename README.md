# h2-server — demo de HTTP/2 (RFC 9113)

Servidor HTTPS mínimo, sem dependências, que entrega uma página com HTML + CSS + JavaScript + SVG
por **streams concorrentes dentro de uma única conexão TCP/TLS** — e permite provar isso com `curl`,
com o DevTools ou contando sessões do lado do servidor.

Trabalho prático da disciplina de Redes de Computadores (IFRS) — implementação do servidor descrito no
documento *HTTP 2* da disciplina (mantido fora deste repositório), com os ajustes explicados em
[Notas](#notas-de-protocolo).

## Requisitos

- Node.js **>= 20.11** (`node --version`)
- `openssl` no PATH (só para gerar o certificado autoassinado na primeira execução)
- `curl` com HTTP/2 (todas as builds recentes têm: `curl -V`)

## Como rodar

```bash
node server.mjs          # demo     → https://localhost:8443
node server-count.mjs    # contador → https://localhost:8445
node h2c.mjs             # sem TLS  → http://127.0.0.1:8080  (só curl)
```

O certificado é gerado no primeiro boot em `certs/` (autoassinado, SAN `localhost` + `127.0.0.1`).
Essa pasta está no `.gitignore` — chave privada não vai para o repositório.

No navegador: abra `https://localhost:8443` e aceite o aviso de certificado
(*Avançadas → Ir para localhost (não seguro)*). A própria página imprime o protocolo de cada recurso:

![Demo aberto no Chrome](docs/demonstracao.png)

## Verificação com curl

```bash
curl -k --http2 -I https://localhost:8443/          # HTTP/2 200
curl -k -v --http2 https://localhost:8443/ 2>&1 | grep ALPN   # ALPN protocol: h2
curl -k --http1.1 https://localhost:8443/           # exit 35: alert 120 (no application protocol)
```

A última linha é intencional: `allowHTTP1` foi removido do servidor, então o ALPN só oferece `h2`
e um cliente HTTP/1.1 é recusado **no handshake**, rápido e explícito, em vez de ficar pendurado.

## Medindo a multiplexação

Com `server.mjs` rodando (o servidor aplica 150 ms de atraso artificial em cada asset):

```bash
node bench/parallel.mjs      # 4 streams concorrentes, 1 sessão
node bench/sequential.mjs    # mesmas 4 requisições, uma após a outra
```

| Execução | Tempo |
|---|---|
| 4 requisições sequenciais, mesma sessão | **625 ms** |
| 4 streams paralelas, mesma sessão | **171 ms** |

A diferença (~4×150 ms sobrepostos) é a multiplexação. Atraso real de rede seria substituído por RTT.

## Prova do lado do servidor (sessões × streams)

`server-count.mjs` loga cada sessão h2 e cada stream. Quatro requisições pela mesma conexão:

```bash
curl -sk --http2 -o /dev/null https://localhost:8445/ https://localhost:8445/a.css \
                        https://localhost:8445/b.svg https://localhost:8445/c.js
```

```
[sessão #1] aberta (ALPN=h2)
  stream  1  rota=/            sessão #1
  stream  2  rota=/a.css       sessão #1
  stream  3  rota=/b.svg       sessão #1
  stream  4  rota=/c.js        sessão #1
[sessão #1] fechada — total de 1 sessão(ões) na execução
```

No navegador é ainda mais claro: abrir a página e recarregar 2–3 vezes produz **1 sessão e 13 streams**
(o `favicon.ico` entra no primeiro carregamento; recarregar reaproveita a conexão e abre só 4 streams novos).

Saídas completas das execuções em [`docs/medicoes.md`](docs/medicoes.md).

## DevTools: quais colunas realmente provam o quê

| Coluna | Existe em | Observação |
|---|---|---|
| **Protocol** | Chrome/Chromium e Firefox | `h2` em todas as linhas, inclusive nas 404 |
| **Connection ID** | **só Chrome/Chromium** | oculta por padrão; fica no **fim** do menu de contexto do cabeçalho (depois de *Priority*) |
| **Remote Address** | ambos | mesma porta para todos os recursos da origem |

O Firefox 160 não tem a coluna Connection ID (não existe no painel Rede). Por isso a prova mais
confiável aqui é o contador do servidor ou `ss`:

```bash
ss -tn state established '( sport = :8443 )'   # 1 conexão, independente de quantos recursos
```

## Estrutura

```
server.mjs           demo: rotas em memória, streams concorrentes, só h2
server-count.mjs     diagnóstico: conta sessões e streams (porta 8445)
h2c.mjs              variante mínima sem TLS, "prior knowledge" (porta 8080)
lib/cert.mjs         lê/gera o certificado autoassinado (openssl via execFileSync)
bench/parallel.mjs   4 streams em 1 sessão
bench/sequential.mjs 4 requisições em série na mesma sessão
docs/demonstracao.png  página aberta no navegador
docs/medicoes.md     saídas reais dos comandos acima
```

## Notas de protocolo

- **Framing binário + streams**: cada requisição é um stream identificado, dividido em frames
  (`HEADERS`, `DATA`, `RST_STREAM`, …). É o que permite intercalar respostas na mesma conexão —
  o `setTimeout` de 150 ms existe só para tornar a intercalação observável.
- **HTTP/1.1 não é atendido de propósito.** `allowHTTP1: true` aceita o ALPN `http/1.1`, mas se o
  código só registra o evento `stream` (API de frames) nenhuma requisição HTTP/1.1 é respondida:
  o cliente pendura até timeout. E, misturando `stream` e `request` no Node 24, o h2 dispara os
  **dois** handlers (`ERR_HTTP2_HEADERS_SENT`). Uma API, não duas.
- **Stream abortado**: `setTimeout` mantém referência ao stream; se o cliente desiste no meio,
  `stream.respond()` lança `ERR_HTTP2_INVALID_STREAM` de forma síncrona e derruba o processo.
  Daí o `if (stream.destroyed) return` antes de responder.
- **TLS e ALPN**: a especificação permite `h2c`, mas todo navegador exige TLS para h2; o protocolo
  é acordado dentro do handshake (ALPN), sem RTT extra. `h2c.mjs` serve apenas para laboratório com
  `curl --http2-prior-knowledge`.
- **HoLB continua no TCP**: a multiplexação resolve o bloqueio de fila do nível HTTP; um segmento TCP
  perdido ainda trava todos os streams daquela conexão — o motivo de existir HTTP/3 sobre QUIC.
- **Server Push foi removido**: Chrome 106 (set/2022) e Firefox 132 (out/2024) desativaram
  `PUSH_PROMISE`; o substituto é `103 Early Hints` + `preload`. Prioridades por árvore também caíram
  em desuso — a extensão do RFC 9218 (`Priority`/`PRIORITY_UPDATE`) é a que vale.

## Referências

- RFC 9113 — HTTP/2 (obsoleta a RFC 7540)
- RFC 9218 — Extensible Prioritization Scheme for HTTP
- RFC 9114 — HTTP/3
- Node.js `node:http2` — <https://nodejs.org/api/http2.html>

## Licença

MIT — ver [LICENSE](LICENSE).
