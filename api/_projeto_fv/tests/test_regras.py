"""Regras da seção 5 isoladas, variando uma entrada de cada vez a partir dos casos reais."""

from __future__ import annotations

import copy

import pytest

from apoio import entrada_json
from calculo import calcular
from calculo.motor import br, comprimento_maximo, queda_pct
from calculo.tabelas import iz, pe_minimo, proximo_comercial
from contrato import EntradaCalculo

ID_DAH585 = "00000000-0000-4000-a000-000000000103"
ID_SOLIS10 = "00000000-0000-4000-a000-000000000204"
ID_HYPONTECH = "00000000-0000-4000-a000-000000000202"


def rodar(entrada: dict) -> dict:
    return calcular(EntradaCalculo.model_validate(entrada))


def status_de(resultado: dict, codigo: str, alvo: str | None = None) -> set[str]:
    return {v["status"] for v in resultado["verificacoes"] if v["codigo"] == codigo and (alvo is None or v["alvo"] == alvo)}


def mensagens(resultado: dict, codigo: str) -> str:
    return " | ".join(v["mensagem"] for v in resultado["verificacoes"] if v["codigo"] == codigo)


def equipamento(entrada: dict, tipo: str, id_: str) -> dict:
    return next(e for e in entrada["equipamentos"][tipo] if e["id"] == id_)


@pytest.fixture
def caso1():
    return copy.deepcopy(entrada_json("caso1"))


@pytest.fixture
def caso2():
    return copy.deepcopy(entrada_json("caso2"))


# -- formatação e tabelas ------------------------------------------------------


def test_formatacao_br():
    assert br(548.25) == "548,3"
    assert br(1234.5, 2) == "1.234,50"
    assert br(-1.357) == "\u22121,4"
    assert br(-0.01) == "0,0"


def test_tabelas():
    assert proximo_comercial(17.69, [16, 20, 25]) == 20
    assert proximo_comercial(20, [16, 20, 25]) == 20
    assert proximo_comercial(70, [16, 20, 25]) is None
    assert iz(6, False) == 41 and iz(6, True) == 36
    assert pe_minimo(10) == 10 and pe_minimo(25) == 16


def test_formulas_de_queda_e_comprimento():
    # Seção 7.3: 6 mm², 10 × Vmp 43,8 V (DAH 585), Imp 13,36 A, ρ 0,0216, 1 % → 45,5 → 45 m.
    assert comprimento_maximo(1, 10 * 43.8, 6, 13.36, 0.0216) == 45
    assert comprimento_maximo(2, 220, 10, 45.5, 0.0216) == 22
    assert queda_pct(22, 45.5, 0.0216, 10, 220) == pytest.approx(1.9656, abs=1e-3)
    assert queda_pct(10, 20, 0.0216, 10, 220, trifasico=True) < queda_pct(10, 20, 0.0216, 10, 220)


# -- tensões -----------------------------------------------------------------


def test_voc_acima_da_tensao_do_inversor_e_erro(caso2):
    caso2["dados"]["inversores"][2]["mppts"][0]["strings"][0]["modulosEmSerie"] = 11
    r = rodar(caso2)
    assert status_de(r, "voc_inversor", "INV-3") == {"erro"}
    assert "MPPT1" in mensagens(r, "voc_inversor")


def test_temperatura_minima_mais_alta_tira_a_atencao(caso2):
    caso2["dados"]["premissas"]["tMinC"] = 10
    r = rodar(caso2)
    assert status_de(r, "voc_inversor") == {"ok"}


def test_voc_acima_da_tensao_do_modulo_e_erro(caso1):
    equipamento(caso1, "modulos", "00000000-0000-4000-a000-000000000102")["tensaoMaxSistemaV"] = 500
    r = rodar(caso1)
    assert status_de(r, "voc_modulo", "INV-2") == {"erro"}


