# Contexto: BLOCK_MONITOR (FleetSystems)

Cole este arquivo no início da nova conversa.
Atualizado em 04/12/2026, depois de clonar e ler o repositório inteiro.

## 1. O projeto

- Repositório: https://github.com/gilsilva20629/BLOCK_MONITOR
- Site (GitHub Pages): https://gilsilva20629.github.io/BLOCK_MONITOR/
- O que é: um **bookmarklet** (favorito do navegador) que carrega o `script.js` do GitHub Pages e abre um modal sobre o portal Shopee Xpress (SPX), já logado.
- Versão atual: V0.1. O modal mostra só o título "Block Monitor V0.1" (ainda não faz nada além disso).

**Estrutura real do repositório (4 commits):**

```text
BLOCK_MONITOR/
├── .gitignore        (env/, logs/, tests/)
├── index.html        (301 bytes, página de teste)
├── script.js         (1614 bytes, motor do modal)
├── style.css         (1450 bytes, estilos com prefixo fs-)
├── main.py           (VAZIO, 0 bytes)
├── requirements.txt  (VAZIO, 0 bytes)
└── docs/
    ├── README.md
    ├── DECISIONS.md
    ├── AI_GUIDE.md
    └── CHANGELOG.md
```

Regras já definidas pelo autor em `docs/AI_GUIDE.md`: zero dependências e zero build (só HTML, CSS e JS puros), arquivos principais na raiz, prefixo `fs-` em tudo, injeção idempotente, `z-index: 999999`, futuras chamadas de rede só para a mesma origem do portal, e propor antes de reescrever arquivos inteiros.

## 2. Estado atual

**Funcionando.** O modal abre no portal (testado e confirmado com print).

O erro inicial era `ERR_NAME_NOT_RESOLVED`. A URL do favorito estava duplicada e quebrada (`https://https//gilsilva20629...`). A causa está no `docs/README.md`: o código do favorito foi escrito com um link markdown dentro dele, e o autor copiou isso. O `script.js` não tinha defeito.

Código correto do favorito (uma linha, `https://` aparece só uma vez):

```
javascript:(function(){var s=document.createElement('script');s.src='https://gilsilva20629.github.io/BLOCK_MONITOR/script.js?v='+Date.now();document.head.appendChild(s);})();
```

## 3. Avaliação (código e repositório lidos por completo)

### Código: `script.js`, `style.css`, `index.html`

**Pontos fortes**

- Código pequeno, limpo e fácil de ler.
- Não lê dados do portal, não faz `fetch` e não envia nada para fora. A única requisição é o carregamento do próprio `style.css`.
- O `innerHTML` usa só texto fixo escrito por você, então hoje é seguro.
- Proteção contra abrir duas vezes (`fs-overlay-backdrop`) e contra injetar o CSS duas vezes (`fs-overlay-style`).
- Descobre sozinho de onde foi carregado (`document.currentScript.src`) e busca o `style.css` na mesma pasta.
- Prefixo `fs-` aplicado em todos os IDs e seletores. Fecha com o botão × ou clicando fora.

**Melhorias menores (nada urgente)**

1. **Pisca sem estilo:** o modal é criado antes do CSS terminar de carregar, então pode aparecer por um instante sem formatação. Dá para esperar o CSS carregar (`link.onload`) antes de mostrar.
2. **Tecla Esc não fecha** o modal, e ele não tem `role="dialog"`.
3. **Se `document.currentScript` vier vazio**, o `baseUrl` fica vazio e o CSS é procurado no endereço do portal (dá 404). Hoje não acontece, mas vale um aviso no console.
4. **Estilos do portal podem vazar** para `button` e `h1` do modal. Observar quando houver mais componentes.
5. `index.html` carrega o CSS duas vezes (pela tag `link` e pela injeção). Inofensivo.

### Segurança

