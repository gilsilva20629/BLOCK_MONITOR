"""Diagnóstico dos controles de filtro. Não captura tabela, HTML ou tráfego."""
import json
import logging
import re
import time
from datetime import datetime, timedelta

from playwright.sync_api import Error
from conferencia import Falha


ESTADO = r"""() => {
 const vis = e => !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
 const tipo = e => [e.localName, ...Array.from(e.classList).filter(c => /^(ssc-react-|rc-)[a-z-]+$/.test(c))].join('.');
 const caminho = e => {
   const a = [];
   for(let i=0; e && i<5; i++,e=e.parentElement) a.push(tipo(e));
   return a;
 };
 const controles = [...document.querySelectorAll('span,label,div,button,li,a,i')].filter(
    e=>!e.closest('table,[role=row]') && e.children.length<4 && vis(e)
    && /^(Status|Mais|Menos|Complete|Assigned|Data de Entrega|OK|Confirmar)$/.test(e.textContent.trim()));
 const status = controles.find(e=>e.textContent.trim()==='Status');
 let caixa = status;
 while(caixa && !caixa.querySelector('input,[role=combobox]')) caixa=caixa.parentElement;
 const campos = [...document.querySelectorAll('input')].filter(e=>vis(e) &&
    (/^Data (de início|final)$/.test(e.placeholder) || e.closest('[class*=picker-panel],[class*=date-panel]')));
 return {
    campos:campos.slice(0,10).map(e=>({tipo:e.type,classe:tipo(e),somenteLeitura:e.readOnly,
       preenchido:!!e.value})),
    controles:controles.slice(0,14).map(e=>[e.textContent.trim(),caminho(e)]),
    seletor:caixa && [...caixa.querySelectorAll('input,[role=combobox]')].slice(0,3).map(e=>[vis(e),caminho(e)]),
    selecionados:caixa ? ['Assigned','Complete'].filter(s=>caixa.innerText.includes(s)
        || [...caixa.querySelectorAll('input')].some(i=>i.value===s)) : [],
    foco:tipo(document.activeElement)
 };
}"""


def investigar(p, hoje, pasta, hub):
    pasta.mkdir(exist_ok=True)
    arquivo = pasta / f"{hub}_{datetime.now():%Y%m%d_%H%M%S_%f}.jsonl"
    log = logging.getLogger("monitor")
    log.info("Diagnóstico: %s", arquivo.name)
    carga = []
    falhas = []

    def contar(req):
        if req.resource_type in ("xhr", "fetch"):
            carga.append(1)

    def passo(nome, acao=None):
        inicio = time.perf_counter()
        carga.clear()
        erro = None
        try:
            if acao:
                acao()
        except Error as exc:
            erro = type(exc).__name__
            falhas.append(nome)
        p.wait_for_timeout(550)
        estado = p.evaluate(ESTADO)
        evento = dict(etapa=nome, ms=round((time.perf_counter()-inicio)*1000),
                      erro=erro, requisicoes=len(carga), **estado)
        with arquivo.open("a", encoding="utf-8") as saida:
            print(json.dumps(evento, ensure_ascii=False), file=saida)
        log.info("%s | %s | campos=%d | requisições=%d", nome, erro or "OK",
                 len(estado["campos"]), len(carga))
        return evento

    p.on("request", contar)
    try:
        p.set_default_timeout(3500)
        mais = p.get_by_text("Mais", exact=True).first
        passo("inicial")
        if mais.is_visible():
            passo("expandir", mais.click)
        entrega = p.get_by_text("Data de Entrega", exact=True).first.locator(
            "xpath=ancestor::*[.//input[@placeholder='Data de início']][1]")
        ini = entrega.get_by_placeholder("Data de início", exact=True)
        fim = entrega.get_by_placeholder("Data final", exact=True)
        passo("calendario", ini.click)
        passo("inicio", lambda: ini.fill((hoje-timedelta(days=1)).strftime("%Y/%m/%d 00:00:00")))
        passo("fim", lambda: fim.fill(hoje.strftime("%Y/%m/%d 23:59:59")))
        passo("sair_do_campo", lambda: fim.press("Tab"))
        if mais.is_visible():
            passo("reabrir", mais.click)
        caixa = p.get_by_text("Status", exact=True).first.locator(
            "xpath=ancestor::*[.//input or .//*[@role='combobox']][1]")
        campo = caixa.locator('input:visible, [role="combobox"]:visible').first
        passo("status", campo.click)
        for nome in ("Complete", "Assigned"):
            opcao = p.locator(".ssc-react-select-item-option-content:visible").filter(has_text=re.compile(f"^{nome}$"))
            if not opcao.count():
                passo("abrir_status", campo.click)
            passo(nome, opcao.click)
        final = passo("validacao", lambda: p.keyboard.press("Escape"))
        if falhas:
            raise Falha("Falha nos controles: " + ", ".join(falhas))
        if (ini.input_value() != (hoje-timedelta(days=1)).strftime("%Y/%m/%d 00:00:00")
                or fim.input_value() != hoje.strftime("%Y/%m/%d 23:59:59")):
            raise Falha("O portal alterou o período informado.")
        log.info("Período completo confirmado. Status mantidos: %s", final["selecionados"])
        if final["selecionados"] == ["Assigned"]:
            log.warning("Assigned substituiu Complete. O filtro exige consultas separadas.")
    finally:
        p.remove_listener("request", contar)
        p.set_default_timeout(30000)
