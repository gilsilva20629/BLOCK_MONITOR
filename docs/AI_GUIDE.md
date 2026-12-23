# Guia de Contexto para Assistentes de IA

Leia este arquivo antes de propor qualquer alteração neste repositório.

---

## 1. Visão geral

O projeto tem duas partes independentes:

* **Monitor em Python (v0.2):** acha ofensores escalados em ATs de hoje e pode avisar por e-mail. É o foco atual.
* **Favorito (V0.1):** abre uma janela sobre o portal. Ainda não mostra dados.

## 2. Colaboração com o autor

1. Converse primeiro. Não suponha e não faça o que não foi pedido.
2. Explique de forma direta e pouco técnica.
3. Não mude o que já funciona. Se a mudança for pequena, forneça só o código adicional. Se for grande, crie uma versão candidata separada.
4. **Avise quando um pedido aumentar o escopo.** Diga o custo e recomende fazer agora, deixar para depois ou separar.
5. Atualize a documentação quando o comportamento mudar.

## 3. Segurança (vale para tudo)

1. O repositório é público. Nunca inclua senhas, tokens, e-mails reais, identificador da planilha ou dados de motoristas e ATs.
2. Não leia nem compartilhe `perfil_navegador/`. Ela guarda a sessão de login.
3. Não contorne proteções do portal nem disfarce a automação.
4. Não use `--enviar` em testes. Essa opção manda e-mails reais.

## 4. Regras do monitor em Python

1. Cruze pelo Driver ID, nunca pelo nome.
2. Falha de leitura é `INCONCLUSIVO`, nunca "sem ocorrências".
3. Os logs guardam contagens e etapas, sem IDs, nomes ou ATs. O `--dev` mostra ocorrências só no terminal.
4. Espere sinais reais da tela em vez de pausas fixas. Não invente seletores.
5. Rode os testes antes e depois de mudar o código: `.\env\Scripts\python.exe -m unittest test_monitor`

## 5. Regras do favorito

1. **Zero dependências e zero build.** Só HTML, CSS e JavaScript puros.
2. **Versões em pastas.** A raiz é a versão de trabalho. Pastas como `V0.1/` são as publicadas e não devem ser alteradas nem movidas para a raiz.
3. **Prefixo `fs-`** em todo ID, classe e regra de estilo.
4. **Sem duplicar a janela.** Verifique `#fs-overlay-backdrop` e `#fs-overlay-style` antes de criar elementos.
5. **`z-index: 999999`** no `#fs-overlay-backdrop`.
6. **Nada sai do navegador.** Requisições só para o próprio portal. O favorito não envia e-mail.
7. **Dados do portal só com `textContent`**, nunca com `innerHTML`.
8. **Nada guardado** em `localStorage`, `sessionStorage` ou cookies.

## 6. Mapa da documentação

| Arquivo | Para que serve |
|---|---|
| `docs/README.md` | Instalação e uso |
| `docs/DECISIONS.md` | Decisões e motivos |
| `docs/AI_GUIDE.md` | Este guia |
| `docs/CHANGELOG.md` | Histórico de versões |
| `docs/context/` | Contexto detalhado, só no computador do autor |
