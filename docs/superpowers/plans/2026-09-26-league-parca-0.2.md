# LeagueParça 0.2 — GoFlowCore 2.0, overlay "Parça ao vivo" e correção dos itens

## Contexto

Você pediu três coisas: (1) corrigir os itens que "não aplicam"; (2) um overlay flutuante em partida onde o Parça fala algo útil; (3) usar o **GoFlowCore 2.0 como base de tudo** e a **arte do GoFlowOS**. Também pediu funções extras que valham a pena.

**Causa do bug dos itens (confirmada no seu cliente):** os conjuntos "Parça: Ryze/Evelynn/Malzahar/Ahri" existem no cliente e viram arquivos `Config/Champions/*/Recommended/RIOT_ItemSet_*.json`, mas com `"map":"SR"`. As duas últimas partidas foram **ARAM: Desordem** (fila 2400, mapa 12). `BuildImporter.applyItems` grava sempre `associatedMaps: [11]` (`src/main/lcu/build-importer.ts:288`), então a loja do Howling Abyss esconde o conjunto. Além disso o Parça nunca recebe o modo de jogo no contexto e recomenda build de Summoner's Rift no ARAM.

**Decisões já tomadas com você:** intro do GoFlowOS **uma vez por execução**; overlay com **próximo item + o que fazer** (CS/waves/abates que faltam), **dica da IA ao morrer** e **lembrete de objetivos**.

**Regras da Riot (verificadas):** permitido overlay com recomendações baseadas no **seu próprio estado** via Live Client Data API; proibido rastrear recarga de ultimate/feitiço inimigo, ler memória, imitar a UI da Riot. O overlay segue isso: só API oficial em `127.0.0.1:2999`, clique atravessa a janela, sem teclas simuladas, visual GoFlowOS (não Riot).

Base atual: 104 testes passando, typecheck limpo. pnpm 11 roda pelo Node do runtime do Codex (não está no PATH). A branch `feat/visual-controles-builds` tem muito trabalho não commitado — sugiro commitar antes (só faço se você pedir).

---

## Fase 0 — Itens no mapa certo + modo de jogo no contexto

- `src/shared/contracts.ts`: `GameInfo = { gameId, queueId, queueName, mapId, gameMode }`; `ClientDetails.game: GameInfo | null`; `emptyDetails()` com `game: null`.
- `src/main/lcu/client-details.ts`: ler `GET /lol-gameflow/v1/session` (fora de `None`/`Offline`) via `safe()` → `map.id`, `gameData.queue.{id,name,gameMode}`, `gameData.gameId`. Já confirmado no seu lobby: `map.id 12`, `queue.name "ARAM: Desordem"`, `gameMode "KIWI"`.
- `src/main/lcu/build-importer.ts` `apply(plan, part, game)`:
  - mapa 11 → `[11]`; mapa 12 → `[12]` e título `Parça: Ahri · ARAM`; mapa 30 (Arena) → erro claro ("a Arena não usa conjuntos de itens"); desconhecido/sem lobby → `[]` (todos os mapas).
  - Substitui só o conjunto Parça do **mesmo campeão e mesmo mapa**; os de outros apps continuam intactos.
  - Mensagem diz onde aparece ("na loja do Howling Abyss").
- `src/main/workflow.ts`: passa `state.game` ao `builds.apply`; `clientContext()` ganha `Modo: ARAM: Desordem (Howling Abyss)`.
- `src/main/codex/assistant.ts`: instrução "adapte runas, itens e iniciais ao modo do contexto (ARAM, ARAM: Desordem, Arena…)".
- Testes: `tests/build-import.test.ts` (mapa 12/11/nulo/30, substituição por mapa), `tests/client-details.test.ts` (game info), `tests/workflow-builds.test.ts` (mapa repassado, contexto com modo).

## Fase 1 — GoFlowCore 2.0 como base + arte GoFlowOS

**Pacote.** O `dist/` do `GoFlowOS-main` está desatualizado (sem `GoFlowIntroGate`). Gerar build limpo do goflow-core 2.0.0 com o Vite do próprio GoFlowOS-main, saída fora do repo dele, e vendorizar em `vendor/goflow-core/` (package.json, dist, `media/goflowIntro.mp4`). Dependências (dev, tudo vai no bundle): `goflow-core@file:vendor/goflow-core`, `react`/`react-dom` 19, `framer-motion` 12, `lucide-react`, `@types/react(-dom)`.