def test_vmp_fora_da_faixa_de_mppt(caso1):
    # 1 × DAH 610 a 70 °C ≈ 36 V: abaixo dos 80 V do MPPT e dos 70 V de partida do Hypontech.
    caso1["dados"]["inversores"][1]["mppts"][0]["strings"][0]["modulosEmSerie"] = 1
    r = rodar(caso1)
    assert status_de(r, "faixa_mppt", "INV-2") == {"erro"}
    assert status_de(r, "tensao_partida", "INV-2") == {"erro"}
    assert "MPPT1:" in mensagens(r, "faixa_mppt")


def test_vmp_perto_do_limite_da_faixa_e_atencao(caso2):
    # 10 × DAH 585 a 0 °C = 465,4 V; com MPPT máx. 480 V a margem fica em 3 %.
    equipamento(caso2, "inversores", ID_SOLIS10)["mpptMaxV"] = 480
    r = rodar(caso2)
    assert status_de(r, "faixa_mppt", "INV-3") == {"atencao"}


def test_tensao_de_partida_nao_cadastrada_vira_atencao(caso2):
    r = rodar(caso2)
    assert status_de(r, "tensao_partida", "INV-3") == {"atencao"}
    assert "não cadastrada" in mensagens(r, "tensao_partida")


# -- correntes ---------------------------------------------------------------


def test_strings_em_paralelo_somam_corrente(caso2):
    inv = caso2["dados"]["inversores"][2]
    inv["mppts"][0]["strings"].append({"id": "str-x", "moduloId": ID_DAH585, "modulosEmSerie": 10})
    r = rodar(caso2)
    mppt1 = r["inversores"][2]["mppts"][0]
    assert mppt1["impTotalA"] == pytest.approx(2 * 13.36)
    assert mppt1["iscTotalA"] == pytest.approx(2 * 14.2)
    assert len(mppt1["strings"]) == 2


def test_imp_acima_do_mppt_e_atencao_com_perda(caso1):
    equipamento(caso1, "inversores", ID_HYPONTECH)["mppts"][0]["imaxA"] = 10
    r = rodar(caso1)
    v = next(v for v in r["verificacoes"] if v["codigo"] == "mppt_corrente_imp" and v["alvo"] == "INV-2 MPPT1")
    assert v["status"] == "atencao"
    assert v["valores"]["perdaA"] > 0 and "perda estimada" in v["mensagem"]


def test_isc_acima_do_mppt_e_erro(caso1):
    equipamento(caso1, "inversores", ID_HYPONTECH)["mppts"][0]["iscMaxA"] = 10
    r = rodar(caso1)
    assert status_de(r, "mppt_corrente_isc", "INV-2 MPPT1") == {"erro"}


# -- potência ----------------------------------------------------------------


def test_relacao_acima_de_1_5_sem_dado_do_fabricante_e_erro(caso2):
    solis7 = equipamento(caso2, "inversores", "00000000-0000-4000-a000-000000000203")
    solis7["potenciaCcMaxW"] = None
    solis7["relacaoCcCaMax"] = None
    r = rodar(caso2)
    assert status_de(r, "relacao_cc_ca", "INV-1") == {"erro"}
    assert status_de(r, "potencia_cc_max", "INV-1") == {"atencao"}


def test_relacao_acima_do_limite_do_fabricante_e_erro(caso2):
    equipamento(caso2, "inversores", "00000000-0000-4000-a000-000000000203")["relacaoCcCaMax"] = 1.6
    r = rodar(caso2)
    assert status_de(r, "relacao_cc_ca", "INV-1") == {"erro"}


def test_relacao_entre_1_3_e_1_5_e_atencao(caso1):
    caso1["dados"]["inversores"][1]["mppts"][2]["strings"].append(
        {"id": "str-x", "moduloId": "00000000-0000-4000-a000-000000000102", "modulosEmSerie": 2}
    )
    r = rodar(caso1)  # (13,42 + 1,22) kWp / 10,5 kW = 1,39
    assert status_de(r, "relacao_cc_ca", "INV-2") == {"atencao"}


