# goflow-core · 2.3.1

Sistema visual **neochinês aquático** do GoFlowOS: porcelana, jade, tinta e liquid glass. Biblioteca React com componentes acessíveis, motion responsivo e uma demo interativa.

```bash
npm install ./goflow-core-2.3.1.tgz
npm run dev:demo
```

```jsx
import { ThemeProvider, NCCard, NCButton } from "goflow-core";
import "goflow-core/styles.css";

export default function App() {
  return <ThemeProvider mode="light"><NCCard>
    <h1>Espaço para fluir.</h1>
    <NCButton>Continuar</NCButton>
  </NCCard></ThemeProvider>;
}
```

Veja [2.0NC_Update.md](./2.0NC_Update.md) para tokens, componentes, regras visuais, migração, acessibilidade e limitações da demo.

Para uma superfície com resposta de luz e ponteiro:

```jsx
import { NCLiquidGlass } from "goflow-core";

<NCLiquidGlass interactive reducedMotion={false}>
  <p>Conteúdo estável dentro do vidro.</p>
</NCLiquidGlass>
```

## Recursos herdados

## O que este pacote entrega

- Superficies Liquid Glass com fallback robusto (`GlacierGlassSurface`, `LiquidGlassSurface`)
- Painel Glacier com **metricas reais do navegador** (sem placeholders): `GlacierFS`
- Loaders animados (`LiquidIntelligenceLoader`, `LiquidDbConnectionLoader`)
- Hook de telemetria real: `useBrowserPerformanceMetrics`
- Hook de suporte visual: `useGlacierGlassSupport`
- Sistema NC de temas porcelana/tinta/system no `ThemeProvider`

## Instalacao

```bash
npm install goflow-core
```

Ou instalacao local via pacote `.tgz`:

```bash
npm install ./goflow-core-2.3.1.tgz
```

## CSS

Se o bundler nao injetar automaticamente o CSS da lib:

```js
import "goflow-core/styles.css";
```

## Uso rapido: Glacier com metricas reais

```jsx
import { ThemeProvider, GlacierFS } from "goflow-core";

function App() {
  return (
    <ThemeProvider>
      <GlacierFS />
    </ThemeProvider>
  );
}
```

O painel usa `web-vitals` + `PerformanceObserver` + sinais de runtime e rede quando disponiveis.
Cada sinal agora possui `value`, `unit`, `rating`, `status`, `reason`, sem placeholders numericos.

## Uso rapido: glass premium + fallback

```jsx
import { GlacierGlassCard } from "goflow-core";

function MetricCard() {
  return (
    <GlacierGlassCard>
      <h3>Live runtime</h3>
      <p>Liquid glass nativo quando suportado, fallback CSS quando necessario.</p>
    </GlacierGlassCard>
  );
}
```

## Uso rapido: controle de loader

```jsx
import {
  ThemeProvider,
  LiquidIntelligenceLoader,
  useLiquidLoaderController
} from "goflow-core";

function Example() {
  const loader = useLiquidLoaderController();

  const runTask = () => {
    loader.show(0);
    setTimeout(() => loader.hide(), 2400);
  };

  return (
    <ThemeProvider>
      <button onClick={runTask}>Executar</button>
      <LiquidIntelligenceLoader
        visible={loader.visible}
        exiting={loader.exiting}
        scene={loader.scene}
      />
    </ThemeProvider>
  );
}
```

## Demo local (core + demo alinhados)

Este repo agora inclui uma demo consumidora em `demo/`.

```bash
npm run dev:demo
```

Para conectar a demo ao backend:

```bash
VITE_GOFLOW_BACKEND_URL=http://127.0.0.1:8787 npm run dev:demo
```

Build da demo:

```bash
npm run build:demo
```

## Backend local (Glacier telemetry API)

Este repo agora inclui um backend leve em Node HTTP em `backend/` com padrao em camadas
(`controller -> service -> repository`) para sessoes e metricas de telemetria.

Subir backend:

```bash
npm run backend:start
```

Modo dev (watch):

```bash
npm run backend:dev
```

Rodar testes backend:

```bash
npm run backend:test
```

Endpoints principais:

- `GET /api/health`
- `GET /api/glacier/sessions`
- `POST /api/glacier/sessions`
- `GET /api/glacier/sessions/:sessionId`
- `POST /api/glacier/sessions/:sessionId/metrics`
- `POST /api/glacier/sessions/:sessionId/snapshots`
- `GET /api/glacier/sessions/:sessionId/latest`
- `GET /api/glacier/sessions/:sessionId/summary?windowMinutes=15`

