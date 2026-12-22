"""Testes do gerador da prancha: geometria, regra do ✓, casos não suportados e determinismo."""

from __future__ import annotations

import copy
import io
import re

import pytest
from pypdf import PdfReader
from apoio import entrada_json
from cenarios import DAH_585, PROTECOES, QUATRO_MPPT, SOLIS_7K, cenarios, documento, inversor, latlon_da_entrada, projeto
from checagem_prancha import fora_da_area, sobreposicoes

from calculo import calcular
from contrato import DocumentoPrancha, EntradaCalculo, PedidoPrancha, assinatura_documento
from prancha import PranchaIndisponivel, gerar_prancha
from prancha.modelo import montar_modelo, nome_arquivo
from prancha.secoes.quadro_carimbo import CHECK, agrupar, celula_valor, linhas_quadro

TODOS = {**cenarios(), "caso1": entrada_json("caso1"), "caso2": entrada_json("caso2")}


def gerar(entrada: dict, revisao=None):
    return gerar_prancha(EntradaCalculo.model_validate(entrada), DocumentoPrancha.model_validate(documento(revisao, entrada=entrada)))


@pytest.mark.parametrize("nome", sorted(TODOS))
def test_sem_textos_sobrepostos_nem_fora_da_area(nome):
    p = gerar(TODOS[nome])
    assert p.pdf.startswith(b"%PDF")
    assert sobreposicoes(p.registro) == []
    assert fora_da_area(p.registro) == []


@pytest.mark.parametrize("n", [4, 6, 9, 12, 14, 16, 18, 22])
@pytest.mark.parametrize("n_inv", [1, 2, 3, 4, 6])
def test_strings_de_varios_tamanhos(n, n_inv):
    p = gerar(projeto([inversor(SOLIS_7K, [n, n]) for _ in range(n_inv)], disjuntor=200))
    assert sobreposicoes(p.registro) == []
    assert fora_da_area(p.registro) == []
    textos = [t.conteudo for t in p.registro.textos()]
    # Numeração contínua dos módulos: o último aparece sempre (mesmo na string resumida).
    assert f"M{2 * n * n_inv}" in textos


def test_nunca_escreve_erro_nem_atencao():
    # Caso 2 tem 3 erros e 7 atenções no motor; a prancha não os escreve.
    p = gerar(TODOS["caso2"])
    assert p.resultado["contagem"]["erro"] > 0
    for t in p.registro.textos():
        assert not re.search(r"\b(ERRO|ATENÇÃO|Erro|Atenção)\b", t.conteudo), t.conteudo


def _celulas(entrada: dict) -> dict[str, list[str]]:
    e = EntradaCalculo.model_validate(entrada)
    m = montar_modelo(e, calcular(e), DocumentoPrancha.model_validate(documento()))
    grupos = agrupar(m)
    return {ln.parametro: [celula_valor(m, ln, g) for g in grupos] for ln in linhas_quadro(m)}


def test_check_so_nos_itens_aprovados_caso2():
    c = _celulas(TODOS["caso2"])
    # Colunas: [INV-1 e INV-2 existentes, INV-3 ampliação]
    assert len(c["Módulo"]) == 2
    # Voc a 0 °C = 548,3 V ≤ 550 V: ATENÇÃO no painel (margem pequena), mas atende o limite: ✓.
    assert all(CHECK in v for v in c["Voc da string a 0 °C"])
    # Relação 1,67 dentro da potência CC máx. do fabricante (atenção) e 1,17 (ok): ambas com ✓.
    assert c["Relação CC/CA"] == [f"1,67  {CHECK}", f"1,17  {CHECK}"]
    # Cabo CA existente de 6 mm² com disjuntor de 50 A é ERRO: sem ✓; o novo tem ✓.
    assert CHECK not in c["Condutores CA"][0] and CHECK in c["Condutores CA"][1]
    # Não conferidos por falta de dado no Solis 10 kW (INV-3): potência CC máx. e tensão de partida: sem ✓.
    assert CHECK in c["Potência CC / CA"][0] and CHECK not in c["Potência CC / CA"][1]
    assert CHECK in c["Vmp a 25 / 70 / 0 °C (célula)"][0] and CHECK not in c["Vmp a 25 / 70 / 0 °C (célula)"][1]
    # Itens descritivos nunca têm ✓.
    assert all(CHECK not in v for v in c["Módulo"] + c["Inversor"] + c["Voc da string a 25 °C"])


