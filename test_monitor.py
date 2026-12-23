import tempfile
import unittest
from collections import Counter
from unittest.mock import Mock, patch
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from conferencia import Falha, conferir, ranking, driver, eh_socorro, conferir_linhas
from monitor_spx import argumentos, ler_top, periodo, registrar_falha
from monitor_spx import mostrar_ocorrencias, observar_fluxo, baixar, monitorar


from destinatarios import ler_regras, selecionar
from monitor_spx import ler_emails


class Contatos(unittest.TestCase):
    cab = b"Hub,Agency,Email,Ativo\n"

    def test_selecao(self):
        regras = ler_regras(self.cab + b"all,all,g@example.org,sim\n"
                            b"LRN04,A,a@example.org,SIM\nLRN04,A,A@example.org,sim\n"
                            b"LRN04,A,inativo@example.org,NAO\n")
        self.assertEqual(selecionar(regras, "LRN04", " a "), {"g@example.org", "a@example.org"})
        self.assertEqual(selecionar(regras, "LRN04", "B"), {"g@example.org"})
        self.assertEqual(selecionar(regras, "LRN03", "A"), {"g@example.org"})

    def test_endereco_incompleto(self):
        with self.assertRaises(Falha):
            ler_regras(self.cab + b"all,all,usuario,sim")

    @patch("monitor_spx.url_planilha", return_value="https://example.org")
    def test_consulta(self, _):
        contexto = Mock()
        obter = contexto.request.get
        resposta = obter.return_value
        resposta.headers = {"content-type": "text/csv"}
        resposta.body.return_value = b"cabecalho errado"
        with self.assertRaises(Falha):
            ler_emails(contexto)
        self.assertEqual(obter.call_count, 1)
        resposta.body.return_value = self.cab
        self.assertEqual(ler_emails(contexto), set())
        for chamada in obter.call_args_list:
            params = chamada.kwargs["params"]
            self.assertEqual(params["sheet"], "Contatos")
            self.assertEqual(params["tq"], "select A,B,C,E")


class Socorro(unittest.TestCase):
    def test_dois_campos(self):
        self.assertTrue(eh_socorro(" - ", ""))
        self.assertTrue(eh_socorro("", "-"))
        self.assertFalse(eh_socorro("MOTO", "-"))
        self.assertFalse(eh_socorro("-", "0"))
        self.assertFalse(eh_socorro("MOTO", "3"))

    def test_contagem_e_cruzamento(self):
        cab = ["Task ID", "Station name", "Driver ID", "Status", "Planned Vehicle Type", "Number of Stops"]
        linhas = [cab, ["AT20261216A", "Teste", "123", "Complete", "-", "-"],
                  ["AT20261216A", "Teste", "999", "Complete", "MOTO", "2"],
                  ["AT20261215B", "Teste", "123", "Complete", "", ""],
                  ["AT20261216C", "Teste", "999", "Complete", "", ""]]
        marcadas = set()
        total, lista = conferir_linhas(linhas, {"123"}, ["Teste"], date(2026,12,16),
                                       3, "Complete", set(), Counter(), None, marcadas)
        self.assertEqual((total,len(lista)), (2,1))
        self.assertEqual(marcadas, {"AT20261216A","AT20261216C"})
        with patch("builtins.print") as saida:
            mostrar_ocorrencias(True, "Teste", lista, marcadas)
            self.assertIn("[SOCORRO]", saida.call_args.args[0])

    def test_coluna_ausente(self):
        with self.assertRaises(Falha):
            conferir_linhas([["Task ID","Station name","Driver ID","Status"]], set(),
                            ["Teste"], date.today(), 0, "Assigned", set(), Counter(), None, set())


