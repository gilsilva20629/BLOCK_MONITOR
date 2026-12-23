"""Acesso manual assistido à página de atribuições do SPX no Windows."""

import argparse
import json
import ctypes
import logging
from contextlib import contextmanager
import traceback
import re
import time
import winsound
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import TimeoutError as PlaywrightTimeout, expect, sync_playwright
from conferencia import Falha, chave, conferir, conferir_linhas, ranking
from alertas import resumo, notificar, enviar_senha
from gmail_monitor import autorizar, enviar_gmail
from destinatarios import ler_regras, selecionar

PERFIL = Path(__file__).resolve().parent / "perfil_navegador"
ATRIBUICOES = "https://spx.shopee.com.br/#/delivery-assignment/list"
STATUS = ("Complete", "Assigned")


RAIZ = PERFIL.parent
log = logging.getLogger("monitor")


def observar_fluxo(contagens, pedido):
    destino = urlsplit(pedido.url)
    if destino.scheme not in ("http", "https", "ws", "wss"):
        return
    host = destino.hostname
    if destino.scheme in ("http", "ws"):
        grupo = "sem TLS"
    elif host == "spx.shopee.com.br":
        grupo = "SPX"
    elif host in ("docs.google.com", "accounts.google.com"):
        grupo = "Sheets ou login Google"
    else:
        grupo = "outros destinos"
    contagens[grupo] += 1


def categoria_destino(host):
    for dominio in ("shopee.com.br", "shopee.com", "shopeemobile.com", "susercontent.com",
                    "google.com", "googleapis.com", "gstatic.com", "googleusercontent.com"):
        if host == dominio or host.endswith("." + dominio):
            return dominio
    return "outro"


def monitorar(contexto, contagens):
    def observar(pedido):
        observar_fluxo(contagens, pedido)
        url = urlsplit(pedido.url)
        if url.scheme in ("http", "https") and url.hostname != "spx.shopee.com.br":
            metodo = pedido.method if pedido.method in ("GET", "POST", "OPTIONS") else "outro"
            contagens[f"{url.scheme} {categoria_destino(url.hostname or '')} {metodo} {pedido.resource_type}"] += 1

    def filtrar(rota):
        destino = urlsplit(rota.request.url)
        if destino.scheme != "https":
            contagens["HTTP bloqueado"] += 1
        elif categoria_destino(destino.hostname or "") == "outro":
            contagens["HTTPS não classificado bloqueado"] += 1
        else:
            rota.continue_()
            return
        rota.abort("blockedbyclient")

    contexto.on("request", observar)
    contexto.route(re.compile(r"^https?://"), filtrar)


def mostrar_ocorrencias(dev, token, ocorrencias, socorros=(), historicos=None, detalhes=None, regras=None):
    if dev:
        for at, codigo, status in ocorrencias:
            if historicos is not None and detalhes is not None:
                mensagem = resumo(token, at, codigo, status, at in socorros, historicos[codigo],
                                  detalhes[at])
                if regras is not None:
                    quantidade = len(selecionar(regras, token, detalhes[at][1]))
                    mensagem += f"\nDestinatários previstos: {quantidade} (sem envio)"
                print(mensagem, end="\n\n", flush=True)
                continue
            tag = " | [SOCORRO]" if at in socorros else ""
            print(f"{token} | {at} | Driver ID {codigo} | {status}{tag}", flush=True)


def url_planilha():
    config = RAIZ / "dados" / "planilha.txt"
    if not config.is_file():
        raise Falha("Falta a configuração local dados/planilha.txt.")
    codigo = config.read_text(encoding="utf-8-sig").strip()
    if not re.fullmatch(r"[\w-]+", codigo):
        raise Falha("Identificador de planilha inválido.")
    return f"https://docs.google.com/spreadsheets/d/{codigo}"