def test_check_exige_valores_preenchidos():
    c = _celulas(TODOS["dados_faltando"])
    assert "—" in c["Disjuntor CC / DPS CC"][0] and CHECK not in c["Disjuntor CC / DPS CC"][0]
    assert CHECK not in c["Corrente CA / disjuntor CA"][0]
    assert CHECK in c["DPS CA"][0]


def test_agrupa_inversores_identicos():
    c = _celulas(TODOS["3inv_novo"])
    assert len(c["Módulo"]) == 2  # dois Solis 7K iguais + um Hypontech


def _com_ids(e: dict) -> dict:
    for k, inv in enumerate(e["dados"]["inversores"]):
        inv["id"] = f"inv-{k}"
        for mi, mp in enumerate(inv["mppts"]):
            for j, s in enumerate(mp["strings"]):
                s["id"] = f"s{k}-{mi}-{j}"
    return e


@pytest.mark.parametrize(
    "montar, trecho",
    [
        (lambda: projeto([inversor(SOLIS_7K, [10, 10]) for _ in range(7)], disjuntor=400), "mais de 6 inversores"),
        (lambda: projeto([inversor(QUATRO_MPPT, [10, 10, 10, 10, 10])]), "mais de 4 MPPTs em uso"),
        (lambda: projeto([inversor(QUATRO_MPPT, [[10, 10, 10, 10]])]), "mais de 3 strings em paralelo no mesmo MPPT"),
        (lambda: projeto([inversor(QUATRO_MPPT, [[10, 10], [10, 10], [10, 10], 10])]), "mais de 6 strings"),
    ],
)
def test_alem_do_que_o_desenho_comporta_da_erro_claro(montar, trecho):
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(_com_ids(montar()))
    assert ex.value.tipo == "nao_suportado"
    assert trecho in ex.value.mensagem


def _textos(p, regiao=None, pagina=None):
    return [t.conteudo for t in p.registro.textos() if (regiao is None or t.regiao == regiao) and (pagina is None or t.pagina == pagina)]


def test_strings_em_paralelo_unidas_antes_da_string_box():
    p = gerar(TODOS["paralelo_growatt"])
    mf = _textos(p, "multifilar")
    assert "STRING 1" in mf and "STRINGS 2 e 3" in mf
    # Um disjuntor CC por MPPT (não por string): Q1 e Q2 na string box, Q3 no QDCA.
    assert any(t.startswith("Q1/Q2: disj. CC bipolar") for t in mf)
    assert "Q3" in mf and "Q4" not in mf
    assert "Imp 2×13,41 A" in mf
    uni = " ".join(_textos(p, "unifilar"))
    assert "2 em paralelo no MPPT2" in uni
    quadro = " ".join(_textos(p, "quadro"))
    assert "3 strings × 9 (1 no MPPT1, 2 no MPPT2)" in quadro
    # (2 − 1) × 14,15 A ≤ 25 A: sem proteção por string; o disjuntor de 40 A por MPPT ganha ✓.
    assert "sem proteção por string" in quadro and "FS1" not in mf
    c = _celulas(TODOS["paralelo_growatt"])
    assert c["Disjuntor CC / DPS CC"][0].startswith("40 A") and CHECK in c["Disjuntor CC / DPS CC"][0]


def test_tres_strings_em_paralelo_com_protecao_por_string():
    p = gerar(TODOS["paralelo_3_jinko"])
    assert p.resultado["inversores"][0]["protecoes"]["protecaoStringA"]["adotado"] == 25
    mf = _textos(p, "multifilar")
    # Padrão: um fusível em cada polo de cada string do paralelo (FS1+ e FS1− a FS3+ e FS3−).
    assert {"FS1+", "FS1−", "FS2+", "FS2−", "FS3+", "FS3−"} <= set(mf) and "FS4+" not in mf
    assert "FS1+/− a FS3+/− (nas strings, polos + e −): fusível gPV 25 A – 1000 Vcc" in mf
    assert "FS1+/− a FS3+/− gPV 25 A" in _textos(p, "unifilar")
    quadro = " ".join(_textos(p, "quadro"))
    assert "(Sp−1)·1,25·Isc > fusível (25 A) → fusível por string (+ e −), 1,5·Isc < In < 2,4·Isc" in quadro
    c = _celulas(TODOS["paralelo_3_jinko"])
    assert "(string 25 A)" in c["Disjuntor CC / DPS CC"][0] and CHECK in c["Disjuntor CC / DPS CC"][0]
    # Cabo da junção ao inversor: 10 mm² (Iz 75 A) para o disjuntor de 63 A.
    assert c["Cabo CC da junção ao inversor"][0] == f"10 mm²: Iz 75 A / disj. 63 A  {CHECK}"
    assert any("da junção ao inversor: 10 mm²" in t for t in mf)
    assert "6 mm² / 10 mm²" in _textos(p, "unifilar")