class Privacidade(unittest.TestCase):
    def test_sem_exportacao_por_padrao(self):
        self.assertFalse(argumentos([]).exportar)
        self.assertFalse(argumentos(["--dev"]).exportar)
        self.assertTrue(argumentos(["--exportar"]).exportar)

    def test_tabela_paginada(self):
        from monitor_spx import ler_tabela
        from conferencia import conferir_linhas
        pagina = Mock()
        tabela = pagina.locator.return_value.filter.return_value
        tabela.evaluate.side_effect = [
            [["AT20261215A", "Teste", "123", "Complete"]],
            [["AT20261216B", "Teste", "123", "Complete"]]]
        with patch("monitor_spx.expect"):
            resultado = conferir_linhas(ler_tabela(pagina, 2), {"123"}, ["Teste"],
                                        date(2026, 12, 16), 2, "Complete", set(), Counter(), None)
        self.assertEqual(resultado, (1, [("AT20261216B", "123", "Complete")]))
        pagina.locator.return_value.click.assert_called_once()

    def test_interceptacao(self):
        ctx, rota, fluxos = Mock(), Mock(), Counter()
        monitorar(ctx, fluxos)
        filtrar = ctx.route.call_args.args[1]
        rota.request.url = "http://spx.shopee.com.br/"
        filtrar(rota)
        rota.abort.assert_called_once_with("blockedbyclient")
        rota.request.url = "https://spx.shopee.com.br.exemplo.invalid/"
        filtrar(rota)
        self.assertEqual(rota.abort.call_count, 2)
        rota.request.url = "https://spx.shopee.com.br/"
        filtrar(rota)
        rota.continue_.assert_called_once()
        ctx.on.call_args.args[1](Mock(url="http://privado.invalid/?id=123", method="POST",
                                     resource_type="xhr"))
        self.assertEqual(fluxos["HTTP bloqueado"], 1)
        self.assertNotIn("privado", str(fluxos))
        self.assertNotIn("123", str(fluxos))

    @patch("builtins.print")
    def test_terminal(self, imprimir):
        dados = [("AT_EXEMPLO", "123", "Complete")]
        mostrar_ocorrencias(argumentos([]).dev, "TESTE", dados)
        imprimir.assert_not_called()
        mostrar_ocorrencias(argumentos(["--dev"]).dev, "TESTE", dados)
        imprimir.assert_called_once()

    def test_contagens(self):
        contagens = Counter()
        for host in ["https://spx.shopee.com.br", "https://docs.google.com",
                     "https://spx.shopee.com.br.exemplo.invalid", "http://exemplo.invalid"]:
            observar_fluxo(contagens, Mock(url=host+"/privado?chave=teste"))
        self.assertEqual(contagens, {"SPX":1, "Sheets ou login Google":1,
                                    "outros destinos":1, "sem TLS":1})

    def test_apagar_download_apos_falha(self):
        from unittest.mock import MagicMock
        from datetime import datetime
        pagina = MagicMock()
        titulo = pagina.get_by_text.return_value
        item = MagicMock()
        titulo.all.return_value = [item]
        bloco = item.locator.return_value
        inicio = datetime.now().replace(microsecond=0)
        bloco.inner_text.return_value = inicio.isoformat(sep=" ")
        bloco.get_by_text.return_value.count.return_value = 1
        bloco.count.return_value = 1
        download = pagina.expect_download.return_value.__enter__.return_value.value
        download.suggested_filename = "teste.csv"
        with self.assertRaises(ValueError):
            with baixar(pagina, inicio):
                raise ValueError("falha de leitura")
        download.delete.assert_called_once()
        download.save_as.assert_not_called()


class Consultas(unittest.TestCase):
    def test_intervalo_nunca_confirma_por_aproximacao(self):
        dados = [["Task ID", "Station name", "Driver ID", "Status"],
                 ["AT20261216A", "Teste", "1.23456E+06", "Assigned"]]
        for codigo, pendente in [("1234560", 1), ("1234570", 1), ("1234571", 0)]:
            pendencias, descartes = Counter(), Counter()
            with patch("conferencia.ler", return_value=dados):
                _, achados = conferir(None, {codigo}, ["Teste"], date(2026, 12, 16), 1,
                                      pendencias=pendencias, descartes=descartes)
            self.assertFalse(achados)
            self.assertEqual(sum(pendencias.values()), pendente)
            self.assertEqual(sum(descartes.values()), 1-pendente)

    def test_notacao_cientifica(self):
        self.assertEqual(driver("1.234567E+06"), "1234567")
        self.assertEqual(driver("1,2345670e+6"), "1234567")
        for invalido in ("1.23456E+06", "1.2345678E+06"):
            with self.assertRaises(Falha):
                driver(invalido)

    def test_parcial_sem_id(self):
        dados = [["Task ID", "Station name", "Driver ID", "Status"],
                 ["AT20261216A", "Teste", "", "Complete"],
                 ["AT20261216A", "Teste", "123", "Complete"],
                 ["AT20261216B", "Teste", "-", "Complete"],
                 ["AT20261216C", "Teste", "123", "Complete"]]
        pendencias = Counter()
        with patch("conferencia.ler", return_value=dados):
            total, resultado = conferir(None, {"123"}, ["Teste"], date(2026, 12, 16),
                                        3, esperado="Complete", pendencias=pendencias)
        self.assertEqual(total, 3)
        self.assertEqual(resultado, [("AT20261216C", "123", "Complete")])
        self.assertEqual(pendencias, {"vazio": 1, "traço": 1})

    def test_periodo(self):
        self.assertEqual(periodo(date(2027, 1, 1)),
                         ("2026/12/31 00:00:00", "2027/01/01 23:59:59"))

    def test_primeira_at_entre_consultas(self):
        vistos = set()
        for status, esperado in [("Complete", 1), ("Assigned", 0)]:
            dados = [["Task ID", "Station name", "Driver ID", "Status"],
                     ["AT20261216XYZ", "Teste", "123", status]]
            with patch("conferencia.ler", return_value=dados):
                total, resultado = conferir(None, {"123"}, ["Teste"], date(2026, 12, 16),
                                            1, esperado=status, processadas=vistos)
                self.assertEqual((total, len(resultado)), (esperado, esperado))

    def test_status_incorreto(self):
        dados = [["Task ID", "Station name", "Driver ID", "Status"],
                 ["AT20261216XYZ", "Teste", "123", "Assigned"]]
        with patch("conferencia.ler", return_value=dados), self.assertRaises(Falha):
            conferir(None, {"123"}, ["Teste"], date(2026, 12, 16), 1, esperado="Complete")