def test_potencia_cc_acima_do_maximo_e_erro(caso2):
    equipamento(caso2, "inversores", "00000000-0000-4000-a000-000000000203")["potenciaCcMaxW"] = 11000
    r = rodar(caso2)
    assert status_de(r, "potencia_cc_max", "INV-1") == {"erro"}


def test_potencia_disponibilizada(caso1):
    caso1["dados"]["padrao"]["potenciaDisponibilizadaKw"] = 15
    assert status_de(rodar(caso1), "potencia_disponibilizada") == {"erro"}
    caso1["dados"]["padrao"]["potenciaDisponibilizadaKw"] = 20
    assert status_de(rodar(caso1), "potencia_disponibilizada") == {"ok"}


# -- disjuntor geral e fases ---------------------------------------------------


def test_disjuntor_geral_acima_de_80_porcento_e_atencao(caso1):
    caso1["dados"]["padrao"]["disjuntorGeralA"] = 100
    r = rodar(caso1)
    assert status_de(r, "disjuntor_geral") == {"atencao"}
    assert "aumento de carga" in mensagens(r, "disjuntor_geral")
    caso1["dados"]["padrao"]["disjuntorGeralA"] = 125
    assert status_de(rodar(caso1), "disjuntor_geral") == {"ok"}


def test_fases_com_correntes_diferentes_geram_mensagens_separadas(caso1):
    caso1["dados"]["padrao"]["ligacao"] = "trifasica"
    caso1["dados"]["inversores"][1]["fases"] = ["F2", "F3"]
    r = rodar(caso1)
    assert r["totais"]["correntePorFaseA"] == {"F1": 38.3, "F2": 84.3, "F3": 46.0}
    gerais = [v for v in r["verificacoes"] if v["codigo"] == "disjuntor_geral"]
    assert [(v["status"], v["mensagem"].split(":")[0]) for v in gerais] == [
        ("erro", "Fase F2"), ("ok", "Fase F3"), ("ok", "Fase F1"),
    ]


def test_distribuicao_de_fases_sugerida_no_trifasico(caso2):
    caso2["dados"]["padrao"]["ligacao"] = "trifasica"
    r = rodar(caso2)  # os três inversores em F1-F2: 109,1 A em F1 e F2
    [v] = [v for v in r["verificacoes"] if v["codigo"] == "distribuicao_fases"]
    assert v["status"] == "atencao"
    assert v["valores"]["atualA"] == pytest.approx(109.1)
    # Um inversor em cada par de fases: a pior fase fica com 31,8 + 45,5 = 77,3 A.
    assert v["valores"]["sugeridaA"] == pytest.approx(77.3)


def test_dois_inversores_ff_nao_tem_distribuicao_melhor(caso1):
    # Dois inversores F-F sempre compartilham uma fase: não há o que sugerir.
    caso1["dados"]["padrao"]["ligacao"] = "trifasica"
    assert not [v for v in rodar(caso1)["verificacoes"] if v["codigo"] == "distribuicao_fases"]


def test_sem_sugestao_de_fases_fora_do_trifasico(caso1):
    assert not [v for v in rodar(caso1)["verificacoes"] if v["codigo"] == "distribuicao_fases"]


# -- proteções e cabos ---------------------------------------------------------


def test_sugestoes_de_protecao(caso1):
    inv = caso1["dados"]["inversores"][1]
    for k in inv["protecoes"]:
        inv["protecoes"][k] = None
    for k in inv["cabos"]:
        inv["cabos"][k] = None
    r = rodar(caso1)
    p = r["inversores"][1]["protecoes"]
    # DAH 610: Isc 15,88 A × 1,25 = 19,85 A → 20 A; Voc frio 563 V → 1.000 V; 46 A → 50 A.
    assert p["disjuntorCcA"]["adotado"] == 20 and p["disjuntorCcA"]["origem"] == "sugerido"
    assert p["disjuntorCcVcc"]["adotado"] == 1000
    assert p["dpsCcUcpvV"]["adotado"] == 1000
    assert p["disjuntorCaA"]["adotado"] == 50
    assert p["dpsCaUcV"]["adotado"] == 275
    assert p["dpsCcInKa"]["origem"] == "faltando"
    c = r["inversores"][1]["cabos"]
    # 50 A → menor seção com Iz ≥ 50 A (2 condutores) = 10 mm² (57 A); PE igual à fase.
    assert c["caInversorQdcaMm2"]["adotado"] == 10
    assert c["caQdcaQdgMm2"]["adotado"] == 10
    assert c["peMm2"]["adotado"] == 10
    assert c["ccMm2"]["adotado"] == 6


