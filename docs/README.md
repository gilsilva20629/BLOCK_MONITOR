# 🚛 FleetSystems — Block Monitor (V0.1)

Ferramenta de sobreposição de interface (*Bookmarklet + DOM Overlay*) projetada para rodar dentro de portais web já autenticados, reaproveitando a sessão ativa do navegador sem necessidade de login adicional ou backend intermediário.

* **URL de Hospedagem:** `https://gilsilva20629.github.io/BLOCK_MONITOR/`
* **Autor:** Gilberto Oliveira (`LNR-04`)

---

## 📁 Estrutura do Projeto

```text
BLOCK_MONITOR/
├── index.html      # Página de visualização/teste direto da interface
├── style.css       # Estilos da janela modal sobreposta (isolados por prefixo #fs-)
├── script.js       # Motor de injeção do CSS e renderização do modal no DOM
├── README.md       # Documentação principal e guia de instalação
├── DECISIONS.md    # Registro das decisões técnicas e arquiteturais
├── AI_GUIDE.md     # Regras e contexto técnico para assistentes de IA
└── CHANGELOG.md    # Histórico de versões e entregas

Como Instalar e Usar (Passo a Passo)
1. Ativar a Barra de Favoritos
No navegador (Chrome, Edge ou Brave), pressione Ctrl + Shift + B para exibir a barra de favoritos.

2. Criar o Favorito Executável (Bookmarklet)
Clique com o botão direito na barra de favoritos e selecione Adicionar página... (ou Adicionar favorito).

No campo Nome, digite: 🚛 FleetSystems

No campo URL, cole exatamente o código abaixo: javascript:(function(){var s=document.createElement('script');s.src='[https://gilsilva20629.github.io/BLOCK_MONITOR/script.js?v='+Date.now();document.body.appendChild(s](https://gilsilva20629.github.io/BLOCK_MONITOR/script.js?v='+Date.now();document.body.appendChild(s));})();

3. Executar no Portal
Acesse o portal web desejado e faça login normalmente.

Clique no favorito 🚛 FleetSystems na barra superior.

A janela modal do Block Monitor V0.1 será aberta sobre a tela atual.

Para fechar, clique no botão × no canto superior direito ou clique na área escura fora da janela.

🛠️ Como Atualizar o Sistema
Não é necessário alterar o favorito salvo nos navegadores após atualizar o código:

Edite os arquivos (script.js ou style.css) no repositório e faça o push para a branch main.

O GitHub Pages atualizará os arquivos automaticamente.

O parâmetro ?v=+Date.now() presente no favorito força o navegador a baixar sempre a versão mais recente, ignorando o cache antigo.