def ler_emails(contexto):
    def consultar(intervalo):
        return contexto.request.get(
            url_planilha() + "/gviz/tq",
            params={"sheet": "Contatos", "range": intervalo, "headers": "1",
                    "tq": "select A,B,C,E", "tqx": "out:csv"},
            headers={"Cache-Control": "no-cache"}, timeout=30000, max_redirects=0)

    for intervalo in ("A1:E1", "A:E"):
        resposta = consultar(intervalo)
        if resposta.status == 401:
            resposta.dispose()
            resposta = consultar(intervalo)
        try:
            if not resposta.ok or "text/csv" not in resposta.headers.get("content-type", "").lower():
                raise Falha(f"Não foi possível consultar a aba Contatos. HTTP {resposta.status}.")
            regras = ler_regras(resposta.body())
        finally:
            resposta.dispose()
    return regras


def ler_top(contexto, interativo=True, detalhado=False):
    base = url_planilha()
    for tentativa in range(2):
        resposta = contexto.request.get(
            base + "/gviz/tq",
            params={"sheet": "top_10", "range": "B:E" if detalhado else "B:B",
                    "headers": "1", "tqx": "out:csv"},
            headers={"Cache-Control": "no-cache"}, timeout=30000, max_redirects=0,
        )
        try:
            tipo = resposta.headers.get("content-type", "").lower()
            if resposta.ok and "text/csv" in tipo:
                return ranking(resposta.body(), detalhado)
            if resposta.status not in (301, 302, 303, 307, 308, 401, 403) and "text/html" not in tipo:
                raise Falha(f"Sheets não retornou CSV. HTTP {resposta.status}.")
        finally:
            resposta.dispose()
        if tentativa or not interativo:
            raise Falha("Sem acesso à top_10. Confira a conta Google e o compartilhamento.")
        guia = contexto.new_page()
        try:
            guia.goto(base + "/edit", wait_until="domcontentloaded")
            print("Abra a planilha com a conta corporativa na guia do Google.")
            aguardar_login()
        finally:
            if not guia.is_closed():
                guia.close()


def selecionar_hubs(argumentos):
    caminho = RAIZ / "dados" / "hubs.json"
    if not caminho.is_file():
        raise Falha("Falta a configuração local dados/hubs.json.")
    config = json.loads(caminho.read_text(encoding="utf-8-sig"))
    grupos = config["grupos"]
    mapa = {}
    for token, nomes in config["mapa"].items():
        if not re.fullmatch(r"[A-Z0-9-]+", token):
            raise Falha("Código de Hub inválido.")
        for nome in nomes:
            mapa[chave(nome)] = (token, nomes)
    resultado = {}
    for argumento in argumentos:
        for nome in grupos.get(argumento.lower(), [argumento]):
            if chave(nome) not in mapa:
                raise Falha("Hub desconhecido. Confira dados/hubs.json.")
            token, nomes = mapa[chave(nome)]
            resultado[token] = nomes
    return resultado


def trocar_hub(pagina, nomes, recarregar=True):
    topo = pagina.get_by_text(re.compile(r"^LM Hub_")).first
    if chave(topo.inner_text()) != chave(nomes[0]):
        topo.click()
        pagina.get_by_text(nomes[0], exact=True).last.click(timeout=10000)
        expect(topo).to_have_text(nomes[0], timeout=15000)
    elif not recarregar:
        return
    pagina.goto(ATRIBUICOES, wait_until="domcontentloaded")
    pagina.reload(wait_until="domcontentloaded")
    expect(topo).to_have_text(nomes[0], timeout=60000)
    cabecalho = pagina.locator("thead:visible").get_by_text("ID da AT", exact=True).first
    try:
        cabecalho.wait_for(timeout=20000)
    except PlaywrightTimeout:
        log.info("Retornando à lista de atribuições após a troca de Hub.")
        pagina.goto(ATRIBUICOES, wait_until="domcontentloaded")
        cabecalho.wait_for(timeout=60000)
    expect(topo).to_have_text(nomes[0])