def test_cabo_ca_sugerido_cresce_com_a_distancia(caso1):
    inv = caso1["dados"]["inversores"][1]
    inv["cabos"]["caInversorQdcaMm2"] = None
    inv["distancias"]["inversorQdgM"] = 40
    r = rodar(caso1)
    # 46 A a 220 V: 10 mm² aguenta 18 m em 2 %; 40 m pede 25 mm².
    assert r["inversores"][1]["cabos"]["caInversorQdcaMm2"]["adotado"] == 25


def test_duas_strings_em_paralelo_dispensam_protecao_por_string(caso2):
    inv = caso2["dados"]["inversores"][2]
    inv["mppts"][0]["strings"].append({"id": "str-x", "moduloId": ID_DAH585, "modulosEmSerie": 10})
    inv["protecoes"]["disjuntorCcA"] = None
    equipamento(caso2, "inversores", ID_SOLIS10)["mppts"][0]["iscMaxA"] = 40
    equipamento(caso2, "inversores", ID_SOLIS10)["mppts"][0]["imaxA"] = 40
    r = rodar(caso2)
    # 2 × Isc 14,2 A × 1,25 = 35,5 A → 40 A. Corrente reversa (2 − 1) × 1,25 × 14,2 = 17,75 A ≤ fusível
    # de 30 A: sem proteção por string, e o disjuntor do MPPT não fica limitado pelo fusível.
    v = [v for v in r["verificacoes"] if v["codigo"] == "disjuntor_cc" and v["alvo"] == "INV-3"]
    assert [x["status"] for x in v] == ["ok"] and "40 A" in v[0]["mensagem"]
    assert status_de(r, "protecao_string", "INV-3 MPPT1") == {"ok"}
    assert "não obrigatória" in mensagens(r, "protecao_string")
    assert r["inversores"][2]["protecoes"]["protecaoStringA"]["adotado"] is None
    ps = r["inversores"][2]["mppts"][0]["protecaoString"]
    assert ps["obrigatoria"] is False and ps["correnteReversaA"] == 17.75 and ps["fatorIsc"] == 1.25
    # Cabo depois da junção: 6 mm² (Iz 54 A) ≥ 40 A.
    assert r["inversores"][2]["cabos"]["ccJuncaoMm2"]["adotado"] == 6
    assert status_de(r, "cabo_cc_juncao", "INV-3") == {"ok"}


def _dois_dah_fusivel_15(caso2, criterio):
    """2 strings DAH (Isc 14,2 A) com fusível máximo de 15 A: a regra configurável decide."""
    caso2["regras"] = {"protecaoStringCriterio": criterio}
    equipamento(caso2, "modulos", ID_DAH585)["fusivelMaxA"] = 15
    return _duas_strings_dah(caso2)


def _duas_strings_dah(caso2):
    inv = caso2["dados"]["inversores"][2]
    inv["mppts"][0]["strings"].append({"id": "str-x", "moduloId": ID_DAH585, "modulosEmSerie": 10})
    inv["protecoes"]["disjuntorCcA"] = None
    equipamento(caso2, "inversores", ID_SOLIS10)["mppts"][0]["iscMaxA"] = 40
    equipamento(caso2, "inversores", ID_SOLIS10)["mppts"][0]["imaxA"] = 40
    return rodar(caso2)