class Sheets(unittest.TestCase):
    def test_padrao(self):
        self.assertEqual(argumentos([]).hubs, ["LRN04"])
        self.assertEqual(argumentos(["--hubs", "all"]).hubs, ["all"])
        self.assertFalse(hasattr(argumentos([]), "top"))

    def setUp(self):
        self.ctx = Mock()
        self.csv = Mock(ok=True, headers={"content-type": "text/csv; charset=utf-8"})
        self.csv.body.return_value = b'Hub,Driver ID\nTeste,1.234\nOutro,1234\n'
        self.negado = Mock(ok=False, status=403, headers={})

    def test_sheets(self):
        self.ctx.request.get.return_value = self.csv
        self.assertEqual(ler_top(self.ctx), {"1234"})
        self.assertEqual(self.ctx.request.get.call_args.kwargs["params"]["sheet"], "top_10")
        self.assertEqual(self.ctx.request.get.call_args.kwargs["params"]["range"], "B:B")
        self.csv.dispose.assert_called_once()

    @patch("monitor_spx.aguardar_login")
    def test_login(self, aguardar):
        self.ctx.request.get.side_effect = [self.negado, self.csv]
        self.assertEqual(ler_top(self.ctx), {"1234"})
        aguardar.assert_called_once()

    def test_sem_acesso(self):
        self.ctx.request.get.return_value = self.negado
        with self.assertRaises(Falha):
            ler_top(self.ctx, interativo=False)

    def test_top_vazio(self):
        with self.assertRaises(Falha):
            ranking(b"Hub,Driver ID\n")


