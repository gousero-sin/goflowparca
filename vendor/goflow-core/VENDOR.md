# goflow-core 2.3.1 (vendorizado)

Build do GoFlowOS 2.3.1 (`goflow-core`) usado como base visual do LeagueParça. Não está no npm, por isso fica aqui.

- Origem: `goflow-core-2.3.1.tgz` (build de 2026-12-19 do repositório `goflow-core`). O pacote traz `dist/` (ESM, CJS e `goflow-core.css`), o README e o `2.0NC_Update.md`.
- `media/goflowIntro.mp4` (intro de 5 s) e o `BRAND_2.0.md` vêm do GoFlowOS 2.0: o 2.3.1 não distribui o vídeo, então o `package.json` daqui mantém a exportação `goflow-core/intro.mp4`.
- O 2.3.1 não embute fontes. A Inter Tight do app fica em `assets/fonts`.
- O LeagueParça usa os componentes, o vidro e o motion do GoFlowOS, mas não a paleta: as cores (`--nc-*`, `--goflow-*`) são sobrescritas em `src/renderer/theme.css`.

Para atualizar: extraia o `.tgz` novo, copie `dist/`, `README.md` e `2.0NC_Update.md` para cá por cima dos arquivos existentes e confira se as dependências do `package.json` do pacote mudaram. Se mudaram, ajuste o `package.json` daqui (mantendo `./intro.mp4` e `media`) e rode `pnpm install`.