def test_protecao_por_string_so_no_positivo_quando_configurado():
    e = copy.deepcopy(TODOS["paralelo_3_jinko"])
    e["regras"] = {"protecaoStringPolos": "positivo"}
    mf = _textos(gerar(e), "multifilar")
    assert {"FS1", "FS2", "FS3"} <= set(mf) and "FS1−" not in mf
    assert "FS1 a FS3 (nas strings): fusível gPV 25 A – 1000 Vcc" in mf


def test_cabo_da_juncao_sem_secao_trava_a_emissao():
    from prancha.faltas import faltas_explicitas

    e = copy.deepcopy(TODOS["paralelo_3_jinko"])
    e["dados"]["inversores"][0]["protecoes"]["disjuntorCcA"] = 200  # nenhum cabo até 35 mm² protegido
    en = EntradaCalculo.model_validate(e)
    m = montar_modelo(en, calcular(en), DocumentoPrancha.model_validate(documento()))
    assert "INV-1 – Cabos: cabo CC depois da junção das strings" in faltas_explicitas(m)


def test_protecao_por_string_obrigatoria_trava_a_emissao():
    from prancha.faltas import faltas_explicitas

    e = copy.deepcopy(TODOS["paralelo_3_jinko"])
    e["dados"]["inversores"][0]["protecoes"]["protecaoStringA"] = None
    # Sem valor que caiba na faixa (fusível do módulo abaixo de 1,5 × Isc) não há sugestão.
    next(m for m in e["equipamentos"]["modulos"] if m["modelo"].startswith("JKM"))["fusivelMaxA"] = 20
    en = EntradaCalculo.model_validate(e)
    m = montar_modelo(en, calcular(en), DocumentoPrancha.model_validate(documento()))
    assert "INV-1 – Proteções: proteção por string (fusível gPV)" in faltas_explicitas(m)


def test_trifasico_desenha_f3_e_disjuntor_tripolar():
    p = gerar(TODOS["trifasico_misto"])
    mf = _textos(p, "multifilar")
    assert "F3" in mf and "L3" in mf
    assert any("disj. tripolar" in t for t in mf)
    assert any("trifásico (3F+N)" in t for t in mf)
    assert any(t.startswith("Inversor–QDCA–QDG: 4 × Cu") for t in mf)
    assert "Fase F3" in _textos(p, "legenda")
    uni = _textos(p, "unifilar")
    assert "3F+N+PE" in uni and "3F + N" in uni
    assert any("INV-1: trifásico 220 V em F1, F2, F3 e N" in t for t in uni)
    notas = " ".join(_textos(p, "notas"))
    assert "três fases e neutro" in notas
    assert any("Ligação trifásica 127/220 V" in t for t in mf)


@pytest.mark.parametrize(
    "fases, falta",
    [(["F1", "F2", "N"], "inversor trifásico exige as fases F1, F2 e F3"), (["F1", "F2", "F3", "N"], "não existem na ligação do padrão")],
)
def test_fases_incompativeis_nao_geram(fases, falta):
    e = TODOS["trifasico_1inv"]
    e = copy.deepcopy(e)
    e["dados"]["inversores"][0]["fases"] = fases
    if "F3" in fases:
        e["dados"]["padrao"]["ligacao"] = "bifasica"
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(e)
    assert ex.value.tipo == "dados_incompletos" and falta in ex.value.mensagem


@pytest.mark.parametrize("nome", ["mureta_aereo", "mureta_subterraneo"])
def test_padrao_em_mureta(nome):
    p = gerar(TODOS[nome])
    pd = _textos(p, "padrao")
    assert "em mureta – sem escala" in pd
    assert "Mureta de alvenaria com a caixa de medição embutida" in pd
    assert "Poste particular" not in pd
    assert ("Pontalete de aço galvanizado fixado na mureta" in pd) == (nome == "mureta_aereo")
    assert any("em mureta" in t for t in _textos(p, "multifilar"))