class Teste(unittest.TestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.path = Path(pasta.name)
        self.csv = self.path / "ats.csv"
        self.csv.write_text(
            "Task ID;Station name;Status;Driver ID\n"
            "AT20261216ABC;Hub Teste;Assigned;1234\n"
            "AT20261216ABC;Hub Teste;Complete;999\n"
            "AT20261215XYZ;Hub Teste;Complete;1234\n"
            "AT20261216DEF;Hub Teste;Complete;777\n", encoding="utf-8-sig")

    def conferir(self, arquivo, total=3):
        return conferir(arquivo, {"1234"}, ["Hub Teste"], date(2026, 12, 16), total)

    def test_csv(self):
        self.assertEqual(self.conferir(self.csv), (2, [("AT20261216ABC", "1234", "Assigned")]))

    def test_excel(self):
        xlsx = self.path / "dados.xlsx"
        livro = Workbook()
        livro.active.append(["Task ID", "Station name", "Status", "Driver ID"])
        livro.active.append(["AT20261216A", "Hub Teste", "Complete", 1234])
        livro.save(xlsx)
        self.assertEqual(self.conferir(xlsx, 1), (1, [("AT20261216A", "1234", "Complete")]))

    def test_total_divergente(self):
        with self.assertRaises(Falha):
            self.conferir(self.csv, 4)

    def test_hub_errado(self):
        with self.assertRaises(Falha):
            conferir(self.csv, {"1234"}, ["Outro"], date.today(), 3)

    def test_log(self):
        with self.assertLogs("monitor") as log:
            try:
                raise ValueError("DADO_PRIVADO")
            except ValueError as erro:
                registrar_falha(erro, "teste")
        self.assertNotIn("DADO_PRIVADO", str(log.output))
        self.assertIn("INCONCLUSIVO", str(log.output))

class Alertas(unittest.TestCase):
    def setUp(self):
        from datetime import datetime
        self.hoje = date.today()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.pasta = Path(self.tmp.name)
        self.enviar = Mock()
        self.detalhes = {at: ("Nome", agency, datetime.now())
                         for at, agency in [("AT1", "A"), ("AT2", "a"), ("AT3", "B")]}
        self.regras = ler_regras(Contatos.cab + b"LRN04,A,a@example.org,sim\nLRN04,B,b@example.org,sim")

    def rodar(self, *pares):
        from alertas import notificar
        return notificar(self.pasta, self.hoje, "LRN04",
                         [(at, codigo, "Assigned") for at, codigo in pares],
                         {"AT1"}, {"1": (2, 3, 1), "2": (1, 1, 0)},
                         self.detalhes, self.regras, self.enviar)

    def test_grupos_e_historico(self):
        anterior = self.pasta / "2020-01-01.json"
        anterior.write_text('[["1","AT1"]]')
        self.assertEqual(self.rodar(("AT1","1"), ("AT2","1"), ("AT3","2")), (2, 0))
        mensagem, destinos = self.enviar.call_args_list[0].args
        self.assertEqual(destinos, ["a@example.org"])
        self.assertEqual(mensagem["Subject"], "Ofensor escalado.")
        texto = mensagem.get_content()
        self.assertIn("[SOCORRO]", texto)
        self.assertIn("AT2", texto)
        self.assertNotIn("AT3", texto)
        self.assertEqual(texto.count("enviado automaticamente"), 1)
        self.assertEqual(self.rodar(("AT1","1")), (0, 0))
        self.assertEqual(self.rodar(("AT1","2")), (1, 0))
        self.assertEqual(anterior.read_text(), '[["1","AT1"]]')

    def test_falha_segundo_grupo(self):
        self.enviar.side_effect = [None, OSError(), None]
        with self.assertRaises(OSError):
            self.rodar(("AT1","1"), ("AT3","2"))
        self.assertEqual(self.rodar(("AT1","1"), ("AT3","2")), (1, 0))
        self.assertEqual(self.enviar.call_args.args[1], ["b@example.org"])

    def test_sem_envio(self):
        self.assertFalse(argumentos([]).enviar)
        self.assertEqual(self.rodar(), (0, 0))
        self.regras.clear()
        self.assertEqual(self.rodar(("AT1","1")), (0, 1))
        self.enviar.assert_not_called()
        self.assertFalse(list(self.pasta.iterdir()))

    @patch.dict("os.environ", {"BLOCK_MONITOR_GMAIL_APP_PASSWORD": "teste"})
    @patch("smtplib.SMTP_SSL")
    def test_gmail_simulado(self, cliente):
        from alertas import enviar_senha
        smtp = cliente.return_value.__enter__.return_value
        self.enviar = enviar_senha
        smtp.send_message.return_value = {"a@example.org": (550, b"erro")}
        with self.assertRaises(Falha):
            self.rodar(("AT1","1"))
        smtp.send_message.return_value = {}
        self.assertEqual(self.rodar(("AT1","1")), (1, 0))
        self.assertEqual(smtp.send_message.call_args.kwargs["to_addrs"], ["a@example.org"])

    @patch("gmail_monitor.requests.post")
    @patch("gmail_monitor.requests.get")
    @patch("gmail_monitor.Credentials.from_authorized_user_file")
    @patch("gmail_monitor.TOKEN")
    def test_oauth(self, token, carregar, conta, envio):
        from gmail_monitor import enviar_gmail, REMETENTE
        self.enviar = enviar_gmail
        self.assertFalse(argumentos(["--enviar"]).senha_app)
        self.assertTrue(argumentos(["--enviar","--senha-app"]).senha_app)
        token.is_file.return_value = False
        with self.assertRaisesRegex(Falha, "autorizar-gmail"):
            self.rodar(("AT1","1"))
        token.is_file.return_value = True
        carregar.return_value.token = "teste"
        conta.return_value.status_code = 200
        conta.return_value.json.return_value = {"email": "outra@example.org"}
        with self.assertRaisesRegex(Falha, "incorreta"):
            self.rodar(("AT1","1"))
        envio.assert_not_called()
        conta.return_value.json.return_value = {"email": REMETENTE}
        envio.return_value.status_code = 403
        with self.assertRaisesRegex(Falha, "403"):
            self.rodar(("AT1","1"))
        envio.return_value.status_code = 200
        self.assertEqual(self.rodar(("AT1","1")), (1,0))
        self.assertEqual(self.rodar(("AT1","1")), (0,0))
        self.assertEqual(envio.call_count, 2)
