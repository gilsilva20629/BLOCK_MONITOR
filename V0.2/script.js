// FleetSystems V0.2 (candidata): tela inicial e mini app Block Monitor
// Lê os arquivos (CSV ou ZIP) no próprio navegador. Nada é enviado nem guardado.
(function () {
  if (document.getElementById("fs-overlay-backdrop")) {
    return;
  }

  // ---------------------------------------------------------------- leitura

  class Falha extends Error {}

  const ehZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;

  function decodificar(bytes) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (erro) {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }

  async function lerBytes(arquivo) {
    try {
      return new Uint8Array(await arquivo.arrayBuffer());
    } catch (erro) {
      throw new Falha("não foi possível ler. Escolha o arquivo de novo.");
    }
  }

  // Devolve os CSV de dentro de um ZIP: [{ nome, data, bytes }]
  async function abrirZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const estragado = () => new Falha("o ZIP está incompleto ou danificado.");
    try {
      // O índice do ZIP fica no fim do arquivo
      let fim = bytes.length - 22;
      while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
      if (fim < 0) throw estragado();
      const total = v.getUint16(fim + 10, true);
      let pos = v.getUint32(fim + 16, true);
      if (total === 0xffff || pos === 0xffffffff) throw new Falha("o ZIP é grande demais. Extraia e escolha os CSV.");

      const csvs = [];
      for (let i = 0; i < total; i++) {
        if (v.getUint32(pos, true) !== 0x02014b50) throw estragado();
        const senha = v.getUint16(pos + 8, true) & 1;
        const metodo = v.getUint16(pos + 10, true);
        const data = v.getUint32(pos + 12, true); // hora e dia; número maior = mais recente
        const compactado = v.getUint32(pos + 20, true);
        const tamanho = v.getUint32(pos + 24, true);
        const tamanhoNome = v.getUint16(pos + 28, true);
        const local = v.getUint32(pos + 42, true);
        const nome = decodificar(bytes.subarray(pos + 46, pos + 46 + tamanhoNome));
        pos += 46 + tamanhoNome + v.getUint16(pos + 30, true) + v.getUint16(pos + 32, true);

        if (nome.startsWith("__MACOSX/")) continue;
        if (/\.(zip|rar|7z|xlsx?)$/i.test(nome)) throw new Falha(`dentro do ZIP há um arquivo que não é CSV (${nome}).`);
        if (!/\.csv$/i.test(nome)) continue;
        if (senha) throw new Falha("o ZIP tem senha. Extraia e escolha os CSV.");
        if (metodo !== 0 && metodo !== 8) throw new Falha("o ZIP usa uma compactação não suportada. Extraia e escolha os CSV.");

        if (v.getUint32(local, true) !== 0x04034b50) throw estragado();
        const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        let conteudo = bytes.subarray(inicio, inicio + compactado);
        if (metodo === 8) {
          const fluxo = new Blob([conteudo]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
          conteudo = new Uint8Array(await new Response(fluxo).arrayBuffer());
        }
        if (conteudo.length !== tamanho) throw estragado();
        csvs.push({ nome, data, bytes: conteudo });
      }
      if (!csvs.length) throw new Falha("não há CSV dentro. Escolha um CSV ou um ZIP com CSV.");
      return csvs;
    } catch (erro) {
      throw erro instanceof Falha ? erro : estragado();
    }
  }

  async function lerTop10(arquivo) {
    try {
      const bytes = await lerBytes(arquivo);
      if (ehZip(bytes)) throw new Falha("é um arquivo do Excel ou ZIP. Use o formato CSV.");
      return lerTop(decodificar(bytes));
    } catch (e) {
      if (e instanceof Falha) e.message = "Arquivo da top_10: " + e.message;
      throw e;
    }
  }

  // Junta as ATs de todos os arquivos do SPX. Lê do mais recente para o mais
  // antigo e fica com a primeira ocorrência, então vale o arquivo mais recente
  async function lerSpx(arquivos) {
    const ordem = [...arquivos].sort((a, b) => b.lastModified - a.lastModified);
    const ats = new Map();
    let csvs = 0, repetidas = 0;
    for (const arquivo of ordem) {
      try {
        const bytes = await lerBytes(arquivo);
        const partes = ehZip(bytes) ? await abrirZip(bytes) : [{ nome: "", data: 0, bytes }];
        partes.sort((a, b) => b.data - a.data);
        for (const parte of partes) {
          let lidas;
          try {
            lidas = lerAts(decodificar(parte.bytes));
          } catch (e) {
            if (e instanceof Falha && parte.nome) e.message = `${parte.nome}: ${e.message}`;
            throw e;
          }
          csvs++;
          for (const at of lidas) {
            if (ats.has(at.at)) repetidas++;
            else ats.set(at.at, at);
          }
        }
      } catch (e) {
        if (e instanceof Falha) e.message = `Arquivo do SPX (${arquivo.name}): ${e.message}`;
        throw e;
      }
    }
    // O SPX pode mandar um CSV só com o cabeçalho junto com os outros
    if (!ats.size) throw new Falha("Arquivo do SPX: não há ATs nos arquivos escolhidos.");
    return { ats: [...ats.values()], csvs, repetidas, ordem };
  }

  // Separa o CSV em linhas e colunas, respeitando textos entre aspas
  function lerCsv(texto) {
    const primeira = texto.split(/\r?\n/, 1)[0];
    const separador = [",", ";", "\t"].sort(
      (a, b) => primeira.split(b).length - primeira.split(a).length)[0];
    const linhas = [];
    let linha = [], campo = "", aspas = false;
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (aspas) {
        if (c !== '"') campo += c;
        else if (texto[i + 1] === '"') { campo += '"'; i++; }
        else aspas = false;
      } else if (c === '"' && campo === "") {
        aspas = true;
      } else if (c === separador) {
        linha.push(campo); campo = "";
      } else if (c === "\n") {
        linha.push(campo); linhas.push(linha); linha = []; campo = "";
      } else if (c !== "\r") {
        campo += c;
      }
    }
    if (aspas) throw new Falha("o CSV está incompleto (aspas sem fechamento).");
    if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas;
  }

  // Devolve só as colunas pedidas. "campos" liga um apelido ao título da coluna
  function lerColunas(texto, campos) {
    const linhas = lerCsv(texto);
    const titulos = (linhas.shift() || []).map(
      (t) => t.trim().replace(/\s+/g, " ").replace(/:$/, "").toLowerCase());
    const indices = {};
    for (const [apelido, nomes] of Object.entries(campos)) {
      const achados = titulos.flatMap((t, i) => (nomes.includes(t) ? [i] : []));
      if (achados.length !== 1) {
        throw new Falha(`a coluna "${nomes[0]}" está ausente ou repetida. Confira se escolheu o arquivo certo.`);
      }
      indices[apelido] = achados[0];
    }
    const maior = Math.max(...Object.values(indices));
    const dados = [];
    linhas.forEach((linha, n) => {
      if (!linha.some((v) => v.trim())) return;
      if (linha.length <= maior) throw new Falha(`a linha ${n + 2} está incompleta.`);
      const item = {};
      for (const [apelido, i] of Object.entries(indices)) item[apelido] = linha[i].trim();
      dados.push(item);
    });
    return dados;
  }

  // ---------------------------------------------------------------- regras

  // O SPX exporta alguns IDs como 3.65432E+06 e só corta os zeros do final.
  // Até 7 dígitos, completar com zeros devolve o ID exato (3654320). Acima
  // disso não há exemplo conferido, então o ID continua aproximado.
  // Devolve { id }, { aproximado, margem } ou { motivo } quando não dá para usar
  function lerDriver(valor) {
    if (/^[0-]*$/.test(valor)) return { motivo: "Sem Driver ID" }; // o SPX usa 0 quando não há motorista
    const partes = valor.match(/^(\d+)(?:[.,](\d+))?[eE]\+?(\d{1,2})$/);
    if (partes) {
      const decimais = partes[2] || "";
      const zeros = Number(partes[3]) - decimais.length;
      const digitos = BigInt(partes[1] + decimais);
      if (zeros > 0) {
        const margem = 10n ** BigInt(zeros);
        if (String(digitos * margem).length <= 7) return { id: String(digitos * margem) };
        return { aproximado: digitos * margem, margem };
      }
      const divisor = 10n ** BigInt(-zeros);
      if (digitos % divisor !== 0n) return { motivo: "Driver ID inválido" };
      return { id: String(digitos / divisor) };
    }
    const id = valor.replace(/[.,]/g, "");
    return /^\d+$/.test(id) ? { id } : { motivo: "Driver ID inválido" };
  }

  function lerQuantidade(valor) {
    if (/^\d+$/.test(valor)) return Number(valor);
    if (/^\d{1,3}([.,]\d{3})+$/.test(valor)) return Number(valor.replace(/[.,]/g, ""));
    if (/^\d+[.,]0+$/.test(valor)) return parseInt(valor, 10);
    return null;
  }

  function lerTop(texto) {
    const linhas = lerColunas(texto, {
      driver: ["driver id"],
      dias: ["dias trabalhados"],
      total: ["total ats"],
      abaixo: ["ats < 95% no d0", "ats ruins"],
    });
    const top = new Map();
    for (const linha of linhas) {
      const { id } = lerDriver(linha.driver);
      if (!id) throw new Falha("há um Driver ID vazio, inválido ou abreviado. Baixe o CSV direto do Google Sheets.");
      const [dias, total, abaixo] = [linha.dias, linha.total, linha.abaixo].map(
        (v) => (/^\d+$/.test(v) ? Number(v) : NaN));
      if (!(dias > 0 && dias <= total && abaixo >= 0 && abaixo <= total)) {
        throw new Falha("há um histórico de motorista com números inválidos.");
      }
      const anterior = top.get(id);
      if (anterior && (anterior.dias !== dias || anterior.total !== total || anterior.abaixo !== abaixo)) {
        throw new Falha("o mesmo motorista aparece com históricos diferentes.");
      }
      top.set(id, { dias, total, abaixo });
    }
    if (!top.size) throw new Falha("não há motoristas na lista.");
    return top;
  }

  function lerAts(texto) {
    const linhas = lerColunas(texto, {
      at: ["task id"],
      hub: ["station name"],
      driver: ["driver id"],
      nome: ["driver name"],
      agency: ["agency"],
      status: ["status"],
      pedidos: ["number of order/to"],
      veiculo: ["planned vehicle type"],
      paradas: ["number of stops"],
    });
    const ats = new Map();
    for (const linha of linhas) {
      if (!/^AT\d{8}[A-Za-z0-9]*$/.test(linha.at)) {
        throw new Falha("há um Task ID fora do formato esperado.");
      }
      if (!ats.has(linha.at)) ats.set(linha.at, linha); // vale a primeira ocorrência
    }
    return [...ats.values()];
  }

  const informado = (valor) => (valor && valor !== "-" ? valor : "Não informado");
  const diaDaAt = (at) => at.at.slice(2, 10); // ATAAAAMMDD...
  const dataBr = (dia) => `${dia.slice(6)}/${dia.slice(4, 6)}/${dia.slice(0, 4)}`;

  function contar(lista, campo) {
    const grupos = new Map();
    for (const item of lista) {
      const nome = informado(item[campo]);
      const grupo = grupos.get(nome) || { nome, ats: 0, pedidos: 0 };
      grupo.ats++;
      grupo.pedidos += item.quantidade || 0;
      grupos.set(nome, grupo);
    }
    return [...grupos.values()].sort((a, b) => b.ats - a.ats || a.nome.localeCompare(b.nome));
  }

  // hub e agency vazios significam "todos"
  function filtrar(ats, { dia, hub, agency }) {
    return ats.filter((a) => diaDaAt(a) === dia &&
      (!hub || informado(a.hub) === hub) && (!agency || informado(a.agency) === agency));
  }

  function analisar(ats, top) {
    const ofensores = [], naoConfirmadas = [], motoristas = new Map();
    let comparadas = 0;

    for (const at of ats) {
      at.quantidade = lerQuantidade(at.pedidos);
      at.socorro = ["", "-"].includes(at.veiculo) && ["", "-"].includes(at.paradas);
      const driver = lerDriver(at.driver);
      if (driver.id) {
        const m = motoristas.get(driver.id) || { id: driver.id, nome: at.nome, agencies: new Set(), ats: 0 };
        m.ats++;
        m.agencies.add(at.agency || "-");
        motoristas.set(driver.id, m);
      }
      if (!["assigned", "complete"].includes(at.status.toLowerCase())) continue;
      comparadas++;
      if (driver.id) {
        if (top.has(driver.id)) ofensores.push({ ...at, id: driver.id, historico: top.get(driver.id) });
      } else if (driver.aproximado === undefined) {
        naoConfirmadas.push({ ...at, motivo: driver.motivo });
      } else {
        // O intervalo só serve para descartar, nunca para confirmar um motorista
        const perto = [...top.keys()].some((id) => {
          const distancia = BigInt(id) - driver.aproximado;
          return (distancia < 0n ? -distancia : distancia) <= driver.margem;
        });
        if (perto) naoConfirmadas.push({ ...at, motivo: "Driver ID abreviado, parecido com um da lista" });
      }
    }
    return {
      ats, comparadas, ofensores, naoConfirmadas,
      motoristas: motoristas.size,
      semIdExato: ats.filter((a) => !lerDriver(a.driver).id).length,
      pedidos: ats.reduce((soma, a) => soma + (a.quantidade || 0), 0),
      semPedidos: ats.filter((a) => a.quantidade === null).length,
      socorros: ats.filter((a) => a.socorro).length,
      status: contar(ats, "status"),
      agencies: contar(ats, "agency"),
      repetidos: [...motoristas.values()].filter((m) => m.ats > 1).sort((a, b) => b.ats - a.ats),
    };
  }

  // ---------------------------------------------------------------- tela
  // Dados dos arquivos entram na tela só por textContent

  function criar(tag, classe, texto) {
    const el = document.createElement(tag);
    if (classe) el.className = classe;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function tabela(titulos, linhas) {
    const caixa = criar("div", "fs-tabela");
    const t = criar("table");
    const topo = t.createTHead().insertRow();
    titulos.forEach((x) => topo.appendChild(criar("th", "", x)));
    const corpo = t.createTBody();
    for (const linha of linhas) {
      const tr = corpo.insertRow();
      linha.forEach((v) => { tr.insertCell().textContent = v; });
    }
    caixa.appendChild(t);
    return caixa;
  }

  // Ícone "i" com um texto que aparece ao passar o mouse ou ao focar
  function info(texto) {
    const botao = criar("button", "fs-info", "i");
    botao.type = "button";
    botao.setAttribute("aria-label", texto);
    botao.appendChild(criar("span", "fs-dica", texto));
    return botao;
  }

  const n = (v) => v.toLocaleString("pt-BR");
  const pct = (a, b) => (a / b).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 0 });
  const plural = (q, um, varios) => `${n(q)} ${q === 1 ? um : varios}`;
  const contarPessoas = (r) => new Set(r.ofensores.map((o) => o.id)).size;

  function cartaoOfensor(o, comHub) {
    const h = o.historico;
    const cartao = criar("div", "fs-cartao");
    const topo = criar("div", "fs-cartao-topo");
    topo.appendChild(criar("strong", "", o.nome || "Nome não informado"));
    if (o.socorro) topo.appendChild(criar("span", "fs-selo", "SOCORRO"));
    const taxa = criar("div", "fs-taxa");
    taxa.append(criar("strong", "", pct(h.abaixo, h.total)), criar("span", "", "ATs ruins"));
    const barra = criar("div", "fs-barra");
    const cheia = criar("div");
    cheia.style.width = (h.abaixo / h.total) * 100 + "%";
    barra.appendChild(cheia);
    const historico = criar("div", "fs-discreto",
      `${n(h.abaixo)} de ${plural(h.total, "AT", "ATs")} · ${plural(h.dias, "dia trabalhado", "dias trabalhados")} `);
    historico.appendChild(info(`ATs ruins: abaixo de 95% no D0. Reutilizações: ${n(h.total - h.dias)} (${pct(h.total - h.dias, h.total)}).`));
    const rodape = criar("div", "fs-cartao-rodape");
    rodape.append(criar("span", "", o.at), criar("span", "", "ID " + o.id));
    cartao.append(topo,
      criar("div", "fs-discreto", [informado(o.agency), o.status, ...(comHub ? [informado(o.hub)] : [])].join(" · ")),
      taxa, barra, historico, rodape);
    return cartao;
  }

  // "abertas" guarda quais tabelas o usuário abriu, para a troca de filtro não fechá-las
  function mostrar(area, r, { recorte, comHub, abertas }) {
    area.replaceChildren();

    const pessoas = contarPessoas(r), duvidas = r.naoConfirmadas.length;
    let classe = "fs-ok", aviso = "Nenhum ofensor";
    const detalhes = [...recorte];
    if (!r.ats.length) {
      classe = "fs-atencao"; aviso = "Nenhuma AT com esses filtros";
    } else if (pessoas) {
      classe = "fs-perigo"; aviso = plural(pessoas, "ofensor", "ofensores");
      if (r.ofensores.length !== pessoas) detalhes.push(`em ${r.ofensores.length} ATs`);
    } else if (!r.comparadas) {
      classe = "fs-atencao"; aviso = "Nenhuma AT em Assigned ou Complete";
    } else if (duvidas) {
      classe = "fs-atencao"; aviso = "Nenhum ofensor confirmado";
    }
    if (duvidas) detalhes.push(plural(duvidas, "AT não confirmada", "ATs não confirmadas"));
    const faixa = criar("div", "fs-faixa " + classe);
    faixa.setAttribute("role", "status");
    faixa.append(criar("strong", "", aviso), criar("span", "", detalhes.join(" · ")));
    area.appendChild(faixa);
    if (!r.ats.length) return;

    if (r.ofensores.length) {
      const cartoes = criar("div", "fs-ofensores");
      cartoes.append(...r.ofensores.map((o) => cartaoOfensor(o, comHub)));
      area.appendChild(cartoes);
    }

    const resumo = criar("div", "fs-resumo");
    for (const [nome, valor, dica] of [
      ["ATs", r.ats.length, `${n(r.comparadas)} comparadas com a top_10 (Assigned e Complete).`],
      ["Motoristas", r.motoristas, r.semIdExato && `${plural(r.semIdExato, "AT", "ATs")} sem Driver ID exato fora desta conta.`],
      ["Pedidos/TOs", r.pedidos, r.semPedidos && `${plural(r.semPedidos, "AT", "ATs")} sem quantidade legível fora desta soma.`],
      ["Socorros", r.socorros],
    ]) {
      const item = criar("div", "fs-numero");
      const rotulo = criar("span", "", nome + " ");
      if (dica) rotulo.appendChild(info(dica));
      item.append(criar("strong", "", n(valor)), rotulo);
      resumo.appendChild(item);
    }
    area.appendChild(resumo);

    function secao(titulo, quantidade, conteudo, sempreAberta) {
      const caixa = criar("details", "fs-secao");
      const cabeca = criar("summary", "", titulo);
      cabeca.appendChild(criar("span", "fs-contagem", n(quantidade)));
      caixa.append(cabeca, conteudo);
      caixa.open = sempreAberta || abertas.has(titulo);
      if (!sempreAberta) {
        caixa.addEventListener("toggle", () => abertas[caixa.open ? "add" : "delete"](titulo));
      }
      area.appendChild(caixa);
    }
    if (duvidas) {
      secao("Não confirmadas", duvidas, tabela(["AT", "Motorista", "Agency", "Status", "Motivo"],
        r.naoConfirmadas.map((a) => [a.at, a.nome || "-", a.agency || "-", a.status, a.motivo])), true);
    }
    secao("Status", r.status.length, tabela(["Status", "ATs"], r.status.map((s) => [s.nome, n(s.ats)])));
    secao("Agencies", r.agencies.length, tabela(["Agency", "ATs", "Pedidos/TOs"], r.agencies.map((a) => [a.nome, n(a.ats), n(a.pedidos)])));
    if (r.repetidos.length) {
      secao("Motoristas com mais de uma AT", r.repetidos.length, tabela(["Driver ID", "Motorista", "Agency", "ATs"],
        r.repetidos.map((m) => [m.id, m.nome || "-", [...m.agencies].join(", "), n(m.ats)])));
    }
  }

  // Monta os filtros com o que existe nos arquivos e refaz a análise a cada troca
  function mostrarComFiltros(area, ats, top) {
    const diasDoArquivo = [...new Set(ats.map(diaDaAt))].sort();
    const variosAnos = new Set(diasDoArquivo.map((d) => d.slice(0, 4))).size > 1;
    const abertas = new Set();
    let dia = diasDoArquivo[diasDoArquivo.length - 1]; // começa no mais recente

    const dias = criar("div", "fs-dias");
    dias.setAttribute("role", "group");
    dias.setAttribute("aria-label", "Data");
    const filtros = criar("div", "fs-filtros");
    const painel = criar("div");

    const botoes = diasDoArquivo.map((d) => {
      const botao = criar("button", "fs-dia");
      botao.type = "button";
      botao.dataset.dia = d;
      botao.addEventListener("click", () => { dia = d; atualizar(); });
      dias.appendChild(botao);
      return botao;
    });

    function filtro(nome, id, todos, campo) {
      const valores = [...new Set(ats.map((a) => informado(a[campo])))].sort((a, b) => a.localeCompare(b));
      const rotulo = criar("label", "", nome);
      const lista = criar("select");
      lista.id = id;
      for (const [valor, texto] of [["", todos], ...valores.map((v) => [v, v])]) {
        const opcao = criar("option", "", texto);
        opcao.value = valor;
        lista.appendChild(opcao);
      }
      lista.addEventListener("change", atualizar);
      rotulo.appendChild(lista);
      filtros.appendChild(rotulo);
      return lista;
    }
    const hub = filtro("Hub", "fs-filtro-hub", "Todos", "hub");
    const agency = filtro("Agency", "fs-filtro-agency", "Todas", "agency");

    function atualizar() {
      const escolha = { hub: hub.value, agency: agency.value };
      for (const botao of botoes) {
        const d = botao.dataset.dia;
        const r = analisar(filtrar(ats, { ...escolha, dia: d }), top);
        const pessoas = contarPessoas(r), duvidas = r.naoConfirmadas.length;
        botao.replaceChildren(variosAnos ? dataBr(d) : dataBr(d).slice(0, 5));
        if (pessoas) botao.appendChild(criar("span", "fs-marca", n(pessoas)));
        else if (duvidas) botao.appendChild(criar("span", "fs-marca fs-duvida", "?"));
        botao.classList.toggle("fs-ativo", d === dia);
        botao.setAttribute("aria-pressed", d === dia);
        botao.title = `${plural(r.ats.length, "AT", "ATs")}, ${plural(pessoas, "ofensor", "ofensores")}` +
          (duvidas ? `, ${plural(duvidas, "não confirmada", "não confirmadas")}` : "");
        botao.setAttribute("aria-label", `${dataBr(d)}: ${botao.title}`);
        if (d === dia) {
          mostrar(painel, r, {
            recorte: [dataBr(d), escolha.hub, escolha.agency].filter(Boolean),
            comHub: !escolha.hub && hub.options.length > 2,
            abertas,
          });
        }
      }
    }
    atualizar();
    area.replaceChildren(dias, filtros, painel);
  }

  // ---------------------------------------------------------------- Block Monitor

  // Descobre pelo cabeçalho se o arquivo é do SPX ou a top_10
  async function reconhecer(arquivo) {
    if (/\.xlsx?$/i.test(arquivo.name)) return { motivo: "é do Excel. Use CSV." };
    try {
      const inicio = new Uint8Array(await arquivo.slice(0, 4096).arrayBuffer());
      if (ehZip(inicio)) return { tipo: "spx" };
      const titulos = decodificar(inicio).split(/\r?\n/, 1)[0].toLowerCase();
      if (titulos.includes("task id")) return { tipo: "spx" };
      if (titulos.includes("driver id") && titulos.includes("dias trabalhados")) return { tipo: "top" };
      return { motivo: "não é a exportação do SPX nem a top_10." };
    } catch (erro) {
      return { motivo: "não foi possível ler." };
    }
  }

  function abrirBlockMonitor(painel) {
    painel.innerHTML = `
      <div id="fs-entrada">
        <label id="fs-soltar">
          <input id="fs-arquivos" type="file" accept=".csv,.zip" multiple>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/></svg>
          <strong id="fs-chamada"></strong>
        </label>
        <div id="fs-escolhidos"></div>
      </div>
      <div id="fs-resultado"></div>
    `;
    const entrada = painel.querySelector("#fs-entrada");
    const campo = painel.querySelector("#fs-arquivos");
    const chamada = painel.querySelector("#fs-chamada");
    const escolhidos = painel.querySelector("#fs-escolhidos");
    const resultado = painel.querySelector("#fs-resultado");
    let itens = []; // { arquivo, tipo } ou { arquivo, motivo }
    let vez = 0; // descarta uma análise que ficou velha
    let fila = Promise.resolve();

    function avisar(texto) {
      const faixa = criar("div", "fs-faixa fs-atencao");
      faixa.setAttribute("role", "alert");
      faixa.appendChild(criar("strong", "", texto));
      resultado.replaceChildren(faixa);
    }

    function desenharEntrada(pronto, dica) {
      entrada.classList.toggle("fs-compacta", pronto);
      const temSpx = itens.some((i) => i.tipo === "spx"), temTop = itens.some((i) => i.tipo === "top");
      chamada.textContent = pronto ? "Adicionar"
        : temSpx && !temTop ? "Agora, a top_10"
        : temTop && !temSpx ? "Agora, o arquivo do SPX"
        : "Solte aqui o SPX e a top_10";
      escolhidos.replaceChildren(...itens.map((item) => {
        const ficha = criar("span", "fs-ficha" + (item.tipo ? "" : " fs-recusada"));
        const tirar = criar("button", "", "×");
        tirar.type = "button";
        tirar.setAttribute("aria-label", "Remover " + item.arquivo.name);
        tirar.addEventListener("click", () => { itens = itens.filter((i) => i !== item); atualizar(); });
        ficha.append(criar("b", "", { spx: "SPX", top: "top_10" }[item.tipo] || "?"), criar("span", "", item.arquivo.name), tirar);
        ficha.title = item.arquivo.name;
        return ficha;
      }));
      escolhidos.appendChild(info(dica || "Os arquivos são lidos só neste navegador. Nada é enviado nem guardado."));
    }

    async function atualizar() {
      const minha = ++vez;
      resultado.replaceChildren(); // evita mostrar o resultado de outros arquivos
      desenharEntrada(false);
      const recusado = itens.find((i) => !i.tipo);
      if (recusado) return avisar(`${recusado.arquivo.name}: ${recusado.motivo}`);
      const spx = itens.filter((i) => i.tipo === "spx").map((i) => i.arquivo);
      const top10 = itens.find((i) => i.tipo === "top");
      if (!spx.length || !top10) return;

      resultado.replaceChildren(criar("p", "fs-analisando", "Analisando…"));
      await new Promise((ok) => setTimeout(ok, 50)); // deixa a tela mostrar o aviso antes do trabalho pesado
      if (minha !== vez) return;
      try {
        const lido = await lerSpx(spx);
        const top = await lerTop10(top10.arquivo);
        if (minha !== vez) return;
        mostrarComFiltros(resultado, lido.ats, top);
        const quando = (f) => new Date(f.lastModified).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
        desenharEntrada(true, lido.csvs > 1
          ? `${lido.repetidas} AT(s) repetida(s) entre os arquivos: vale a do mais recente. Ordem: ${lido.ordem.map((f) => `${f.name} (${quando(f)})`).join(", ")}. Nada é enviado nem guardado.`
          : "");
      } catch (erro) {
        if (minha === vez) avisar(erro instanceof Falha ? erro.message : "Erro inesperado na análise.");
      }
    }

    // Os do SPX se acumulam; uma top_10 nova substitui a anterior
    async function receber(arquivos) {
      for (const arquivo of arquivos) {
        const item = { arquivo, ...(await reconhecer(arquivo)) };
        const igual = (i) => i.arquivo.name === arquivo.name && i.arquivo.size === arquivo.size &&
          i.arquivo.lastModified === arquivo.lastModified;
        itens = itens.filter((i) => !igual(i) && !(item.tipo === "top" && i.tipo === "top"));
        itens.push(item);
      }
      await atualizar();
    }
    function adicionar(lista) {
      const arquivos = [...lista];
      if (arquivos.length) fila = fila.then(() => receber(arquivos));
    }

    campo.addEventListener("change", () => { adicionar(campo.files); campo.value = ""; });
    // Dá para soltar em qualquer lugar da janela enquanto o mini app está aberto
    fundo.addEventListener("dragover", () => entrada.classList.add("fs-sobre"));
    fundo.addEventListener("dragleave", (e) => { if (!fundo.contains(e.relatedTarget)) entrada.classList.remove("fs-sobre"); });
    fundo.addEventListener("drop", (e) => {
      entrada.classList.remove("fs-sobre");
      if (painel.offsetParent) adicionar(e.dataTransfer.files);
    });
    desenharEntrada(false);
  }

  // ---------------------------------------------------------------- mini apps
  // Para criar outro mini app, acrescente um item aqui. O cartão na tela
  // inicial, o título e o botão Voltar aparecem sozinhos.

  const MINI_APPS = [
    {
      nome: "Block Monitor",
      descricao: "Ofensores escalados por dia",
      icone: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5z"/><path d="M12 7.5v5.5M12 16.4v.1"/></svg>`,
      abrir: abrirBlockMonitor,
    },
  ];

  // ---------------------------------------------------------------- janela

  const atual = document.currentScript;
  const baseUrl = atual ? atual.src.substring(0, atual.src.lastIndexOf("/") + 1) : "";
  const estiloAntigo = document.getElementById("fs-overlay-style");
  if (estiloAntigo) estiloAntigo.remove(); // outra versão pode ter sido aberta antes
  const link = criar("link");
  link.id = "fs-overlay-style";
  link.rel = "stylesheet";
  link.href = baseUrl + "style.css?v=" + Date.now();
  document.head.appendChild(link);

  const fundo = criar("div");
  fundo.id = "fs-overlay-backdrop";
  fundo.innerHTML = `
    <div id="fs-overlay-modal" role="dialog" aria-label="FleetSystems">
      <div id="fs-header">
        <span id="fs-logo">Fleet<span>Systems</span></span>
        <button id="fs-close-btn" type="button" title="Fechar" aria-label="Fechar">&times;</button>
      </div>
      <div id="fs-corpo">
        <div id="fs-menu">
          <button id="fs-todas" type="button"><span>Todas</span><span>${MINI_APPS.length}</span></button>
          <div id="fs-credito">Desenvolvido por Gilberto Oliveira · LNR-04<br>V0.2 candidata</div>
        </div>
        <div id="fs-content">
          <div id="fs-inicio">
            <h2>Todas as ferramentas</h2>
            <div id="fs-cartoes"></div>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(fundo);
  // Sem isto, um arquivo solto fora do lugar abriria no navegador e tiraria você do portal
  for (const evento of ["dragover", "drop"]) fundo.addEventListener(evento, (e) => e.preventDefault());

  const pegar = (id) => fundo.querySelector("#" + id);
  const conteudo = pegar("fs-content");
  const inicio = pegar("fs-inicio");

  function mostrarTela(tela) {
    for (const t of conteudo.children) t.hidden = t !== tela;
    pegar("fs-todas").classList.toggle("fs-ativo", tela === inicio);
    conteudo.scrollTop = 0;
  }

  for (const app of MINI_APPS) {
    const cartao = criar("button", "fs-app");
    cartao.type = "button";
    const icone = criar("span", "fs-icone");
    icone.innerHTML = app.icone;
    const textos = criar("span", "fs-app-textos");
    textos.append(criar("strong", "", app.nome), criar("span", "", app.descricao));
    cartao.append(icone, textos);

    // A tela é criada no primeiro clique. Voltar só a esconde, sem perder o resultado
    let tela = null;
    cartao.addEventListener("click", () => {
      if (!tela) {
        tela = criar("div", "fs-tela");
        const topo = criar("div", "fs-tela-topo");
        const voltar = criar("button", "fs-voltar", "← Voltar");
        voltar.type = "button";
        voltar.addEventListener("click", () => { mostrarTela(inicio); cartao.focus(); });
        topo.append(voltar, criar("h1", "", app.nome));
        const painel = criar("div");
        tela.append(topo, painel);
        conteudo.appendChild(tela);
        app.abrir(painel);
      }
      mostrarTela(tela);
      tela.querySelector(".fs-voltar").focus();
    });
    pegar("fs-cartoes").appendChild(cartao);
  }

  pegar("fs-todas").addEventListener("click", () => mostrarTela(inicio));
  // Fecha só pelo "X", para um clique fora não apagar o resultado
  pegar("fs-close-btn").addEventListener("click", () => fundo.remove());
  mostrarTela(inicio);
})();