**Build.** `scripts/build.mjs`: renderer vira `src/renderer/main.tsx` (esbuild `jsx: automatic`, CSS extraído, `NODE_ENV=production`), copia `assets/brand/*.svg` e o MP4 para `dist/`. `tsconfig.json`: `jsx: react-jsx`. `src/renderer/goflow-core.d.ts` tipa o que usamos.

**Renderer em React** (mesmo comportamento de hoje, nova pele). Lógica pura continua em `src/renderer/view-model.ts` e `rich-text.ts` (reusa `queueControls`, `formatDuration`, `quickPromptText`, `parseRichText`; move para lá `detailText`, rótulo do botão de fila, dicas da seleção).
- `src/renderer/app/`: `App.tsx` (ThemeProvider Abyss/Surface + `GoFlowIntroGate` "Iniciar LeagueParça", uma vez por execução), `TitleBar.tsx` (símbolo líquido GoFlowOS + "LeagueParça" em Inter Tight + rótulo GOFLOWOS 2.0, invocador, alfinete, engrenagem), `Dock.tsx` (cartão de vidro por fase: `NCButton`, `NCBadge`, `NCProgress` no timer da fila, `NCSwitch` no Autoaccept), `Chat.tsx`/`Message.tsx` (bolhas de vidro, `RichText` sem innerHTML, `BuildCard`, `VortexLoader` como "Parça pensando"), `SettingsPanel.tsx` (`NCSwitch`), `Toast.tsx`.
- `src/renderer/app.css` só com tokens GoFlow (`--gf-*`, `--nc-*`): Abyss #071B22, Deep Current, Jade Flow para foco, Vermilion só em ações destrutivas, ondas topográficas de fundo em baixo contraste, easing `cubic-bezier(.22,1,.36,1)`, `prefers-reduced-motion`.
- Remove `src/renderer/renderer.ts` e `style.css`. CSP: + `font-src 'self' data:` e `media-src 'self'`.
- Main: janela e `titleBarOverlay` em Abyss/Ice (troca com o tema); ícone do app e da bandeja gerados do `app-icon.svg` do GoFlowOS por `scripts/make-icons.cjs`.
- Configuração nova: `surfaceTheme` (Abyss padrão).

## Fase 2 — Build v2: ordem de habilidades e feitiços (alimenta o overlay)

- Bloco `leagueparca` ganha `"skills": {"start":["Q","E","W"],"max":["Q","E","W"]}` e `"spells": [{"name":"Flash","id":4}, …]` (`src/main/build-plan.ts` valida e limita).
- `build-importer.ts`: catálogo de feitiços (`/lol-game-data/assets/v1/summoner-spells.json`, filtrado pelo modo) entra no texto do catálogo; `apply(…, 'spells')` faz `PATCH /lol-champ-select/v1/session/my-selection` **só na seleção**, mantendo o Flash na tecla em que você já usa. Auto-aplicação: runas → feitiços → itens.
- `BuildCard` mostra "Habilidades: Q › E › W" e o botão **Aplicar feitiços**.

## Fase 3 — Overlay "Parça ao vivo"

