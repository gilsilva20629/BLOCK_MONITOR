"""Leitura local e conferência de ATs. Não grava dados operacionais."""
import csv
import io
import re
from decimal import Decimal
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook


class Falha(Exception):
    """Mensagem segura para o log, sem valores lidos dos arquivos."""


class PrecisaoInsuficiente(Falha):
    """A representação do número não chega até a casa das unidades."""


def ler(arquivo, formato=None):
    arquivo = Path(arquivo)
    formato = formato or arquivo.suffix.lower()
    if formato == ".csv":
        codificacao = "utf-8-sig"
        try:
            with arquivo.open(encoding=codificacao) as entrada:
                while entrada.read(65536):
                    pass
        except UnicodeDecodeError:
            codificacao = "cp1252"
        with arquivo.open(encoding=codificacao, newline="") as entrada:
            separador = csv.Sniffer().sniff(entrada.readline(), delimiters=";,\t")
            entrada.seek(0)
            yield from csv.reader(entrada, separador)
        return
    if formato != ".xlsx":
        raise Falha("Formato esperado: CSV ou XLSX.")
    with arquivo.open("rb") as entrada:
        livro = load_workbook(entrada, read_only=True, data_only=True, keep_links=False)
        try:
            if len(livro.sheetnames) != 1:
                raise Falha("Não foi possível identificar a aba do Excel.")
            yield from livro.active.values
        finally:
            livro.close()


def registros(linhas, campos):
    linhas = iter(linhas)
    cabecalho = next(linhas, None)
    if not cabecalho:
        raise Falha("Arquivo vazio.")
    nomes = [str(c).strip().lower() for c in cabecalho]
    for campo in campos:
        if nomes.count(campo) != 1:
            raise Falha(f"Coluna ausente ou duplicada: {campo}")
    indices = [nomes.index(c) for c in campos]
    for linha in linhas:
        if not any(v is not None and str(v).strip() for v in linha):
            continue
        if len(linha) <= max(indices):
            raise Falha("Linha incompleta no arquivo.")
        yield tuple("" if linha[i] is None else str(linha[i]).strip() for i in indices)


def formato_id(valor):
    if not valor:
        return "vazio"
    if valor == "-":
        return "traço"
    formato = re.sub(r"\d+", "N", valor)
    formato = re.sub(r"[^N.,;:/|+=()\[\] _'\x22-]+", "?", formato)
    return "formato " + formato[:32]


def driver(valor):
    if re.fullmatch(r"\d+(?:[.,]\d+)?[eE]\+?\d{1,2}", valor):
        numero = Decimal(valor.replace(",", "."))
        if numero.as_tuple().exponent > 0:
            raise PrecisaoInsuficiente("Driver ID em notação científica com precisão insuficiente.")
        if numero != numero.to_integral_value():
            raise Falha("Driver ID fracionário.")
        return str(int(numero))
    codigo = re.sub(r"[.,]", "", valor)
    if not codigo.isdigit():
        raise Falha("Driver ID inválido. Confira o formato na origem.")
    return codigo


def ranking(conteudo, detalhado=False):
    linhas = list(csv.reader(io.StringIO(conteudo.decode("utf-8-sig")), strict=True))
    if detalhado:
        ids = {}
        campos = ["driver id", "dias trabalhados", "total ats", "ats ruins"]
        if linhas:
            linhas[0] = ["ATs Ruins" if s.strip().rstrip(":").lower() == "ats < 95% no d0" else s
                         for s in linhas[0]]
        for codigo, dias, total, abaixo in registros(linhas, campos):
            codigo = driver(codigo)
            if not all(n.isdecimal() for n in (dias, total, abaixo)):
                raise Falha("Contagem inválida no histórico da top_10.")
            dados = d, t, a = int(dias), int(total), int(abaixo)
            if not (0 < d <= t and 0 <= a <= t):
                raise Falha("Histórico inconsistente na top_10.")
            if ids.setdefault(codigo, dados) != dados:
                raise Falha("O mesmo Driver ID possui históricos diferentes na top_10.")
    else:
        ids = {driver(i) for i, in registros(linhas, ["driver id"])}
    if not ids:
        raise Falha("TOP_10 sem motoristas.")
    return ids


def chave(valor):
    return re.sub(r"[\s_-]", "", re.sub(r"^\[\d+\]", "", valor)).casefold()


def eh_socorro(veiculo, paradas):
    return all(valor.strip() in ("", "-") for valor in (veiculo, paradas))


def conferir(arquivo, ids, nomes, hoje, total, *, esperado=None, processadas=None,
             pendencias=None, descartes=None, formato=None, socorros=None, detalhes=None, incluir_nome=True):
    linhas = iter(ler(arquivo, formato))
    try:
        return conferir_linhas(linhas, ids, nomes, hoje, total, esperado, processadas,
                                pendencias, descartes, socorros, detalhes, incluir_nome)
    finally:
        if hasattr(linhas, "close"):
            linhas.close()


def conferir_linhas(linhas, ids, nomes, hoje, total, esperado, processadas, pendencias, descartes,
                    socorros=None, detalhes=None, incluir_nome=True):
    vistos, encontrados = set(), []
    estacoes = {chave(n) for n in nomes}
    campos = ["task id", "station name", "driver id", "status"]
    if socorros is not None:
        campos.extend(["planned vehicle type", "number of stops"])
    if detalhes is not None:
        campos.extend(["driver name", "agency"] if incluir_nome else ["agency"])
    atuais, marcadas = set(), set()
    for at, station, codigo, status, *rota in registros(linhas, campos):
        if chave(station) not in estacoes:
            raise Falha("Station divergente. Confira o mapa de Hubs e o arquivo.")
        if not re.fullmatch(r"AT\d{8}[A-Za-z0-9]*", at):
            raise Falha("Task ID fora do formato esperado.")
        if status.casefold() not in ("assigned", "complete"):
            raise Falha("A exportação contém status fora do filtro.")
        if esperado and status.casefold() != esperado.casefold():
            raise Falha("Status do arquivo diferente da consulta.")
        if at in vistos:
            continue
        vistos.add(at)
        if not at.startswith(hoje.strftime("AT%Y%m%d")):
            continue
        if processadas is not None and at in processadas:
            continue
        atuais.add(at)
        if socorros is not None and eh_socorro(*rota[:2]):
            marcadas.add(at)
        try:
            identificador = driver(codigo)
        except PrecisaoInsuficiente:
            # Uma unidade da última casa cobre tanto arredondamento quanto truncamento.
            # O intervalo serve só para descartar, nunca para identificar um motorista.
            numero = Decimal(codigo.replace(",", "."))
            margem = 10 ** numero.as_tuple().exponent
            if descartes is not None and all(abs(int(i)-int(numero)) > margem for i in ids):
                descartes["fora do intervalo"] += 1
                continue
            if pendencias is None:
                raise
            pendencias["precisão insuficiente"] += 1
            continue
        except Falha:
            if pendencias is None:
                raise
            pendencias[formato_id(codigo)] += 1
            continue
        if identificador in ids:
            encontrados.append((at, identificador, status))
            if detalhes is not None:
                detalhes[at] = (rota[-2] if incluir_nome else "", rota[-1], datetime.now())
    if len(vistos) != total:
        raise Falha(f"Divergência de ATs: painel={total}, identificadas={len(vistos)}.")
    if processadas is not None:
        processadas.update(atuais)
    if socorros is not None:
        socorros.update(marcadas)
    return len(atuais), encontrados
