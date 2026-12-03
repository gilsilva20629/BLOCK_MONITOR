# Changelog — Block Monitor

Todas as alterações notáveis deste projeto serão documentadas neste arquivo.

## [V0.1] - 2026-12-03

### Adicionado
* **Gatilho Bookmarklet:** Script de linha única para execução via barra de favoritos com *cache busting* dinâmico (`?v=Date.now()`).
* **Motor de Injeção (`script.js`):**
  * Detecção automática da URL base de hospedagem via `document.currentScript`.
  * Injeção dinâmica da folha de estilos (`style.css`) no `<head>` da página ativa.
  * Prevenção contra abertura duplicada do modal.
  * Fechamento do modal via botão `×` ou clique no *backdrop*.
* **Interface Base (`style.css` e `index.html`):**
  * Estrutura visual do modal isolada com prefixo `#fs-`.
  * Cabeçalho com identidade **FleetSystems**.
  * Área central exibindo **Block Monitor V0.1**.
  * Rodapé exibindo `</> Developed By Gilberto Oliveira` e identificador `LNR-04`.
* **Documentação Inicial:** Criação dos arquivos `README.md`, `DECISIONS.md`, `AI_GUIDE.md` e `CHANGELOG.md`.