- `src/main/live/live-game.ts`: parser tipado/limitado de `GET https://127.0.0.1:2999/liveclientdata/allgamedata` (reusa `sendLocalRequest` de `src/main/lcu/transport.ts`); lido a cada 2 s só em `InProgress` com o overlay ligado.
- `src/main/live/live-coach.ts` (puro, testável) gera as dicas:
  - **Próximo item + o que fazer:** próximo item da build aplicada que você ainda não tem, custo restante descontando componentes que você já tem (receitas `from` do `items.json`), e conversão: "Rabadon: faltam 850 ≈ 43 CS (~7 waves) ou 3 abates". Avisa ao morrer ("dá pra fechar Rabadon agora" / "faltam…"), quando o ouro alcança o item e a cada ~3 min.
  - **Habilidade no level up:** "Nível 6: suba R" pelo `skills` da build (sem build: só lembra do R em 6/11/16).
  - **Objetivos (só Summoner's Rift):** a partir dos eventos `DragonKill`/`BaronKill`, avisa 1 min antes de renascerem (dragão +5 min, barão/Ancião +6 min). Configuração própria, **desligada por padrão**.
  - **Dica da IA ao morrer:** pede ao Parça (Luna, raciocínio leve) 1 dica de até 2 frases com seu estado, o próximo item e itens/KDA inimigos visíveis no placar; no máximo 1 a cada 2 min, pulada se o chat estiver ocupado. Usa a mesma conversa (o Parça lembra da build que recomendou).
- `src/main/live/overlay-window.ts`: janela transparente, sem moldura, `focusable:false`, `showInactive()` (nunca rouba o foco do jogo), `setIgnoreMouseEvents(true)`, sempre no topo, lateral direita entre o placar e o minimapa. Some fora da partida. Preload próprio só com `onTip`.
- `src/renderer/overlay/`: pilha de até 3 avisos em vidro GoFlowOS (símbolo, rótulo "PARÇA · 12:34", texto, barra de tempo), somem em ~9 s (IA ~14 s).
- `assistant.ts`: troca "não ofereça orientação em partida" por regras para pedidos `[Partida ao vivo]` (curto, seu estado, nunca recargas inimigas).
- Janela principal em partida mostra o feed "Parça ao vivo". Configurações: overlay, dicas da IA, objetivos, botão **Testar overlay**, aviso de que precisa do jogo em **Sem bordas/Janela**.

### Build que muda com os aprimoramentos (ARAM: Desordem)

A Live Client API não informa aprimoramentos (projetos como o ezlol leem a tela). A escolha acontece no início e nos níveis 7/11/15.
- **Catálogo:** os 170 aprimoramentos de ARAM do cliente (`/lol-game-data/assets/v1/cherry-augments.json`, `augmentNameId` `ARAM_*`, nomes em pt-BR) vão ao Parça quando o modo é `KIWI`.
- **Build da partida:** a build aplicada na seleção vira a build ao vivo. Qualquer resposta do Parça durante a partida com bloco `leagueparca` do seu campeão substitui essa build, e o overlay passa a usá-la. O chat fica liberado em partida, com o contexto ao vivo.
- **Na hora da escolha:** com a opção ligada, o app captura a janela do jogo só nesses momentos (arquivo temporário, apagado em seguida). O Parça diz qual aprimoramento combina com a build e como ela muda em cada opção, e isso aparece no overlay.
- **Depois de escolher:** você confirma de dois jeitos. O atalho global `Ctrl+Shift+P` ("Parça, veja minha tela", registrado só durante a partida) captura a tela e ajusta a build. Ou pelo chat, com o atalho rápido **Peguei aprimoramento** ("peguei Tudo por Você").
- Configuração "Ler aprimoramentos no ARAM: Desordem" (ligada por padrão).

## Fase 4 — Revisão pós-jogo com dados reais

- `src/main/lcu/post-game.ts`: ao entrar em `EndOfGame`, busca `/lol-match-history/v1/games/{gameId}` (gameId guardado da Fase 0; tenta por até ~2 min) → resumo compacto: resultado, duração, modo, seu campeão/KDA/CS/dano/ouro/visão/itens, escalações com KDA.
- Com `autoReview` ligado, manda ao Parça uma vez por partida ("Partida encerrada: pedindo revisão"). O atalho **Revisar pós-jogo** passa a usar esses dados (print só como reserva).

## Arquivos críticos

Modificar: `src/shared/contracts.ts`, `src/main/lcu/{client-details,build-importer}.ts`, `src/main/{build-plan,workflow,main,preload}.ts`, `src/main/codex/assistant.ts`, `src/renderer/{index.html,view-model.ts}`, `scripts/{build.mjs,make-icons.cjs}`, `package.json`, `tsconfig.json`, `README.md`, spec em `docs/superpowers/specs/`.
Criar: `vendor/goflow-core/`, `assets/brand/`, `src/renderer/{main.tsx,app/*,app.css,goflow-core.d.ts,overlay/*}`, `src/main/overlay-preload.ts`, `src/main/live/*`, `src/main/lcu/post-game.ts`, testes novos por módulo.

## Verificação

- A cada fase: `pnpm test`, `pnpm typecheck`, `pnpm build`.
- **UI:** `scripts/preview.mjs` serve `dist/` com uma API simulada (troca de fase, chat com build, avisos do overlay) → conferir no navegador embutido em Abyss e Surface, com screenshots.
- **Cliente real (aberto agora, lobby ARAM: Desordem):** `pnpm start`; pedir build e **Aplicar itens**; conferir pelo LCU que o conjunto é `Parça: X · ARAM` com `associatedMaps [12]` e que o arquivo em `Config/Champions` ficou com `"map":"HA"`.
- **Overlay:** **Testar overlay** mostra o aviso sobre a área de trabalho, o clique atravessa e o foco não muda. Validação em partida real (ARAM ou Treino, em Sem bordas) fica com você; posso ler a Live Client API durante sua partida para conferir.
- Instalador: `pnpm dist` e reinstalar.
