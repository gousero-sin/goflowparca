# LeagueParça

Companheiro do League of Legends para Windows, organizado como o app do Blitz, com visual próprio em vidro roxo sobre o GoFlowOS, e o **Parça**, um assistente de IA opcional (desligado numa instalação nova) que responde pela conta que você já tem: Codex com a conta ChatGPT, Claude com a conta Claude ou Gemini com a conta Google. Ele aceita as partidas encontradas e, na hora em que você trava o campeão, importa runas, feitiços, itens e ordem de habilidades do **OP.GG** (com as estatísticas do seu próprio cliente de reserva). A IA não escolhe builds: quando a escalação fecha, o Parça manda dicas para o confronto. Durante a partida, avisos flutuantes mostram benchmark, timers e dicas; no fim, a partida vira um relatório com revisão da IA.

A versão 0.3 nasceu de uma engenharia reversa do Blitz 3.0.10, documentada em [`docs/rea/2026-10-19-blitz-rea.md`](docs/rea/2026-10-19-blitz-rea.md). Ela traz o inventário de funções, o que entrou, o que ficou de fora e por quê. Nada do código, da arte ou das APIs privadas do Blitz é usado: do Blitz vieram as funções, o comportamento e a linguagem visual (layout e paleta), com a identidade do LeagueParça.

## Iniciar

Requisitos: Windows, Node.js, pnpm e League of Legends instalado. Para a IA (opcional): o app do Codex, o Claude Code ou o Gemini CLI.

```powershell
pnpm install
pnpm start
```

## Instalar como app do Windows

```powershell
pnpm install
pnpm dist
```

Isso gera `release\LeagueParca-Setup-0.3.1.exe`. O instalador não pede administrador: instala para o seu usuário em `%LOCALAPPDATA%\Programs\league-parca`, cria atalhos no menu Iniciar e na área de trabalho e abre o app ao terminar. Para desinstalar, use **Configurações > Aplicativos** do Windows. Atualizar por cima da 0.2 mantém suas configurações; a chave antiga **Aplicar a build sozinho** desligada vira as três chaves de importação desligadas.

O app instalado:

- **Inicia com o Windows** escondido na bandeja (pode desligar nas configurações ou no menu da bandeja).
- **Abre sozinho quando o cliente do League conecta**, uma vez por abertura do cliente, e **vem para a frente na seleção de campeões**, já na página da partida. Se você fechar a janela, ele volta para a bandeja.
- Roda uma instância só: abrir de novo pelo atalho traz a janela existente.
- Com o alfinete ligado, a janela sai de cima das outras durante a partida e volta depois.

O instalador não é assinado; o Windows SmartScreen pode pedir confirmação na primeira execução. O ícone vem de `assets/icon.png` (`pnpm icons` gera de novo a partir de `assets/brand/app-icon.svg`).

### Conectar o Parça (IA)

A IA vem **desligada**: sem ela, builds, tier list, estatísticas e overlays funcionam igual, e nada é enviado a nenhuma IA. O botão **Conectar o Parça** (na barra de cima, e em Configurações) mostra as IAs que o app sabe usar, se cada uma está instalada e conectada neste PC, e um botão para entrar. O login é feito pelo programa da própria IA, numa janela de terminal e no navegador: o LeagueParça não vê senha, token nem chave de API, e o uso entra na assinatura da sua conta.

| IA | Programa | Login | Como o app usa |
| --- | --- | --- | --- |
| Codex (GPT-6 Luna) | app do Codex ou Codex CLI | conta ChatGPT (`codex login`) | inicia `codex app-server` e seleciona `gpt-6-luna` |
| Claude (Opus 5.5, esforço baixo) | Claude Code | conta Claude (`claude auth login`) | `claude -p` com `--model claude-opus-5-5 --effort low`, só a busca na web como ferramenta, sem os seus plugins, hooks, MCPs e CLAUDE.md, e sem salvar a conversa |
| Gemini | Gemini CLI | conta Google (`gemini`, “Login with Google”) | uma execução por pergunta (`--output-format json`), com a conversa enviada junto |

