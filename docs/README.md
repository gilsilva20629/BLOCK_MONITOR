# 🚛 FleetSystems — Block Monitor (V0.1)

Ferramenta de sobreposição de interface (*Bookmarklet + DOM Overlay*) que roda dentro de portais web já autenticados. Ela reaproveita a sessão ativa do navegador, sem login adicional e sem backend.

* **URL de hospedagem:** `https://gilsilva20629.github.io/BLOCK_MONITOR/`
* **Autor:** Gilberto Oliveira (`LNR-04`)

---

## 📁 Estrutura do projeto

```text
BLOCK_MONITOR/
├── index.html        # Página para testar a interface diretamente
├── style.css         # Estilos do modal (isolados pelo prefixo fs-)
├── script.js         # Injeta o CSS e desenha o modal na página
└── docs/
    ├── README.md     # Este arquivo: instalação e uso
    ├── DECISIONS.md  # Decisões técnicas e o motivo de cada uma
    ├── AI_GUIDE.md   # Regras e contexto para assistentes de IA
    └── CHANGELOG.md  # Histórico de versões
```

---

## 🚀 Como instalar e usar

### 1. Mostrar a barra de favoritos

No Chrome, Edge ou Brave, pressione `Ctrl + Shift + B`.

### 2. Criar o favorito

1. Clique com o botão direito na barra de favoritos e escolha **Adicionar página...** (ou **Adicionar favorito**).
2. No campo **Nome**, digite: `🚛 FleetSystems`
3. No campo **URL**, cole exatamente o código abaixo, em uma única linha:

```text
javascript:(function(){var s=document.createElement('script');s.src='https://gilsilva20629.github.io/BLOCK_MONITOR/script.js?v='+Date.now();document.head.appendChild(s);})();
```

> Cole somente o código do bloco acima. O endereço `https://` deve aparecer **uma única vez**.

### 3. Usar no portal

1. Abra o portal e faça login normalmente.
2. Clique no favorito **🚛 FleetSystems**.
3. O modal do Block Monitor abre sobre a tela atual.
4. Para fechar, clique no `×` ou na área escura fora da janela.

---

## 🛠️ Como atualizar

Não é preciso mexer no favorito depois de atualizar o código:

1. Edite `script.js` ou `style.css` no repositório e faça o push para a branch `main`.
2. O GitHub Pages publica os arquivos automaticamente.
3. O `?v=` + `Date.now()` do favorito força o navegador a baixar sempre a versão mais recente.

---

## 🔎 Se não abrir

1. Pressione `F12` e abra a aba **Console**.
2. Clique no favorito e leia a mensagem de erro.
3. `ERR_NAME_NOT_RESOLVED` quase sempre significa que o endereço do favorito foi colado errado (por exemplo, com `https://` duas vezes). Apague o campo URL e cole o código de novo.

---

## 📚 Documentação

* [DECISIONS.md](DECISIONS.md): por que o projeto foi feito assim
* [AI_GUIDE.md](AI_GUIDE.md): regras para assistentes de IA
* [CHANGELOG.md](CHANGELOG.md): o que mudou em cada versão
