"""Autorização local e envio pela API do Gmail."""
import base64
import json
import logging
from pathlib import Path

import requests
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow

from conferencia import Falha

DADOS = Path(__file__).resolve().parent / "dados"
REMETENTE = (DADOS / "remetente.txt").read_text(encoding="utf-8-sig").strip().casefold()
CLIENTE = DADOS / "gmail_cliente.json"
TOKEN = DADOS / "gmail_token.json"
ESCOPOS = ["https://www.googleapis.com/auth/gmail.send",
           "https://www.googleapis.com/auth/userinfo.email", "openid"]
log = logging.getLogger("monitor")


def salvar(cred):
    tmp = TOKEN.with_suffix(".tmp")
    tmp.write_text(cred.to_json(), encoding="utf8")
    tmp.replace(TOKEN)


def validar_conta(cred):
    resposta = requests.get("https://www.googleapis.com/oauth2/v2/userinfo",
                            headers={"Authorization": "Bearer " + cred.token}, timeout=20,
                            allow_redirects=False)
    if resposta.status_code != 200:
        raise Falha(f"Google HTTP {resposta.status_code}. Confira o acesso e repita --autorizar-gmail.")
    if resposta.json().get("email", "").casefold() != REMETENTE:
        raise Falha("Conta incorreta. Repita --autorizar-gmail com a conta remetente.")


def autorizar():
    if not CLIENTE.is_file():
        raise Falha("Falta dados/gmail_cliente.json. Use o cliente OAuth do Google para computador.")
    config = json.loads(CLIENTE.read_text(encoding="utf8")).get("installed", {})
    if (config.get("auth_uri") != "https://accounts.google.com/o/oauth2/auth"
            or config.get("token_uri") != "https://oauth2.googleapis.com/token"):
        raise Falha("Confira o arquivo OAuth para computador em dados/gmail_cliente.json.")
    fluxo = InstalledAppFlow.from_client_config({"installed": config}, ESCOPOS)
    # O servidor de retorno recebe um código temporário na URL.
    logging.getLogger("google_auth_oauthlib.flow").disabled = True
    cred = fluxo.run_local_server(port=0, prompt="consent", login_hint=REMETENTE,
        authorization_prompt_message="Conclua a autorização no navegador.",
        success_message="Volte ao terminal para conferir o resultado.", timeout_seconds=180)
    if not cred.refresh_token:
        raise Falha("Autorização incompleta. Repita --autorizar-gmail.")
    validar_conta(cred)
    salvar(cred)
    log.info("Gmail autorizado. Nenhum e-mail enviado.")


def enviar_gmail(mensagem, destinos):
    if not TOKEN.is_file():
        raise Falha("Gmail sem autorização. Execute python monitor_spx.py --autorizar-gmail.")
    try:
        cred = Credentials.from_authorized_user_file(str(TOKEN), ESCOPOS)
        if not cred.valid:
            cred.refresh(Request())
            salvar(cred)
        validar_conta(cred)
    except Falha:
        raise
    except Exception as erro:
        raise Falha(f"OAuth indisponível ({type(erro).__name__}). Confira a conexão e repita --autorizar-gmail.") from None
    mensagem["Bcc"] = ", ".join(destinos)
    raw = base64.urlsafe_b64encode(mensagem.as_bytes()).decode("ascii")
    try:
        resposta = requests.post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={"Authorization": "Bearer " + cred.token}, json={"raw": raw},
            timeout=30, allow_redirects=False)
    except requests.RequestException:
        raise Falha("Gmail sem confirmação. Confira a pasta Enviados antes de repetir.") from None
    if resposta.status_code != 200:
        dica = {401: "Repita --autorizar-gmail.", 403: "Confira a API Gmail e as permissões da conta.",
                429: "Limite de envio atingido. Aguarde."}
        raise Falha(f"Gmail HTTP {resposta.status_code}. " + dica.get(
            resposta.status_code, "Confira a pasta Enviados antes de repetir."))