def test_criterio_isc_max_e_o_padrao_e_e_conservador(caso2):
    # (2 − 1) × 1,25 × 14,2 = 17,75 A > 15 A: obrigatória. Mas 1,5 × Isc = 21,3 A > fusível de 15 A:
    # nenhum dispositivo cabe (ERRO), como manda a regra.
    r = _dois_dah_fusivel_15(caso2, "isc_max")
    assert r["inversores"][2]["mppts"][0]["protecaoString"]["obrigatoria"] is True
    assert status_de(r, "protecao_string", "INV-3 MPPT1") == {"erro"}
    assert "(2 − 1) × 1,25 × Isc = 17,75 A > fusível" in mensagens(r, "protecao_string")


def test_criterio_isc_stc_configuravel(caso2):
    # (2 − 1) × 14,2 = 14,2 A ≤ 15 A: não obrigatória.
    r = _dois_dah_fusivel_15(caso2, "isc_stc")
    ps = r["inversores"][2]["mppts"][0]["protecaoString"]
    assert ps["obrigatoria"] is False and ps["correnteReversaA"] == 14.2 and ps["fatorIsc"] == 1
    assert status_de(r, "protecao_string", "INV-3 MPPT1") == {"ok"}
    assert "(2 − 1) × Isc = 14,20 A" in mensagens(r, "protecao_string")


def test_sem_regras_na_entrada_usa_o_padrao_conservador(caso2):
    caso2.pop("regras", None)
    r = _duas_strings_dah(caso2)
    assert r["inversores"][2]["mppts"][0]["protecaoString"]["fatorIsc"] == 1.25
    assert r["inversores"][2]["mppts"][0]["protecaoString"]["polos"] == "ambos"


def _tres_jinko(caso1, informado=None):
    """INV-1 (Growatt) com 3 strings Jinko no MPPT2 (corrente do MPPT liberada)."""
    inv = caso1["dados"]["inversores"][0]
    mp = inv["mppts"][1]["strings"]
    for k in range(2):
        mp.append({"id": f"str-p{k}", "moduloId": mp[0]["moduloId"], "modulosEmSerie": 9})
    inv["protecoes"]["disjuntorCcA"] = None
    inv["protecoes"]["protecaoStringA"] = informado
    g = next(e for e in caso1["equipamentos"]["inversores"] if e["modelo"].startswith("MIN"))
    g["mppts"][1].update({"strings": 3, "imaxA": 60, "iscMaxA": 60})
    g["potenciaCcMaxW"] = 20000
    return rodar(caso1)


def test_tres_strings_jinko_exigem_protecao_por_string(caso1):
    r = _tres_jinko(caso1)
    # (3 − 1) × 1,25 × 14,15 = 35,38 A > 25 A: obrigatória; 21,23 < In < 33,96 e ≤ 25 → 25 A, nos dois polos.
    p = r["inversores"][0]["protecoes"]["protecaoStringA"]
    assert p["sugerido"] == 25 and p["adotado"] == 25
    assert status_de(r, "protecao_string", "INV-1 MPPT2") == {"ok"}
    assert "35,38 A > fusível máximo do módulo (25 A): proteção por string obrigatória" in mensagens(r, "protecao_string")
    assert "nos polos + e −" in mensagens(r, "protecao_string")
    # Disjuntor do MPPT: 1,25 × 3 × 14,15 = 53,06 A → 63 A, sem o limite do fusível.
    assert r["inversores"][0]["protecoes"]["disjuntorCcA"]["adotado"] == 63
    assert status_de(r, "disjuntor_cc", "INV-1") == {"ok"}
    # Cabo depois da junção: 6 mm² tem Iz 54 A < 63 A → o cálculo sugere 10 mm² (Iz 75 A).
    cj = r["inversores"][0]["cabos"]["ccJuncaoMm2"]
    assert cj["sugerido"] == 10 and cj["adotado"] == 10
    assert status_de(r, "cabo_cc_juncao", "INV-1") == {"ok"}
    # Inversores sem strings em paralelo não têm esse trecho.
    assert "ccJuncaoMm2" not in r["inversores"][1]["cabos"]


