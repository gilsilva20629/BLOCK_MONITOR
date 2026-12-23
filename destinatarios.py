"""Seleção local de destinatários. Não envia mensagens."""
import csv
import io
import re

from conferencia import Falha, chave


def ler_regras(conteudo):
    linhas = csv.reader(io.StringIO(conteudo.decode("utf-8-sig")), strict=True)
    cab = [s.strip().casefold() for s in next(linhas, [])]
    if cab not in (["hub", "agency", "email", "ativo"], ["hub", "agency", "e-mail", "ativo"]):
        raise Falha("Confira a aba Contatos e as colunas A, B, C e E (Hub, Agency, Email, Ativo).")
    regras = set()
    for linha in linhas:
        if not any(s.strip() for s in linha):
            continue
        if len(linha) != 4:
            raise Falha("Linha incompleta na aba Contatos.")
        hub, agency, email, ativo = (s.strip().casefold() for s in linha)
        if ativo != "sim":
            continue
        if not hub or not agency or agency == "-" or not re.fullmatch(
                r"[a-z0-9_+.'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+", email):
            raise Falha("Há uma regra ativa incompleta ou inválida na aba Contatos.")
        regras.add(("all" if hub == "all" else chave(hub), agency, email))
    return regras


def selecionar(regras, hub, agency):
    destino = chave(hub)
    agencia = agency.strip().casefold()
    return {email for h, a, email in regras
            if h in ("all", destino) and a in ("all", agencia)}
