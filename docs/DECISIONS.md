# Registro de Decisões Arquiteturais (ADR)

Este documento registra as escolhas técnicas e de escopo do **Block Monitor**. As decisões 1 a 5 tratam do favorito (V0.1). As decisões 6 a 13 tratam do monitor em Python e da organização do projeto.

---

## 1. Arquitetura base: Bookmarklet + injeção de DOM

* **Decisão:** usar um favorito executável (`javascript:...`) que injeta um script externo na página aberta.
* **Motivo:** aproveita os cookies de sessão, os tokens CSRF e o contexto *same-origin* do portal já autenticado, sem pedir credenciais externas e sem construir uma extensão de navegador na fase inicial.

## 2. Stack zero-build (Vanilla JS, HTML e CSS puros)

* **Decisão:** não usar frameworks (React, Vue), bundlers (Vite, esbuild) nem pré-processadores. O favorito usa só 3 arquivos estáticos: `index.html`, `style.css` e `script.js`. Esta decisão não vale para o monitor em Python.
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

## 6. Monitor separado em Python

* **Decisão:** a verificação e o envio de e-mail rodam em um programa Python com Playwright, fora do favorito.
* **Motivo:** o alerta precisa funcionar com o portal fechado, e uma chave de envio no favorito ficaria pública.

## 7. Cruzamento pelo Driver ID

* **Decisão:** comparar sempre pelo Driver ID, nunca pelo nome.
* **Motivo:** nomes podem se repetir ou mudar de grafia.

## 8. Leitura da tabela em vez do arquivo exportado

* **Decisão:** ler a tabela do portal por padrão. A exportação fica disponível com `--exportar`.
* **Motivo:** evita baixar dados que o programa não usa.

## 9. Na dúvida, não confirmar

* **Decisão:** falhas e divergências geram `INCONCLUSIVO` ou `PARCIAL`.
* **Motivo:** uma falha de leitura não pode parecer um Hub sem ocorrências.

## 10. Envio só quando pedido

* **Decisão:** só `--enviar` manda e-mail. O programa registra o que já enviou no dia.
* **Motivo:** evitar disparos por engano e alertas repetidos.

## 11. Dados privados fora do Git

* **Decisão:** configurações, sessão, logs, histórico de envios e contexto ficam em pastas ignoradas pelo Git.
* **Motivo:** o repositório é público.

## 12. Versão publicada do favorito em pasta própria

* **Decisão:** o favorito aponta para `V0.1/`. A raiz guarda a versão de trabalho.
* **Motivo:** uma mudança em teste não chega direto a quem usa o favorito.

## 13. Controle de escopo

* **Decisão:** o foco atual é achar o ofensor escalado e avisar por e-mail. Pedidos que aumentem o escopo devem ser sinalizados antes de virar código.
* **Motivo:** o projeto cresceu sem que esse aviso fosse dado.