@pytest.mark.parametrize("nome, por_folha", [("4inv_novo", (2, 2)), ("5inv_ampliacao", (3, 2)), ("6inv_trifasico_misto", (3, 3))])
def test_mais_de_3_inversores_em_duas_folhas(nome, por_folha):
    p = gerar(TODOS[nome])
    assert p.folhas == 2
    assert len(PdfReader(io.BytesIO(p.pdf)).pages) == 2
    n = sum(por_folha)
    for folha, qtd in ((1, por_folha[0]), (2, por_folha[1])):
        mf = _textos(p, "multifilar", folha)
        rotulos = [f"INV-{i}" for i in range(1, n + 1) if any(t.startswith(f"INV-{i}  ") for t in mf)]
        primeiro = 1 if folha == 1 else por_folha[0] + 1
        assert rotulos == [f"INV-{i}" for i in range(primeiro, primeiro + qtd)]
        assert f"{folha:02d}/02" in _textos(p, "carimbo", folha)
        outra = "02/02" if folha == 1 else "01/02"
        assert any(t.endswith(f"ver folha {outra}") for t in mf)
    # Numeração dos módulos contínua entre as folhas.
    total = sum(sum(s["modulosEmSerie"] for mp in i["mppts"] for s in mp["strings"]) for i in TODOS[nome]["dados"]["inversores"])
    assert f"M{total}" in _textos(p, "multifilar", 2) and "M1" in _textos(p, "multifilar", 1)


def test_dados_incompletos():
    e = projeto([inversor(SOLIS_7K, [10, 10])])
    e["dados"]["inversores"][0]["equipamentoId"] = None
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(e)
    assert ex.value.tipo == "dados_incompletos"
    assert "INV-1" in ex.value.mensagem

    e = projeto([inversor(SOLIS_7K, [10, 10])])
    e["dados"]["inversores"][0]["mppts"] = [{"strings": []}, {"strings": []}]
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(e)
    assert "inclua ao menos uma string" in ex.value.mensagem


def test_valor_ausente_vira_traco_e_nao_e_inventado():
    e = projeto([inversor(SOLIS_7K, [10, 10], protecoes={**PROTECOES, "dpsCcInKa": None})])
    p = gerar(e)
    textos = " ".join(t.conteudo for t in p.registro.textos())
    assert "DPS CC 1000 Vcc – In — kA / Imáx 40 kA" not in textos  # sem unidade solta
    assert "In — / Imáx 40 kA" in textos


def test_deterministico_e_revisao_no_carimbo():
    a = gerar(TODOS["caso2"], "R00")
    b = gerar(TODOS["caso2"], "R00")
    assert a.sha256 == b.sha256 and a.pdf == b.pdf
    textos = [t.conteudo for t in a.registro.textos()]
    assert "R00" in textos and not any("PRÉVIA" in t for t in textos)
    previa = [t.conteudo for t in gerar(TODOS["caso2"]).registro.textos()]
    assert "PRÉVIA" in previa


def test_nome_do_arquivo():
    e = EntradaCalculo.model_validate(TODOS["caso2"])
    assert nome_arquivo(e.dados) == "PROJETO_UFV_CLIENTE_TESTE_2_UC6-20760-5.pdf"
    e.dados.uc.titular = "José D'Ávila  Filho"
    e.dados.uc.numero_uc = "1.234/5"
    assert nome_arquivo(e.dados) == "PROJETO_UFV_JOSE_D_AVILA_FILHO_UC1234-5.pdf"


def test_latlon_que_nao_corresponde_a_utm_e_recusada():
    # Caso 7.2 (UTM 21 S 605330 / 8272098 ≈ −15,62684 / −56,01737) com a lat/long do caso 2.
    with pytest.raises(PranchaIndisponivel) as exc:
        gerar_prancha(EntradaCalculo.model_validate(TODOS["caso1"]), DocumentoPrancha.model_validate(documento()))
    assert exc.value.tipo == "coordenadas_divergentes" and "−15,62684; −56,01737" in str(exc.value)
    # A ~5 m do ponto da UTM ainda passa; a ~15 m, não.
    lat, lon = latlon_da_entrada(TODOS["caso1"])
    for desvio_m, aceita in ((5, True), (15, False)):
        doc = {**documento(entrada=TODOS["caso1"]), "latitude": lat + desvio_m / 110_600}
        try:
            gerar_prancha(EntradaCalculo.model_validate(TODOS["caso1"]), DocumentoPrancha.model_validate(doc))
            assert aceita
        except PranchaIndisponivel as e:
            assert not aceita and e.tipo == "coordenadas_divergentes"
    assert lon == pytest.approx(-56.01737, abs=1e-5) and lat == pytest.approx(-15.62684, abs=1e-5)


