# Changelog — Block Monitor

Todas as alterações notáveis deste projeto são registradas neste arquivo.

---

## [Não lançado]

### Adicionado
* **FleetSystems V0.2 (`V0.2/`), com o mini app Block Monitor:** importa a exportação de ATs do SPX (um ou mais arquivos, CSV ou ZIP) e a aba `top_10` (CSV). Se a mesma AT estiver em mais de um arquivo, vale a do mais recente. Ainda não foi testado dentro do portal. A `V0.1/` não mudou.
  * Aba **Operação:** um dia por vez, com os ofensores escalados, as ATs não confirmadas, sem motorista e em aberto, a reutilização, os socorros e os números por Agency, região, veículo e status.
  * Aba **Resultados:** evolução por dia, semana ou mês, com gráficos, participação das Agencies, ofensores do período e comparação com o período anterior.
  * Filtros de Hub e Agency nas duas abas, e busca nas tabelas com mais de 10 linhas.
  * Leitura aos poucos, com barra de carregamento e opção de cancelar. Aguenta cerca de 3 meses de uma vez.
  * Página de primeiro uso (`V0.2/instalar.html`), ajuda no botão **?** e dicas ao parar o mouse por 1 segundo.
  * Botão **Copiar diagnóstico** junto das mensagens de erro, só com dados técnicos. Nada é enviado sozinho.
  * IDs de até 7 dígitos em notação científica são completados com zeros. Driver ID `0` significa AT sem motorista.
  * Tela inicial com os mini apps em cartões, modo claro e escuro, e aviso de privacidade no primeiro acesso. O navegador guarda só o tema e a marca de aviso visto.
* **Monitor em Python (v0.2):** cruza a aba `top_10` com as ATs de hoje no SPX, pelo Driver ID.
* **Alertas por e-mail:** opção `--enviar`, com um e-mail por Agency e sem repetir o mesmo motorista na mesma AT no dia. O envio real ainda não tem teste registrado.
* **Destinatários:** lidos da aba `Contatos`, por Hub e Agency.
* **Etiqueta `[SOCORRO]`:** marca ATs sem veículo planejado e sem número de paradas.
* **Testes locais:** 33 testes, sem acesso ao SPX e sem envio.
* **Pasta `V0.1/`:** versão publicada do favorito.

### Segurança
* O e-mail do remetente saiu do código e passou para `dados/remetente.txt`, fora do Git.
* A pasta `docs/context/` passou a ficar fora do Git.

### Corrigido
* **README:** o código do favorito estava com um link markdown dentro dele, o que gerava uma URL quebrada (`https://https//...`) e o erro `ERR_NAME_NOT_RESOLVED`. O código agora está em um bloco simples.

### Alterado
* **Documentação atualizada:** os quatro documentos agora cobrem o monitor em Python e o favorito.
* **Favorito:** o README aponta para a pasta `V0.1/`.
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