Para proteger escrita, defina `BACKEND_API_KEY` e envie `x-api-key` nas rotas `POST`.

Persistencia:

- Backend usa SQLite local por padrao em `backend/data/glacier.db`
- Customize via `BACKEND_DB_PATH=/caminho/custom.db`

CORS:

- `BACKEND_ALLOWED_ORIGIN` controla a origem permitida para chamadas browser (padrao `*`)
- `OPTIONS` preflight ativo para rotas `/api/*`

Variaveis da demo:

- `VITE_GOFLOW_BACKEND_ENABLED` (`false` para desligar bridge)
- `VITE_GOFLOW_BACKEND_URL`
- `VITE_GOFLOW_BACKEND_API_KEY`

## Scripts

- `npm run build` - build da lib
- `npm run test` - testes unitarios (Vitest)
- `npm run dev:demo` - demo local
- `npm run build:demo` - build da demo
- `npm run backend:start` - inicia backend HTTP
- `npm run backend:dev` - backend em modo watch
- `npm run backend:test` - testes backend (Node test runner)

## Compatibilidade visual

- `liquid-glass-react` funciona melhor em Chromium
- Safari/Firefox podem ter suporte parcial para deslocamento/refracao
- O pacote faz fallback para CSS glass mantendo legibilidade e contraste

## GoFlow 2.3.1 — Cortex em desenvolvimento

O Glacier é o emissor da primeira etapa. O navegador continua usando a API de telemetria.
O processo Node só envia quando recebe simultaneamente `CORTEX_ENABLED=true` e
`CORTEX_TOKEN`. Nunca use prefixo `VITE_` para esse segredo. Para pausar,
remova a flag e reinicie o processo. A simulação remota pode consumir orçamento.

- Web Vitals usam janelas UTC de cinco minutos pelo horário de ingestão.
  O limiar inicial, ainda sem calibração, é mais de 25% de notas pobres por métrica.
- Pressão crítica ou novos descartes geram o primeiro sinal por canal e janela.
  O cálculo usa o snapshot anterior da sessão. Contadores menores indicam reinício.
- Erros inesperados usam o primeiro sinal por método e rota normalizada na janela.
- O envio tem limite de três segundos. Agregação e deduplicação locais ficam na
  memória de um processo. Reinícios perdem janelas abertas e falhas de envio
  aguardam a próxima janela elegível. Não há fila persistente nesta etapa.

Antes de ativar, confirmar o emissor de produção e validar o contrato no Worker
com provedor simulado. Registrar a aplicação em simulação, perguntas, política,
credencial mínima e alertas internos. Validar no Console a decisão, duplicatas,
auditoria, custo e pausa. Revisar a política em sombra antes de liberar autonomia.
Ações de retorno exigem validação de assinatura e proteção contra repetição.
A integração de identidade do Console e os sinais financeiros seguem pendentes.

Teste local sem chamadas pagas com `node --test --experimental-test-coverage backend/tests/*.test.js`.

## Movimento na 2.3.1

Importe `goflow-core/styles.css`. Os botões NC respondem à pressão e os painéis
de abas entram automaticamente. Para animar a montagem de uma seção, escolha
`rise` (padrão), `fade`, `panel` ou `dialog`. Para expandir e recolher mantendo o
estado dos filhos, use `FlowCollapse` com um controle externo.

```jsx
import { FlowCollapse, FlowMotion, NCButton } from "goflow-core";

function Details({ open, onToggle }) {
  return (
    <FlowMotion as="section" preset="panel">
      <NCButton aria-expanded={open} aria-controls="details" onClick={onToggle}>
        Detalhes
      </NCButton>
      <FlowCollapse id="details" open={open}>
        <p>Informações do fluxo</p>
      </FlowCollapse>
    </FlowMotion>
  );
}
```

Os tempos padrão são 140, 220 e 280 ms. Personalize `--gf-motion-fast`,
`--gf-motion-enter` e `--gf-motion-layout`. O sistema respeita a preferência
de movimento reduzido do dispositivo. Para desligar os novos efeitos em uma
região, aplique `data-gf-reduced` ao elemento ancestral.

O pacote npm contém a biblioteca visual. O servidor Glacier fica em `backend/`
e a migração 0004 pertence ao repositório separado do Cortex.
