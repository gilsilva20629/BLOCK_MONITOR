# Guia de Contexto para Assistentes de IA

Leia este arquivo antes de propor qualquer alteração, refatoração ou nova funcionalidade neste repositório.

## 1. Visão Geral Técnica
* **Nome do Projeto:** FleetSystems — Block Monitor
* **Versão Atual:** V0.1
* **URL Base de Produção:** `https://gilsilva20629.github.io/BLOCK_MONITOR/`
* **Mecanismo de Execução:** Injeção de script via Bookmarklet (`javascript:(function(){...})()`) em páginas web de terceiros já autenticadas.

## 2. Regras Rígidas de Arquitetura (Restrições)
1. **Zero Dependências e Zero Build:** Não introduza `package.json`, Node.js, Vite, Webpack, TypeScript, React, Tailwind ou qualquer ferramenta que exija compilação. O projeto deve permanecer 100% compatível com hospedagem estática pura no GitHub Pages.
2. **Estrutura de Arquivos:** Mantenha os arquivos na raiz (`index.html`, `style.css`, `script.js`). O `script.js` deve descobrir seu próprio `baseUrl` via `document.currentScript.src` para carregar o `style.css` relativo.
3. **Namespace Obrigatório (`fs-`):** Todo elemento HTML injetado no DOM e toda regra no `style.css` **deve** usar o prefixo `fs-` (ex.: `#fs-btn-sync`, `.fs-table`) para evitar colisão com o CSS do site hospedeiro.
4. **Idempotência na Injeção:** O `script.js` deve sempre verificar se `#fs-overlay-backdrop` (e `#fs-overlay-style`) já existem no DOM antes de criar novos elementos, evitando duplicação caso o usuário clique no favorito múltiplas vezes.
5. **Z-Index Alto:** O container principal (`#fs-overlay-backdrop`) deve manter `z-index: 999999` para sobrepor menus e cabeçalhos fixos do portal hospedeiro.
6. **Requisições de Rede (Evoluções Futuras):** Ao integrar chamadas às APIs do portal hospedeiro, utilize `fetch` relativo ou apontando para a mesma origem (`window.location.origin`), garantindo o envio automático de cookies e reutilizando os headers de sessão necessários.

## 3. Padrão de Colaboração com o Autor
* Explique conceitos técnicos de forma direta, objetiva e sem jargões desnecessários (a menos que solicitado).
* Apresente propostas antes de reescrever arquivos inteiros e aguarde confirmação explícita para executar mudanças estruturais.