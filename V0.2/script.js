// FleetSystems V0.2: tela inicial e mini app Block Monitor
// Lê os arquivos (CSV ou ZIP) no próprio navegador. Nada é enviado nem guardado.
(function () {
  if (document.getElementById("fs-overlay-backdrop")) {
    return;
  }

  // ---------------------------------------------------------------- leitura

  const VERSAO = "V0.2";

  // Erro previsto, com texto para o usuário. "tecnico" vai para o diagnóstico e
  // nunca leva nome de arquivo nem dado do SPX
  class Falha extends Error {
    constructor(texto, tecnico = texto) {
      super(texto);
      this.tecnico = tecnico;
    }
  }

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

  const estragado = () => new Falha("o ZIP está incompleto ou danificado.");

  // Devolve os CSV de dentro de um ZIP, ainda compactados
  function abrirZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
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
        if (/\.(zip|rar|7z|xlsx?)$/i.test(nome)) throw new Falha(`dentro do ZIP há um arquivo que não é CSV (${nome}).`, "dentro do ZIP há um arquivo que não é CSV.");
        if (!/\.csv$/i.test(nome)) continue;
        if (senha) throw new Falha("o ZIP tem senha. Extraia e escolha os CSV.");
        if (metodo !== 0 && metodo !== 8) throw new Falha("o ZIP usa uma compactação não suportada. Extraia e escolha os CSV.");

        if (v.getUint32(local, true) !== 0x04034b50) throw estragado();
        const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const conteudo = bytes.subarray(inicio, inicio + compactado);
        if (conteudo.length !== compactado) throw estragado();
        csvs.push({ nome, data, tamanho, compactado: metodo === 8, blob: new Blob([conteudo]) });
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
      if (e instanceof Falha) e.message = "Arquivo de ofensores: " + e.message;
      throw e;
    }
  }

  class Cancelado extends Error {}

  // Devolve a vez para a tela, que assim consegue mexer a barra e o Cancelar.
  // setTimeout não serve: fica muito lento quando o usuário muda de aba
  const respirar = () => new Promise((ok) => {
    const canal = new MessageChannel();
    canal.port1.onmessage = () => { canal.port1.close(); ok(); };
    canal.port2.postMessage(0);
  });

  // Lê um CSV do SPX aos poucos. Na memória ficam só as ATs, nunca o arquivo inteiro
  async function lerParte(parte, avancar, cancelado) {
    // Se não for UTF-8, começa de novo como windows-1252
    for (const codificacao of ["utf-8", "windows-1252"]) {
      const texto = new TextDecoder(codificacao, { fatal: codificacao === "utf-8" });
      const ats = new Map();
      const leitor = leitorDeAts(ats);
      let lidos = 0, saidos = 0, pausa = performance.now(), outraCodificacao = false;

      let fluxo = parte.blob.stream().pipeThrough(new TransformStream({
        transform(pedaco, saida) { lidos += pedaco.length; saida.enqueue(pedaco); },
      }));
      if (parte.compactado) fluxo = fluxo.pipeThrough(new DecompressionStream("deflate-raw"));
      const fonte = fluxo.getReader();
      try {
        for (;;) {
          let pedaco;
          try {
            pedaco = await fonte.read();
          } catch (erro) {
            throw parte.nome ? estragado() : new Falha("não foi possível ler. Escolha o arquivo de novo.");
          }
          if (cancelado()) throw new Cancelado();
          let trecho;
          try {
            trecho = pedaco.done ? texto.decode() : texto.decode(pedaco.value, { stream: true });
          } catch (erro) {
            outraCodificacao = true;
            break;
          }
          leitor.receber(trecho);
          if (pedaco.done) break;
          saidos += pedaco.value.length;
          if (performance.now() - pausa > 40) {
            avancar(lidos);
            await respirar();
            pausa = performance.now();
          }
        }
      } finally {
        fonte.cancel().catch(() => {});
      }
      if (outraCodificacao) continue;
      if (saidos !== parte.tamanho) throw parte.nome ? estragado() : new Falha("não foi possível ler inteiro. Escolha o arquivo de novo.");
      leitor.terminar();
      return ats;
    }
  }

  // Junta as ATs de todos os arquivos do SPX. Lê do mais recente para o mais
  // antigo e fica com a primeira ocorrência, então vale o arquivo mais recente.
  // progresso(fração, número do arquivo, total de arquivos)
  async function lerSpx(arquivos, progresso, cancelado) {
    const ordem = [...arquivos].sort((a, b) => b.lastModified - a.lastModified);
    const total = ordem.reduce((soma, f) => soma + f.size, 0) || 1;
    const ats = new Map();
    let csvs = 0, repetidas = 0, anteriores = 0, maior = 0;
    for (const [i, arquivo] of ordem.entries()) {
      let feitos = 0;
      const avancar = (lidos) => {
        maior = Math.max(maior, (anteriores + Math.min(feitos + lidos, arquivo.size)) / total);
        progresso(maior, i + 1, ordem.length);
      };
      avancar(0);
      try {
        const partes = ehZip(await lerBytes(arquivo.slice(0, 4)))
          ? abrirZip(await lerBytes(arquivo))
          : [{ nome: "", data: 0, tamanho: arquivo.size, compactado: false, blob: arquivo }];
        partes.sort((a, b) => b.data - a.data);
        for (const parte of partes) {
          let lidas;
          try {
            lidas = await lerParte(parte, avancar, cancelado);
          } catch (e) {
            if (e instanceof Falha && parte.nome) e.message = `${parte.nome}: ${e.message}`;
            throw e;
          }
          feitos += parte.blob.size;
          csvs++;
          for (const [codigo, at] of lidas) {
            if (ats.has(codigo)) repetidas++;
            else ats.set(codigo, at);
          }
        }
      } catch (e) {
        if (e instanceof Falha) e.message = `Arquivo do SPX (${arquivo.name}): ${e.message}`;
        throw e;
      }
      anteriores += arquivo.size;
    }
    // O SPX pode mandar um CSV só com o cabeçalho junto com os outros
    if (!ats.size) throw new Falha("Arquivo do SPX: não há ATs nos arquivos escolhidos.");
    return { ats: [...ats.values()], csvs, repetidas, ordem };
  }

  // Lê um CSV em pedaços de qualquer tamanho, respeitando textos entre aspas.
  // "campos" liga um apelido ao título da coluna; as outras colunas são ignoradas.
  // Chama aoLer(item) a cada linha. A falta de uma coluna em "opcionais" não é erro
  function leitorCsv(campos, aoLer, opcionais = []) {
    let separador = 0, comeco = "";      // até achar o separador na primeira linha
    let apelidos = null, maior = 0;      // apelido de cada coluna, depois do cabeçalho
    let titulos = [], item = {}, coluna = 0, numero = 1;
    let campo = "", novo = true, temTexto = false;
    let aspas = false, aspaPendente = false;

    function juntar(trecho) {
      if (!trecho) return;
      novo = false;
      if (!temTexto) temTexto = trecho.trim() !== "";
      if (!apelidos || apelidos[coluna]) campo += trecho;
    }
    function fecharCampo() {
      if (!apelidos) titulos.push(campo);
      else if (apelidos[coluna]) item[apelidos[coluna]] = campo.trim();
      campo = ""; novo = true; coluna++;
    }
    function lerCabecalho() {
      const nomes = titulos.map((t) => t.trim().replace(/\s+/g, " ").replace(/:$/, "").toLowerCase());
      apelidos = [];
      for (const [apelido, aceitos] of Object.entries(campos)) {
        const achados = nomes.flatMap((t, i) => (aceitos.includes(t) ? [i] : []));
        if (!achados.length && opcionais.includes(apelido)) continue;
        if (achados.length !== 1) {
          throw new Falha(`a coluna "${aceitos[0]}" está ausente ou repetida. Confira se escolheu o arquivo certo.`);
        }
        apelidos[achados[0]] = apelido;
        maior = Math.max(maior, achados[0]);
      }
    }
    function fecharLinha() {
      fecharCampo();
      if (!apelidos) lerCabecalho();
      else if (temTexto) {
        if (coluna <= maior) throw new Falha(`a linha ${numero} está incompleta.`);
        aoLer(item);
      }
      item = {}; coluna = 0; temTexto = false; numero++;
    }
    function ler(t) {
      let i = 0, de = 0; // de: onde começa o trecho ainda não guardado
      while (i < t.length) {
        if (aspaPendente) { // aspas dentro de aspas: duas seguidas valem uma, uma só fecha
          aspaPendente = false;
          if (t[i] === '"') { juntar('"'); i++; } else aspas = false;
          de = i;
        } else if (aspas) {
          const fim = t.indexOf('"', i);
          juntar(t.slice(i, fim < 0 ? t.length : fim));
          i = de = fim < 0 ? t.length : fim + 1;
          aspaPendente = fim >= 0;
        } else {
          const c = t.charCodeAt(i);
          if (c === separador) { juntar(t.slice(de, i)); fecharCampo(); de = ++i; }
          else if (c === 10) { juntar(t.slice(de, i)); fecharLinha(); de = ++i; }
          else if (c === 13) { juntar(t.slice(de, i)); de = ++i; }
          else if (c === 34 && novo && de === i) { aspas = true; de = ++i; }
          else i++;
        }
      }
      juntar(t.slice(de));
    }
    function acharSeparador() {
      const primeira = comeco.split("\n", 1)[0];
      separador = [",", ";", "\t"].sort(
        (a, b) => primeira.split(b).length - primeira.split(a).length)[0].charCodeAt(0);
      ler(comeco);
      comeco = "";
    }
    return {
      receber(trecho) {
        if (separador) return ler(trecho);
        comeco += trecho;
        if (trecho.includes("\n")) acharSeparador();
      },
      terminar() {
        if (!separador) acharSeparador();
        if (aspas && !aspaPendente) throw new Falha("o CSV está incompleto (aspas sem fechamento).");
        if (!apelidos || coluna || temTexto || !novo) fecharLinha();
      },
    };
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
    const linhas = [];
    const leitor = leitorCsv({
      driver: ["driver id"],
      dias: ["dias trabalhados"],
      total: ["total ats"],
      abaixo: ["ats < 95% no d0", "ats ruins"],
    }, (linha) => linhas.push(linha));
    leitor.receber(texto);
    leitor.terminar();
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

  // O arquivo do SPX repete a AT em várias linhas; vale a primeira
  function leitorDeAts(ats) {
    return leitorCsv({
      at: ["task id"],
      hub: ["station name"],
      driver: ["driver id"],
      nome: ["driver name"],
      agency: ["agency"],
      status: ["status"],
      pedidos: ["number of order/to"],
      veiculo: ["planned vehicle type"],
      paradas: ["number of stops"],
      regiao: ["cluster"],
      tipo: ["vehicle type"],
    }, (linha) => {
      if (ats.has(linha.at)) return;
      if (!/^AT\d{8}[A-Za-z0-9]*$/.test(linha.at)) {
        throw new Falha("há um Task ID fora do formato esperado.");
      }
      // A cópia solta os textos do pedaço do arquivo, que assim sai da memória
      const at = structuredClone(linha);
      ats.set(at.at, at);
    }, ["regiao", "tipo"]);
  }

  const informado = (valor) => (valor && valor !== "-" ? valor : "Não informado");
  const diaDaAt = (at) => at.at.slice(2, 10); // ATAAAAMMDD...
  const dataBr = (dia) => `${dia.slice(6)}/${dia.slice(4, 6)}/${dia.slice(0, 4)}`;

  // Soma os números das ATs por Agency, região etc. Usa as marcas postas por analisar()
  function contar(lista, campo) {
    const grupos = new Map();
    for (const at of lista) {
      const nome = informado(at[campo]);
      if (!grupos.has(nome)) {
        grupos.set(nome, { nome, ats: 0, pedidos: 0, comPedidos: 0, comparadas: 0, comOfensor: 0, abertas: 0, semMotorista: 0, reutilizacoes: 0, socorros: 0 });
      }
      const g = grupos.get(nome);
      g.ats++;
      g.pedidos += at.quantidade || 0;
      if (at.quantidade) g.comPedidos++;
      if (at.comparada) g.comparadas++;
      if (at.comOfensor) g.comOfensor++;
      if (at.aberta) g.abertas++;
      if (at.semMotorista) g.semMotorista++;
      if (at.reutilizacao) g.reutilizacoes++;
      if (at.socorro) g.socorros++;
    }
    return [...grupos.values()].sort((a, b) => b.ats - a.ats || a.nome.localeCompare(b.nome));
  }

  // Média sem as ATs vazias, que ainda não têm pedidos ou paradas
  function media(valores) {
    const cheios = valores.filter((v) => v > 0);
    return cheios.length ? cheios.reduce((a, b) => a + b, 0) / cheios.length : null;
  }

  // hub e agency vazios significam "todos"
  function filtrar(ats, { hub, agency }) {
    return ats.filter((a) => (!hub || informado(a.hub) === hub) && (!agency || informado(a.agency) === agency));
  }

  function analisar(ats, top) {
    const ofensores = [], naoConfirmadas = [], motoristas = new Map();
    let comparadas = 0;

    for (const at of ats) {
      at.quantidade = lerQuantidade(at.pedidos);
      at.socorro = ["", "-"].includes(at.veiculo) && ["", "-"].includes(at.paradas);
      const status = at.status.toLowerCase();
      const driver = lerDriver(at.driver);
      at.comparada = ["assigned", "complete"].includes(status);
      at.aberta = ["created", "assigned"].includes(status);
      at.semMotorista = at.aberta && driver.motivo === "Sem Driver ID";
      at.reutilizacao = false;
      at.comOfensor = at.comparada && !!driver.id && top.has(driver.id);
      if (driver.id) {
        const m = motoristas.get(driver.id) || { id: driver.id, nome: at.nome, agencies: new Set(), ats: 0, principal: at };
        m.ats++;
        m.agencies.add(at.agency || "-");
        // Reutilização: toda AT do motorista no dia além da principal, que é a
        // primeira que não for socorro
        if (m.ats > 1) {
          if (m.principal.socorro && !at.socorro) {
            m.principal.reutilizacao = true;
            m.principal = at;
          } else at.reutilizacao = true;
        }
        motoristas.set(driver.id, m);
      }
      if (!at.comparada) continue;
      comparadas++;
      if (driver.id) {
        if (at.comOfensor) ofensores.push({ ...at, id: driver.id, historico: top.get(driver.id) });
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
      idsMotoristas: [...motoristas.keys()],
      abertas: ats.filter((a) => a.aberta).length,
      semMotorista: ats.filter((a) => a.semMotorista).length,
      mediaPedidos: media(ats.map((a) => a.quantidade)),
      mediaParadas: media(ats.map((a) => lerQuantidade(a.paradas))),
      semIdExato: ats.filter((a) => !lerDriver(a.driver).id).length,
      pedidos: ats.reduce((soma, a) => soma + (a.quantidade || 0), 0),
      semPedidos: ats.filter((a) => a.quantidade === null).length,
      socorros: ats.filter((a) => a.socorro).length,
      reutilizacoes: ats.filter((a) => a.reutilizacao).length,
      status: contar(ats, "status"),
      agencies: contar(ats, "agency"),
      regioes: contar(ats, "regiao"),
      veiculos: contar(ats, "tipo"),
      repetidos: [...motoristas.values()].filter((m) => m.ats > 1).sort((a, b) => b.ats - a.ats),
    };
  }

  // Junta as análises de vários dias em um só resultado
  function somarDias(analises) {
    const soma = { dias: analises.length, ats: [], comparadas: 0, comOfensor: 0, pedidos: 0, socorros: 0, reutilizacoes: 0, abertas: 0, semMotorista: 0, duvidas: 0 };
    const motoristas = new Set(), ofensores = new Map();
    for (const { dia, r } of analises) {
      for (const at of r.ats) soma.ats.push(at);
      soma.comparadas += r.comparadas;
      soma.comOfensor += r.ofensores.length;
      soma.duvidas += r.naoConfirmadas.length;
      for (const campo of ["pedidos", "socorros", "reutilizacoes", "abertas", "semMotorista"]) soma[campo] += r[campo];
      r.idsMotoristas.forEach((id) => motoristas.add(id));
      for (const o of r.ofensores) {
        const p = ofensores.get(o.id) || { id: o.id, nome: o.nome, agencies: new Set(), dias: new Set(), ats: 0, historico: o.historico };
        p.ats++;
        p.dias.add(dia);
        p.agencies.add(informado(o.agency));
        ofensores.set(o.id, p);
      }
    }
    soma.quantasAts = soma.ats.length;
    soma.motoristas = motoristas.size;
    soma.ofensores = [...ofensores.values()].sort((a, b) => b.ats - a.ats || b.dias.size - a.dias.size);
    return soma;
  }

  // Datas como texto AAAAMMDD
  const paraData = (dia) => new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(4, 6) - 1, +dia.slice(6)));
  const paraDia = (data) => data.toISOString().slice(0, 10).replace(/-/g, "");
  function somarAoDia(dia, quantos) {
    const data = paraData(dia);
    data.setUTCDate(data.getUTCDate() + quantos);
    return paraDia(data);
  }
  const diaDaSemana = (dia) => (paraData(dia).getUTCDay() + 6) % 7; // segunda = 0

  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

  // Primeiro e último dia do grupo (dia, semana de segunda a domingo ou mês) e o nome dele
  function grupoDoDia(dia, tipo) {
    const curto = (d) => `${d.slice(6)}/${d.slice(4, 6)}`;
    if (tipo === "semana") {
      const inicio = somarAoDia(dia, -diaDaSemana(dia)), fim = somarAoDia(inicio, 6);
      return { inicio, fim, rotulo: curto(inicio), nome: `Semana de ${curto(inicio)} a ${dataBr(fim)}` };
    }
    if (tipo === "mes") {
      const inicio = dia.slice(0, 6) + "01";
      const fim = paraDia(new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(4, 6), 0)));
      const rotulo = `${MESES[+dia.slice(4, 6) - 1]}/${dia.slice(2, 4)}`;
      return { inicio, fim, rotulo, nome: rotulo };
    }
    return { inicio: dia, fim: dia, rotulo: curto(dia), nome: `${SEMANA[diaDaSemana(dia)]}, ${dataBr(dia)}` };
  }

  // ---------------------------------------------------------------- tela
  // Dados dos arquivos entram na tela só por textContent

  function criar(tag, classe, texto) {
    const el = document.createElement(tag);
    if (classe) el.className = classe;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  const semAcento = (v) => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // Tabelas com mais de 10 linhas ganham um campo de busca
  function tabela(titulos, linhas) {
    const caixa = criar("div", "fs-tabela");
    const t = criar("table");
    const topo = t.createTHead().insertRow();
    const corpo = t.createTBody();
    const numerica = titulos.map((_, i) => linhas.length > 0 && linhas.every((l) => /^[\d.,%–-]+$/.test(l[i])));
    titulos.forEach((x, i) => topo.appendChild(comDica(criar("th", numerica[i] ? "fs-num" : "", x), significado(x))));
    const prontas = linhas.map((linha) => {
      const tr = corpo.insertRow();
      linha.forEach((v, i) => {
        const td = tr.insertCell();
        td.textContent = v;
        if (numerica[i]) td.className = "fs-num";
      });
      return { tr, texto: semAcento(linha.join(" ")) };
    });
    caixa.appendChild(t);
    if (linhas.length <= 10) return caixa;

    const barra = criar("div", "fs-busca");
    const campo = criar("input");
    campo.type = "search";
    campo.placeholder = "Buscar";
    campo.setAttribute("aria-label", "Buscar na tabela");
    comDica(campo, "Procura em todas as colunas. Pode digitar mais de uma palavra.");
    const conta = criar("span", "fs-discreto");
    conta.setAttribute("role", "status");
    campo.addEventListener("input", () => {
      const palavras = semAcento(campo.value).split(/\s+/).filter(Boolean);
      let achadas = 0;
      for (const { tr, texto } of prontas) {
        tr.hidden = !palavras.every((p) => texto.includes(p));
        if (!tr.hidden) achadas++;
      }
      conta.textContent = palavras.length ? `${achadas} de ${linhas.length}` : "";
    });
    barra.append(campo, conta);
    const tudo = criar("div");
    tudo.append(barra, caixa);
    return tudo;
  }

  // ---------------------------------------------------------------- gráficos

  // Uma dica só para todos os gráficos, presa dentro da janela
  function mostrarDica(alvo, linhas) {
    const janela = document.getElementById("fs-overlay-modal");
    let dica = document.getElementById("fs-dica-grafico");
    if (!dica) {
      dica = criar("div");
      dica.id = "fs-dica-grafico";
      janela.appendChild(dica);
    }
    dica.classList.toggle("fs-frase", linhas.length === 1);
    dica.replaceChildren(...linhas.map((x, i) => criar(i || linhas.length === 1 ? "span" : "strong", "", x)));
    dica.hidden = false;
    const a = alvo.getBoundingClientRect(), j = janela.getBoundingClientRect(), d = dica.getBoundingClientRect();
    dica.style.left = Math.max(8, Math.min(a.left + a.width / 2 - d.width / 2, j.right - d.width - 8) - j.left) + "px";
    // Acima do elemento ou, se não couber, abaixo
    const acima = a.top - d.height - 6 - j.top;
    dica.style.top = (acima >= 8 ? acima : Math.min(a.bottom + 6 - j.top, j.height - d.height - 8)) + "px";
  }
  function esconderDica() {
    const dica = document.getElementById("fs-dica-grafico");
    if (dica) dica.hidden = true;
  }

  // Fim do eixo em número redondo
  function fimDoEixo(maior) {
    if (!(maior > 0)) return 1;
    const base = 10 ** Math.floor(Math.log10(maior));
    return [1, 2, 4, 5, 10].map((x) => x * base).find((x) => x >= maior * 0.999999);
  }

  // dados: [{ rotulo, valor (ou null), dica: [linhas], parcial }]
  function graficoColunas(titulo, dados, { formato, classe }) {
    const caixa = criar("figure", "fs-grafico" + (classe ? " " + classe : ""));
    const cabeca = comDica(criar("figcaption", "", titulo), significado(titulo));
    const maior = Math.max(...dados.map((d) => d.valor || 0));
    const fim = fimDoEixo(maior);
    const plano = criar("div", "fs-plano");
    for (const parte of [1, 0.5, 0]) {
      const linha = criar("div", "fs-grade-linha");
      linha.style.bottom = parte * 100 + "%";
      linha.appendChild(criar("span", "", formato(fim * parte)));
      plano.appendChild(linha);
    }
    const colunas = criar("div", "fs-colunas" + (dados.length > 45 ? " fs-juntas" : ""));
    const eixo = criar("div", "fs-eixo");
    const passo = Math.ceil(dados.length / 8);
    const indiceMaior = maior > 0 ? dados.findIndex((d) => d.valor === maior) : -1;
    const ultimo = dados.length - 1;
    dados.forEach((d, i) => {
      const faixa = criar("div", "fs-coluna" + (d.parcial ? " fs-parcial" : ""));
      const barra = criar("div");
      barra.style.height = ((d.valor || 0) / fim) * 100 + "%";
      // Número só no maior e no último, se não for encostar em outra coluna
      const cabe = i === ultimo && ultimo - indiceMaior > passo && (dados.length <= 8 || d.valor >= dados[i - 1].valor);
      if (d.valor && (i === indiceMaior || cabe)) {
        barra.appendChild(criar("span", "", formato(d.valor)));
      }
      faixa.appendChild(barra);
      faixa.addEventListener("mouseenter", () => mostrarDica(faixa, d.dica));
      faixa.addEventListener("mouseleave", esconderDica);
      colunas.appendChild(faixa);
      const rotulo = criar("div");
      if (i % passo === 0) rotulo.appendChild(criar("span", "", d.rotulo));
      eixo.appendChild(rotulo);
    });
    plano.appendChild(colunas);
    plano.setAttribute("role", "img");
    plano.setAttribute("aria-label", `${titulo}. ` + (maior > 0 ? `Maior: ${formato(maior)}, em ${dados[indiceMaior].rotulo}.` : "Tudo zero."));
    caixa.append(cabeca, plano, eixo);
    return caixa;
  }

  // dados: [{ nome, valor, texto, dica }]
  function graficoBarras(titulo, dados) {
    const caixa = criar("figure", "fs-grafico");
    caixa.appendChild(criar("figcaption", "", titulo));
    const maior = Math.max(...dados.map((d) => d.valor), 1);
    for (const d of dados) {
      const linha = criar("div", "fs-barra-linha");
      const trilho = criar("div", "fs-barra-trilho");
      const barra = criar("div");
      barra.style.width = (d.valor / maior) * 100 + "%";
      trilho.appendChild(barra);
      linha.append(criar("span", "", d.nome), trilho, criar("strong", "", d.texto));
      linha.addEventListener("mouseenter", () => mostrarDica(trilho, d.dica));
      linha.addEventListener("mouseleave", esconderDica);
      caixa.appendChild(linha);
    }
    return caixa;
  }

  // O que cada número significa. Usado nas dicas e na ajuda
  const SIGNIFICADOS = {
    "ATs": "Atribuições do dia ou do período. A data é a do código da AT.",
    "Ofensores": "Motoristas da lista de ofensores que estão escalados.",
    "ATs com ofensor": "Parte das ATs verificadas que está com um ofensor. Usa a lista atual em todo o período.",
    "ATs ruins": "ATs do histórico do ofensor com menos de 95% no D0.",
    "Verificadas": "ATs em Assigned ou Complete, as únicas conferidas com a lista de ofensores.",
    "Não confirmadas": "ATs sem Driver ID, ou com ID incompleto, que não dá para comparar com a lista.",
    "Reutilização": "ATs além da primeira do mesmo motorista no dia. Inclui socorros.",
    "Socorros": "ATs sem veículo planejado e sem número de paradas.",
    "Sem motorista": "ATs em aberto que ainda não têm motorista.",
    "Em aberto": "ATs em Created ou Assigned.",
    "Motoristas": "Motoristas diferentes, cada um contado uma vez.",
    "Pedidos por AT": "Média sem as ATs que ainda não têm pedidos.",
    "Paradas por AT": "Média sem as ATs que ainda não têm paradas.",
  };
  const significado = (nome) => SIGNIFICADOS[{
    "Com ofensor": "ATs com ofensor", "% com ofensor": "ATs com ofensor", "% de ATs com ofensor": "ATs com ofensor",
    "Motoristas ativos": "Motoristas",
  }[nome] || nome];

  // Texto que aparece quando o mouse para 1 segundo sobre o elemento
  function comDica(elemento, texto) {
    if (texto) elemento.dataset.dica = texto;
    return elemento;
  }

  const n = (v) => v.toLocaleString("pt-BR");
  const pct = (a, b) => (a / b).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 0 });
  const pct1 = (a, b) => (b ? (a / b).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 }) : "–");
  const decimal = (v) => (v === null ? "–" : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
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
    comDica(taxa, SIGNIFICADOS["ATs ruins"]);
    const barra = criar("div", "fs-barra");
    const cheia = criar("div");
    cheia.style.width = (h.abaixo / h.total) * 100 + "%";
    barra.appendChild(cheia);
    const historico = criar("div", "fs-discreto",
      `${n(h.abaixo)} de ${plural(h.total, "AT", "ATs")} · ${plural(h.dias, "dia trabalhado", "dias trabalhados")}`);
    comDica(historico, `Reutilizações no histórico: ${n(h.total - h.dias)} (${pct(h.total - h.dias, h.total)}).`);
    const rodape = criar("div", "fs-cartao-rodape");
    rodape.append(criar("span", "", o.at), criar("span", "", "ID " + o.id));
    cartao.append(topo,
      criar("div", "fs-discreto", [informado(o.agency), o.status, ...(comHub ? [informado(o.hub)] : [])].join(" · ")),
      taxa, barra, historico, rodape);
    return cartao;
  }

  function numero(nome, valor, dica, variacao) {
    const item = criar("div", "fs-numero");
    item.append(criar("strong", "", valor), criar("span", "", nome));
    if (variacao) item.appendChild(variacao);
    comDica(item, [significado(nome), dica].filter(Boolean).join(" "));
    return item;
  }

  // Tabelas recolhidas. "abertas" lembra quais o usuário abriu ou fechou, para a
  // troca de filtro não mexer nelas
  function fazerSecoes(area, abertas) {
    for (const caixa of area.querySelectorAll("details")) abertas.set(caixa.dataset.titulo, caixa.open);
    area.replaceChildren();
    esconderDica();
    return (titulo, quantidade, conteudo, comecaAberta = false) => {
      const caixa = criar("details", "fs-secao");
      const cabeca = comDica(criar("summary", "", titulo), significado(titulo) || "Clique para abrir ou fechar a tabela.");
      cabeca.appendChild(criar("span", "fs-contagem", n(quantidade)));
      caixa.append(cabeca, conteudo);
      caixa.dataset.titulo = titulo;
      caixa.open = abertas.has(titulo) ? abertas.get(titulo) : comecaAberta;
      area.appendChild(caixa);
    };
  }

  function mostrarOperacao(area, r, { recorte, comHub, abertas }) {
    const secao = fazerSecoes(area, abertas);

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
    const fora = (q, porque) => (q ? `${plural(q, "AT", "ATs")} ${porque}` : "");
    resumo.append(
      numero("ATs", n(r.ats.length), `${n(r.comparadas)} verificadas (Assigned e Complete).`),
      numero("Sem motorista", n(r.semMotorista)),
      numero("Em aberto", n(r.abertas)),
      numero("Socorros", n(r.socorros)),
      numero("Reutilização", n(r.reutilizacoes)),
      numero("Motoristas", n(r.motoristas), fora(r.semIdExato, "sem Driver ID exato fora desta conta.")),
      numero("Pedidos/TOs", n(r.pedidos), fora(r.semPedidos, "sem quantidade legível fora desta soma.")),
      numero("Pedidos por AT", decimal(r.mediaPedidos)),
      numero("Paradas por AT", decimal(r.mediaParadas)));
    area.appendChild(resumo);

    if (duvidas) {
      secao("Não confirmadas", duvidas, tabela(["AT", "Motorista", "Agency", "Status", "Motivo"],
        r.naoConfirmadas.map((a) => [a.at, a.nome || "-", a.agency || "-", a.status, a.motivo])), true);
    }
    secao("Agencies", r.agencies.length, tabela(["Agency", "ATs", "Ofensores", "Reutilização", "Socorros", "Sem motorista", "Em aberto", "Pedidos/TOs", "Pedidos por AT"],
      r.agencies.map((a) => [a.nome, n(a.ats), n(a.comOfensor), n(a.reutilizacoes), n(a.socorros), n(a.semMotorista), n(a.abertas), n(a.pedidos),
        decimal(a.comPedidos ? a.pedidos / a.comPedidos : null)])));
    for (const [titulo, grupos] of [["Regiões", r.regioes], ["Veículos", r.veiculos], ["Status", r.status]]) {
      if (grupos.length === 1 && grupos[0].nome === "Não informado") continue; // coluna ausente ou vazia
      secao(titulo, grupos.length, tabela([titulo === "Status" ? "Status" : titulo === "Regiões" ? "Região" : "Veículo", "ATs", "% das ATs", "Ofensores", "Reutilização", "Socorros", "Pedidos/TOs"],
        grupos.map((g) => [g.nome, n(g.ats), pct1(g.ats, r.ats.length), n(g.comOfensor), n(g.reutilizacoes), n(g.socorros), n(g.pedidos)])));
    }
    if (r.repetidos.length) {
      secao("Motoristas com mais de uma AT", r.repetidos.length, tabela(["Driver ID", "Motorista", "Agency", "ATs"],
        r.repetidos.map((m) => [m.id, m.nome || "-", [...m.agencies].join(", "), n(m.ats)])));
    }
  }

  // "atual" e "anterior" são períodos do mesmo tamanho; anterior é null quando
  // os arquivos não cobrem o período de antes
  function mostrarResultados(area, analises, anterior, { de, ate, tipo, abertas }) {
    const secao = fazerSecoes(area, abertas);
    const total = somarDias(analises);
    if (!total.ats.length) {
      const faixa = criar("div", "fs-faixa fs-atencao");
      faixa.appendChild(criar("strong", "", "Nenhuma AT nesse período"));
      area.appendChild(faixa);
      return;
    }

    // Variação contra o período anterior. Só o ofensor tem lado bom e ruim
    function variacao(campo) {
      if (!anterior || !anterior[campo]) return null;
      const v = total[campo] / anterior[campo] - 1;
      return criar("em", "", `${v > 0 ? "▲" : v < 0 ? "▼" : "="} ${Math.abs(v).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })}`);
    }
    function variacaoOfensor() {
      if (!anterior || !anterior.comparadas || !total.comparadas) return null;
      const v = (total.comOfensor / total.comparadas - anterior.comOfensor / anterior.comparadas) * 100;
      const texto = Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
      const igual = texto === "0";
      return criar("em", igual ? "" : v > 0 ? "fs-pior" : "fs-melhor", `${igual ? "=" : v > 0 ? "▲" : "▼"} ${texto} p.p.`);
    }
    const resumo = criar("div", "fs-resumo");
    resumo.append(
      numero("ATs com ofensor", pct1(total.comOfensor, total.comparadas),
        `${n(total.comOfensor)} de ${n(total.comparadas)} ATs verificadas.`, variacaoOfensor()),
      numero("ATs", n(total.ats.length), "", variacao("quantasAts")),
      numero("Pedidos/TOs", n(total.pedidos), "", variacao("pedidos")),
      numero("Motoristas", n(total.motoristas), "", variacao("motoristas")),
      numero("Reutilização", n(total.reutilizacoes), "", variacao("reutilizacoes")),
      numero("Socorros", n(total.socorros), "", variacao("socorros")));
    area.appendChild(resumo);
    const nota = [];
    if (anterior) nota.push(`Comparado com ${dataBr(anterior.de)} a ${dataBr(anterior.ate)}`);
    if (total.duvidas) nota.push(`${plural(total.duvidas, "AT não confirmada", "ATs não confirmadas")} fora dos ofensores`);
    if (nota.length) area.appendChild(criar("p", "fs-discreto fs-nota", nota.join(" · ")));

    // Agrupa os dias em dia, semana ou mês. Grupo cortado pela borda do período é parcial
    const grupos = new Map();
    for (const a of analises) {
      const g = grupoDoDia(a.dia, tipo);
      if (!grupos.has(g.inicio)) grupos.set(g.inicio, { ...g, analises: [], parcial: g.inicio < de || g.fim > ate });
      grupos.get(g.inicio).analises.push(a);
    }
    const lista = [...grupos.values()].map((g) => ({ ...g, soma: somarDias(g.analises) }));
    const inteiro = (v) => (Number.isInteger(v) ? n(v) : "");
    const compacto = (v) => (v >= 10000 ? (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil" : inteiro(v));
    const porcento = (v) => v.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 });
    const serie = (valor, texto) => lista.map((g) => ({
      rotulo: g.rotulo, valor: valor(g.soma), parcial: g.parcial,
      dica: [g.nome, texto(g.soma), ...(g.parcial ? ["Período incompleto"] : [])],
    }));
    const graficos = criar("div", "fs-graficos");
    graficos.append(
      graficoColunas("% de ATs com ofensor", serie((s) => (s.comparadas ? s.comOfensor / s.comparadas : null),
        (s) => `${pct1(s.comOfensor, s.comparadas)} (${n(s.comOfensor)} de ${n(s.comparadas)})`), { formato: porcento, classe: "fs-vermelho" }),
      graficoColunas("ATs", serie((s) => s.ats.length, (s) => plural(s.ats.length, "AT", "ATs")), { formato: compacto }),
      graficoColunas("Pedidos/TOs", serie((s) => s.pedidos, (s) => plural(s.pedidos, "pedido", "pedidos")), { formato: compacto }),
      graficoColunas("Motoristas ativos", serie((s) => s.motoristas, (s) => plural(s.motoristas, "motorista", "motoristas")), { formato: compacto }),
      graficoColunas("Reutilização", serie((s) => s.reutilizacoes, (s) => plural(s.reutilizacoes, "reutilização", "reutilizações")), { formato: compacto }),
      graficoColunas("Socorros", serie((s) => s.socorros, (s) => plural(s.socorros, "socorro", "socorros")), { formato: compacto }));

    const porSemana = SEMANA.map((rotulo, i) => {
      const dias = analises.filter((a) => diaDaSemana(a.dia) === i);
      const soma = dias.reduce((s, a) => s + a.r.ats.length, 0);
      return { rotulo, valor: dias.length ? soma / dias.length : null,
        dica: [rotulo, dias.length ? `${decimal(soma / dias.length)} ATs por dia` : "Sem dados", `Média de ${plural(dias.length, "dia", "dias")}`] };
    });
    graficos.appendChild(graficoColunas("Média de ATs por dia da semana", porSemana, { formato: (v) => compacto(Math.round(v)) }));
    const agencies = contar(total.ats, "agency");
    graficos.appendChild(graficoBarras("Participação por Agency", agencies.map((a) => ({
      nome: a.nome, valor: a.ats, texto: pct1(a.ats, total.ats.length),
      dica: [a.nome, plural(a.ats, "AT", "ATs"), `${pct1(a.comOfensor, a.comparadas)} com ofensor`],
    }))));
    area.appendChild(graficos);

    if (total.ofensores.length) {
      secao("Ofensores no período", total.ofensores.length, tabela(["Motorista", "Driver ID", "Agency", "ATs", "Dias", "ATs ruins"],
        total.ofensores.map((o) => [o.nome || "-", o.id, [...o.agencies].join(", "), n(o.ats), n(o.dias.size),
          pct(o.historico.abaixo, o.historico.total)])), true);
    }
    secao("Agencies", agencies.length, tabela(["Agency", "ATs", "% das ATs", "Pedidos/TOs", "Com ofensor", "% com ofensor", "Reutilização", "Socorros", "Sem motorista", "Em aberto"],
      agencies.map((a) => [a.nome, n(a.ats), pct1(a.ats, total.ats.length), n(a.pedidos), n(a.comOfensor), pct1(a.comOfensor, a.comparadas),
        n(a.reutilizacoes), n(a.socorros), n(a.semMotorista), n(a.abertas)])));
    secao({ dia: "Por dia", semana: "Por semana", mes: "Por mês" }[tipo], lista.length,
      tabela(["Período", "ATs", "Pedidos/TOs", "Motoristas", "Reutilização", "Socorros", "Com ofensor", "% com ofensor"],
        lista.map(({ nome, parcial, soma: s }) => [nome + (parcial ? " (incompleto)" : ""), n(s.ats.length), n(s.pedidos), n(s.motoristas),
          n(s.reutilizacoes), n(s.socorros), n(s.comOfensor), pct1(s.comOfensor, s.comparadas)])));
  }

  // Grupo de botões em que só um fica marcado
  function escolhaUnica(rotulo, opcoes, aoEscolher, dicas = {}) {
    const grupo = criar("div", "fs-escolha");
    grupo.setAttribute("role", "group");
    grupo.setAttribute("aria-label", rotulo);
    const botoes = opcoes.map(([valor, texto]) => {
      const botao = criar("button", "", texto);
      botao.type = "button";
      botao.dataset.valor = valor;
      comDica(botao, dicas[valor]);
      botao.addEventListener("click", () => aoEscolher(valor));
      grupo.appendChild(botao);
      return botao;
    });
    return {
      grupo,
      marcar: (valor) => botoes.forEach((b) => {
        b.classList.toggle("fs-ativo", b.dataset.valor === valor);
        b.setAttribute("aria-pressed", b.dataset.valor === valor);
      }),
    };
  }

  // Monta abas e filtros com o que existe nos arquivos e refaz a análise a cada troca
  function mostrarComFiltros(area, ats, top, aoFalhar) {
    const porDia = new Map();
    for (const at of ats) {
      const d = diaDaAt(at);
      if (!porDia.has(d)) porDia.set(d, []);
      porDia.get(d).push(at);
    }
    const diasDoArquivo = [...porDia.keys()].sort();
    const primeiro = diasDoArquivo[0], ultimo = diasDoArquivo[diasDoArquivo.length - 1];
    const variosAnos = primeiro.slice(0, 4) !== ultimo.slice(0, 4);
    let analises = new Map(); // dia -> análise, com os filtros de Hub e Agency

    // ---- filtros que valem para as duas abas
    const barra = criar("div", "fs-barra-topo");
    const filtros = criar("div", "fs-filtros");
    function filtro(nome, id, todos, campo) {
      const valores = [...new Set(ats.map((a) => informado(a[campo])))].sort((a, b) => a.localeCompare(b));
      const rotulo = comDica(criar("label", "", nome), `Mostra só os números de ${nome === "Hub" ? "um Hub" : "uma Agency"}, nas duas abas.`);
      const lista = criar("select");
      lista.id = id;
      for (const [valor, texto] of [["", todos], ...valores.map((v) => [v, v])]) {
        const opcao = criar("option", "", texto);
        opcao.value = valor;
        lista.appendChild(opcao);
      }
      lista.addEventListener("change", analisarTudo);
      rotulo.appendChild(lista);
      filtros.appendChild(rotulo);
      return lista;
    }
    const hub = filtro("Hub", "fs-filtro-hub", "Todos", "hub");
    const agency = filtro("Agency", "fs-filtro-agency", "Todas", "agency");

    // ---- aba Operação: um dia
    const operacao = criar("div");
    operacao.id = "fs-aba-operacao";
    const dias = criar("div", "fs-dias");
    dias.setAttribute("role", "group");
    dias.setAttribute("aria-label", "Data");
    const painelDia = criar("div");
    const abertasDia = new Map();
    let dia = ultimo; // começa no mais recente
    // Com muitos dias, mostra um mês por vez
    const meses = [...new Set(diasDoArquivo.map((d) => d.slice(0, 6)))];
    let mes = null;
    if (diasDoArquivo.length > 14 && meses.length > 1) {
      mes = criar("select");
      mes.id = "fs-mes";
      mes.setAttribute("aria-label", "Mês");
      comDica(mes, "Escolha o mês para ver os dias dele.");
      for (const m of meses) {
        const opcao = criar("option");
        opcao.value = m;
        mes.appendChild(opcao);
      }
      mes.value = ultimo.slice(0, 6);
      mes.addEventListener("change", () => {
        dia = diasDoArquivo.filter((d) => d.startsWith(mes.value)).pop();
        redesenhar();
      });
    }
    operacao.append(dias, painelDia);

    function desenharDias() {
      if (mes) {
        for (const opcao of mes.options) {
          const pessoas = new Set();
          for (const [d, r] of analises) if (d.startsWith(opcao.value)) r.ofensores.forEach((o) => pessoas.add(o.id));
          opcao.textContent = `${MESES[+opcao.value.slice(4) - 1]}/${opcao.value.slice(0, 4)}` +
            (pessoas.size ? ` · ${plural(pessoas.size, "ofensor", "ofensores")}` : "");
        }
      }
      const visiveis = mes ? diasDoArquivo.filter((d) => d.startsWith(mes.value)) : diasDoArquivo;
      dias.replaceChildren(...(mes ? [mes] : []), ...visiveis.map((d) => {
        const r = analises.get(d);
        const pessoas = contarPessoas(r), duvidas = r.naoConfirmadas.length;
        const botao = criar("button", "fs-dia" + (d === dia ? " fs-ativo" : ""),
          mes ? d.slice(6) : variosAnos ? dataBr(d) : dataBr(d).slice(0, 5));
        botao.type = "button";
        botao.dataset.dia = d;
        if (pessoas) botao.appendChild(criar("span", "fs-marca", n(pessoas)));
        else if (duvidas) botao.appendChild(criar("span", "fs-marca fs-duvida", "?"));
        botao.setAttribute("aria-pressed", d === dia);
        botao.dataset.dica = `${plural(r.ats.length, "AT", "ATs")}, ${plural(pessoas, "ofensor", "ofensores")}` +
          (duvidas ? `, ${plural(duvidas, "não confirmada", "não confirmadas")}` : "");
        botao.setAttribute("aria-label", `${dataBr(d)}: ${botao.dataset.dica}`);
        botao.addEventListener("click", () => {
          dia = d;
          redesenhar();
          dias.querySelector(".fs-ativo").focus();
        });
        return botao;
      }));
    }
    function desenharDia() {
      desenharDias();
      mostrarOperacao(painelDia, analises.get(dia), {
        recorte: [dataBr(dia), hub.value, agency.value].filter(Boolean),
        comHub: !hub.value && hub.options.length > 2,
        abertas: abertasDia,
      });
    }

    // ---- aba Resultados: um período
    const resultados = criar("div");
    resultados.id = "fs-aba-resultados";
    const controles = criar("div", "fs-controles");
    const painelPeriodo = criar("div");
    const abertasPeriodo = new Map();
    const duracao = (a, b) => Math.round((paraData(b) - paraData(a)) / 86400000) + 1;
    const comTraco = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
    let de = primeiro, ate = ultimo;
    let tipo = duracao(de, ate) <= 31 ? "dia" : duracao(de, ate) <= 180 ? "semana" : "mes";
    const inicioDoAtalho = { tudo: primeiro, 7: somarAoDia(ultimo, -6), 30: somarAoDia(ultimo, -29) };
    const atalhos = escolhaUnica("Período", [["tudo", "Tudo"], ["7", "7 dias"], ["30", "30 dias"]].filter(
      ([v]) => v === "tudo" || inicioDoAtalho[v] > primeiro), (v) => {
      de = inicioDoAtalho[v]; ate = ultimo;
      redesenhar();
    }, { tudo: "Todos os dias dos arquivos.", 7: "Os 7 últimos dias dos arquivos.", 30: "Os 30 últimos dias dos arquivos." });
    const tipos = escolhaUnica("Agrupar por", [["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"]], (v) => { tipo = v; redesenhar(); },
      { dia: "Uma coluna por dia nos gráficos.", semana: "Uma coluna por semana, de segunda a domingo.", mes: "Uma coluna por mês." });
    const intervalo = criar("div", "fs-intervalo");
    const [campoDe, campoAte] = ["De", "Até"].map((nome) => {
      const rotulo = comDica(criar("label", "", nome), "Compara com o período anterior de mesmo tamanho, se ele estiver nos arquivos.");
      const campo = criar("input");
      campo.type = "date";
      campo.min = comTraco(primeiro);
      campo.max = comTraco(ultimo);
      campo.addEventListener("change", () => {
        const valor = campo.value.replace(/-/g, "");
        if (valor && valor >= primeiro && valor <= ultimo) { // fora disso, volta ao que era
          if (nome === "De") { de = valor; if (ate < de) ate = de; } else { ate = valor; if (de > ate) de = ate; }
        }
        redesenhar();
      });
      rotulo.appendChild(campo);
      intervalo.appendChild(rotulo);
      return campo;
    });
    campoDe.id = "fs-de";
    campoAte.id = "fs-ate";
    controles.append(atalhos.grupo, intervalo, tipos.grupo);
    resultados.append(controles, painelPeriodo);

    function desenharPeriodo() {
      campoDe.value = comTraco(de);
      campoAte.value = comTraco(ate);
      const atalho = ["tudo", "7", "30"].find((v) => inicioDoAtalho[v] === de && ate === ultimo);
      atalhos.marcar(atalho);
      tipos.marcar(tipo);
      const recorte = (a, b) => diasDoArquivo.filter((d) => d >= a && d <= b).map((d) => ({ dia: d, r: analises.get(d) }));
      const antesAte = somarAoDia(de, -1), antesDe = somarAoDia(de, -duracao(de, ate));
      let anterior = null;
      if (antesDe >= primeiro) anterior = { ...somarDias(recorte(antesDe, antesAte)), de: antesDe, ate: antesAte };
      mostrarResultados(painelPeriodo, recorte(de, ate), anterior, { de, ate, tipo, abertas: abertasPeriodo });
    }

    // ---- troca de aba
    const desenhar = { operacao: desenharDia, resultados: desenharPeriodo };
    function redesenhar() {
      try {
        desenhar[aba]();
      } catch (erro) {
        aoFalhar(erro, "aba " + aba);
      }
    }
    let aba = "operacao";
    const abas = escolhaUnica("Visão", [["operacao", "Operação"], ["resultados", "Resultados"]], abrirAba,
      { operacao: "Um dia por vez: quem está escalado e o que falta resolver.", resultados: "A evolução no período, para reuniões." });
    abas.grupo.id = "fs-abas";
    function abrirAba(nova) {
      aba = nova;
      abas.marcar(aba);
      operacao.hidden = aba !== "operacao";
      resultados.hidden = aba !== "resultados";
      redesenhar();
    }
    function analisarTudo() {
      const escolha = { hub: hub.value, agency: agency.value };
      analises = new Map(diasDoArquivo.map((d) => [d, analisar(filtrar(porDia.get(d), escolha), top)]));
      redesenhar();
    }
    barra.append(abas.grupo, filtros);
    area.replaceChildren(barra, operacao, resultados);
    analises = new Map(diasDoArquivo.map((d) => [d, analisar(porDia.get(d), top)]));
    abas.marcar(aba);
    resultados.hidden = true;
    desenharDia(); // um erro aqui é tratado por quem está carregando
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
      return { motivo: "não é a exportação do SPX nem a lista de ofensores." };
    } catch (erro) {
      return { motivo: "não foi possível ler." };
    }
  }

  function abrirBlockMonitor(painel) {
    painel.innerHTML = `
      <div id="fs-entrada">
        <label id="fs-soltar" data-dica="Solte ou clique para escolher. SPX em CSV ou ZIP, um ou mais; ofensores em CSV. Tudo é lido só neste navegador.">
          <input id="fs-arquivos" type="file" accept=".csv,.zip" multiple>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4"/></svg>
          <strong id="fs-chamada"></strong>
        </label>
        <div id="fs-escolhidos"></div>
      </div>
      <div id="fs-area">
        <div id="fs-resultado"></div>
        <div id="fs-carga" hidden>
          <strong>Carregando dados, aguarde um pouco!</strong>
          <div id="fs-progresso">
            <div id="fs-trilho" role="progressbar" aria-label="Carregando dados" aria-valuemin="0" aria-valuemax="100"><div></div></div>
            <span id="fs-porcento"></span>
          </div>
          <span id="fs-qual"></span>
          <button id="fs-cancelar" type="button">Cancelar</button>
        </div>
      </div>
    `;
    const area = painel.querySelector("#fs-area");
    const carga = painel.querySelector("#fs-carga");
    const trilho = painel.querySelector("#fs-trilho");
    const entrada = painel.querySelector("#fs-entrada");
    const campo = painel.querySelector("#fs-arquivos");
    const chamada = painel.querySelector("#fs-chamada");
    const escolhidos = painel.querySelector("#fs-escolhidos");
    const resultado = painel.querySelector("#fs-resultado");
    let itens = []; // { arquivo, tipo } ou { arquivo, motivo }
    let vez = 0; // descarta uma análise que ficou velha
    let naTela = null; // arquivos e dica do resultado que está na tela
    let fila = Promise.resolve();

    let etapa = "", feito = 0; // para o diagnóstico: o que estava sendo feito

    // Só dados técnicos: nada de nome, ID, AT, Agency ou nome de arquivo. A
    // mensagem de um erro inesperado fica de fora porque pode citar um dado
    function diagnostico(erro) {
      const navegador = (navigator.userAgent.match(/(Edg|Chrome|Firefox|Version)\/\d+/) || ["desconhecido"])[0].replace("/", " ");
      const contar = (teste) => itens.filter(teste).length;
      const mega = itens.reduce((soma, i) => soma + i.arquivo.size, 0) / 1048576;
      const linhas = [
        `FleetSystems ${VERSAO} · Block Monitor · ${navegador}`,
        `Arquivos: ${itens.length} (SPX ${contar((i) => i.tipo === "spx")}, ofensores ${contar((i) => i.tipo === "top")}, recusados ${contar((i) => !i.tipo)}; ` +
          `ZIP ${contar((i) => /\.zip$/i.test(i.arquivo.name))}) · ${decimal(mega)} MB`,
        `Etapa: ${etapa}${etapa === "leitura do SPX" ? `, ${feito}%` : ""}`,
      ];
      if (erro instanceof Falha) linhas.push(`Erro previsto: ${erro.tecnico}`);
      else {
        linhas.push(`Erro inesperado: ${erro instanceof Error ? erro.constructor.name : "desconhecido"}`);
        // Da pilha, só função, linha e coluna do nosso script
        const pilha = String((erro && erro.stack) || "").split("\n")
          .map((l) => l.match(/^\s*at (?:([\w$.<> ]+) \()?\S*script\.js[^:]*:(\d+):(\d+)\)?$/)).filter(Boolean).slice(0, 5);
        for (const [, funcao, linha, coluna] of pilha) linhas.push(`  em ${funcao || "(sem nome)"}, linha ${linha}:${coluna}`);
      }
      return linhas.join("\n");
    }

    function avisar(texto, erro) {
      const faixa = criar("div", "fs-faixa fs-atencao");
      faixa.setAttribute("role", "alert");
      faixa.appendChild(criar("strong", "", texto));
      const conteudoCopiado = diagnostico(erro);
      const botao = criar("button", "fs-copiar", "Copiar diagnóstico");
      botao.type = "button";
      const ficou = criar("span");
      ficou.setAttribute("role", "status");
      const previa = criar("pre", "", conteudoCopiado);
      previa.hidden = true;
      botao.addEventListener("click", async () => {
        previa.hidden = false; // mostra exatamente o que foi copiado
        try {
          await navigator.clipboard.writeText(conteudoCopiado);
          ficou.textContent = "Copiado. Só dados técnicos:";
        } catch (falhou) { // o navegador ou o portal não deixou
          getSelection().selectAllChildren(previa);
          ficou.textContent = "Aperte Ctrl+C para copiar:";
        }
      });
      const linha = criar("div", "fs-diagnostico");
      linha.append(botao, ficou);
      faixa.append(linha, previa);
      resultado.replaceChildren(faixa);
    }

    function falhou(erro, onde) {
      if (onde) etapa = onde;
      limparTela();
      desenharEntrada(false);
      avisar(erro instanceof Falha ? erro.message : "Erro inesperado.", erro);
    }

    function desenharEntrada(pronto, dica) {
      entrada.classList.toggle("fs-compacta", pronto);
      const temSpx = itens.some((i) => i.tipo === "spx"), temTop = itens.some((i) => i.tipo === "top");
      chamada.textContent = pronto ? "Adicionar"
        : temSpx && !temTop ? "Agora, os ofensores"
        : temTop && !temSpx ? "Agora, o arquivo do SPX"
        : "Solte aqui o SPX e os ofensores";
      escolhidos.replaceChildren(...itens.map((item) => {
        const ficha = criar("span", "fs-ficha" + (item.tipo ? "" : " fs-recusada"));
        const tirar = criar("button", "", "×");
        tirar.type = "button";
        tirar.setAttribute("aria-label", "Remover " + item.arquivo.name);
        tirar.addEventListener("click", () => { itens = itens.filter((i) => i !== item); atualizar(); });
        ficha.append(criar("b", "", { spx: "SPX", top: "Ofensores" }[item.tipo] || "?"), criar("span", "", item.arquivo.name), tirar);
        comDica(ficha, item.arquivo.name + (item.tipo === "spx" && dica ? ". " + dica : ""));
        return ficha;
      }));
    }

    // Com um resultado na tela, ele fica ofuscado e sem clique durante a carga
    function carregar(ligado) {
      carga.hidden = !ligado;
      area.setAttribute("aria-busy", ligado);
      resultado.inert = ligado;
      area.classList.toggle("fs-ofuscada", ligado && !!naTela);
    }
    function progresso(fracao, numero, total) {
      const valor = Math.min(99, Math.floor(fracao * 100)); // 100% só quando o resultado aparece
      feito = valor;
      trilho.firstElementChild.style.width = valor + "%";
      trilho.setAttribute("aria-valuenow", valor);
      painel.querySelector("#fs-porcento").textContent = valor + "%";
      painel.querySelector("#fs-qual").textContent = total > 1 ? `Arquivo ${numero} de ${total}` : "";
    }
    // Volta ao que estava na tela antes desta carga
    function cancelar() {
      vez++;
      itens = naTela ? naTela.itens : [];
      carregar(false);
      desenharEntrada(!!naTela, naTela && naTela.dica);
      campo.focus();
    }
    painel.querySelector("#fs-cancelar").addEventListener("click", cancelar);

    function limparTela() {
      naTela = null;
      resultado.replaceChildren(); // evita mostrar o resultado de outros arquivos
      carregar(false);
    }

    async function atualizar() {
      const minha = ++vez;
      const velha = () => minha !== vez || !fundo.isConnected;
      const recusado = itens.find((i) => !i.tipo);
      const spx = itens.filter((i) => i.tipo === "spx").map((i) => i.arquivo);
      const top10 = itens.find((i) => i.tipo === "top");
      if (recusado || !spx.length || !top10) {
        limparTela();
        desenharEntrada(false);
        etapa = "escolha dos arquivos";
        if (recusado) avisar(`${recusado.arquivo.name}: ${recusado.motivo}`, new Falha(recusado.motivo));
        return;
      }

      desenharEntrada(true);
      progresso(0, 1, spx.length);
      carregar(true);
      conteudo.scrollTop = 0;
      try {
        etapa = "lista de ofensores";
        const top = await lerTop10(top10.arquivo);
        if (velha()) return;
        etapa = "leitura do SPX";
        const lido = await lerSpx(spx, (...p) => { if (!velha()) progresso(...p); }, velha);
        if (velha()) return;
        const quando = (f) => new Date(f.lastModified).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
        const dica = lido.csvs > 1
          ? `${lido.repetidas} AT(s) repetida(s) entre os arquivos: vale a do mais recente. Ordem: ${lido.ordem.map((f) => `${f.name} (${quando(f)})`).join(", ")}.`
          : "";
        etapa = "montagem da tela";
        mostrarComFiltros(resultado, lido.ats, top, falhou);
        naTela = { itens, dica };
        carregar(false);
        desenharEntrada(true, dica);
      } catch (erro) {
        if (!velha()) falhou(erro);
      }
    }

    // Os do SPX se acumulam; uma top_10 nova substitui a anterior
    async function receber(arquivos) {
      for (const arquivo of arquivos) {
        const item = { arquivo, ...(await reconhecer(arquivo)) };
        const igual = (i) => i.arquivo.name === arquivo.name && i.arquivo.size === arquivo.size &&
          i.arquivo.lastModified === arquivo.lastModified;
        itens = [...itens.filter((i) => !igual(i) && !(item.tipo === "top" && i.tipo === "top")), item];
      }
      atualizar(); // sem esperar: soltar mais arquivos recomeça a carga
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
  // inicial, o título, o botão Voltar e a ajuda aparecem sozinhos.

  const MINI_APPS = [
    {
      nome: "Block Monitor",
      descricao: "Ofensores e resultados da operação",
      icone: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5z"/><path d="M12 7.5v5.5M12 16.4v.1"/></svg>`,
      abrir: abrirBlockMonitor,
      tutorial: [
        ["Baixe os arquivos", "No SPX, exporte as atribuições (ATs) dos dias que quer ver. Na planilha de ofensores, abra a aba top_10 e use Arquivo > Fazer download > CSV."],
        ["Solte os arquivos", "Arraste tudo junto para a janela. Pode ser CSV ou ZIP, um ou vários. Se a mesma AT estiver em dois arquivos, vale o mais recente."],
        ["Veja o dia em Operação", "Escolha a data. O número vermelho mostra quantos ofensores há no dia. Abaixo ficam os cartões de cada ofensor e as tabelas, que abrem com um clique."],
        ["Veja a evolução em Resultados", "Escolha o período e agrupe por dia, semana ou mês. Coluna mais clara é semana ou mês incompleto. Dá para carregar cerca de 3 meses de uma vez."],
        ["Filtre", "Hub e Agency valem para as duas abas. Tabelas com mais de 10 linhas têm busca."],
      ],
      significados: SIGNIFICADOS,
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
        <div id="fs-topo-direita">
          <span id="fs-marca-topo">Shopee | Fleet
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h12v11H2zM14 10h4.5l3.5 3.8V17h-8z"/><circle cx="7" cy="17.5" r="2.2"/><circle cx="17.5" cy="17.5" r="2.2"/></svg>
          </span>
          <button id="fs-ajuda-btn" type="button" aria-label="Ajuda" data-dica="Tutorial e significado dos números.">?</button>
          <button id="fs-tema" type="button">
            <svg class="fs-sol" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg>
            <svg class="fs-lua" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z"/></svg>
          </button>
          <button id="fs-close-btn" type="button" data-dica="Fecha e apaga os dados da tela." aria-label="Fechar">&times;</button>
        </div>
      </div>
      <div id="fs-corpo">
        <div id="fs-menu">
          <button id="fs-todas" type="button"><span>Todas</span><span>${MINI_APPS.length}</span></button>
          <div id="fs-credito"><strong>FleetSystems ${VERSAO}</strong><span>by Gilberto.Oliveira</span><span>LRN-04</span></div>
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
        comDica(voltar, "Volta às ferramentas sem perder o resultado.");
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

  // Tema: segue o do computador até o usuário escolher. O navegador guarda só essa escolha
  const janela = pegar("fs-overlay-modal");
  function aplicarTema(tema) {
    janela.dataset.tema = tema;
    const texto = tema === "claro" ? "Mudar para o modo escuro" : "Mudar para o modo claro";
    comDica(pegar("fs-tema"), texto + ".");
    pegar("fs-tema").setAttribute("aria-label", texto);
  }
  let temaGuardado = null;
  try { temaGuardado = localStorage.getItem("fs-tema"); } catch (erro) { /* bloqueado: segue o computador */ }
  aplicarTema(["claro", "escuro"].includes(temaGuardado) ? temaGuardado
    : matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "escuro");
  pegar("fs-tema").addEventListener("click", () => {
    const novo = janela.dataset.tema === "claro" ? "escuro" : "claro";
    aplicarTema(novo);
    try { localStorage.setItem("fs-tema", novo); } catch (erro) { /* vale só até fechar */ }
  });

  // Ajuda: tutorial e significado dos números de cada mini app
  function abrirAjuda() {
    if (pegar("fs-ajuda") || pegar("fs-aviso")) return;
    const ajuda = criar("div");
    ajuda.id = "fs-ajuda";
    ajuda.setAttribute("role", "dialog");
    ajuda.setAttribute("aria-label", "Ajuda");
    const caixa = criar("div");
    const fechar = criar("button", "fs-voltar", "← Fechar ajuda");
    fechar.type = "button";
    caixa.appendChild(fechar);
    for (const app of MINI_APPS) {
      caixa.appendChild(criar("h2", "", "Como usar o " + app.nome));
      const passos = criar("ol");
      for (const [titulo, texto] of app.tutorial || []) {
        const passo = criar("li");
        passo.append(criar("strong", "", titulo), criar("span", "", texto));
        passos.appendChild(passo);
      }
      caixa.append(passos, criar("h2", "", "O que significa cada número"));
      const lista = criar("dl");
      for (const [nome, texto] of Object.entries(app.significados || {})) lista.append(criar("dt", "", nome), criar("dd", "", texto));
      caixa.appendChild(lista);
    }
    caixa.append(criar("h2", "", "Dicas"),
      criar("p", "", "Pare o mouse por 1 segundo sobre um botão ou número para ver o que ele faz. Se aparecer um erro, use Copiar diagnóstico e mande o texto para quem cuida da ferramenta."),
      criar("h2", "", "Instalar em outro computador"));
    const instalar = criar("a", "", "Abrir o passo a passo de instalação");
    instalar.href = baseUrl + "instalar.html";
    instalar.target = "_blank";
    instalar.rel = "noopener noreferrer";
    caixa.appendChild(instalar);
    ajuda.appendChild(caixa);
    const corpo = pegar("fs-corpo");
    const sair = () => {
      ajuda.remove();
      corpo.inert = false;
      pegar("fs-ajuda-btn").focus();
    };
    fechar.addEventListener("click", sair);
    ajuda.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); sair(); }
    });
    corpo.inert = true;
    janela.appendChild(ajuda);
    fechar.focus();
  }
  pegar("fs-ajuda-btn").addEventListener("click", () => {
    const aberta = pegar("fs-ajuda");
    if (aberta) aberta.querySelector("button").click();
    else abrirAjuda();
  });

  // Dicas: aparecem quando o mouse para 1 segundo sobre algo com data-dica
  let esperaDica = 0, alvoDica = null;
  function largarDica() {
    clearTimeout(esperaDica);
    if (alvoDica) esconderDica();
    alvoDica = null;
  }
  fundo.addEventListener("mouseover", (e) => {
    const alvo = e.target.closest("[data-dica]");
    if (alvo === alvoDica) return;
    largarDica();
    if (!alvo) return;
    alvoDica = alvo;
    esperaDica = setTimeout(() => { if (alvo.isConnected) mostrarDica(alvo, [alvo.dataset.dica]); }, 1000);
  });
  fundo.addEventListener("mouseleave", largarDica);
  for (const evento of ["mousedown", "keydown", "scroll", "dragover"]) fundo.addEventListener(evento, largarDica, true);

  // Aviso do primeiro acesso. O navegador guarda só a marca de "já vi"
  const MARCA_AVISO = "fs-aviso-visto";
  let avisoVisto = false;
  try { avisoVisto = localStorage.getItem(MARCA_AVISO) === "1"; } catch (erro) { /* bloqueado: mostra sempre */ }
  if (!avisoVisto) {
    const aviso = criar("div");
    aviso.id = "fs-aviso";
    aviso.innerHTML = `
      <div role="dialog" aria-labelledby="fs-aviso-titulo">
        <h2 id="fs-aviso-titulo">Seus dados ficam com você</h2>
        <p>Os arquivos são lidos só neste navegador. Nada é enviado nem salvo. Ao fechar, tudo some.</p>
        <button type="button">Entendi</button>
        <button type="button" class="fs-secundario">Ver tutorial</button>
      </div>
    `;
    const corpo = pegar("fs-corpo");
    corpo.inert = true;
    janela.appendChild(aviso);
    const [entendi, verTutorial] = aviso.querySelectorAll("button");
    const fecharAviso = () => {
      try { localStorage.setItem(MARCA_AVISO, "1"); } catch (erro) { /* sem a marca, o aviso volta na próxima vez */ }
      aviso.remove();
      corpo.inert = false;
      conteudo.querySelector(".fs-app").focus();
    };
    entendi.addEventListener("click", fecharAviso);
    verTutorial.addEventListener("click", () => { fecharAviso(); abrirAjuda(); });
    entendi.focus();
  }

  pegar("fs-todas").addEventListener("click", () => mostrarTela(inicio));
  // Fecha só pelo "X", para um clique fora não apagar o resultado
  pegar("fs-close-btn").addEventListener("click", () => fundo.remove());
  mostrarTela(inicio);
})();