def aguardar_login():
    log.info("Login manual necessário. Aguardando Enter.")
    aviso = "Conclua o login no navegador. Depois pressione Enter no terminal."
    print(aviso, flush=True)
    winsound.MessageBeep(winsound.MB_ICONEXCLAMATION)
    ctypes.windll.user32.MessageBoxW(0, aviso, "Block Monitor", 0x40030)
    input("Aguardando Enter após o login... ")


def acao(pagina, tentativas):
    url = urlsplit(pagina.url)
    if url.scheme != "https":
        return None
    if pagina.locator('input[type="password"]:visible').count():
        return "manual"
    if url.netloc == "accounts.google.com":
        if "accountchooser" not in url.path.lower():
            return None
        if not pagina.get_by_text("shopeemobile.com", exact=True).first.is_visible():
            return None
        contas = pagina.get_by_text(re.compile(r"^[^@\s]+@shopee\.com$", re.I))
        if "conta" in tentativas:
            return None
        if contas.count() == 1 and contas.first.is_visible():
            contas.first.click(timeout=5000)
            return "conta"
        return "manual"
    if url.netloc == "spx.shopee.com.br":
        if pagina.get_by_text("selecting reset will log you out").first.is_visible():
            if "reset" in tentativas:
                return None
            pagina.get_by_role("button", name="Reset", exact=True).click(timeout=5000)
            return "reset"
        if (pagina.url.startswith(ATRIBUICOES)
                and pagina.locator("thead:visible").get_by_text("ID da AT", exact=True).count()
                and pagina.get_by_text("Procurar", exact=True).first.is_visible()):
            return "pronto"
    return None


def acessar(pagina, interativo=True):
    pagina.goto(ATRIBUICOES, wait_until="domcontentloaded")
    limite = time.monotonic() + 60
    tentativas = set()
    contexto = pagina.context
    while contexto.pages:
        atual = next((p for p in reversed(contexto.pages)
                      if p.url.startswith("https://accounts.google.com/")), pagina)
        if atual.is_closed():
            atual = contexto.pages[-1]
        estado = acao(atual, tentativas)
        if estado == "pronto":
            return atual
        if estado in ("reset", "conta"):
            log.info("Autenticação: %s", estado)
            tentativas.add(estado)
            limite = time.monotonic() + 60
        if estado == "manual" or time.monotonic() >= limite:
            if not estado and atual.url.startswith(ATRIBUICOES) and "recarga" not in tentativas:
                tentativas.add("recarga")
                log.info("Tabela ainda indisponível. Recarregando uma vez.")
                atual.reload(wait_until="domcontentloaded")
                limite = time.monotonic() + 60
                continue
            if not interativo:
                raise Falha("Login ou tela pendente no SPX. Verifique com --dev.")
            aguardar_login()
            if pagina.is_closed():
                raise RuntimeError("A janela principal foi fechada.")
            pagina.goto(ATRIBUICOES, wait_until="domcontentloaded")
            limite = time.monotonic() + 60
        elif atual.url.startswith("https://spx.shopee.com.br/#/index") and (
            "redirecionado" not in tentativas and time.monotonic() > limite - 55
        ):
            tentativas.add("redirecionado")
            atual.goto(ATRIBUICOES, wait_until="domcontentloaded")
        time.sleep(0.5)
    raise RuntimeError("Navegador fechado durante o login.")


def periodo(hoje):
    return ((hoje - timedelta(days=1)).strftime("%Y/%m/%d 00:00:00"),
            hoje.strftime("%Y/%m/%d 23:59:59"))


