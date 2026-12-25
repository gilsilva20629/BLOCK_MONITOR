# 🚛 FleetSystems: Block Monitor

O Block Monitor verifica se um motorista da lista de ofensores de performance foi escalado para uma AT de hoje no SPX e pode avisar por e-mail.

O repositório tem três partes independentes:

| Parte | O que faz hoje | Arquivos |
|---|---|---|
| **Monitor em Python** (v0.2) | Cruza a lista de ofensores com as ATs do dia e gera os alertas | `monitor_spx.py` e módulos |
| **FleetSystems** (V0.2) | Abre sobre o portal com o mini app Block Monitor: lê os arquivos exportados e mostra ofensores, operação do dia e evolução. Nada é enviado nem salvo | `V0.2/` |
| **Favorito do navegador** (V0.1) | Abre uma janela com o título sobre o portal. Ainda não mostra dados | `script.js`, `style.css`, `V0.1/` |

**Autor:** Gilberto Oliveira (`LNR-04`)

---

## 📁 Estrutura do projeto

```text
BLOCK_MONITOR/
├── monitor_spx.py      # Programa principal: navegador, filtros, leitura e opções
├── conferencia.py      # Confere as ATs e cruza pelo Driver ID
├── destinatarios.py    # Escolhe quem recebe cada alerta
├── alertas.py          # Monta o alerta e evita repetição no mesmo dia
├── gmail_monitor.py    # Autorização e envio pelo Gmail
├── diagnosticar.py     # Investiga os filtros do portal
├── test_monitor.py     # Testes sem acesso ao SPX e sem envio
├── requirements.txt    # Bibliotecas do Python
├── index.html          # Página de teste do favorito
├── script.js           # Favorito: versão de trabalho
├── style.css           # Favorito: estilos
├── V0.1/               # Favorito: versão publicada
├── V0.2/               # FleetSystems com o Block Monitor e a página de primeiro uso
└── docs/               # Documentação
```

Estas pastas ficam só no computador e nunca vão para o Git: `dados/`, `logs/`, `perfil_navegador/`, `diagnostico/`, `img/`, `env/` e `docs/context/`.

---

## 🧩 FleetSystems V0.2

* **Primeiro uso:** siga o passo a passo em <https://gilsilva20629.github.io/BLOCK_MONITOR/V0.2/instalar.html>.
* **Tutorial:** botão **?** no topo da janela.
* **Testar sem o portal:** abra `V0.2/index.html`.

---

## 🐍 Monitor em Python

### Como funciona

1. Lê os motoristas da aba `top_10` no Google Sheets, com a sessão do navegador.
2. Abre a lista de atribuições do SPX e filtra a Data de Entrega de ontem até hoje.
3. Consulta os status `Complete` e `Assigned`, um de cada vez.
4. Mantém só as ATs com a data de hoje no número.
5. Cruza pelo Driver ID, nunca pelo nome.
6. Com `--enviar`, manda um e-mail por Agency aos contatos ativos da aba `Contatos`.

Se algo não puder ser confirmado, o resultado é `INCONCLUSIVO` ou `PARCIAL`. Isso não significa que o Hub está livre de ocorrências.

### Instalar

Requer Windows e Google Chrome. Na pasta do projeto, pelo PowerShell:

```powershell
python -m venv env
.\env\Scripts\python.exe -m pip install -r requirements.txt
```

### Configurar a pasta `dados/`

| Arquivo | Conteúdo |
|---|---|
| `hubs.json` | Códigos, nomes e grupos de Hubs |
| `planilha.txt` | Só o identificador da planilha |
| `remetente.txt` | Só o e-mail que envia os alertas. Sem este arquivo, o programa não abre |
| `gmail_cliente.json` | Cliente OAuth do Google para computador. Necessário só para enviar |

O Windows pode esconder o final `.txt`. Confira se o arquivo não ficou como `remetente.txt.txt`.

### Usar

```powershell
.\env\Scripts\python.exe monitor_spx.py --dev
```

| Opção | O que faz |
|---|---|
| (nenhuma) | Consulta o LRN04 com o navegador invisível e registra os totais. Não envia |
| `--dev` | Mostra o navegador e as ocorrências no terminal. Não envia. Use também para fazer login |
| `--hubs LRN04` | Escolhe os Hubs. Aceita códigos, grupos de `1` a `4` ou `all` |
| `--autorizar-gmail` | Autoriza a conta do Gmail. Não envia |
| `--enviar` | **Envia e-mails reais** |
| `--senha-app` | Alternativa ao OAuth, usada junto com `--enviar` |
| `--exportar` | Usa a exportação do SPX em vez da tabela |
| `--diagnostico` | Testa os filtros sem consultar a planilha |

### Testar

```powershell
.\env\Scripts\python.exe -m unittest test_monitor
```

### Limitações conhecidas

- O envio real pelo Gmail ainda não tem teste registrado.
- Não há agendamento. A execução é manual.
- O login pode expirar. Nesse caso, rode com `--dev`.
- Mudanças no portal SPX podem interromper a leitura.

---

## ⭐ Favorito do navegador

### Instalar

1. Mostre a barra de favoritos com `Ctrl + Shift + B`.
2. Clique nela com o botão direito e escolha **Adicionar página...**.
3. No campo **Nome**, digite `🚛 FleetSystems`.
4. No campo **URL**, cole o código abaixo em uma única linha:

```text
javascript:(function(){var s=document.createElement('script');s.src='https://gilsilva20629.github.io/BLOCK_MONITOR/V0.1/script.js?v='+Date.now();document.head.appendChild(s);})();
```

O `V` de `V0.1` precisa ser maiúsculo, e `https://` deve aparecer uma única vez.

### Usar

Abra o portal, faça login e clique no favorito. Para fechar, clique no `×` ou na área escura.

### Atualizar

Os arquivos da raiz são a versão de trabalho. Para publicar uma versão, copie `script.js` e `style.css` para uma pasta nova e mude o endereço no favorito. A pasta antiga fica guardada.

### Se não abrir

Aperte `F12`, abra a aba **Console** e clique no favorito. `ERR_NAME_NOT_RESOLVED` quase sempre indica endereço colado errado.

---

## 📚 Documentação

* [DECISIONS.md](DECISIONS.md): por que o projeto foi feito assim
* [AI_GUIDE.md](AI_GUIDE.md): regras para assistentes de IA
* [CHANGELOG.md](CHANGELOG.md): o que mudou em cada versão
