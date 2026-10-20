# GoFlowOS 2.0

Design system e demo interativa do GoFlow Operating Standard. Esta versão aplica a identidade vetorial oficial: Surface/Abyss, Inter Tight, símbolo em vidro líquido e movimento Calm → Transition → Flow.

## Demo

```bash
npm install
npm run dev:demo
```

Abra a URL local mostrada pelo Vite. Antes da interface aparece apenas **Iniciar GoFlowOS**. O clique reproduz `goflowIntro.mp4` automaticamente e libera a demo somente após o vídeo terminar. A tela inicial também oferece o filme de apresentação de 30 segundos. A seção **Motion** usa uma cena vetorial contínua: a água se move, forma duas correntes de vidro e converge no símbolo; Calm, Transition e Flow são momentos da mesma linha do tempo, com pausa e navegação. A demo funciona sem backend; os estados são ilustrativos e reiniciam ao recarregar.

## Biblioteca React

```jsx
import { ThemeProvider, GoFlowIntroGate, GOFLOW_BRAND_TOKENS, NCButton } from 'goflow-core';
import introUrl from 'goflow-core/intro.mp4?url'; // Vite: copie o MP4 para o servidor em outros bundlers
import 'goflow-core/styles.css';

export function Example() {
  return <GoFlowIntroGate src={introUrl}>
    <ThemeProvider mode="dark"><NCButton>Continuar</NCButton></ThemeProvider>
  </GoFlowIntroGate>;
}
```

`GOFLOW_BRAND_TOKENS` e `GOFLOW_RELEASE` são os contratos de marca da versão 2.0. `ThemeProvider` aceita `light`, `dark` e `system`, renderizados como Surface e Abyss. Os nomes históricos `NC*` continuam disponíveis para consumidores existentes, com a nova paleta aplicada pelo CSS.

Monte `GoFlowIntroGate` **depois do login**, com uma nova instância por sessão autenticada (`key={session.id}`). O componente mostra somente o botão de início, reproduz a intro com áudio após o clique e só monta o app quando o MP4 termina. Não há ação de pular. O arquivo também é distribuído no pacote como `goflow-core/intro.mp4`.

## Comandos

```bash
npm test
npm run build
npm run build:demo
npm run backend:test
```

A intro e o filme de apresentação estão em `demo/public/media/`; SVGs e Inter Tight estão em `demo/public/brand/`. Consulte [BRAND_2.0.md](./BRAND_2.0.md) para o inventário e as regras de aplicação.
