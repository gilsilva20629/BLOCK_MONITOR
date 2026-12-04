# Guia de Contexto para Assistentes de IA

Leia este arquivo antes de propor qualquer alteração, refatoração ou nova funcionalidade neste repositório.

---

## 1. Visão geral técnica

* **Nome do projeto:** FleetSystems — Block Monitor
* **Versão atual:** V0.1
* **URL base de produção:** `https://gilsilva20629.github.io/BLOCK_MONITOR/`
* **Mecanismo de execução:** injeção de script via bookmarklet (`javascript:(function(){...})()`) em páginas web de terceiros já autenticadas.

## 2. Regras rígidas de arquitetura

1. **Zero dependências e zero build.** Não introduza `package.json`, Node.js, Vite, Webpack, TypeScript, React, Tailwind ou qualquer ferramenta que exija compilação. O projeto deve continuar 100% compatível com hospedagem estática pura no GitHub Pages.
2. **Estrutura de arquivos.** Mantenha `index.html`, `style.css` e `script.js` na raiz. O `script.js` deve descobrir seu próprio `baseUrl` via `document.currentScript.src` para carregar o `style.css` relativo a ele.
3. **Namespace obrigatório `fs-`.** Todo elemento HTML injetado no DOM e toda regra do `style.css` **deve** usar o prefixo `fs-` (ex.: `#fs-btn-sync`, `.fs-table`), para evitar colisão com o CSS do site hospedeiro.
4. **Idempotência na injeção.** O `script.js` deve verificar se `#fs-overlay-backdrop` (e `#fs-overlay-style`) já existem no DOM antes de criar novos elementos, evitando duplicação quando o usuário clicar no favorito várias vezes.
5. **Z-index alto.** O container principal (`#fs-overlay-backdrop`) deve manter `z-index: 999999`, para ficar acima de menus e cabeçalhos fixos do portal.
6. **Requisições de rede (evoluções futuras).** Ao integrar chamadas às APIs do portal, use `fetch` relativo ou apontando para a mesma origem (`window.location.origin`), garantindo o envio automático de cookies e reutilizando os headers de sessão necessários.

## 3. Padrão de colaboração com o autor

* Explique conceitos técnicos de forma direta e objetiva, sem jargões desnecessários, a menos que o autor peça aprofundamento.
* Apresente propostas antes de reescrever arquivos inteiros e aguarde confirmação explícita antes de fazer mudanças estruturais.

## 4. Mapa da documentação

| Arquivo | Para que serve |
|---|---|
| `docs/README.md` | Instalação e uso |
| `docs/DECISIONS.md` | Decisões técnicas e motivos |
| `docs/AI_GUIDE.md` | Este guia |
| `docs/CHANGELOG.md` | Histórico de versões |
