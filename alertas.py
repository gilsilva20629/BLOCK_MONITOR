"""Alertas agrupados por Agency dentro de um Hub."""
import json
from datetime import date
from email.message import EmailMessage

from conferencia import Falha
from destinatarios import selecionar

from gmail_monitor import REMETENTE
AVISO = "Este e-mail foi enviado automaticamente pelo Block Monitor."


def resumo(token, at, codigo, status, socorro, historico, dados):
    dias, total, abaixo = historico
    reutilizacoes = total - dias
    motorista, agencia, detectado = dados

    def texto(valor):
        return " ".join("".join(c for c in valor if c.isprintable()).split()) or "Não informado"

    def percentual(n):
        return f"{n / total:.2%}".replace(".", ",")

    etiqueta = "Tipo de rota: [SOCORRO]\n" if socorro else ""
    return (
        "BLOCK MONITOR — OFENSOR DE PERFORMANCE D0 ESCALADO\n\n"
        f"Hub: {token}\nAT: {at}\n{etiqueta}Status: {status}\nDriver ID: {codigo}\n"
        f"Motorista: {texto(motorista)}\nAgency: {texto(agencia)}\n\n"
        "📊 HISTÓRICO DE PERFORMANCE\n\n"
        f"Dias trabalhados: {dias}\nTotal de ATs: {total}\n"
        f"ATs < 95% no D0: {abaixo}\n% de ATs < 95% no D0: {percentual(abaixo)}\n"
        f"Reutilizações: {reutilizacoes}\n% de reutilização: {percentual(reutilizacoes)}\n\n"
        f"Detectado em: {detectado:%d/%m/%Y %H:%M}"
    )


def notificar(pasta, hoje, hub, ocorrencias, socorros, ids, detalhes, regras, enviar):
    if not ocorrencias:
        return 0, 0
    pasta.mkdir(parents=True, exist_ok=True)
    arquivo = pasta / f"{hoje.isoformat()}.json"
    try:
        registros = json.loads(arquivo.read_text(encoding="utf8")) if arquivo.exists() else []
    except (OSError, ValueError):
        raise Falha("Falha ao ler o histórico de hoje. Confira o JSON e as permissões da pasta.") from None
    if not isinstance(registros, list) or not all(
            isinstance(par, list) and len(par) == 2 and all(isinstance(v, str) for v in par)
            for par in registros):
        raise Falha("Histórico de envios inválido. Confira o arquivo do dia.")
    vistos = set(map(tuple, registros))
    grupos = {}
    sem_destino = 0
    for at, codigo, status in ocorrencias:
        par = (codigo, at)
        if par in vistos:
            continue
        vistos.add(par)
        agencia = detalhes[at][1].strip().casefold()
        if agencia in ("", "-", "all") or not selecionar(regras, hub, agencia):
            sem_destino += 1
            continue
        texto = resumo(hub, at, codigo, status, at in socorros, ids[codigo], detalhes[at])
        grupos.setdefault(agencia, {})[par] = texto

    for agencia, itens in grupos.items():
        mensagem = EmailMessage()
        mensagem["From"] = REMETENTE
        mensagem["Subject"] = "Ofensor escalado."
        mensagem.set_content("\n\n---\n\n".join(itens.values()) + "\n\n" + AVISO)
        if date.today() != hoje:
            raise Falha("A data mudou antes do envio. Repita a consulta.")
        enviar(mensagem, sorted(selecionar(regras, hub, agencia)))
        registros.extend(itens)
        temporario = arquivo.with_suffix(".tmp")
        try:
            temporario.write_text(json.dumps(registros), encoding="utf8")
            temporario.replace(arquivo)
        except OSError:
            raise Falha("E-mail aceito, mas histórico não salvo. Confira antes de repetir.") from None
    return len(grupos), sem_destino


def enviar_senha(mensagem, destinos):
    import os
    import smtplib

    senha = os.environ.get("BLOCK_MONITOR_GMAIL_APP_PASSWORD")
    if not senha:
        raise Falha("Falta a senha de app do Gmail em BLOCK_MONITOR_GMAIL_APP_PASSWORD.")
    try:
        _smtp(mensagem, destinos, senha)
    except smtplib.SMTPAuthenticationError:
        raise Falha("Gmail recusou a autenticação. Confira a senha de aplicativo.") from None
    except (OSError, smtplib.SMTPException):
        raise Falha("Falha SMTP. Confira a conexão e a pasta Enviados antes de repetir.") from None


def _smtp(mensagem, destinos, senha):
    import smtplib
    import ssl
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=30) as smtp:
        smtp.login(REMETENTE, senha)
        recusados = smtp.send_message(mensagem, from_addr=REMETENTE, to_addrs=destinos)
        if recusados:
            raise Falha("Envio parcial. Confira os destinatários antes de repetir o envio.")
