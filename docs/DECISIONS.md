# Registro de Decisões Arquiteturais (ADR)

Este documento registra as escolhas técnicas e de escopo definidas na concepção da **V0.1** do **Block Monitor**.

---

## 1. Arquitetura base: Bookmarklet + injeção de DOM

* **Decisão:** usar um favorito executável (`javascript:...`) que injeta um script externo na página aberta.
* **Motivo:** aproveita os cookies de sessão, os tokens CSRF e o contexto *same-origin* do portal já autenticado, sem pedir credenciais externas e sem construir uma extensão de navegador na fase inicial.

## 2. Stack zero-build (Vanilla JS, HTML e CSS puros)

* **Decisão:** não usar frameworks (React, Vue), bundlers (Vite, esbuild) nem pré-processadores. Manter apenas 3 arquivos estáticos na raiz: `index.html`, `style.css` e `script.js`.
* **Motivo:** reduzir a curva de aprendizado, facilitar o entendimento de cada camada e permitir edição direta, sem etapa de compilação.

## 3. Hospedagem estática no GitHub Pages

* **Decisão:** hospedar os arquivos no GitHub Pages (`https://gilsilva20629.github.io/BLOCK_MONITOR/`).
* **Motivo:**
  1. Navegadores bloqueiam o carregamento de arquivos locais (`file://` ou `C:\`) dentro de páginas HTTPS, por segurança.
  2. Permite atualizar a lógica e o visual de forma centralizada, sem que os usuários reinstalem ou editem o favorito.

## 4. Estratégia de cache busting

* **Decisão:** acrescentar `?v=` + `Date.now()` nas URLs de carregamento do `script.js` e do `style.css`.
* **Motivo:** garantir que as atualizações publicadas no GitHub Pages valham já no próximo clique do usuário, sem ficar presas no cache do navegador.

## 5. Isolamento simples de estilos

* **Decisão:** prefixar todos os seletores CSS e IDs HTML com `fs-` (ex.: `#fs-overlay-backdrop`, `#fs-overlay-modal`).
* **Motivo:** reduzir conflitos visuais com as folhas de estilo do portal, mantendo a estrutura simples.