def test_polo_positivo_so_quando_configurado(caso1):
    caso1["regras"] = {"protecaoStringPolos": "positivo"}
    r = _tres_jinko(caso1)
    assert "no polo +" in mensagens(r, "protecao_string") and "polos + e −" not in mensagens(r, "protecao_string")


def test_cabo_depois_da_juncao_menor_que_o_disjuntor_e_erro(caso1):
    caso1["dados"]["inversores"][0]["cabos"]["ccJuncaoMm2"] = 6
    r = _tres_jinko(caso1)
    assert status_de(r, "cabo_cc_juncao", "INV-1") == {"erro"}
    assert "disjuntor CC de 63 A maior que a Iz de 54 A do cabo de 6 mm²" in mensagens(r, "cabo_cc_juncao")


@pytest.mark.parametrize("valor", [20, 32])
def test_protecao_por_string_fora_da_faixa_e_erro(caso1, valor):
    # 20 A ≤ 1,5 × Isc (21,23 A); 32 A > fusível de 25 A.
    r = _tres_jinko(caso1, valor)
    assert status_de(r, "protecao_string", "INV-1 MPPT2") == {"erro"}


def test_protecao_por_string_sem_fusivel_cadastrado_e_atencao(caso1):
    next(e for e in caso1["equipamentos"]["modulos"] if e["modelo"].startswith("JKM"))["fusivelMaxA"] = None
    r = _tres_jinko(caso1)
    assert status_de(r, "fusivel_nao_cadastrado") == {"atencao"}
    assert r["inversores"][0]["protecoes"]["protecaoStringA"]["adotado"] is None


def test_disjuntor_cc_abaixo_do_minimo_e_erro(caso1):
    caso1["dados"]["inversores"][1]["protecoes"]["disjuntorCcA"] = 16
    assert status_de(rodar(caso1), "disjuntor_cc", "INV-2") == {"erro"}


def test_disjuntor_ca_abaixo_da_corrente_e_erro(caso1):
    caso1["dados"]["inversores"][1]["protecoes"]["disjuntorCaA"] = 40
    assert status_de(rodar(caso1), "disjuntor_ca", "INV-2") == {"erro"}


def test_queda_cc(caso2):
    inv = caso2["dados"]["inversores"][2]
    inv["distancias"]["moduloInversorM"] = 30
    assert status_de(rodar(caso2), "queda_cc", "INV-3") == {"ok"}
    inv["distancias"]["moduloInversorM"] = 80  # ≈ 1,8 %
    assert status_de(rodar(caso2), "queda_cc", "INV-3") == {"atencao"}
    inv["distancias"]["moduloInversorM"] = 150  # ≈ 3,3 %
    assert status_de(rodar(caso2), "queda_cc", "INV-3") == {"erro"}


def test_queda_ca(caso2):
    # 45,5 A a 220 V com 10 mm²: 22 m ≈ 1,97 %; 30 m ≈ 2,7 %; 40 m ≈ 3,6 %.
    inv = caso2["dados"]["inversores"][2]
    inv["distancias"]["inversorQdgM"] = 22
    assert status_de(rodar(caso2), "queda_ca", "INV-3") == {"ok"}
    inv["distancias"]["inversorQdgM"] = 30
    r = rodar(caso2)
    assert status_de(r, "queda_ca", "INV-3") == {"atencao"}
    assert 2 < r["inversores"][2]["ca"]["quedaPct"] < 3
    inv["distancias"]["inversorQdgM"] = 40
    r = rodar(caso2)
    assert status_de(r, "queda_ca", "INV-3") == {"erro"}
    assert "1,1 pu" in mensagens(r, "queda_ca")