def test_utm_para_latlon_igual_ao_proj4_da_tela():
    from prancha.geo import utm_para_latlon

    # Valores do proj4 (lib/projetoFv/geo.ts) para os mesmos pontos, inclusive nas bordas do fuso.
    for fuso, e, n, lat, lon in ((21, 605330, 8272098, -15.626835274, -56.017374465),
                                 (21, 427807.56, 8353324.79, -14.893679480, -57.671167029),
                                 (21, 166000, 8500000, -13.549385140, -60.085599208),
                                 (21, 833000, 8100000, -17.160536848, -53.870188939)):
        assert utm_para_latlon(fuso, e, n) == pytest.approx((lat, lon), abs=1e-8)


def test_pedido_e_assinatura_do_documento():
    PedidoPrancha.model_validate({"entrada": TODOS["caso1"], "documento": documento("R01", entrada=TODOS["caso1"])})
    with pytest.raises(Exception):
        DocumentoPrancha.model_validate({**documento(), "revisao": "R1"})
    assert "revisao: string|null" in assinatura_documento()


def test_imp_acima_do_mppt_fica_sem_check():
    # Imp acima da corrente máx. do MPPT é ATENÇÃO (o inversor limita), mas passa do limite do quadro.
    e = projeto([inversor(SOLIS_7K, [10, 10])])
    for mp in e["equipamentos"]["inversores"]:
        for m in mp.get("mppts", []):
            m["imaxA"] = 12.0
    c = _celulas(e)
    assert CHECK not in c["Imp por MPPT"][0]
    assert CHECK in c["Isc por MPPT"][0]


# -- emissão sem "—" -------------------------------------------------------------


def _gerar(entrada: dict, revisao: str | None = None):
    return gerar_prancha(EntradaCalculo.model_validate(entrada), DocumentoPrancha.model_validate(documento(revisao, entrada=entrada)))


@pytest.mark.parametrize("nome", sorted(TODOS))
def test_lista_de_faltas_cobre_todo_traco_desenhado(nome):
    from prancha.faltas import faltas_explicitas, faltas_no_desenho
    from prancha.modelo import montar_modelo as mm

    e = EntradaCalculo.model_validate(TODOS[nome])
    try:
        p = gerar_prancha(e, DocumentoPrancha.model_validate(documento(entrada=TODOS[nome])))
    except PranchaIndisponivel:
        pytest.skip("caso não desenhado")
    explicitas = faltas_explicitas(mm(e, p.resultado, DocumentoPrancha.model_validate(documento(entrada=TODOS[nome]))))
    no_desenho = faltas_no_desenho(p.registro)
    # Todo "—" na folha tem uma explicação na lista com o nome do campo.
    assert not no_desenho or explicitas, no_desenho
    # E a lista vazia garante folha sem "—".
    assert bool(p.faltas_emissao) == bool(no_desenho or explicitas)


def _completo() -> dict:
    return projeto([inversor(SOLIS_7K, [8, 8])], disjuntor=63)