def pesquisar(pagina, hoje, nome):
    log.info("Abrindo filtros para %s", nome)
    pagina.set_default_timeout(10000)
    mais = pagina.get_by_role("button", name="Mais", exact=True)
    if mais.is_visible():
        mais.click()
    formulario = pagina.locator("form.ssc-react-form:visible")
    entrega = formulario.locator(".ssc-react-form-item").filter(
        has=pagina.get_by_text("Data de Entrega", exact=True))
    inicio = entrega.get_by_placeholder("Data de início", exact=True)
    fim = entrega.get_by_placeholder("Data final", exact=True)
    de, ate = periodo(hoje)
    log.info("Data de Entrega: %s até %s", de, ate)
    inicio.click()
    inicio.fill(de)
    fim.fill(ate)
    fim.press("Tab")
    status = formulario.locator(".ssc-react-form-item").filter(
        has=pagina.get_by_text("Status", exact=True))
    log.info("Selecionando status %s", nome)
    status.locator("input.ssc-react-select-selection-search-input").click()
    pagina.locator(".ssc-react-select-item-option-content:visible").filter(
        has_text=re.compile(f"^{nome}$")).click()
    pagina.keyboard.press("Escape")
    expect(inicio).to_have_value(de)
    expect(fim).to_have_value(ate)
    expect(status).to_contain_text(nome)
    log.info("Filtros conferidos. Procurando ATs %s", nome)
    with pagina.expect_response(
        lambda r: r.url.startswith("https://spx.shopee.com.br/")
        and r.request.resource_type in ("xhr", "fetch") and r.ok,
        timeout=30000,
    ) as resposta:
        pagina.get_by_text("Procurar", exact=True).click()
    resposta.value.finished()
    pagina.wait_for_load_state("networkidle", timeout=30000)
    total = pagina.get_by_text(re.compile(r"^Total:\s*\d+$")).first
    total.wait_for(state="visible")
    quantidade = int(total.inner_text().split(":")[-1].strip())
    if quantidade:
        tabela = pagina.locator("tbody:visible, [role=rowgroup]:visible")
        tabela.get_by_text(nome, exact=True).first.wait_for(timeout=12000)
        outro = next(s for s in STATUS if s != nome)
        if tabela.get_by_text(outro, exact=True).first.is_visible():
            raise Falha("Tabela com status diferentes do solicitado.")
    log.info("Resultado %s | total=%d", nome, quantidade)
    return quantidade


def ler_tabela(pagina, total, historicos=None, hoje=None, incluir_nome=True):
    """Busca nomes e agências apenas nas linhas candidatas ao alerta local."""
    cab = ("Task ID", "Station name", "Driver ID", "Status", "Planned Vehicle Type", "Number of Stops")
    yield cab if historicos is None else cab + ("Driver name", "Agency")
    tabela = pagina.locator("table:visible").filter(has=pagina.get_by_text("ID da AT", exact=True))
    ativa = pagina.locator(".ssc-react-pagination-item-active:visible")
    proxima = pagina.locator(".ssc-react-pagination-next:visible")
    contador = pagina.locator(".ssc-react-pagination-total-text:visible")
    lidas = 0
    numero = 1
    while lidas < total:
        expect(ativa).to_have_text(str(numero))
        expect(contador).to_have_text(re.compile(rf"^Total:\s*{total}$"))
        linhas = tabela.evaluate(r"""t => {
          const titulos = [...t.querySelectorAll('thead th')].map(c=>c.innerText.trim().replace(/\s+/g,' '));
          const indices = ['ID da AT','Station','Motorista','Status','Tipo de Veículo Planejado','Número de Paradas']
            .map(k=>titulos.indexOf(k));
          if (indices.includes(-1)) return null;
          const presenca = s => !s || s==='-' ? '' : 'preenchido';
          return [...t.querySelectorAll('tbody tr')].filter(r=>r.innerText.trim()).map(r=>{
            if (indices.some(i=>!r.cells[i])) return null;
            const [at,hub,motorista,status,veiculo,paradas] = indices.map(i=>r.cells[i].innerText.trim());
            return [at,hub,motorista.match(/^\[(\d+)\]/)?.[1] || '',status,presenca(veiculo),presenca(paradas)];
          });
        }""")
        if linhas is None or None in linhas:
            raise Falha("Colunas obrigatórias ausentes na tabela de atribuições.")
        if not linhas or lidas + len(linhas) > total:
            raise Falha("Quantidade de linhas inconsistente na tabela.")
        if historicos is not None:
            for indice, linha in enumerate(linhas):
                at, _, codigo = linha[:3]
                if codigo not in historicos or not at.startswith(hoje.strftime("AT%Y%m%d")):
                    linha.extend(["", ""])
                    continue
                dados = tabela.evaluate(r"""(t, [indice, incluirNome]) => {
                    const h = [...t.querySelectorAll('thead th')].map(c=>c.innerText.trim().replace(/\s+/g,' '));
                    const r = [...t.querySelectorAll('tbody tr')].filter(r=>r.innerText.trim())[indice];
                    const campo = k => r?.cells[h.indexOf(k)]?.innerText.trim() || '';
                    const m = campo('Motorista').match(/^\[(\d+)\]\s*([\s\S]*)$/);
                    return [campo('ID da AT'),m?.[1],incluirNome ? m?.[2] : '',campo('Agência (3PL)')];
                }""", [indice, incluir_nome])
                if dados[:2] != [at, codigo]:
                    raise Falha("A linha da AT mudou durante a leitura do motorista.")
                linha.extend(dados[2:])
        lidas += len(linhas)
        log.info("Tabela | página=%d | linhas=%d/%d", numero, lidas, total)
        yield from linhas
        if lidas == total:
            break
        anterior = linhas[0][0]
        proxima.click()
        numero += 1
        expect(ativa).to_have_text(str(numero), timeout=30000)
        expect(tabela.get_by_text(anterior, exact=True)).to_have_count(0, timeout=30000)
        pagina.wait_for_load_state("networkidle", timeout=30000)