O app procura cada programa no PATH e onde ele costuma ser instalado: `%LOCALAPPDATA%\OpenAI\Codex\bin\<versão>\codex.exe`; `%USERPROFILE%\.local\bin\claude.exe` ou a cópia do app de desktop do Claude em `%APPDATA%\Claude\claude-code\<versão>`; `%APPDATA%\npm\gemini.cmd`. Para usar outro executável, defina `LEAGUEPARCA_CODEX`, `LEAGUEPARCA_CLAUDE` ou `LEAGUEPARCA_GEMINI`. O Claude usa só o login do Claude Code: chaves e endpoints do ambiente (`ANTHROPIC_*`) não são repassados. O login do Claude Code é separado do login do app de desktop do Claude. Trocar de IA começa uma conversa nova.

Abra o cliente do League. O app tenta encontrar a instalação em `C:\Riot Games\League of Legends` e `C:\Program Files\Riot Games\League of Legends`. Se não conectar, use **Configurações › Escolher pasta do League** e selecione a pasta que contém o `lockfile`. A escolha fica salva no perfil local do app; o conteúdo do `lockfile` não é salvo nem mostrado.

### Ver a interface sem o League

`pnpm build` e `pnpm preview`, depois abra `http://localhost:5178/?state=champ-select&page=match`. Nada ali fala com o League nem com IA nenhuma: um main process simulado responde com dados de exemplo.

- `state`: `offline`, `home`, `connected`, `queueing`, `ready-check`, `champ-select`, `busy`, `in-game`, `post-game`, `error`.
- `page`: `home`, `match`, `champions`, `champion`, `tierlist`, `mayhem`, `arena`, `builds`, `profile`, `game`, `overlays`, `settings`.
- `&theme=blue` mostra o tema Índigo e `&intro=on` toca a intro. Já `/overlay.html` mostra os avisos do overlay e `/overlay.html#offer`, as marcas sobre as cartas de aprimoramento (numa janela baixa, como a faixa real).

## A interface

A organização das telas segue o app do Blitz; o visual é próprio. A interface é montada com os componentes do GoFlowOS 2.3.1 (`vendor/goflow-core`: botões, cartões, abas, campos, chaves, vidro líquido, barra de navegação, avisos e movimento), mas com paleta nossa, definida em `src/renderer/theme.css`: roxo escuro e profundo, com superfícies de vidro (translúcidas, com desfoque, bordas e brilhos sutis) sobre um fundo de luzes violeta. O lavanda marca a aba ativa e as ações; o dourado fica para os tiers S e o ouro do jogo, e a taxa de vitória vai do turquesa (bem acima da média) ao vermelho (bem abaixo). Há dois temas, Ametista (padrão) e Índigo, e a fonte é a Inter Tight. Os avisos por cima do jogo usam o mesmo tema, mais opacos para ler sobre a partida. A intro de 5 s do GoFlowOS toca uma vez por execução e pode ser desligada.

**Barra superior.** Ela reúne:

- a busca (`Ctrl+K`): campeões pelo nome, ou `Nome#TAG` para abrir o perfil de um jogador pelo seu cliente;
- o estado do cliente, com o tempo da fila ou da seleção, e a chave do **Autoaccept**;
- o botão **Parça**, que abre o chat numa gaveta lateral;
- o seu invocador, que abre o seu perfil, além do alfinete e das configurações.

**Páginas:**