- O **código atual é inofensivo**. O risco está no **canal**: o favorito executa código remoto dentro de uma sessão autenticada. Quem controlar a branch `main` controla o que roda no portal, e cada push chega aos usuários na hora.
- Riscos futuros a vigiar: usar `innerHTML` com dados lidos do portal (usar `textContent`) e `fetch` para qualquer lugar que não seja a mesma origem.

### Documentação e repositório

1. **O README está dentro de `docs/`**, não na raiz. Isso é aceito pelo GitHub, que também mostra o README dessa pasta na página inicial. Não precisa mudar.
2. **`docs/README.md` está quebrado:**
   - O código do favorito ainda tem o link markdown dentro (é a causa do erro que você teve).
   - A árvore de pastas abre um bloco de código e nunca fecha, então o resto do texto fica sem formatação.
   - A árvore diz que tudo está na raiz, mas os 4 documentos estão em `docs/`.
3. **`docs/DECISIONS.md` começa com sobras de copiar e colar** (`---`, o título "### 2. DECISIONS.md (Resumo...)" e um bloco ```markdown que nunca fecha).
4. **`main.py` e `requirements.txt` estão vazios** e não são citados em lugar nenhum. O `.gitignore` parece pensado para Python (`env/`, `logs/`, `tests/`). Como o projeto é só HTML, CSS e JS, provavelmente sobraram.
5. O `CHANGELOG.md` não registra a correção do favorito.
6. Sem licença, sem descrição no repositório, sem tag de versão. Mensagens de commit vagas (ex.: "primeiro teste erro.").
7. Nome e `LNR-04` aparecem no modal, no README e no CHANGELOG. Decidir se devem ficar públicos.

**O que está bom:** os 4 documentos existem e o `AI_GUIDE.md` registra regras claras, o que ajuda muito em novas sessões com IA.

## 4. Próximos passos

**Fase 1: fazer funcionar (feita).**

**Fase 2: segurança mínima**

1. Ativar a verificação em duas etapas (2FA) na conta do GitHub.
2. Fixar a versão: criar uma pasta (ex.: `v0.1/`) com cópia do `script.js` e `style.css` e apontar o favorito para ela. Como o script busca o CSS na mesma pasta, funciona sem mudar o código. Isso vai contra a regra 2 do `AI_GUIDE.md` (arquivos na raiz), então a regra precisa ser atualizada se a ideia for adotada.
3. Manter a regra: nada de `innerHTML` com dados do portal e nada de envio de dados para fora.

**Fase 3: arrumar a casa**

1. ~~Corrigir `docs/README.md`~~ e ~~limpar o começo do `docs/DECISIONS.md`~~: feito na versão reorganizada dos 4 documentos (falta você trocar os arquivos antigos no repositório).
2. Conferir se o README aparece formatado na página inicial do GitHub depois da troca.
3. Remover `main.py` e `requirements.txt` (ou documentar para que servem) e revisar o `.gitignore`.
4. Registrar no `CHANGELOG.md` a correção do favorito (ex.: V0.1.1).
5. Adicionar descrição e licença ao repositório e criar a tag `v0.1.0`.
6. Decidir se nome e `LNR-04` ficam públicos.
7. Melhorias menores do código (item 3 da avaliação), quando fizer sentido.

**Fase 4: funcionalidade**

Definir o que o Block Monitor vai de fato exibir ou monitorar, antes de escrever mais código.

## 5. Recomendações

- Mantenha o simples enquanto atender: bookmarklet + GitHub Pages já funciona. Não troque de tecnologia sem necessidade.
- Prioridade imediata: Fase 2, itens 1 e 2 (2FA e versão fixa). É o que mais reduz risco com menos esforço.
- Troque os 4 documentos antigos pelos novos: o README antigo foi a causa do erro e enganaria o próximo usuário.
- Mude uma coisa por vez e teste no portal depois de cada mudança.
- Se algo falhar, abra o Console (F12) e leve a mensagem exata para a conversa.
- Na nova sessão, o código já foi revisado. Não precisa colar os arquivos de novo, a menos que mude algo.