def solicitar_exportacao(pagina, esperado):
    total = pagina.get_by_text(re.compile(r"^Total:\s*\d+$")).first
    total.wait_for(state="visible")
    quantidade = int(total.inner_text().split(":")[-1].strip())
    if quantidade != esperado or not quantidade:
        raise Falha("Total da pesquisa mudou antes da exportação.")
    log.info("Selecionando todas as páginas: %d ATs", quantidade)
    cabecalho = pagina.locator('thead tr:visible, [role="row"]:visible').filter(
        has=pagina.get_by_text("ID da AT", exact=True)
    ).first
    caixa = cabecalho.locator('th, [role="columnheader"]').filter(
        has=pagina.locator('input[type="checkbox"], [role="checkbox"]')
    ).first
    seta = caixa.locator(
        '[aria-haspopup]:visible, [class*="arrow"]:visible, '
        '[class*="caret"]:visible, [class*="dropdown"]:visible, svg:visible'
    ).last
    opcao = pagina.get_by_text("Select All in All Pages", exact=True)
    log.info("Cabeçalho=%d | caixa=%d | seta=%d", cabecalho.count(), caixa.count(), seta.count())
    seta.hover()
    try:
        opcao.wait_for(state="visible", timeout=1200)
    except PlaywrightTimeout:
        seta.click()
    opcao.click()
    pagina.get_by_text(
        re.compile(rf"^{quantidade}\s+Task\(s\) Selected$")
    ).first.wait_for(state="visible", timeout=15000)
    botao = pagina.get_by_role("button", name=re.compile(r"^Exportar AT\b"))
    expect(botao).to_be_enabled()
    log.info("Seleção confirmada: %d. Solicitando Exportar AT.", quantidade)
    inicio = datetime.now().replace(microsecond=0)
    botao.click()
    return quantidade, inicio