- **Início**: a fila (veja abaixo), o Autoaccept, as partidas recentes, o seu elo, o estado das estatísticas locais e as últimas builds salvas.
- **Partida**: muda com a fase do cliente.
  - Na seleção de campeões: os times com o tier local de cada campeão e, no seu time, o elo e a forma recente de cada jogador no campeão. Mostra também o banco do ARAM com a troca sugerida pelo tier local. Mostra também a build pronta, com a fonte de cada parte e o tamanho da amostra, e as alternativas de página de runas e de core. Há botões para importar cada parte e para **Conferir com o Parça**.
  - Em partida: o placar ao vivo com o valor dos itens e o scouting de cada jogador, o seu benchmark e os timers.
  - No fim: o relatório da partida.
- **Campeões** e a página de cada campeão: Build, Counters (mais difíceis, mais fáceis, melhores aliados), Habilidades, Seu desempenho e Builds salvas, por modo e por rota.
- **Tier List**: por modo (Ranqueada e Normal juntas, ARAM, ARAM: Desordem, Arena) e por rota, de S+ a D.
- **ARAM: Desordem** e **Arena**: tier de campeões, tier de aprimoramentos por raridade (Prata, Ouro, Prismático) e as suas partidas do modo.
- **Builds**: a biblioteca de builds de confronto verificadas, com busca, filtro por modo, favoritas, importação e exclusão.
- **Perfil**: elo, campeões recentes e histórico. Cada partida abre o relatório, com placar, medalhas, ouro por minuto, diferença de ouro do time, mortes e benchmark aos 10 e 15 min. Perfis de outros jogadores abrem pela busca.
- **Overlays**: liga e desliga cada aviso em partida, testa o overlay e mostra o modo de vídeo do jogo.
- **Configurações**: todas as chaves, mais o tema, a posição do Flash, a pasta do League e o botão de apagar estatísticas.

Os ícones do jogo (campeões, itens, runas, feitiços, aprimoramentos) chegam pelo protocolo interno `parca://`. Cada ícone vem do próprio cliente; se faltar, vem do CommunityDragon. Depois de baixado, fica em cache em disco e funciona sem internet.

## Fila e Autoaccept

No **Início**, escolha o modo e clique em **Iniciar fila**. No lobby, o seletor já mostra a fila do lobby. Se você escolher outro modo, o botão vira **Trocar e iniciar**:

- sozinho, o app fecha o lobby atual, cria o do modo escolhido e busca;
- em grupo, o líder troca o modo do lobby sem desfazer o grupo, e quem não é líder recebe um aviso.

**Sair do lobby** deixa o lobby. Durante a busca aparecem o cronômetro, o tempo estimado e **Cancelar busca**. Cada clique inicia uma busca só, e no fim de uma partida o app não entra em outra fila. As ações de fila funcionam mesmo enquanto o Parça responde. Algumas filas exigem posições ou outros ajustes no cliente antes da busca; nesse caso o erro do cliente aparece e o app não troca de fila sozinho.

O **Autoaccept vem ligado e fica salvo**. Ele aceita toda partida encontrada, com a fila iniciada pelo app ou pelo próprio cliente, uma vez por confirmação, e nunca aceita uma partida que você recusou. A chave fica na barra superior, no menu da bandeja e nas configurações. Com ele desligado, a partida encontrada abre um aviso grande com **Aceitar**, **Recusar** e o tempo restante. Se a janela estiver escondida, o Windows mostra uma notificação.

## Builds

### Na hora do lock

Com **Build na hora do lock** ligada, assim que você trava o campeão (ou troca pelo banco no ARAM), o app monta a build sem a IA. Cada parte vem da primeira fonte que tiver dados:

1. **OP.GG**, pela API oficial e pública dele (`mcp-api.op.gg`): runas, feitiços, itens iniciais, core, botas, 4º a 6º itens e ordem de habilidades do campeão no modo e na rota. Sem rota informada (escolha às cegas), vale a rota principal do campeão no OP.GG. O ARAM: Desordem não tem página própria lá e usa a build do ARAM. A resposta fica guardada por 6 horas; o pedido desiste depois de 8 s.
2. **Estatística local** do campeão no modo e na rota, quando o OP.GG não responde ou não tem o modo (Arena): a página de runas mais vitoriosa, os feitiços, o core, as botas e os situacionais. No ARAM: Desordem e na Arena, os aprimoramentos sempre vêm daqui.
3. **Runas recomendadas da Riot**, as que o próprio cliente sugere para o campeão e a posição.
4. **Padrão do modo** para os feitiços (Flash e o feitiço comum da rota; Marca no ARAM).

Os termos do OP.GG permitem só uso pessoal e não comercial, e proíbem raspar o site: o app lê apenas a API oficial, nunca as páginas do op.gg. Distribuir ou vender o app exige autorização do OP.GG por escrito.

A build é importada sozinha, conforme as chaves **Importar runas**, **Importar feitiços** e **Importar itens**: runas primeiro, depois feitiços, depois itens, porque as runas travam quando a partida carrega. O chat registra de onde veio cada parte, por exemplo “Build de Ahri pronta (OP.GG, 312 partidas locais) — OP.GG: 97.957 partidas”. Na página **Partida** você troca a página de runas ou o core por uma alternativa (OP.GG, estatística local ou Riot), e ela é importada na hora.

Se a partida começar sem build (modo de treino, app aberto tarde), o Parça ao vivo busca a do OP.GG para o campeão em jogo.

### Dicas do Parça

A IA só dá dicas; ela não escolhe nem troca build. Com **Dicas do Parça quando a escalação fechar** ligada, quando todos os campeões estão escolhidos o app manda ao Parça a build em uso, a escalação e um print da seleção, quando possível, e pede até 5 dicas para o confronto. O botão **Dicas do Parça** pede o mesmo a qualquer momento da seleção. Se uma resposta trouxer uma build, ela só aparece no chat, com botões para aplicar à mão; nada é importado sozinho, e a build da partida continua a do OP.GG. Durante a partida, as dicas e os aprimoramentos também não mudam a build.

### Biblioteca de builds

As builds que o Parça verificava nas versões anteriores continuam na página **Builds** e na aba **Builds salvas** de cada campeão, para aplicar à mão. Elas não entram mais sozinhas na seleção.

### Como cada parte é aplicada no cliente