@pytest.mark.parametrize(
    "ajuste, esperado",
    [
        (lambda d: d["dados"]["inversores"][0]["protecoes"].update(dpsCaImaxKa=None), "INV-1 – Proteções: DPS CA — Imax"),
        (lambda d: d["dados"]["inversores"][0]["protecoes"].update(dpsCcInKa=None), "INV-1 – Proteções: DPS CC — In"),
        (lambda d: d["dados"]["inversores"][0]["protecoes"].update(disjuntorCaKa=None), "capacidade de interrupção do disjuntor CA"),
        (lambda d: next(i for i in d["equipamentos"]["inversores"] if i["id"] == SOLIS_7K).update(tensaoPartidaV=None), "tensão de partida"),
        (lambda d: next(i for i in d["equipamentos"]["inversores"] if i["id"] == SOLIS_7K).update(potenciaCcMaxW=None), "potência CC máxima"),
        (lambda d: d["dados"]["uc"].update(cpfCnpj=""), "CPF/CNPJ"),
        (lambda d: d["dados"]["localizacao"].update(este=None), "coordenadas UTM"),
        (lambda d: d["dados"]["padrao"]["aterramento"].update(hastes=None), "hastes"),
        (lambda d: d["dados"]["padrao"]["aterramento"].update(bitolaMm2=None), "condutor de aterramento"),
        (lambda d: d["dados"]["padrao"].update(disjuntorGeralA=None), "disjuntor geral"),
    ],
)
def test_campo_vazio_trava_a_emissao(ajuste, esperado):
    e = _completo()
    assert _gerar(e).faltas_emissao == []
    ajuste(e)
    p = _gerar(e)  # a prévia continua saindo
    assert p.pdf.startswith(b"%PDF-")
    assert any(esperado in f for f in p.faltas_emissao), p.faltas_emissao


def test_completo_nao_tem_traco_na_folha():
    p = _gerar(_completo(), "R00")
    assert p.faltas_emissao == []
    assert not [t.conteudo for t in p.registro.textos() if "—" in t.conteudo]


def test_data_do_carimbo_e_a_da_emissao():
    e = _completo()
    e["dados"]["dataProjeto"] = "2026-11-16"
    doc = documento("R00")
    doc["dataEmissao"] = "2027-01-05"
    p = gerar_prancha(EntradaCalculo.model_validate(e), DocumentoPrancha.model_validate(doc))
    textos = [t.conteudo for t in p.registro.textos() if t.regiao == "carimbo"]
    assert "05/01/2027" in textos and "16/11/2026" not in textos


def test_isolacao_epr_sai_na_prancha():
    e = _completo()
    e["dados"]["inversores"][0]["isolacaoCa"] = "epr_90"
    textos = " | ".join(t.conteudo for t in _gerar(e).registro.textos())
    assert "EPR/HEPR 0,6/1 kV" in textos and "PVC 750 V" not in textos.replace("PVC ou acrílico", "")
    assert "B1, EPR/HEPR 90 °C" in textos
    padrao = " | ".join(t.conteudo for t in _gerar(_completo()).registro.textos())
    assert "PVC 750 V" in padrao and "B1, PVC 70 °C" in padrao


# -- croqui de localização ---------------------------------------------------------


def _croqui(croqui: dict | None, revisao: str | None = None, entrada: dict | None = None):
    doc = documento(revisao)
    doc["croqui"] = croqui
    return gerar_prancha(EntradaCalculo.model_validate(entrada or TODOS["1inv_2strings_novo"]), DocumentoPrancha.model_validate(doc))


def _textos_croqui(p) -> list[str]:
    return [t.conteudo for t in p.registro.textos() if t.regiao == "croqui"]


def _png(largura: int = 40, altura: int = 30) -> str:
    import base64
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (largura, altura), (120, 160, 90)).save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


def test_croqui_desenha_nomes_das_vias_e_credito():
    from cenarios import croqui_teste

    p = _croqui(croqui_teste(zoom=15))
    textos = _textos_croqui(p)
    assert "MT-339" in textos
    assert "Córrego Fundo" in textos
    assert "© colaboradores do OpenStreetMap" in textos
    assert "500 m" in textos  # barra de escala
    assert any(t.startswith("UC ") for t in textos)
    assert p.faltas_emissao == []
    assert sobreposicoes(p.registro) == []
    assert fora_da_area(p.registro) == []


@pytest.mark.parametrize("zoom", [14, 15, 16, 17, 18])
def test_croqui_em_todos_os_zooms(zoom):
    from cenarios import croqui_teste

    p = _croqui(croqui_teste(zoom=zoom))
    assert p.faltas_emissao == []
    assert fora_da_area(p.registro) == []


def test_nome_repetido_so_longe_do_primeiro():
    from cenarios import LAT, LON, _via, croqui_teste

    # rodovia reta que cruza a área inteira (~2,4 km no zoom 15): o nome sai duas vezes, afastado
    longa = _via("trunk", "BR-070", [(-1400, 300), (1400, 300)], (LAT, LON))
    p = _croqui(croqui_teste(zoom=15, vias=[longa]))
    caixas = [t.caixa for t in p.registro.textos() if t.regiao == "croqui" and t.conteudo == "BR-070"]
    assert len(caixas) == 2
    (a, b) = caixas
    assert abs((a[0] + a[2]) / 2 - (b[0] + b[2]) / 2) > 40