def test_pe_menor_que_o_exigido_e_erro(caso1):
    caso1["dados"]["inversores"][1]["cabos"]["peMm2"] = 4
    assert status_de(rodar(caso1), "cabo_pe", "INV-2") == {"erro"}


# -- dados que faltam: o motor nunca presume ---------------------------------------


def test_modulo_sem_voc_nao_e_calculado(caso1):
    equipamento(caso1, "modulos", "00000000-0000-4000-a000-000000000101")["vocV"] = None
    r = rodar(caso1)
    assert status_de(r, "modulo_dados_faltando") == {"erro"}
    assert "Voc" in mensagens(r, "modulo_dados_faltando")
    assert r["inversores"][0]["potenciaCcW"] == 0


def test_inversor_sem_faixa_de_mppt_nao_e_calculado(caso1):
    equipamento(caso1, "inversores", ID_HYPONTECH)["mpptMinV"] = None
    r = rodar(caso1)
    assert status_de(r, "inversor_dados_faltando", "INV-2") == {"erro"}
    assert [i["rotulo"] for i in r["inversores"]] == ["INV-1"]


def test_inversor_sem_modelo(caso1):
    caso1["dados"]["inversores"][1]["equipamentoId"] = None
    r = rodar(caso1)
    assert status_de(r, "inversor_sem_equipamento", "INV-2") == {"erro"}


def test_string_sem_modulo(caso1):
    caso1["dados"]["inversores"][1]["mppts"][0]["strings"][0]["moduloId"] = None
    assert status_de(rodar(caso1), "string_incompleta") == {"erro"}


def test_minigeracao_e_atencao(caso2):
    for eq in caso2["equipamentos"]["inversores"]:
        eq["potenciaCaW"] = 30000
        eq["potenciaCcMaxW"] = 60000
    r = rodar(caso2)
    assert r["totais"]["classificacao"] == "minigeracao"
    assert status_de(r, "classificacao") == {"atencao"}


# -- isolação do cabo CA (NBR 5410, B1) --------------------------------------------


def test_tabela_iz_por_isolacao():
    assert iz(6, False, "pvc_70") == 41 and iz(6, False, "epr_90") == 54
    assert iz(10, True, "pvc_70") == 50 and iz(10, True, "epr_90") == 66
    assert iz(6, False) == 41  # padrão: PVC


def test_isolacao_epr_muda_a_iz_do_cabo_existente(caso2):
    # INV-1 existente: disjuntor 50 A com cabo de 6 mm². PVC (Iz 41 A) = erro; EPR (Iz 54 A) = ok.
    assert "erro" in status_de(rodar(caso2), "cabo_ca_iz", "INV-1")
    caso2["dados"]["inversores"][0]["isolacaoCa"] = "epr_90"
    r = rodar(caso2)
    assert status_de(r, "cabo_ca_iz", "INV-1") == {"ok"}
    assert "Iz de 54,0 A do cabo de 6 mm² EPR/HEPR" in mensagens(r, "cabo_ca_iz")
    inv1 = r["inversores"][0]
    assert inv1["ca"]["isolacao"] == "epr_90"


def test_isolacao_ausente_vale_pvc(caso2):
    for inv in caso2["dados"]["inversores"]:
        inv.pop("isolacaoCa", None)
    r = rodar(caso2)
    assert all(i["ca"]["isolacao"] == "pvc_70" for i in r["inversores"])


def test_nao_conferido_por_falta_de_dado(caso2):
    hyp = equipamento(caso2, "inversores", ID_SOLIS10)
    hyp["tensaoPartidaV"] = None
    r = rodar(caso2)
    partida = [v for v in r["verificacoes"] if v["codigo"] == "tensao_partida" and v["status"] == "atencao"]
    assert partida and all(v["conferido"] is False for v in partida)
    # Atenção "dentro do limite" (margem de Voc pequena) continua conferida.
    voc = [v for v in r["verificacoes"] if v["codigo"] == "voc_inversor" and v["status"] == "atencao"]
    assert voc and all(v["conferido"] is True for v in voc)
