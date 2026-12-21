"""Casos de referência da seção 7 do pedido (regressão obrigatória) e regras da seção 5.

Tolerância de ±0,1 nas grandezas, como pedido.
"""

from __future__ import annotations

import copy
import json
import os

import pytest

from apoio import CASOS, SAIDAS, entrada_json
from calculo import calcular
from contrato import EntradaCalculo

TOL = 0.1


def rodar(entrada: dict) -> dict:
    return calcular(EntradaCalculo.model_validate(entrada))


def strings(resultado: dict, rotulo: str) -> list[dict]:
    inv = next(i for i in resultado["inversores"] if i["rotulo"] == rotulo)
    return [s for m in inv["mppts"] for s in m["strings"]]


def inversor(resultado: dict, rotulo: str) -> dict:
    return next(i for i in resultado["inversores"] if i["rotulo"] == rotulo)


def verificacoes(resultado: dict, codigo: str, status: str | None = None, alvo: str | None = None) -> list[dict]:
    return [
        v for v in resultado["verificacoes"]
        if v["codigo"] == codigo and (status is None or v["status"] == status) and (alvo is None or v["alvo"] == alvo)
    ]


def nao_ok(resultado: dict) -> set[tuple[str, str, str]]:
    return {(v["status"], v["codigo"], v["alvo"]) for v in resultado["verificacoes"] if v["status"] != "ok"}


# ---------------------------------------------------------------------------
# 7.2 Caso 1: ampliação Growatt + Hypontech
# ---------------------------------------------------------------------------


@pytest.fixture(scope="module")
def caso1():
    return rodar(entrada_json("caso1"))


@pytest.fixture(scope="module")
def caso2():
    return rodar(entrada_json("caso2"))


def test_caso1_tensoes(caso1):
    for s in strings(caso1, "INV-1"):  # 9 × Jinko 470
        assert s["vocFrioV"] == pytest.approx(405.3, abs=TOL)
        assert s["vmpQuenteV"] == pytest.approx(280.0, abs=TOL)
        assert s["vmpFrioV"] == pytest.approx(335.2, abs=TOL)
    for s in strings(caso1, "INV-2"):  # 11 × DAH 610
        assert s["vocFrioV"] == pytest.approx(563.3, abs=TOL)
        assert s["vmpQuenteV"] == pytest.approx(399.3, abs=TOL)
        assert s["vmpFrioV"] == pytest.approx(478.0, abs=TOL)


def test_caso1_potencias(caso1):
    assert inversor(caso1, "INV-1")["potenciaCcW"] == pytest.approx(8460, abs=TOL)
    assert inversor(caso1, "INV-2")["potenciaCcW"] == pytest.approx(13420, abs=TOL)
    t = caso1["totais"]
    assert t["potenciaCcW"] == pytest.approx(21880, abs=TOL)
    assert t["potenciaCaW"] == pytest.approx(18500, abs=TOL)
    assert t["existente"]["potenciaCcW"] == pytest.approx(8460, abs=TOL)
    assert t["novo"]["potenciaCcW"] == pytest.approx(13420, abs=TOL)
    assert t["classificacao"] == "microgeracao"


def test_caso1_corrente_e_erro_do_disjuntor_geral(caso1):
    assert caso1["totais"]["correntePorFaseA"] == {"F1": pytest.approx(84.3, abs=TOL), "F2": pytest.approx(84.3, abs=TOL)}
    [erro] = verificacoes(caso1, "disjuntor_geral", "erro")
    assert "84,3 A" in erro["mensagem"] and "63 A" in erro["mensagem"]
    assert "aumento de carga" in erro["mensagem"]


def test_caso1_alertas_completos(caso1):
    # Só o ERRO esperado e os avisos de dados de componente que a prancha não traz.
    assert nao_ok(caso1) == {
        ("erro", "disjuntor_geral", "Geral"),
        ("atencao", "protecoes_sem_valor", "INV-1"),
        ("atencao", "protecoes_sem_valor", "INV-2"),
    }


# ---------------------------------------------------------------------------
# 7.3 Caso 2: ampliação com três Solis
# ---------------------------------------------------------------------------


def test_caso2_tensoes(caso2):
    for rot in ("INV-1", "INV-2", "INV-3"):
        for s in strings(caso2, rot):  # 10 × DAH 585
            assert s["vocFrioV"] == pytest.approx(548.3, abs=TOL)
            assert s["vmpQuenteV"] == pytest.approx(388.7, abs=TOL)
            assert s["vmpFrioV"] == pytest.approx(465.4, abs=TOL)
            assert s["tempLimiteC"] == pytest.approx(-1.4, abs=TOL)
            assert s["lmaxCcM"] == 45