@contextmanager
def baixar(pagina, inicio):
    log.info("Aguardando nova Br Assignment Task")
    pagina.get_by_text("Última tarefa", exact=True).first.wait_for(timeout=15000)
    titulo = pagina.get_by_text("Br Assignment Task", exact=True)
    padrao = re.compile(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d")
    limite = time.monotonic() + 180
    carimbo = None
    while time.monotonic() < limite:
        recentes = []
        for item in titulo.all():
            if not item.is_visible():
                continue
            linha = item.locator("xpath=ancestor::*[contains(., ':')][1]")
            datas = padrao.findall(linha.inner_text())
            if len(datas) == 1 and inicio <= datetime.fromisoformat(datas[0]) <= datetime.now():
                recentes.append((datas[0], item))
        if len(recentes) > 1:
            raise Falha("Mais de uma tarefa recente. Download cancelado.")
        if recentes:
            data, item = recentes[0]
            if carimbo is None:
                carimbo = data
                log.info("Tarefa localizada. Aguardando Pronto.")
            if data != carimbo:
                raise Falha("A tarefa mudou durante a espera.")
            bloco = item.locator("xpath=ancestor::*[.//*[normalize-space(.)='Baixar']][1]")
            if (bloco.count() and bloco.get_by_text("Br Assignment Task", exact=True).count() == 1
                    and padrao.findall(bloco.inner_text()) == [data]
                    and bloco.get_by_text("Pronto", exact=True).is_visible()):
                log.info("Baixando arquivo temporário")
                with pagina.expect_download(timeout=60000) as evento:
                    bloco.get_by_text("Baixar", exact=True).click()
                arquivo = evento.value
                try:
                    formato = Path(arquivo.suggested_filename).suffix.lower()
                    if formato not in (".csv", ".xlsx"):
                        raise Falha("Formato de exportação inesperado.")
                    caminho = arquivo.path()
                    log.info("Download temporário %s concluído", formato)
                    yield caminho, formato
                finally:
                    arquivo.delete()
                    log.info("Arquivo temporário removido")
                return
        pagina.wait_for_timeout(1000)
    raise Falha("Tarefa não concluída ou não identificada em 180 s. Confira horário e painel.")


def registrar_falha(erro, etapa, pagina=None):
    frames = traceback.extract_tb(erro.__traceback__)
    local = next((f for f in reversed(frames) if Path(f.filename).parent == RAIZ), frames[-1])
    detalhe = str(erro) if isinstance(erro, Falha) else type(erro).__name__
    log.error("INCONCLUSIVO | %s | %s | %s:%d", etapa, detalhe, local.name, local.lineno)
    if pagina and not pagina.is_closed():
        try:
            for texto in ("Mais", "Menos", "Procurar", "Exportar AT", "Última tarefa",
                          "Br Assignment Task", "Pronto", "Baixar"):
                log.info("Controle %s | ocorrências=%d", texto,
                         pagina.get_by_text(texto, exact=True).count())
        except Exception:
            log.info("Painel indisponível para diagnóstico.")


def executar(args):
    etapa = "ler mapa local de Hubs"
    pagina = None
    try:
        hubs = selecionar_hubs(args.hubs)
        etapa = "iniciar Chrome"
        falhas = achados = 0
        regras = None
        consultou_emails = False
        hoje = date.today()
        with sync_playwright() as pw:
            interativo = args.dev or args.diagnostico
            contexto = pw.chromium.launch_persistent_context(
                PERFIL, channel="chrome", headless=not interativo, service_workers="block",
                accept_downloads=args.exportar and not args.diagnostico)
            fluxos = Counter()
            monitorar(contexto, fluxos)
            try:
                if not args.diagnostico:
                    etapa = "ler top_10 no Google Sheets"
                    log.info("Consultando top_10 com a sessão do navegador")
                    ids = ler_top(contexto, interativo=interativo, detalhado=args.dev or args.enviar)
                    log.info("top_10: %d IDs distintos", len(ids))
                for numero, (token, nomes) in enumerate(hubs.items(), 1):
                    inicio = time.monotonic()
                    log.info("Hub %d/%d: %s", numero, len(hubs), token)
                    try:
                        etapa = "login"
                        pagina = acessar(contexto.pages[0] if contexto.pages else contexto.new_page(), interativo)
                        etapa = "selecionar Hub"
                        trocar_hub(pagina, nomes, recarregar=numero > 1)
                        if args.diagnostico:
                            from diagnosticar import investigar
                            etapa = "diagnóstico dos filtros"
                            investigar(pagina, hoje, RAIZ / "diagnostico", token)
                        processadas, ocorrencias, socorros = set(), [], set()
                        detalhes = {}
                        sem_id = 0
                        for indice, nome in enumerate(STATUS):
                            etapa = f"filtros {nome}"
                            if indice or args.diagnostico:
                                trocar_hub(pagina, nomes)
                            quantidade = pesquisar(pagina, hoje, nome)
                            if args.diagnostico or not quantidade:
                                continue
                            if not args.exportar:
                                etapa = f"tabela {nome}"
                                pendencias = Counter()
                                novas, lista = conferir_linhas(
                                    ler_tabela(pagina, quantidade, ids, hoje, incluir_nome=args.dev or args.enviar),
                                    ids, nomes, hoje, quantidade, nome, processadas, pendencias,
                                    None, socorros, detalhes)
                                sem_id += sum(pendencias.values())
                                ocorrencias.extend(lista)
                                log.info("%s tabela | hoje=%d | sem ID=%d | ocorrências=%d",
                                         nome, novas, sum(pendencias.values()), len(lista))
                                continue
                            etapa = f"selecionar e exportar {nome}"
                            total, pedido = solicitar_exportacao(pagina, quantidade)
                            etapa = f"painel e download {nome}"
                            with baixar(pagina, pedido) as (arquivo, formato):
                                etapa = f"conferir arquivo {nome}"
                                pendencias, descartes = Counter(), Counter()
                                novas, lista = conferir(arquivo, ids, nomes, hoje, total,
                                                       esperado=nome, processadas=processadas,
                                                       pendencias=pendencias, descartes=descartes,
                                                       formato=formato, socorros=socorros, detalhes=detalhes,
                                                       incluir_nome=args.dev or args.enviar)
                                if descartes:
                                    log.info("Notação científica: %d ATs sem candidato da top_10 no intervalo",
                                             sum(descartes.values()))
                                sem_id += sum(pendencias.values())
                                log.info("%s %s | total=%d | hoje=%d | conferidas=%d | ocorrências=%d",
                                         nome, formato, total, novas, novas-sum(pendencias.values()), len(lista))
                                if pendencias:
                                    log.warning("ATs sem Driver ID utilizável: %s", dict(pendencias))
                                ocorrencias.extend(lista)
                        if args.diagnostico:
                            continue
                        validas = len(processadas)
                        if date.today() != hoje:
                            raise Falha("A data mudou durante a execução. Repita a consulta.")
                        achados += len(ocorrencias)
                        if sem_id:
                            falhas += 1
                            log.warning("PARCIAL | %d ATs sem ID. Conferidas %d de %d.",
                                        sem_id, validas-sem_id, validas)
                        else:
                            log.info("OK | ATs de hoje=%d | ocorrências=%d", validas, len(ocorrencias))
                        log.info("SOCORRO | ATs=%d | ocorrências na top_10=%d",
                                 len(socorros), sum(at in socorros for at, _, _ in ocorrencias))
                        if ocorrencias and not consultou_emails:
                            consultou_emails = True
                            try:
                                regras = ler_emails(contexto)
                            except Exception as erro:
                                log.warning("Destinatários indisponíveis | %s | sem envio",
                                            str(erro) if isinstance(erro, Falha) else type(erro).__name__)
                        if args.enviar and ocorrencias:
                            etapa = "alertas por e-mail"
                            if regras is None:
                                raise Falha("Não foi possível validar os destinatários.")
                            enviados, sem_destino = notificar(
                                RAIZ / "dados" / "historico_envios", hoje, token, ocorrencias,
                                socorros, ids, detalhes, regras, enviar_senha if args.senha_app else enviar_gmail)
                            log.info("E-mails enviados=%d | ocorrências sem destino=%d", enviados, sem_destino)
                            if sem_destino:
                                log.error('Confira Agency, Hub e Ativo na aba Contatos para as ocorrências sem destino.')
                                falhas += 1
                        elif ocorrencias and regras is not None:
                            cobertas = sum(bool(selecionar(regras, token, detalhes[at][1]))
                                           for at, _, _ in ocorrencias)
                            log.info("Ocorrências com destinatários: %d/%d | sem envio", cobertas, len(ocorrencias))
                        mostrar_ocorrencias(args.dev, token, ocorrencias, socorros, ids, detalhes, regras)
                    except Exception as erro:
                        falhas += 1
                        registrar_falha(erro, etapa, pagina)
                        if not contexto.pages or etapa == "login":
                            log.error("Execução interrompida. Hubs restantes sem verificação.")
                            break
                    finally:
                        log.info("Duração: %.1f s", time.monotonic() - inicio)
            finally:
                log.info("Requisições observadas nas páginas do navegador: %s", dict(fluxos))
                contexto.close()
        if args.diagnostico:
            log.info("Diagnóstico sem cruzamento | falhas=%d", falhas)
        else:
            log.info("Ocorrências confirmadas=%d | falhas=%d", achados, falhas)
        return 1 if falhas else 0
    except Exception as erro:
        registrar_falha(erro, etapa)
        return 1


def argumentos(argv=None):
    parser = argparse.ArgumentParser(
        description="Confere as ATs de hoje no SPX com a aba top_10. O envio requer --enviar.",
        allow_abbrev=False, add_help=False, formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""Exemplos de uso
  python monitor_spx.py
  python monitor_spx.py --dev --hubs LRN04
  python monitor_spx.py --hubs 1 2
  python monitor_spx.py --hubs all
  python monitor_spx.py --diagnostico --hubs LRN04
  python monitor_spx.py --exportar
  python monitor_spx.py --autorizar-gmail
  python monitor_spx.py --enviar --hubs LRN04
  python monitor_spx.py --enviar --senha-app""")
    parser.add_argument("-h", "--help", action="help", help="Mostrar esta ajuda e sair sem executar o monitor")
    parser.add_argument("--hubs", nargs="+", metavar="HUB", default=["LRN04"], help="Códigos de Hub, grupos de 1 a 4 ou all para todos. Padrão LRN04")
    parser.add_argument("--diagnostico", action="store_true", help="Investigar filtros sem exportar ou consultar Sheets")
    parser.add_argument("--dev", action="store_true", help="Mostrar navegador e ocorrências no terminal local")
    parser.add_argument("--exportar", action="store_true", help="Usar exportação temporária do SPX em vez da tabela")
    parser.add_argument("--enviar", action="store_true", help="Enviar alertas reais pelo Gmail, uma vez por dia por Driver ID e AT")
    parser.add_argument("--autorizar-gmail", action="store_true", help="Autorizar OAuth no navegador sem executar o monitor")
    parser.add_argument("--senha-app", action="store_true", help="Contingência com --enviar usando BLOCK_MONITOR_GMAIL_APP_PASSWORD em vez de OAuth")
    args = parser.parse_args(argv)
    if args.senha_app and not args.enviar:
        parser.error("--senha-app requer --enviar")
    if args.autorizar_gmail and (args.enviar or args.dev or args.diagnostico or args.exportar):
        parser.error("Use --autorizar-gmail separadamente")
    if args.enviar and (args.dev or args.diagnostico):
        parser.error("--enviar é incompatível com --dev e --diagnostico")
    return args


def main():
    args = argumentos()
    pasta = RAIZ / "logs"
    pasta.mkdir(exist_ok=True)
    caminho = pasta / datetime.now().strftime("monitor_%Y%m%d_%H%M%S_%f.log")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s",
                        handlers=[logging.StreamHandler(), logging.FileHandler(caminho, encoding="utf-8")])
    log.info("Block Monitor v0.2 | logs/%s", caminho.name)
    if args.autorizar_gmail:
        try:
            autorizar()
            return 0
        except Exception as erro:
            registrar_falha(erro, "autorização Gmail")
            log.error("Confira o cliente OAuth, a conexão e o consentimento no navegador.")
            return 1
    if args.senha_app:
        log.warning("Contingência ativa. Autenticação por senha de aplicativo.")
    return executar(args)


if __name__ == "__main__":
    raise SystemExit(main())