- **Runas**: cria a página “Parça: <campeão>” e a deixa selecionada; nas próximas vezes reaproveita essa mesma página. Se não houver espaço para páginas novas, sobrescreve a página atual e avisa qual foi.
- **Feitiços**: só na seleção de campeões, entre os que existem no modo (Marca e Clareza no ARAM, Teleporte e Golpear no Summoner's Rift). Em **Posição do Flash**, o Flash fica onde já está ou sempre no D ou sempre no F.
- **Itens**: salva o conjunto para o mapa da partida, “Parça: <campeão>” no Summoner's Rift e “Parça: <campeão> · ARAM” no Howling Abyss (ARAM e ARAM: Desordem). Fora de um lobby, o conjunto vale para qualquer mapa. A loja de cada mapa só mostra conjuntos daquele mapa, por isso o app usa o mapa do lobby ou da seleção. A Arena não usa conjuntos de itens. Um novo conjunto do mesmo campeão e mapa substitui o anterior; conjuntos de outros apps ficam como estão.

As respostas do chat com build trazem **Aplicar runas**, **Aplicar feitiços** e **Aplicar itens**, além da ordem de habilidades (por exemplo, “R › Q › W › E · início Q, E, W”). Pedir a build de outro campeão nunca troca a sua página. Não dá para aplicar durante a partida.

Para acertar os nomes, a primeira pergunta de cada conversa leva ao Parça o catálogo de runas, itens e feitiços do seu cliente, com os nomes em português e os ids. No ARAM: Desordem vai junto a lista de aprimoramentos. O Parça termina a resposta com um bloco de dados que o app confere contra esse catálogo, aceitando nome exato, id ou nome parecido. O app também conserta os deslizes vistos em respostas reais: uma palavra no lugar do id, vírgula sobrando e colchetes que faltaram no fim. Assim a build não se perde, e o nome decide. Uma runa inventada numa linha comum vira a opção padrão da linha, com aviso; a pedra angular precisa ser real.

## Estatísticas locais

As builds, a tier list e as páginas de campeão e de modo usam um banco de estatísticas montado no seu PC a partir dos históricos públicos que o seu cliente consegue ler. Suas partidas entram sempre. Com **Coletar estatísticas em segundo plano** ligada, o app também lê, devagar, as partidas dos jogadores que aparecem nesses históricos, começando pelos modos que você mais joga:

- **Ritmo**: um pedido por vez, a cada 2,5 s no mínimo, com limite de 600 pedidos por hora e 5.000 por dia.
- **Pausas**: a coleta para durante a seleção de campeões, a partida encontrada e a partida em andamento. Também para quando o cliente fecha e, se o cliente reclamar, espera mais antes de tentar de novo. A página Início mostra o motivo de cada pausa.
- **Privacidade**: de cada partida o banco guarda só os dados de jogo de cada participante (campeão, rota, resultado, KDA, itens finais, runas, feitiços, aprimoramentos e ouro e CS por minuto), sem nomes, Riot IDs nem puuids.
- **Rotas**: os campos de rota do cliente são soltos; ele chega a marcar dois "JUNGLE" no mesmo time. O Golpear define o caçador, e uma rota que sobra fica com o único jogador sem rota. Empates entre topo e meio se resolvem pela posição no mapa entre os minutos 2 e 10. Quando a posição não decide, a rota fica em branco em vez de chutada.
- **Arquivo**: `%APPDATA%\LeagueParça\stats\games.ndjson`, com os 4 patches mais recentes. **Configurações › Apagar estatísticas** remove tudo, e a biblioteca de builds continua.

Os números vêm dos 2 patches mais recentes. Cada taxa de vitória é suavizada com 20 partidas virtuais a 50%, para que 3 vitórias em 3 jogos não passem à frente de 58% em 120. Os tiers vão por percentil: os 5% melhores são S+, os 12% seguintes S, e assim até o D.

Campeões com poucas partidas ficam fora da tier list; o mínimo vai de 3 a 20 partidas, conforme o tamanho do banco. Cada parte de uma build precisa de 5 a 10 partidas do campeão; abaixo disso, a parte vem do OP.GG ou das runas da Riot. Todo número na interface mostra quantas partidas tem por trás.

## Conversar com o Parça

O botão **Parça** abre o chat. Pergunte builds de itens, runas, ordem de habilidades, matchups ou dúvidas do cliente. Os atalhos acima do campo de texto (**Build de itens**, **Runas**, **Habilidades**, **Matchup**, **Revisar pós-jogo**) montam o pedido. Na seleção de campeões eles usam seu campeão, sua posição e os inimigos e enviam direto; fora dela, deixam `[campeão]` selecionado para você digitar. As respostas aparecem formatadas, com seções, listas e tabelas, e o ícone de recarregar começa uma conversa nova.

Para conversar, digite e tecle **Enter** (Shift+Enter quebra a linha). Para analisar a tela, deixe o cliente conectado, escolha a janela do League ao lado do ícone da câmera e clique em **Analisar tela**. A imagem é capturada apenas nessa ação e guardada em arquivo temporário durante a resposta. Depois é removida, mesmo quando a resposta falha. O botão fica desligado com o cliente desconectado ou em partida.

O Parça não escolhe campeão e não controla a fila. Fechar a janela a esconde na bandeja do Windows. Use **Sair** no menu da bandeja para encerrar o app e o processo local da IA em uso.

## Parça ao vivo (overlay em partida)

Com **Parça ao vivo** ligado (página **Overlays**), o app lê a [Live Client Data API](https://developer.riotgames.com/docs/lol#game-client-api), a API oficial que o próprio jogo serve em `127.0.0.1:2999` durante a partida. Os avisos aparecem flutuando no lado direito do jogo. O overlay é uma janela transparente: o clique passa para o jogo e ela nunca pega o foco. Ele abre sobre a janela do jogo, no monitor do jogo, mesmo com dois monitores e o mouse no outro. **Testar overlay** mostra um aviso de exemplo.

- **Próximo item e o que fazer**: com a build da seleção, o Parça diz o próximo item que falta e quanto ouro ainda precisa, já descontando os componentes que você tem. Diz também como chegar lá (“faltam 850 ≈ 43 CS (~7 waves) ou 3 abates”). O aviso vem quando você morre, quando o ouro alcança o item e a cada ~3 min.
- **Habilidade no level up**: “Nível 6: suba R”, seguindo a ordem de habilidades da build.
- **Benchmark**: aos 10, 15 e 20 minutos, seu CS e seu ouro (valor dos itens mais o ouro na mão) contra a média local do campeão no modo, por exemplo “10 min: 62 CS, 19 abaixo da média local (81)”.
- **Timers de objetivos** (desligado por padrão): avisa 1 min antes de dragão, Dragão Ancião, barão e inibidores renascerem. Os tempos vêm dos eventos que o jogo anuncia e valem só no Summoner's Rift; os campos da selva ficam de fora.
- **Scouting**: no começo da partida, o app lê pelo cliente o elo e o histórico recente de cada jogador e avisa quem do outro lado está em forma com o campeão. O placar da página Partida mostra o elo e a forma dos dez jogadores. O **Modo Anti-Tilt** desliga o scouting.
- **Aprimoramentos no ARAM: Desordem**: assim que as cartas aparecem, o app lê os nomes delas na tela (reconhecimento de texto do próprio Windows, cerca de uma vez por segundo durante a partida) e mostra o tier de cada uma logo acima da carta, com a melhor marcada, além de um aviso com a conta: taxa de vitória nas suas estatísticas locais, o resultado com o seu campeão e os aprimoramentos que o OP.GG põe entre os fracos para ele. Trocou uma carta, a conta é refeita; escolheu, as marcas somem. Nada disso passa pela IA. Se o leitor de tela não puder rodar, vale o modo antigo: no início e nos níveis 7, 11 e 15 o app captura a janela do jogo e o Parça diz qual aprimoramento pegar. Depois de escolher, aperte `Ctrl+Alt+O` (“Parça, veja minha tela”) ou use o atalho **Peguei aprimoramento** no chat. A build da partida é atualizada e o overlay passa a segui-la.
- **Dica da IA ao morrer**: o Parça olha seu estado, o próximo item e os itens e o KDA inimigos do placar e manda uma dica curta, no máximo uma a cada 2 min. Usa raciocínio leve e consome o limite da conta da IA em uso. Precisa da IA ligada.

**Atalhos em partida.** Funcionam com o jogo em foco e só existem durante a partida:
- `Ctrl+Alt+P` mostra na hora o **painel do Parça**, calculado dos dados ao vivo sem esperar a IA. O painel traz campeão, nível, KDA, CS contra a média, ouro e valor em itens contra o oponente, o próximo item e quanto falta, a habilidade a subir, os timers e a última dica. Apertar de novo fecha o painel.
- `Ctrl+Alt+O` faz o Parça olhar a tela do jogo, por exemplo os aprimoramentos escolhidos.

O League bloqueia, enquanto está em foco, os atalhos globais que o Windows oferece aos apps. Por isso, durante a partida, o app roda um ajudante pequeno, o `parca-keys.exe`. Ele lê o teclado em segundo plano (raw input do Windows), como o aperte-para-falar dos chats de voz, e só avisa o app de `Ctrl+Alt+P` e `Ctrl+Alt+O`. Não envia nada ao jogo e fecha no fim da partida. O código está em [`src/native/parca-keys.cs`](src/native/parca-keys.cs), compilado pelo `pnpm build` com o compilador C# que vem com o Windows. Se o ajudante não puder rodar, o app usa os atalhos do Windows, que só funcionam com o jogo fora de foco; se outro programa já usar um desses atalhos, o painel da partida avisa.

**Tela cheia e Sem bordas.** O Blitz desenha dentro do jogo injetando código no processo, como o overlay do Discord. O LeagueParça não faz isso: com o Vanguard, injetar código no League é bloqueado e arrisca banimento. O overlay é uma janela comum, e uma janela que tenta ficar por cima da **Tela cheia** briga com o jogo e o faz piscar. Por isso:
- Em **Sem bordas** ou **Janela**, os avisos aparecem por cima do jogo. A janela do overlay só existe na tela enquanto há um aviso. Sem aviso, nada fica sobre o jogo, e o Windows pode apresentar o jogo direto na tela, sem a latência extra da composição.
- Em **Tela cheia**, as dicas automáticas são **faladas** com a voz do Windows em português (Maria ou Daniel), e nenhuma janela fica por cima do jogo. O painel do `Ctrl+Alt+P` aparece mesmo assim, porque foi você que pediu, e some quando você aperta de novo.

A **Voz do Parça** liga a voz também em Sem bordas e Janela. A página Overlays mostra o modo de vídeo do seu jogo, lido de `Config/game.cfg`.

**Sem build na partida.** Se a partida começar sem uma build do seu campeão (Modo Treinamento, personalizada ou app aberto no meio do jogo), o Parça monta uma sozinho e avisa qual é. Uma build de outro campeão, como a da partida anterior, nunca é usada.

Durante a partida o chat continua disponível e recebe um resumo do seu estado junto com a pergunta (atalho **O que faço agora?**).

**Diagnóstico.** O app registra o que o overlay fez em `%APPDATA%\LeagueParça\live.log`:

- o início da partida e o modo de vídeo;
- onde a janela do jogo está (`overlay sobre a janela do jogo: 0,0 1920x1080`);
- os atalhos, a build seguida e as dicas mostradas ou faladas.

O arquivo é pequeno e fica só no seu PC.

## Pós-jogo

No fim de cada partida, a página **Partida** mostra o relatório com os dados do histórico do cliente:

- o placar dos dez jogadores;
- as medalhas, calculadas localmente: intocável, carregou o time, participação, farm, visão, multiabate, paredão, demolidor e primeiro abate;
- os gráficos de ouro por minuto e de diferença de ouro do time, as suas mortes no tempo e o benchmark aos 10 e 15 min.

Com **Revisão automática** ligada, os mesmos dados vão ao Parça, que faz a revisão sem precisar de print: resultado, duração, modo, seu KDA, CS, dano, ouro, visão e itens, e as escalações com KDA. Isso acontece uma vez por partida. O resultado também fica gravado na build da biblioteca usada na partida. Na tela de fim de jogo, perguntas como “como fui?” e o atalho **Revisar pós-jogo** também usam esses dados.

## Arquivos locais

Tudo fica em `%APPDATA%\LeagueParça`:

| Caminho | O que guarda |
|---|---|
| `settings.json` | Configurações |
| `league-directory.json` | Pasta do League escolhida |
| `stats\games.ndjson` | Estatísticas locais, anônimas |
| `builds-library.json` | Biblioteca de confrontos |
| `game-data\` | Catálogo do jogo por patch |
| `asset-cache\` | Ícones do jogo |
| `live.log` | Diagnóstico do overlay |

## Limites e política

A conexão com o cliente usa a API local do League em `127.0.0.1`. A Riot descreve a [League Client API](https://developer.riotgames.com/docs/lol) como interface sem suporte para aplicações de terceiros e mantém [regras para aplicações de terceiros](https://support.riotgames.com/en-us/riot/events/third-party-applications). O Autoaccept é uma automação e pode contrariar essas regras; use por sua conta. A coleta de estatísticas usa o seu cliente para ler históricos públicos, num ritmo baixo, e pode ser desligada. Não há garantia de compatibilidade ou aprovação pela Riot.

O app não lê memória do jogo, não injeta código, não simula teclas e não se comunica com o Vanguard. Também não tenta esconder sua presença, evitar detecção ou interferir no anticheat.

Em partida, o app usa só a Live Client Data API oficial e uma janela comum por cima do jogo, com visual próprio e não da Riot. As dicas tratam do **seu** jogo: compras, farm, habilidades, aprimoramentos, benchmark e objetivos que o jogo anuncia. O app nunca rastreia nem estima recargas de feitiços ou ultimates inimigos, o que as regras da Riot proíbem. Também não mostra campos da selva, relíquias do ARAM, sentinelas no minimapa nem ultimates de aliados, porque isso exige ler a memória do jogo. A janela do jogo só é capturada em dois casos. No ARAM: Desordem, com a opção de aprimoramentos ligada, o app lê uma faixa do meio da janela, onde ficam os títulos das cartas, só com o jogo em primeiro plano; o texto é reconhecido no próprio computador e a imagem não é salva nem enviada. E quando você aperta `Ctrl+Alt+O`, ou na escolha de aprimoramentos se o leitor de tela não puder rodar: aí a imagem vai para um arquivo temporário, apagado logo após a resposta do Parça.

## Verificação manual com o cliente aberto

1. Confirme que a barra superior mostra **Pronto para jogar**, seu invocador e o patch, e que o Início lista as filas e as suas partidas recentes.
2. Selecione uma fila disponível; clique **Iniciar fila** uma vez e confira que só uma busca começa.
3. Com o Autoaccept ligado (padrão), confira que a partida encontrada é aceita uma vez. Desligue, busque de novo e teste **Aceitar** e **Recusar** no aviso grande; uma partida recusada nunca é aceita.
4. Feche e abra o app: o Autoaccept continua como você deixou. Termine uma partida e confira que nenhuma nova busca começa.
5. Na seleção de campeões, trave o campeão e confira na página Partida e no chat a build “pronta” com as fontes, e as runas, os feitiços e os itens importados antes da partida carregar.
6. Confira as etiquetas **OP.GG** em runas, feitiços, itens e habilidades. Espere todos escolherem: confira “Seleção completa: pedindo dicas”, a resposta do Parça só com dicas, e que nada foi reimportado.
7. Peça uma build no chat: ela aparece com botões, mas não é importada nem muda a build da partida.
8. Numa partida de ARAM (ou ARAM: Desordem), abra a loja: o conjunto “Parça: <campeão> · ARAM” aparece entre os conjuntos de itens.
9. Em Sem bordas, confira os avisos do overlay no monitor do jogo, com o mouse no outro monitor:
   - o próximo item ao morrer e “suba R” no nível 6;
   - o scouting no início e o benchmark aos 10 min;
   - com os timers ligados, o aviso do dragão.

   Aperte `Ctrl+Alt+P` para ver o painel e de novo para fechá-lo. No ARAM: Desordem, confira o tier acima de cada carta de aprimoramento quando elas aparecerem, e o `Ctrl+Alt+O`.
10. No fim da partida, confira o relatório com medalhas e gráficos, a revisão do Parça e o resultado gravado na build da biblioteca.
11. Na página **Início**, confira a coleta de estatísticas andando fora da partida e pausada na seleção.
12. Escolha uma janela e peça análise; confira a resposta e a remoção da captura temporária.

Testes automatizados: `pnpm test`. Verificação de tipos: `pnpm typecheck`. Build: `pnpm build`.
