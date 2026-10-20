# LeagueParça — design da primeira versão

## Objetivo

Criar um parceiro de bordo pessoal para Windows que converse em português, use GPT-6 Luna pela sessão ChatGPT do Codex, observe o cliente do League of Legends quando solicitado e ajude a iniciar e aceitar uma fila escolhida pelo usuário. A primeira versão cobre o cliente e a análise pós-partida. Não oferece orientação durante a partida.

## Experiência do usuário

O aplicativo abre uma janela compacta, acessível também pela bandeja do Windows. A janela mostra o estado da conexão com o cliente do LoL, um seletor de filas disponíveis, um botão **Iniciar fila**, um controle **Autoaccept** e um chat com o botão **Analisar tela**. O usuário pode escolher a janela do cliente a capturar. O aplicativo nunca captura a tela continuamente: captura quando o usuário pede ou, se a opção **Build automática na seleção** estiver ligada, uma única vez por seleção de campeões, quando todas as escolhas estão travadas.

Ao pressionar **Iniciar fila**, o aplicativo inicia uma única busca na fila escolhida, desde que o cliente esteja conectado, a fila esteja disponível e o estado atual permita essa ação. Não volta à fila depois de uma partida. O controle Autoaccept começa desligado sempre que o aplicativo abre. Quando ativado, ele aceita uma vez cada nova ocorrência do estado de confirmação de partida da fila escolhida enquanto o controle estiver ativo; evita chamadas duplicadas durante a mesma ocorrência. O usuário pode desligá-lo a qualquer momento. A ativação termina ao entrar na partida, ao sair da fila, ao desconectar do cliente ou ao fechar o aplicativo. O aplicativo não escolhe campeão nem posição e não executa ações durante a partida. Runas e conjuntos de itens sugeridos pelo assistente são gravados no cliente quando o usuário clica em **Aplicar runas** ou **Aplicar itens**, ou automaticamente, se a opção **Aplicar runas e itens sozinho** estiver ligada, somente durante a seleção de campeões e somente para o campeão escolhido pelo usuário; o app valida cada runa e item contra os dados do cliente antes de gravar. O modelo continua sem ferramentas para agir no cliente: ele só propõe os dados.

Ao pressionar **Analisar tela**, o aplicativo captura a janela escolhida, envia a imagem e a pergunta do usuário ao GPT-6 Luna e apresenta a resposta no chat. Se a tela for do pós-jogo, a resposta pode resumir o resultado e sugerir pontos de revisão. As capturas temporárias são apagadas após o processamento ou falha. O histórico do chat da primeira versão fica somente na sessão do aplicativo; não há upload independente nem armazenamento próprio de imagens.

## Arquitetura

O aplicativo é construído com Electron e Node.js. O processo principal coordena três módulos independentes:

1. **Interface**: janela compacta, bandeja, chat, indicadores de estado e controles explícitos. O renderer usa isolamento de contexto e só invoca operações permitidas por uma ponte IPC tipada.
2. **Assistente**: inicia e conversa com um Codex App Server local por JSON-RPC, cria uma conversa com `gpt-6-luna` e usa a autenticação ChatGPT já existente no Codex CLI. Envia capturas como `localImage`. Não usa uma chave da API OpenAI. As ações de fila não são ferramentas disponíveis ao modelo.
3. **Controlador de fila**: acompanha o estado do League Client API local, lista modos compatíveis, inicia a fila selecionada e reage a novas confirmações somente quando Autoaccept estiver ativo. Mantém uma máquina de estados e registra se já tratou a ocorrência atual de confirmação; uma saída e nova entrada nesse estado contam como nova ocorrência. Não lê memória do jogo, não injeta código e não simula teclas.

O estado compartilhado é mínimo: conexão com o cliente, fila selecionada, fase atual, Autoaccept ativo e conversa do assistente. A interface recebe eventos de mudança do processo principal. O controlador de fila e o assistente não chamam um ao outro; o processo principal medeia apenas os dados necessários à interface.

## Falhas e limites

