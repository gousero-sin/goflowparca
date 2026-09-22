# LeagueParça

Companheiro de bordo para Windows com uma janela compacta. Ele conversa pelo GPT-6 Luna usando a sessão do Codex, analisa uma captura da janela do cliente quando você pedir, inicia a fila escolhida uma vez e pode aceitar a confirmação dessa fila se você ligar **Autoaccept**.

## Iniciar

Requisitos: Windows, Node.js, pnpm, Codex CLI e League of Legends instalado.

```powershell
codex login
pnpm install
pnpm start
```

O login do Codex deve ser feito com sua conta ChatGPT. O app inicia `codex app-server` localmente e seleciona `gpt-6-luna`; não pede chave de API. O uso consome os limites da sua conta Codex. Se o modelo não estiver disponível na conta, o chat mostrará um erro.

Abra o cliente do League. O app tenta encontrar a instalação em `C:\Riot Games\League of Legends` e `C:\Program Files\Riot Games\League of Legends`. Se não conectar, clique em **Escolher pasta do League** e selecione a pasta que contém o `lockfile`. A escolha fica salva no perfil local do app; o conteúdo do `lockfile` não é salvo nem mostrado.

Selecione o modo de jogo e clique em **Iniciar fila**. Essa ação inicia uma busca somente uma vez. Ao fim de uma partida, o app não entra em outra fila. Depois que a busca começar, você pode ligar **Autoaccept**. Ele inicia desligado em toda abertura e desliga ao sair da fila, entrar na partida, perder a conexão ou fechar o app. Algumas filas exigem posições ou outros ajustes no cliente antes da busca; nesse caso o erro do cliente aparece e o app não troca de fila sozinho.

Para conversar, digite no campo de texto e clique em **Enviar**. Para analisar a tela, deixe o cliente conectado, escolha a janela do League e clique em **Analisar tela**. A imagem é capturada apenas nessa ação, guardada em arquivo temporário durante a resposta e removida em seguida, inclusive quando a resposta falha. O app bloqueia análise quando o cliente está desconectado ou em partida e não acompanha o jogo em tempo real.

Fechar a janela a esconde na bandeja do Windows. Use **Sair** no menu da bandeja para encerrar o app e o processo local do Codex.

## Limites e política

A conexão com o cliente usa a API local do League em `127.0.0.1`. A Riot descreve a [League Client API](https://developer.riotgames.com/docs/lol) como interface sem suporte para aplicações de terceiros e mantém [regras para aplicações de terceiros](https://support.riotgames.com/en-us/riot/events/third-party-applications). O Autoaccept é uma automação e pode contrariar essas regras; use por sua conta. Não há garantia de compatibilidade ou aprovação pela Riot.

O app não lê memória do jogo, não injeta código, não simula teclas e não se comunica com o Vanguard. Também não tenta esconder sua presença, evitar detecção ou interferir no anticheat.

## Verificação manual com o cliente aberto

1. Confirme que o status muda para **Conectado** e as filas aparecem.
2. Selecione uma fila disponível; clique **Iniciar fila** uma vez e confira que só uma busca começa.
3. Ligue **Autoaccept** durante a busca e confira que uma confirmação é aceita uma vez.
4. Saia da fila e termine uma partida; confira que Autoaccept desliga e nenhuma nova busca começa.
5. Escolha uma janela e peça análise; confira a resposta e a remoção da captura temporária.
6. Simule uma falha ou limite do Codex; confira a mensagem de erro e que a fila não muda.

Testes automatizados: `pnpm test`. Verificação de tipos: `pnpm typecheck`. Build: `pnpm build`.
