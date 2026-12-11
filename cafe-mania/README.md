# Café Mania — clone funcional de cafeanimado.com

Clone do jogo **Café Mania** (alpha de fãs em [cafeanimado.com](https://cafeanimado.com/))
com o **frontend real de produção** servido localmente e um **backend Node próprio,
autoritativo**, que responde o mesmo contrato (`/api/coffe/*`, SSE `/api/realtime`,
WebSocket `/game/ws`).

- `public/` guarda o espelho do site: bundle Vite com hash, shaders, fontes, sprites,
  áudio, catálogos JSON, manifest e páginas — é o cliente original rodando de verdade,
  sem redesenho.
- O servidor em `server/` reproduz as respostas a partir de capturas reais da API
  (`_referencia/api/*.json`), mantendo o formato, os nomes de campo e as mensagens.
- A simulação (cozinha, clientes, economia, níveis, suprimentos, vizinhança) roda
  no servidor; o cliente só desenha e envia comandos.

## Como rodar

Pré-requisito: **Node ≥ 18**. Sem dependências npm.

```powershell
npm start                 # http://localhost:3000
npm test                  # suíte de fumaça (44 verificações, porta efêmera)
```

Flags de desenvolvimento (env):

| Variável | Efeito |
|---|---|
| `PORT` / `HOST` | porta/host (padrão `3000` / `0.0.0.0`) |
| `MIRROR_ONDEMAND=1` | qualquer asset que faltar em `public/` é baixado do site ao vivo e passa a ser servido local (cache) |
| `MIRROR_ORIGIN` | origem do espelho (padrão `https://cafeanimado.com`) |
| `DEV_PROBE=1` | logs de WebSocket (`join`, `welcome`, `walk`) e sonda de runtime no cliente |
| `DEV_PROBE_WRAP=1` | liga o Proxy campo-a-campo da sonda (pesado: +~20 s na abertura) |
| `DEV_MAILBOX=1` | e-mails de confirmação/recuperação em `GET /api/coffe/dev/mailbox` e `data/mailbox.json` |
| `ALLOW_OPEN_SIGNUP=1` | cadastro direto, sem convite |
| `MAINTENANCE=1` + `MAINTENANCE_MESSAGE` | `/status` e o jogo entram em manutenção |
| `CAFE_DATA_DIR` | diretório de dados alternativo (os testes usam um temporário) |
| `EXCHANGE_RATE` | caféOuros por caféGrana na troca (padrão 100) |
| `CAFE_SSO_SECRET` | segredo HMAC do login único vindo de outro sistema (ver abaixo) |
| `ADMIN_EMAILS`, `TURNSTILE_*`, `DISCORD_*`, `PAGARME_*` | integrações opcionais (desligadas por padrão) |

O estado fica em `data/db.json`. **Uma instância por vez** — dois processos no mesmo
arquivo brigam pelo último save.

## Embutir em outro sistema (aba com login único)

O jogo é um app separado (`public/` + este servidor, zero dependências) e entra em
qualquer sistema como **iframe numa aba**, publicado num **subdomínio do mesmo
domínio** (ex.: `jogo.meusistema.com`). Os caminhos do cliente são absolutos
(`/api/coffe/...` e `/assets/...`), então montar em subpasta não funciona. O cookie
de sessão vai com `SameSite=None; Secure` e a CSP libera o iframe do anfitrião
(`CAFE_FRAME_ANCESTORS`). Atrás de um proxy com HTTPS (nginx/Caddy) repassando o
upgrade de WebSocket, basta:

```html
<iframe src="https://jogo.meusistema.com/play" style="width:100%;height:100%;border:0"
        allow="autoplay; fullscreen" title="Café Mania"></iframe>
```

**Login único (SSO):** o sistema anfitrião gera um token curto
`base64url({sub,email,name,exp,jti}).HMAC-SHA256(CAFE_SSO_SECRET)` **no servidor**
(e nunca no bundle do cliente) e abre
`GET /api/coffe/sso?token=...` no iframe. Este servidor valida assinatura/validade/
uso único, cria ou localiza o jogador pelo `sub` (vinculando pelo e-mail na primeira
vez), abre a sessão e redireciona para `/play#sess=<token>`. O mesmo segredo vai nas
variáveis dos dois lados (`CAFE_SSO_SECRET`); no anfitrião, `CAFE_GAME_URL` aponta
para este servidor. A integração de referência está no **GestãoSucena**
(`feat/cafe-mania-aba`: rota `/cafe-mania`, item na sidebar e
`src/lib/cafe-sso.ts`, que valida o token do Supabase antes de assinar).

**Sem depender de cookie de terceiros:** dentro de um iframe de outra origem o
navegador pode bloquear o cookie. Por isso `public/session-bridge.js` (injetado em
todas as páginas HTML) lê o `#sess=` do link, guarda o token no `localStorage` e
acrescenta `Authorization: Bearer <token>` nas chamadas `/api/coffe/*`. A sessão é
**assinada e sem estado** (`base64url({u,v,e,s,m,n}).HMAC`), então vale em qualquer
instância do container; se a instância ainda não viu a conta, ela materializa o
jogador a partir dos dados assinados do token (id estável por `sub`).

**Vizinhos = contas do sistema:** no boot (e a cada 10 min) o servidor lê
`GET /auth/v1/admin/users` do Supabase (`SUPABASE_SERVICE_ROLE_KEY`) e cria/localiza
um café para cada conta, deixando todos como vizinhos mútuos. Conta nova no sistema
aparece sem reinstalar nada; remoções ficam gravadas em `removedUsers` no snapshot
e não voltam no merge.

## Contas e dados de teste

| Conta | Senha | Papel |
|---|---|---|
| `teste.ui@cafe.dev` | `senha12345` | dono do café principal (`@teste_ui`, "Meu Café") |
| `bia@cafe.dev` | `senha12345` | vizinha com café montado |
| `caio@cafe.dev` | `senha12345` | vizinho com café montado |
| `ffaahsiilva@gmail.com` | `familia10` | conta do He (`@familia10`, "Família"), café novo |

Ferramentas de dados (idempotentes, rodar com o servidor parado):

```powershell
node tools/seed-room.cjs        # piso/paredes/cozinha/mesas do café principal
node tools/seed-neighbors.cjs   # cria Bia e Caio, monta os cafés e a amizade
node tools/seed-missao.cjs      # metas da missão inicial cumpridas (testa o resgate)
node tools/seed-levelup.cjs     # avisos de "novo nível" pendentes
node tools/set-level.cjs 40     # ajusta o XP para um nível alvo
node tools/sync-catalogs.cjs    # copia catálogos de café/suco do espelho para server/data
node tools/build-npc-guests.cjs # aparências reais de NPC para os clientes
node tools/create-account.cjs ffaahsiilva@gmail.com Familia10 familia10 "Família" # cria conta já logável
node tools/diag-path.cjs        # mostra porta, móveis bloqueando e caminho até cada cadeira
node tools/fix-stuck-items.cjs  # resgata móvel comprado que ficou preso em (0,0)
node tools/test-room-move.cjs teste.ui@cafe.dev senha12345 3050000  # compra -> baú -> arrasta -> guarda
node tools/test-portions.cjs    # porção conta e o prato sai do balcão quando zera
node tools/test-light-request.cjs # pedido de luz de Natal entre duas contas (Bia -> teste)
node tools/check-room-layout.cjs  # paredes/piso por tile depois da expansão (12x14 = 25/25 e 143/143)
node tools/watch-guests.cjs u_88f4e05ab1b34ad1801f 20  # acompanha fases/tiles dos clientes
node tools/watch-waiter.cjs      # acompanha o garçom (fase, balcão, prato, mesa)
node tools/test-chef-carry.cjs   # chef: "Servindo" 2s -> carrying -> placing -> balcão
node tools/test-chef-clean.cjs   # limpar fogão: pose cleaning 2s -> limpo no fim
node tools/test-levelup.cjs      # nível/vagas de garçom, pele natural, pilha, portas, fluxo
node tools/test-missions.cjs     # série de missões (29 estágios): view, skip, claim, mapa
node tools/convert-xp-curve.cjs  # migra XP da curva antiga p/ a nova preservando o nível
```

> A conta principal de teste está no **nível 40** (`node tools/set-level.cjs 40`) para
> liberar suprimentos, garçons e demais painéis. `node tools/set-level.cjs 5` volta ao
> começo.

## Estrutura

```
public/                  frontend real espelhado (index.html, assets/*, sw.js, manifest)
server/
  index.cjs              HTTP, estáticos/SPA, rotas /api/coffe/*, SSE, WS upgrade, espelho
  contract.cjs           monta as respostas no formato capturado (playerState, roomView,
                         cookingView, neighborsView, missionsView, suppliesView, ...)
  game.cjs               regras: receitas, XP/nível, limites, cozinha, sala, clientes (NPCs),
                         máquinas, temperos, missões, diária
  ws.cjs                 WebSocket RFC 6455 do café (/game/ws): ticket, welcome, atores, seq
  store.cjs              persistência JSON, sessões, scrypt, mailbox
  env.cjs                leitor de .env sem dependências
  data/                  catálogos estáticos capturados (itens, configurações, temporadas,
                         cafés, sucos, temperos, presentes, visuais de NPC...)
data/db.json             estado dos jogadores (ignorado pelo git)
_referencia/             30 respostas reais da API usadas como contrato
tools/                   seeds, scanners do bundle e utilitários de captura
test/smoke.cjs           testes end-to-end
```

## API — `/api/coffe/*`

Erros sempre no formato `{data:{}, message, status}`; sessão no cookie HttpOnly
`coffe_session`.

**Conta** — `status`, `access/config`, `session`, `login`, `logout`, `logout-all`,
`waitlist(+confirm)`, `invite/check`, `referral/(mine|claim)`, `signup(+confirm)`,
`password/(forgot|reset)`, `account/(password|name|terms|delete|export|photo|discord*)`,
`telemetry`.

**Jogo** — `player-state`, `level-ups/ack`, `cafe-name`, `tutorial/done`, `cafe/open`,
`recipe-tuning`, `cooking` (+`start|serve|cancel|clean|spice|spices/purchase|counter/discard|serve-client`),
`coffees`, `juices`, `machines/click`, `supplies` (+`order|rush|save|collect|discard|cancel`),
`resources` (+`recharge`, `:itemId`), `exchange`, `room` (+`purchase|place|move|rotate|store|paint|sell|sell_all|expand|patio|upgrade_machine`),
`neighbors` (+`request|respond|accept|decline|remove|help|clean|spice|critic|visit|sync|search|profile|spice-needs`),
`gifts` (+`send|claim`), `notices` (+`read`), `daily` (+`claim|visit`),
`missions` (+`start|claim|skip`), `mission-map`, `achievements` (+`claim`),
`special-missions`, `season`, `natal` (+`claim|local-objectives|light|buy|exchange|light-requests(/send)`),
`celebration` (+`claim`), `academy` (+`claim|local-objectives|travel|utensil`), `appearance`
(+`effects|wardrobe-unlocks`), `npc-appearance`, `chat` (`state`, canais, mensagens, SSE `events`),
`waiters`, `mystery-boxes`, `rewards` (+`consume`), `support`, `support-shop` (+`webhook`),
`feedback`, `visit-meals/status`, `redeem-codes`, `dev/mailbox`.

**Admin** — métricas, limites/XP, jogadores, convites, pratos, missões, apoio,
feedback, chat, equipe, eventos e ações em massa.

## Tempo real (`/game/ws`)

1. `POST /api/coffe/game-ticket {roomId?}` → `{ticket, room, serverNow, mode}` (1 uso).
2. Cliente envia `{type:"join", ticket, version}`.
3. Servidor responde `welcome {epoch, seq, serverNow, selfId, world, actors}` e `status`.

Regras de sequência que o cliente **valida e fecha a conexão se quebrarem**:

- todas as mensagens numeradas carregam `epoch`, `seq` (sequencial), `serverNow`;
- `ack`, `error` e `guest_meal` não avançam a sequência, mas **precisam** de `seq`
  inteiro válido: o cliente valida `Number.isSafeInteger(seq)` antes de isentar o tipo.
  Por isso `roomEventRaw` repete o `seq` atual da sala em vez de omiti-lo;
- `status`/`latency` não carregam `seq` (o cliente trata esses dois tipos antes da validação);
- o frame de `close` do cliente é respondido com um `close` equivalente (sem isso o
  browser reporta 1006);
- `payment` vai como `{type:"payment", payment:{actorId, gold}}` — o cliente lê a
  propriedade `payment`, não o `type`.

Atores (jogador e NPCs) trazem `tx, ty, direction (0..7), outside` e, ao andar,
`move {from:{tx,ty}, to:{tx,ty}, startedAt, duration, direction}` — `from` é
obrigatório para o cliente interpolar. Cada `walk` vale **um tile por segmento**
(666 ms ortogonal / 942 ms diagonal) e o resto vai em `route`; terminada a rota o
servidor reenvia o ator com `move: undefined` e `route: []`. Sem esse "limpa", o
boneco ficava parado e **andando no lugar** (clique no próprio tile também cai nesse
caso e é tratado como parada).

A direção é a do **`Qd` do cliente**: ele projeta o vetor de tiles na tela
(`sx = dx - dy`, `sy = dx + dy`) e arredonda em 45°. O `direction` que vale é o do
**último trecho** (quem para fica virado para onde estava indo), não o do começo do
passeio. Tabela tirada do `AvatarRenderer` (`360/8 = 45°` por passo) conferida no
guarda-roupa:

| `direction` | olha para |
|---|---|
| 0 | frente (para a câmera) |
| 1 | frente-direita (tile leste) |
| 2 | direita |
| 3 | costas-direita (tile norte) |
| 4 | costas |
| 5 | costas-esquerda (tile oeste) |
| 6 | esquerda |
| 7 | frente-esquerda (tile sul) |

Antes o `walk` do humano usava `atan2(-dy, dx)`, sem a projeção isométrica, e caía
45° fora em todos os tiles: o jogador andava e parava virado para o lado errado.

## Regras implementadas

- **Cozinhar** → prato no fogão → servir ao balcão → clientes (NPCs) entram, sentam,
  pedem a porção do balcão, comem (com som), pagam em caféOuros/XP e vão embora.
  A simulação roda no servidor a cada 140 ms: cada cliente anda um tile por trecho
  (666 ms, como no cliente real), entra pela rua, atravessa a porta, procura a cadeira
  por BFS ortogonal (piso e papel de parede não bloqueiam) e sai pela porta de volta
  para a rua. Com mais de uma porta colocada, cada cliente usa a **porta mais próxima**
  (`nearestDoor`: menor caminho BFS por dentro ao sair; menor trajeto calçada + dentro
  ao entrar). O **fluxo cresce com o nível e com a expansão**: o teto de clientes é
  `1 + nível/4 + bônus de expansão (tiles) + satisfação`, limitado às cadeiras, e o
  intervalo entre chegadas cai com nível/tamanho (mín. 2,5 s). Fora da sala ele usa o **mesmo caminho em L do cliente real**
  (`W3`/`dq`): nasce num ponto da borda do terreno (`pickSpawnPoint`: topo em y=-20,
  baixo em y=26, direita em x=24), anda pela calçada até o alinhamento da porta e só
  então entra; a saída é a mesma perna invertida. Nada de nascer/teleportar dentro do
  café. Os atores são transmitidos pelo WebSocket (`actors`, `payment`, `food`)
  com `move`, `route`, `chairId`, `tableId`, `food`, `action` (`seated`/`eating`).
  Ao sentar, a direção vem da **rotação da cadeira** (`0→1`, `1→7`, `2→5`, `3→3`,
  a mesma tabela do servidor real), então o cliente fica virado para o lado que o
  encosto da cadeira aponta. A aparência é sorteada por grupo do guarda-roupa real,
  sem peças de cozinheiro (chapéu/uniforme de chef são só do chef do café) e com
  **pele natural apenas** — a lista capturada inclui tons fantasia (verde/roxo/azul),
  que ficam fora do sorteio de cliente (e quem já entrou com tom fantasia é corrigido
  no tick). Cabelo mantém as cores do catálogo original.
  O evento `guest_meal` fica reservado a visitas de vizinhos reais (no cliente ele abre
  o aviso “um vizinho comeu aqui!”).
- **Servir do fogão (animação do chef)**: ao clicar no prato pronto, o chef anda até o
  fogão, o cliente manda `serve_prepare` e o servidor responde o ator com
  `state: "serving"` + `action: {kind: "serve_prepare", duration: 2000}` virado para o
  fogão — é isso que mostra a barra **“Servindo”** (2 s, o `tf` do bundle) com o clip
  COOKING. No fim, o `POST /cooking/serve` tira o prato do fogão, mas o prato **não**
  teleporta para o balcão: a sala anda com o chef em `state: "carrying"` + `food`
  (prato desenhado na mão, clip de carregar) tile a tile até o balcão, faz `placing`
  (900 ms, virado para o balcão) e só então o prato entra no balcão
  (`placePendingServe` + evento `food`). Sem sala WS aberta, o `serve` coloca na hora
  (compatível com a API/testes). Clicar para andar no meio cancela a entrega e o prato
  vai ao balcão na hora, sem se perder. `tools/test-chef-carry.cjs` confere a sequência.
  Todo broadcast do chef manda `state` explícito (`"idle"` quando parado): omitir o
  campo fazia o merge do cliente manter o estado anterior e o clip de `placing`
  repetia sem parar.
- **Preparar (animação de colocar no fogão)**: o job nasce com janela de preparo —
  `preparingAt` 2 s antes de `startedAt` (`PREP_MS`, o `oV` do cliente). Nesse período
  o servidor mantém o chef em `state: "cooking"` virado para o fogão e o cliente mostra
  a barra **“Cozinhar”** progressiva; ao virar `startedAt`, o prato entra em cozimento
  (balão com tempo restante) e o chef volta a ficar livre. Temperos de rapidez não
  cortam a janela; o instantâneo zera os três tempos.
- **Limpar (animação do fogão sujo)**: ao clicar no fogão sujo, o chef anda até ele e o
  `POST /cooking/clean` dispara a pose `state: "cleaning"` +
  `action: {kind: "cleaning", stoveId, duration: 2000}` — a barra **“Limpar”** e o
  efeito de esfregar vêm dessa ação. A limpeza só é aplicada no fim dos 2 s (a resposta
  HTTP espera a animação; cliques repetidos no mesmo fogão compartilham o voo).
  `tools/test-chef-clean.cjs` confere a sequência e o atraso da resposta.
- **Balcão**: cada prato tem `portions` (as porções do prato, quantidade original da receita
  — nachos 15, x-tudo 25...). O prato novo vai **para o balcão que já guarda a mesma
  receita** quando existe (as porções **somam** na mesma pilha, um prato só), senão
  para um balcão livre. Cada cliente servido
  desconta uma; ao chegar a zero o prato **sai do balcão** (`foodId/recipeId` limpos),
  o desenho some e o balcão volta a aceitar outro prato do fogão. O número aparece
  no balão “N porções restantes” do cliente.
- **Garçom**: quem tem funcionário contratado vê o ator `waiter:<id>` na sala (também
  no `welcome` e em `world.employees/waiters`). Ele fica ocioso (`waiter_idle`), vai ao
  balcão (`waiter_reach_pickup`), carrega a porção (`waiter_delivery`), serve o cliente
  (`waiter_reach_serve`) e volta ao posto — com a mesma porção/desconto do balcão. Com
  garçom ativo o cliente sentado não se serve sozinho: espera o garçom. Enquanto carrega,
  o ator leva `food: {id, counterId, recipeId, portions, profitGold}` — é esse campo que
  o cliente usa para desenhar o prato certo na mão e descontar a porção no rótulo do
  balcão. O posto de trabalho é escolhido por `spotBeside`: um vizinho ortogonal do
  footprint do balcão que seja **livre e alcançável por BFS**, com preferência para o
  lado com mais chão aberto (nunca atrás do balcão encostado na parede); sem caminho o
  garçom não sai andando e o cliente é liberado. O mesmo vale para o tile onde ele serve
  a mesa. Chegando ao balcão ele vira **de frente para o balcão** (é a ação de pegar o
  prato) e na mesa vira para a cadeira do cliente; quando volta ao posto e para, fica
  com a direção da **última perna da caminhada**, como os outros atores.
- **Economia**: custo na hora de cozinhar, XP ao servir, prato estraga, fogão suja,
  temperos reais (`salt/pepper/thyme/thyme_ultra/instant/sage`, comprados em caféGranas)
  com `jobId` idempotente, energia e suprimentos. Sal/Pimenta aumentam as porções,
  Tomilhos adiantam o preparo, Condimento deixa pronto na hora e Sálvia recupera prato
  estragado.
- **Níveis**: curva `7 × nível^1.25` (nível 1 pede 7 XP, como na captura); XP vem de
  colocar o prato no balcão (XP da receita), de cada porção comida (1/10 do XP da
  receita, mín. 1), missões e prêmios. Ao subir, o servidor registra o aviso em
  `playerState.levelUps` (`{level, gold, waiters, waiterSlots, recipes[]}`), credita
  o ouro e **grava as vagas de garçom do novo nível**; `level-ups/ack` confirma.
  Vagas seguem os níveis capturados `[1,7,15,23,37,46,50,59]` → 1 a 8 vagas, e o
  `tick` destrava as vagas de níveis já alcançados em contas antigas.
  `tools/convert-xp-curve.cjs` migrou o XP acumulado da curva antiga (^1.8)
  preservando nível e fração (backup em `data/db.pre-xp-curve.json.bak`).
- **Missões (série completa)**: 29 estágios sequenciais — Papa dos Pudins (3, com o
  estágio 0 capturado e “Mais Fogões, Mais Comidas” da captura), Crítico da Culinária
  (3+3+2) e Luigi Pudino (Introdução, Pratos Rápidos, Gourmet, Premium e Chef dos
  Temperos), com os prêmios do guia original do jogo, inclusive os itens de fim de
  curso (Mesa Tiki, Balcão Mármore, Grande Fogão Francês, Super Prateleira).
  `GET /missions` devolve o estágio atual com metas contadas por evento
  (`serve`/`serve_batch`/`cook`/`purchase`/`stove_clean`/`spice_use`/`level` por
  receita/tipo/quantidade, validadas no formato que o cliente aceita), `ready` ao
  completar tudo, `waiting` quando o próximo pede nível maior e `finished` só após
  resgatar todos. Claim avança o estágio (não termina a série no primeiro item);
  skip é por estágio. O **Mapa de Progresso** (`/mission-map`) mostra as trilhas
  Papa (11) e Luigi (18) com passo concluído/ativo/pendente. Conferido por
  `tools/test-missions.cjs` (lógica + skip→claim HTTP em conta descartável).
- **Missões**: trilha com metas `serve`; o painel abre quando a missão está pronta,
  `claim` paga os prêmios e grava `completed`; `finished` remove a missão do payload
  (exigência do validador do cliente).
- **Suprimentos**: encomendas Express/Gourmet/Premium/Jumbo por nível, com vagas na
  plataforma, chegada por tempo, apressar por caféGranas, coleta por energia.
- **Sala**: compra/colocação/pintura/giro/venda de móveis, expansões, quintal,
  upgrade de máquinas; revisão otimista (409 em conflito, idempotência por `requestId`).
  Ao expandir, `ensureRoomLayout` completa o que o novo tamanho exige, como o servidor
  real: **1 piso por tile interno** (`(tilesX-1) x (tilesY-1)`), uma **Estrutura da
  Parede** por tile de borda (rotação 1 no topo, 0 na lateral) + o papel de parede, e o
  canto em (0,0). Antes disso o piso crescia e as paredes ficavam no tamanho antigo.
  A conta principal, em 12x14, fica com 25 paredes (11 topo + 13 lateral + canto) e
  143 pisos; `tools/check-room-layout.cjs` confere isso contra a API.
- **Social**: vizinhos (pedido/aceite/remoção), limpar café (1×/dia), temperar prato
  de vizinho, presentes, visitas (`/play?room=<id>` abre o café do vizinho em modo leitura).
  O catálogo de presentes é o real (`server/data/gifts.json`, capturado de
  `/api/coffe/gifts`) com limite diário por amigo (`sentToday`), custo por amigo e
  entrega de energia, comida, item, material de máquina e luzes de Natal. O convite
  (`/api/coffe/referral/mine`) devolve `{stats:{opened,joined,limit,enabled,disabled},link}`.
- **Caixas** misteriosas com níveis, pesos e limite diário; **conquistas**; **diário**
  no fuso de Fortaleza (UTC−3); **chat** global/privado com SSE e moderação.
- **Natal** (`server/season.cjs`, rotas `/api/coffe/natal*`): edição `natal-2026` com
  12 missões (cozinhar/servir, chaves azul/verde/amarela, luzes), trocas por luzes +
  chaves, pacotes de luzes em caféGranas, árvore entregue na Caixa de Presentes no
  nível mínimo e renas com metas próprias. A árvore precisa estar **colocada** na sala:
  só então o cliente libera acender luzes e trocar prêmios.
- **Academia** (`/api/coffe/academy*`): 4 países × 7 missões + convite (29 no total),
  viagem (com salto pago em caféGranas), utensílios extras por `nextPrice`, livros e
  pratos reais por país (`countries[].unlocked`). As metas usam os pratos do país que
  estão no livro de receitas.
- **Celebração da comunidade**: sete prêmios coletivos; fica `over` no fixture, então
  `claim` responde 409 como no original.
- **Correio**: avisos no formato que o cliente desenha (`friend_invite`,
  `friend_accepted`, `friend_declined`, `cafe_cleaned`, `gift_received`,
  `guest_meal`, `energy_request/received`, `light_request/received`), com
  `requestId` para responder pedidos de luz.

## Verificação

`npm test` sobe o servidor em porta efêmera (`CAFE_DATA_DIR` temporário) e cobre
52 pontos: landing/manifest, status/config/sessão, catálogo, lista→confirmação,
cadastro/login/cookie, estado inicial, nome do café, cozinhar/servir cedo (409)/
cancelar/limpar, sala/revisão conflitante, recursos/recarga/troca, vizinhos, diário,
missões, aviso de nível, máquina de café, encomenda de suprimentos bloqueada por
nível, Natal/Academia/Celebração/Correio (formato e bloqueios), telemetria, mailbox de
dev, SSE `PB_CONNECT`, `game-ticket`, WS `join → welcome`, logout e persistência.

Verificações manuais feitas no clone com o cliente real: entrada, login, nome do café,
sala, cozinhar/servir, cliente NPC pedindo/comendo/pagando (com o efeito de moedas),
missão pronta → resgate, modal de novo nível (fila e confirmação), painéis Loja/Baú/
Expansões/Funcionalidades/Conquistas/Garçons/Decoração/Roupas/Temperos/Despensa/
Correio/Presentes/Mapa/Caixas/Livro de Receitas/Ajustes, encomendas de suprimentos,
visita ao café da Bia (`/play?room=<id>`), missões de Natal, árvore colocada + luzes +
trocas, Academia (viagem, aula, utensílio), pedido de luz entre duas contas
(`node tools/test-light-request.cjs`) e loop de clientes com o WebSocket estável.

## Procedência dos dados

- Contrato e números: capturas reais em `_referencia/api/*.json` (30 endpoints) e
  catálogos estáticos em `server/data/*.json` (itens, sala, temperos, temporadas,
  caixas, conquistas, garçons, receitas).
- Aparência de NPC: combinações reais capturadas de `/api/coffe/waiters`
  (`server/data/npc-guests.json`).
- O backend original é privado e não foi acessado; tudo foi derivado do frontend
  público e das respostas observadas com conta própria.

## Limites conhecidos

- Integrações externas (Turnstile, Discord, Pagar.me/Pix, e-mail real) são opcionais e
  ficam desligadas sem credenciais.
- Sem servidor de produção o "espelho sob demanda" depende do site no ar; assets já
  baixados funcionam offline.
- Não há múltiplos mundos: cada jogador tem um café e as visitas leem o café do vizinho.

## Deploy online + persistência no Supabase

O servidor do jogo salva todo o estado num snapshot JSONB na tabela
`public.cafe_game_state` do Supabase (migration
`supabase/migrations/20261211150000_create_cafe_game_state.sql`) quando
`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` estão definidos — sem elas,
ele cai pro arquivo local `data/db.json` (dev). Com `CAFE_DATA_DIR` definido
(modo de teste), o Supabase fica desligado de propósito.

### Como está publicado (produção atual)

O jogo roda como **container** na Vercel (projeto `cafe-mania`), com processo
Node persistente e WebSocket nativo:

- URL pública: `https://cafe-mania-nine.vercel.app`
- build: `cafe-mania/Dockerfile` (o `render.yaml` na raiz continua valendo
  como alternativa em qualquer host Docker/Node com HTTPS)
- variáveis no projeto `cafe-mania` da Vercel: `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY` (o `CAFE_SSO_SECRET` cai no padrão embutido)
- republicar: `cd cafe-mania && vercel deploy --prod`

No GestãoSucena, o build de produção já aponta para essa URL por padrão
(`src/lib/cafe-sso.ts` e `src/server.ts`); em dev o jogo fica embutido na mesma
origem. Para trocar de host sem alterar código, defina `CAFE_GAME_URL` no
ambiente do site (tem precedência) — e o mesmo `CAFE_SSO_SECRET` nos dois lados
se quiser substituir o segredo embutido.

### Opção: host Node/Docker próprio (Render, Fly, Railway, VPS…)

1. Publique `cafe-mania/Dockerfile` (porta `PORT`) num host que aceite upgrade
   de WebSocket.
2. Configure `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (e, se quiser trocar
   o segredo padrão, `CAFE_SSO_SECRET`).
3. Aponte `CAFE_GAME_URL` no GestãoSucena para a URL pública do jogo.
4. `render.yaml` na raiz do repo é o blueprint pronto para o Render; o plano
   free dorme após inatividade — a primeira abertura demora ~1 min, mas nada
   se perde (o estado vive no Supabase).

### Manutenção: remover contas de teste

`POST /api/coffe/maintenance/purge?sig=...` remove jogadores por handle. A
assinatura é `HMAC-SHA256(CAFE_SSO_SECRET)` de
`{"handles":[...ordenados],"exp":<epoch ms>}` enviado no corpo. Sem
assinatura válida, responde 401.
