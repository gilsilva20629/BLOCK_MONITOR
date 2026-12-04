# Changelog — Block Monitor

Todas as alterações notáveis deste projeto são registradas neste arquivo.

---

## [Não lançado]

### Corrigido
* **README:** o código do favorito estava com um link markdown dentro dele, o que gerava uma URL quebrada (`https://https//...`) e o erro `ERR_NAME_NOT_RESOLVED`. O código agora está em um bloco simples.

### Alterado
* **Documentação reorganizada:** `README.md` com a estrutura real de pastas e a seção "Se não abrir"; `DECISIONS.md` sem as sobras de formatação do início; `AI_GUIDE.md` com o mapa da documentação.

---

## [V0.1] - 2026-12-03

### Adicionado
* **Gatilho bookmarklet:** script de linha única para execução pela barra de favoritos, com *cache busting* dinâmico (`?v=Date.now()`).
* **Motor de injeção (`script.js`):**
  * Detecção automática da URL base de hospedagem via `document.currentScript`.
  * Injeção dinâmica da folha de estilos (`style.css`) no `<head>` da página ativa.
  * Prevenção contra abertura duplicada do modal.
  * Fechamento do modal pelo botão `×` ou clicando no *backdrop*.
* **Interface base (`style.css` e `index.html`):**
  * Estrutura visual do modal isolada com o prefixo `#fs-`.
  * Cabeçalho com a identidade **FleetSystems**.
  * Área central exibindo **Block Monitor V0.1**.
  * Rodapé exibindo `</> Developed By Gilberto Oliveira` e o identificador `LNR-04`.
* **Documentação inicial:** criação de `README.md`, `DECISIONS.md`, `AI_GUIDE.md` e `CHANGELOG.md`.