- Sem cliente ou sessão válida: desabilitar ações de fila e mostrar o estado.
- Lobby de outra fila: ao pressionar **Iniciar fila**, o app troca para a fila escolhida pelo usuário. Sozinho, fecha o lobby atual e cria o novo; em grupo, só o líder troca o modo do lobby, mantendo o grupo; quem não é líder vê um aviso e nada muda.
- Fila indisponível, restrição do cliente ou posição obrigatória não escolhida: mostrar o motivo recebido do cliente e não tentar outra fila.
- Erro ou mudança de formato no League Client API: interromper a automação, desligar Autoaccept e mostrar um erro recuperável.
- Codex desconectado, modelo indisponível ou limite de uso atingido: mostrar o erro no chat; não acionar o controlador de fila.
- Falha de captura: não enviar imagem e informar o usuário.
- O League Client API não tem suporte oficial para aplicativos de terceiros. A Riot pode alterar seus endpoints. A automação de aceitação pode conflitar com a política da Riot sobre aplicativos que agem em nome do jogador. O app exibe esse risco ao lado do controle Autoaccept e oferece um link para a política. O app não se integra nem envia sinalização específica ao Vanguard; não usa técnicas de ocultação, evasão ou interferência no anticheat. Não há garantia de que a Riot considere o aplicativo permitido ou de que não o detecte.

## Validação

Testes automatizados cobrem a máquina de estados da fila: início único, confirmação nova, ausência de chamadas duplicadas, desligamento manual, desconexão, entrada em partida e não repetição da fila após o jogo. A interface e o assistente são testados com serviços simulados para estados normais e de erro. A integração real exige validação manual com o cliente do LoL disponível; o aplicativo não afirma compatibilidade com um patch sem essa validação.

## Referências de produto

- [Codex App Server](https://learn.chatgpt.com/docs/app-server): conversa local, seleção de modelo e entrada de imagem local.
- [Autenticação do Codex](https://learn.chatgpt.com/docs/auth): login ChatGPT para acesso pela assinatura.
- [League Client API](https://developer.riotgames.com/docs/lol): interface local sem suporte oficial para terceiros.
- [Política da Riot para aplicativos de terceiros](https://support.riotgames.com/en-us/riot/events/third-party-applications): risco de ações automáticas em nome do jogador.

## Versão 0.2 (2026-09-26)

Plano: `docs/superpowers/plans/2026-09-26-league-parca-0.2.md`. Muda o escopo da primeira versão em três pontos, todos com opção nas configurações.

- **Base visual GoFlowCore 2.0.** O renderer passa a ser React sobre o `goflow-core` 2.0 (vendorizado em `vendor/goflow-core`) com a identidade do GoFlowOS: Abyss/Surface, Inter Tight, vidro líquido, ícone e intro de 5 s uma vez por execução.
- **Orientação durante a partida.** O overlay “Parça ao vivo” lê só a Live Client Data API oficial (`127.0.0.1:2999`) e mostra avisos sobre o próprio jogo do usuário: próximo item e como chegar nele, habilidade no level up, dica do assistente ao morrer (no máximo uma a cada 2 min), aprimoramentos do ARAM: Desordem e, opcionalmente, respawn de dragão e barão. Nunca rastreia recargas inimigas. A janela é transparente, não recebe cliques nem foco e tem visual próprio, distinto da interface da Riot. A captura da janela do jogo acontece só nos momentos de aprimoramento (opção) e no atalho `Ctrl+Alt+O`, com o mesmo descarte de arquivo temporário da análise de tela.
- **Revisão pós-jogo com dados reais.** No fim da partida, o app lê o histórico do cliente (`/lol-match-history/v1/games/{id}`) e pede a revisão uma vez por partida, sem print.

Correção: conjuntos de itens passam a ser gravados para o mapa do lobby ou da partida (`associatedMaps` 11 ou 12; todos os mapas fora de lobby). Antes eram sempre do Summoner's Rift e não apareciam na loja do ARAM. O modo de jogo entra no contexto do assistente, e a build ganha feitiços (aplicados na seleção, mantendo o Flash na mesma tecla) e ordem de habilidades.