@pytest.mark.parametrize(
    ("croqui", "falta"),
    [
        (None, "Croqui: mapa não carregado"),
        ({"modo": "desenho", "zoom": 16, "vias": None, "imagemBase64": None, "imagemTipo": None, "imagemRotacao": None, "credito": None}, "Croqui: vias não carregadas – busque de novo, use mapa estático ou envie imagem própria"),
        ({"modo": "desenho", "zoom": 16, "vias": [], "imagemBase64": None, "imagemTipo": None, "imagemRotacao": None, "credito": None}, "Croqui: nenhuma via mapeada"),
        ({"modo": "mapa", "zoom": 16, "vias": None, "imagemBase64": None, "imagemTipo": None, "imagemRotacao": None, "credito": None}, "Croqui: mapa estático não carregado"),
        ({"modo": "imagem", "zoom": 16, "vias": None, "imagemBase64": None, "imagemTipo": None, "imagemRotacao": None, "credito": None}, "Croqui: envie a imagem"),
        ({"modo": "satelite", "zoom": 16, "vias": None, "imagemBase64": "bmFvLWUtaW1hZ2Vt", "imagemTipo": "image/png", "imagemRotacao": None, "credito": None}, "Croqui: imagem de satélite"),
    ],
)
def test_croqui_sem_mapa_trava_a_emissao(croqui, falta):
    p = _croqui(croqui)
    assert any(f.startswith(falta) for f in p.faltas_emissao), p.faltas_emissao


def test_croqui_sem_vias_mapeadas_trava_a_emissao_mas_a_previa_sai():
    """Área sem nenhuma via no OpenStreetMap: a prévia sai com o ponto e o aviso; a emissão fica travada."""
    p = _croqui({"modo": "desenho", "zoom": 16, "vias": [], "imagemBase64": None, "imagemTipo": None, "imagemRotacao": None, "credito": "© colaboradores do OpenStreetMap"})
    assert len(p.faltas_emissao) == 1
    assert "Nenhuma via mapeada no OpenStreetMap nesta área" in _textos_croqui(p)


def test_croqui_mapa_estatico():
    credito = "Powered by Geoapify | © OpenMapTiles © OpenStreetMap contributors"
    p = _croqui({"modo": "mapa", "zoom": 16, "vias": None, "imagemBase64": _png(), "imagemTipo": "image/png", "imagemRotacao": None, "credito": credito})
    assert p.faltas_emissao == []
    textos = _textos_croqui(p)
    assert credito in textos
    assert any(t.startswith("UC ") for t in textos)  # marcador
    assert "sem escala" in textos  # a escala exata da imagem do provedor não é garantida


def test_croqui_satelite_e_imagem_propria():
    sat = _croqui({"modo": "satelite", "zoom": 17, "vias": None, "imagemBase64": _png(), "imagemTipo": "image/png", "imagemRotacao": None, "credito": "Imagem: Google"})
    assert sat.faltas_emissao == []
    assert "Imagem: Google" in _textos_croqui(sat)
    assert any(t.startswith("UC ") for t in _textos_croqui(sat))  # marcador por cima do satélite
    propria = _croqui({"modo": "imagem", "zoom": 16, "vias": None, "imagemBase64": _png(30, 60), "imagemTipo": "image/png", "imagemRotacao": 0, "credito": None})
    assert propria.faltas_emissao == []
    textos = _textos_croqui(propria)
    assert not any(t.startswith("UC ") and "–" not in t for t in textos)  # a imagem do usuário já tem o ponto
    assert "N" in textos  # norte continua


def test_marcador_com_a_ponta_no_ponto():
    from prancha.secoes.croqui import CX, CY, Projecao

    proj = Projecao(-14.89368, -57.67117, 16)
    assert proj(-14.89368, -57.67117) == pytest.approx((CX, CY))
    # 100 m para o norte ficam acima do centro, na escala do zoom
    x, y = proj(-14.89368 + 100 / 110_574, -57.67117)
    assert x == pytest.approx(CX)
    assert y - CY == pytest.approx(100 / proj.m_real_por_mm, rel=0.01)


