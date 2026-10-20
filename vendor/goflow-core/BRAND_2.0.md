# GoFlowOS 2.0 — aplicação da identidade

A versão 2.0 usa a identidade vetorial GoFlowOS criada para GoTech Labs. A interface aplica **Abyss** (`#071B22`), **Deep Current** (`#103A43`), **Jade Flow** (`#4DD9BC`), **Translucent Ice** (`#B8F5E8`), **Surface** (`#F3EFE5`) e **Vermilion Lacquer** (`#D75D45`). A fonte principal é Inter Tight.

A intro está em `demo/public/media/goflowIntro.mp4`. A demo mostra primeiro um botão **Iniciar GoFlowOS**; seu clique inicia o MP4 com áudio e a interface só é montada quando a reprodução termina. A intro não pode ser pulada. `GoFlowIntroGate` é exportado pelo core para ser montado após o login nos apps consumidores, com o arquivo disponível como `goflow-core/intro.mp4`. O filme de apresentação de 30 segundos está em `demo/public/media/GoFlowOS-Motion-30s.mp4` e começa por ação do visitante. A demo oferece navegação entre Sistema, Identidade e Motion, alternância Surface/Abyss e uma cena de motion contínua que percorre Calm → Transition → Flow.

Os SVGs oficiais estão em `demo/public/brand`: logos, grafismos, exemplos de HydroUI, quadros de motion e prancha de marca. A cena interativa de Motion é construída em `demo/src/LiquidMotion.jsx` com formas vetoriais, gradientes, reflexos e uma linha do tempo única, sem alternar imagens de quadros. O símbolo transparente também é usado em miniaturas e na barra lateral. `src/theme/brandTokens.js` define os tokens públicos; `src/styles/brand.css` aplica a paleta também aos componentes existentes do core.

O painel Sistema usa dados ilustrativos de sessão. Os módulos e fases mostrados no filme representam arquitetura especificada e planejamento, não uma afirmação de implementação ou lançamento. O backend local e os módulos de runtime do core não foram alterados nesta atualização visual.

## Verificação

```bash
npm install
npm test
npm run build
npm run build:demo
npm run dev:demo
```

Abra a URL exibida pelo Vite. Confira a página inicial, abra e feche o filme, alterne o tema, conclua etapas em Sistema, veja os ativos em Identidade e observe o ciclo contínuo em Motion. Os botões Calm, Transition e Flow avançam na mesma linha do tempo. Em `prefers-reduced-motion: reduce`, a cena mostra o símbolo estático.