def test_caso2_atencao_voc_com_margem_e_temperatura_limite(caso2):
    alertas = verificacoes(caso2, "voc_inversor", "atencao")
    assert {v["alvo"] for v in alertas} == {"INV-1", "INV-2", "INV-3"}
    for v in alertas:
        assert "548,3 V" in v["mensagem"]
        assert "margem de 1,7 V" in v["mensagem"]
        assert "\u22121,4 °C" in v["mensagem"]
        assert v["valores"]["margemV"] == pytest.approx(1.7, abs=1e-9)


def test_caso2_potencias(caso2):
    t = caso2["totais"]
    assert t["potenciaCcW"] == pytest.approx(35100, abs=TOL)
    assert t["potenciaCaW"] == pytest.approx(24000, abs=TOL)


def test_caso2_erro_do_disjuntor_geral(caso2):
    assert caso2["totais"]["correntePorFaseA"]["F1"] == pytest.approx(109.1, abs=TOL)
    [erro] = verificacoes(caso2, "disjuntor_geral", "erro")
    assert "109,1 A" in erro["mensagem"] and "90 A" in erro["mensagem"] and "aumento de carga" in erro["mensagem"]


def test_caso2_erro_disjuntor_maior_que_iz_do_cabo_existente(caso2):
    erros = verificacoes(caso2, "cabo_ca_iz", "erro")
    assert {v["alvo"] for v in erros} == {"INV-1", "INV-2"}
    for v in erros:
        assert v["valores"] == {"disjuntorA": 50, "izA": 41, "secaoMm2": 6}
        assert "50 A" in v["mensagem"] and "41,0 A" in v["mensagem"] and "6 mm²" in v["mensagem"]


def test_caso2_comprimentos_maximos(caso2):
    inv3 = inversor(caso2, "INV-3")  # Solis 10 kW, 45,5 A, cabo 10 mm²
    assert inv3["ca"]["correnteMaxA"] == pytest.approx(45.5)
    assert inv3["cabos"]["caInversorQdcaMm2"]["adotado"] == 10
    assert inv3["ca"]["lmaxM"] == 22


def test_caso2_disjuntor_cc_editado_pelo_usuario(caso2):
    # Decisão Q3: 1 string por MPPT, sem limite do fusível; sugestão 20 A, usuário manteve 40 A.
    p = inversor(caso2, "INV-1")["protecoes"]["disjuntorCcA"]
    assert p == {"sugerido": 20, "informado": 40, "adotado": 40, "origem": "usuario"}


def test_caso2_alertas_completos(caso2):
    assert nao_ok(caso2) == {
        ("erro", "disjuntor_geral", "Geral"),
        ("erro", "cabo_ca_iz", "INV-1"),
        ("erro", "cabo_ca_iz", "INV-2"),
        ("atencao", "voc_inversor", "INV-1"),
        ("atencao", "voc_inversor", "INV-2"),
        ("atencao", "voc_inversor", "INV-3"),
        # Solis 7K2: CC 11,70 kWp / 7 kW = 1,67, dentro dos 11,9 kW do fabricante (Q4).
        ("atencao", "relacao_cc_ca", "INV-1"),
        ("atencao", "relacao_cc_ca", "INV-2"),
        # Solis 10 kW: dados que faltam no cadastro (pendências do equipamento).
        ("atencao", "tensao_partida", "INV-3"),
        ("atencao", "potencia_cc_max", "INV-3"),
    }


# ---------------------------------------------------------------------------
# Saídas de referência (formato conferido pelo Vitest com o schema Zod)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("caso", sorted(CASOS))
def test_saida_igual_a_de_referencia(caso):
    resultado = rodar(entrada_json(caso))
    arquivo = SAIDAS / f"{caso}.json"
    texto = json.dumps(resultado, ensure_ascii=False, indent=2) + "\n"
    if os.environ.get("ATUALIZAR_SAIDAS") == "1":
        SAIDAS.mkdir(exist_ok=True)
        arquivo.write_text(texto, encoding="utf-8")
    assert arquivo.exists(), "Rode com ATUALIZAR_SAIDAS=1 para criar a saída de referência."
    assert json.loads(arquivo.read_text(encoding="utf-8")) == json.loads(texto), (
        "A saída do motor mudou. Se a mudança for intencional, rode com ATUALIZAR_SAIDAS=1 e revise o diff."
    )


def test_determinismo():
    assert rodar(entrada_json("caso2")) == rodar(entrada_json("caso2"))