def _subtitulo(p) -> str:
    return next(t for t in _textos_croqui(p) if t in ("escala gráfica", "sem escala"))


def test_subtitulo_escala_grafica_so_com_a_barra():
    from cenarios import croqui_teste

    assert _subtitulo(_croqui(croqui_teste(zoom=16))) == "escala gráfica"
    sat = {"modo": "satelite", "zoom": 17, "vias": None, "imagemBase64": _png(), "imagemTipo": "image/png", "imagemRotacao": None, "credito": "Imagem: Google"}
    assert _subtitulo(_croqui(sat)) == "escala gráfica"
    img = {"modo": "imagem", "zoom": 16, "vias": None, "imagemBase64": _png(), "imagemTipo": "image/png", "imagemRotacao": 0, "credito": None}
    p = _croqui(img)
    assert _subtitulo(p) == "sem escala"
    assert not any(t.endswith(" m") and t[0].isdigit() for t in _textos_croqui(p))  # sem barra


@pytest.mark.parametrize("giro", [None, 0, 90, 180, 270])
def test_imagem_propria_pede_a_orientacao(giro):
    img = {"modo": "imagem", "zoom": 16, "vias": None, "imagemBase64": _png(30, 60), "imagemTipo": "image/png", "imagemRotacao": giro, "credito": None}
    p = _croqui(img)
    if giro is None:
        assert "Croqui: confirme a orientação da imagem" in p.faltas_emissao
    else:
        assert p.faltas_emissao == []


def test_imagem_girada_no_sentido_horario():
    """Imagem com o norte à esquerda (seta apontando para a esquerda): girar 90° no sentido horário põe o norte para cima."""
    import base64
    import io

    from PIL import Image

    from prancha.secoes import croqui as mod

    capturadas = []
    original = mod.ImageReader

    def espiao(arq):
        capturadas.append(Image.open(arq).copy())
        arq.seek(0)
        return original(arq)

    buf = io.BytesIO()
    im = Image.new("RGB", (40, 20), "white")
    im.paste((255, 0, 0), (0, 0, 5, 20))  # faixa vermelha na borda esquerda (o "norte")
    im.save(buf, "PNG")
    img = {"modo": "imagem", "zoom": 16, "vias": None, "imagemBase64": base64.b64encode(buf.getvalue()).decode(),
           "imagemTipo": "image/png", "imagemRotacao": 90, "credito": None}
    mod.ImageReader = espiao
    try:
        _croqui(img)
    finally:
        mod.ImageReader = original
    # a imagem desenhada é a girada (a outra leitura é a checagem de validade, do arquivo original)
    giradas = [c for c in capturadas if c.size == (20, 40)]
    assert len(giradas) == 1
    girada = giradas[0]
    assert girada.getpixel((10, 1))[1] < 80  # vermelho agora no topo
    assert girada.getpixel((10, 38)) == (255, 255, 255) or sum(girada.getpixel((10, 38))) > 700


def test_duas_folhas_potencia_em_todos_os_modulos_e_nota_do_arranjo():
    p = gerar(TODOS["6inv_trifasico_misto"])
    assert p.folhas == 2
    mf = [t for t in p.registro.textos() if t.regiao == "multifilar"]
    modulos = [t for t in mf if re.fullmatch(r"M\d+", t.conteudo)]
    assert len(modulos) == 129 and sum(t.conteudo.endswith(" W") for t in mf) == 129  # M100 em diante também
    arranjo = {pg: " | ".join(_textos(p, "arranjo", pg)) for pg in (1, 2)}
    # Cada folha mostra a própria quantidade e área, mais o total do projeto.
    assert "nesta folha: 60 módulos, ≈ 155,0 m²" in arranjo[1]
    assert "nesta folha: 69 módulos, ≈ 166,8 m²" in arranjo[2]
    for pg in (1, 2):
        assert "Total do projeto: 129 módulos, ≈ 321,8 m² (folhas 01 e 02)" in arranjo[pg]
    # Todo arranjo tem "mód. · m²", mesmo o estreito (ARRANJO 6 sai embaixo da cota).
    resumos = [t for pg in (1, 2) for t in _textos(p, "arranjo", pg) if re.fullmatch(r"\d+ mód\. · [\d,]+ m²", t)]
    assert len(resumos) == 6 and "12 mód. · 31,0 m²" in resumos
