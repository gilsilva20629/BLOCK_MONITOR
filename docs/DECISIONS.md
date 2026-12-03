---

### 2. `DECISIONS.md` (Resumo das Decisões do Projeto)

```markdown
# Registro de Decisões Arquiteturais (ADR)

Este documento registra as escolhas técnicas e de escopo definidas durante a concepção da **V0.1** do **Block Monitor**.

## 1. Arquitetura Base: Bookmarklet + Injeção de DOM
* **Decisão:** Utilizar um favorito executável (`javascript:...`) que injeta dinamicamente um script externo na página aberta.
* **Motivo:** Permite aproveitar os cookies de sessão, tokens CSRF e contexto *Same-Origin* do portal já autenticado pelo usuário, sem exigir credenciais externas ou construção de uma extensão completa de navegador na fase inicial.

## 2. Stack Zero-Build (Vanilla JS, HTML e CSS Puros)
* **Decisão:** Não utilizar frameworks (React, Vue), bundlers (Vite, esbuild) ou pré-processadores. Manter apenas 3 arquivos estáticos na raiz (`index.html`, `style.css`, `script.js`).
* **Motivo:** Reduzir a curva de aprendizagem, facilitar o entendimento de cada camada do funcionamento e permitir edição direta sem necessidade de etapa de compilação (*build*).

## 3. Hospedagem Estática via GitHub Pages
* **Decisão:** Hospedar os arquivos no GitHub Pages (`https://gilsilva20629.github.io/BLOCK_MONITOR/`).
* **Motivo:**
  1. Navegadores bloqueiam o carregamento de arquivos locais (`file://` ou `C:\`) dentro de páginas HTTPS por segurança.
  2. Permite atualizar a lógica e o visual da ferramenta centralmente sem exigir que os usuários reinstalem ou editem o favorito.

## 4. Estratégia de Cache Busting
* **Decisão:** Anexar `?v=' + Date.now()` nas URLs de carregamento do `script.js` e do `style.css`.
* **Motivo:** Garantir que atualizações publicadas no GitHub Pages entrem em vigor imediatamente no próximo clique do usuário, evitando cache persistente do navegador.

## 5. Isolamento Simples de Estilos
* **Decisão:** Prefixar todos os seletores CSS e IDs HTML com `#fs-` (ex.: `#fs-overlay-backdrop`, `#fs-overlay-modal`).
* **Motivo:** Minimizar conflitos visuais com as folhas de estilo originais do portal hospedeiro mantendo a simplicidade estrutural.