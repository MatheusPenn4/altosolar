"""Projetos sintéticos para os testes da prancha (dados de equipamento do pré-cadastro)."""

from __future__ import annotations

import copy
from typing import Any, Optional

from apoio import CASOS, FIXTURES, catalogo, ler_json

SOLIS_7K = "00000000-0000-4000-a000-000000000203"
SOLIS_10K = "00000000-0000-4000-a000-000000000204"
GROWATT_8K = "00000000-0000-4000-a000-000000000201"
HYPONTECH = "00000000-0000-4000-a000-000000000202"
QUATRO_MPPT = "00000000-0000-4000-a000-000000000299"  # sintético (cópia do Hypontech com 4 MPPT)
MONO_FN = "00000000-0000-4000-a000-000000000298"  # sintético (F–N)
TRIFASICO = "00000000-0000-4000-a000-000000000297"  # sintético (cópia do Solis 10K, trifásico 220 V)
PARALELO_3X = "00000000-0000-4000-a000-000000000296"  # sintético (Solis 10K com MPPT1 de 3 strings e 60 A)
DAH_585 = "00000000-0000-4000-a000-000000000103"
DAH_610 = "00000000-0000-4000-a000-000000000102"
JINKO_470 = "00000000-0000-4000-a000-000000000101"

PROTECOES = {
    "disjuntorCcA": 40, "disjuntorCcVcc": 1000, "dpsCcUcpvV": 1000, "dpsCcInKa": 40, "dpsCcImaxKa": 40,
    "disjuntorCaA": 50, "disjuntorCaKa": 3, "dpsCaUcV": 275, "dpsCaInKa": 20, "dpsCaImaxKa": 40,
}


def equipamentos() -> dict:
    eq = copy.deepcopy(catalogo())
    hyp = next(i for i in eq["inversores"] if i["id"] == HYPONTECH)
    quatro = copy.deepcopy(hyp)
    quatro.update(id=QUATRO_MPPT, modelo="HPS-TESTE-4MPPT")
    quatro["mppts"] = quatro["mppts"] + [copy.deepcopy(quatro["mppts"][0])]
    fn = copy.deepcopy(next(i for i in eq["inversores"] if i["id"] == SOLIS_7K))
    fn.update(id=MONO_FN, modelo="TESTE-FN", conexaoCa="mono_fn", tensaoCaV=127, correnteCaMaxA=31.5, potenciaCaW=4000,
              potenciaCaTensaoConexaoW=4000)
    tri = copy.deepcopy(next(i for i in eq["inversores"] if i["id"] == SOLIS_10K))
    tri.update(id=TRIFASICO, modelo="TESTE-TRI", conexaoCa="trifasico", tensaoCaV=220, correnteCaMaxA=29.2, potenciaCaW=10000,
               potenciaCaTensaoConexaoW=10000)
    p3 = copy.deepcopy(next(i for i in eq["inversores"] if i["id"] == SOLIS_10K))
    p3.update(id=PARALELO_3X, modelo="TESTE-3X", potenciaCcMaxW=20000)
    p3["mppts"][0].update(strings=3, imaxA=60, iscMaxA=60)
    eq["inversores"] += [quatro, fn, tri, p3]
    return eq


def inversor(eq_id: str, strings: list[Any], status: str = "novo", modulo: str = DAH_585,
             fases: Optional[list[str]] = None, i: int = 0, protecoes: Optional[dict] = None, cabos: Optional[dict] = None,
             distancias: Optional[dict] = None) -> dict[str, Any]:
    # Cada item é um MPPT: None (sem uso), n (uma string) ou [n, n, …] (strings em paralelo).
    mppts = []
    for k, n in enumerate(strings):
        ns = [] if n is None else (n if isinstance(n, list) else [n])
        mppts.append({"strings": [{"id": f"s{i}-{k}-{j}", "moduloId": modulo, "modulosEmSerie": x} for j, x in enumerate(ns)]})
    return {
        "id": f"inv-{i}",
        "equipamentoId": eq_id,
        "status": status,
        "fases": fases or ["F1", "F2"],
        "mppts": mppts,
        "protecoes": dict(protecoes or PROTECOES),
        "cabos": cabos or {"ccMm2": 6, "caInversorQdcaMm2": 10, "caQdcaQdgMm2": 10, "peMm2": 10},
        "distancias": distancias or {"moduloInversorM": None, "inversorQdgM": None},
    }


def projeto(inversores: list[dict], tipo: str = "novo", ligacao: str = "bifasica", disjuntor: float = 90,
            titular: str = "Cliente Teste 3") -> dict[str, Any]:
    dados = copy.deepcopy(ler_json(FIXTURES / CASOS["caso2"]))
    dados["tipo"] = tipo
    dados["uc"]["titular"] = titular
    dados["uc"]["numeroUc"] = "6/12345-6"
    dados["uc"]["classe"] = "residencial"
    dados["padrao"]["ligacao"] = ligacao
    dados["padrao"]["disjuntorGeralA"] = disjuntor
    dados["padrao"]["ramal"] = {"tipo": "aereo", "bitolaFaseMm2": 16, "bitolaNeutroMm2": 16}
    for k, inv in enumerate(inversores):
        inv["id"] = f"inv-{k}"
        for mi, mp in enumerate(inv["mppts"]):
            for j, s in enumerate(mp["strings"]):
                s["id"] = f"s{k}-{mi}-{j}"
    dados["inversores"] = inversores
    if tipo == "ampliacao":
        dados["ampliacao"]["projetoAnteriorNumero"] = "PFV-2025-0099"
    return {"dados": dados, "equipamentos": equipamentos()}


# Ponto da UTM do caso 2 (21 S, 427807,56 E / 8353324,79 N). Os cenários sintéticos usam essa UTM.
LAT, LON = -14.89368, -57.67117


def latlon_da_entrada(entrada: Optional[dict[str, Any]]) -> tuple[float, float]:
    """Lat/long do padrão a partir da UTM do projeto (como o painel faz em `montarDocumento`)."""
    from prancha.geo import utm_para_latlon

    loc = (entrada or {}).get("dados", {}).get("localizacao") or {}
    if None in (loc.get("fuso"), loc.get("este"), loc.get("norte")):
        return LAT, LON
    lat, lon = utm_para_latlon(int(loc["fuso"]), loc["este"], loc["norte"])
    return round(lat, 6), round(lon, 6)


def _via(classe: str, nome: Optional[str], pontos_m: list[tuple[float, float]], centro: tuple[float, float]) -> dict[str, Any]:
    """Via sintética a partir de deslocamentos (leste, norte) em metros do ponto da UC."""
    import math

    lat0, lon0 = centro
    m_lat = 111_320.0
    m_lon = 111_320.0 * math.cos(math.radians(lat0))
    return {"classe": classe, "nome": nome, "pontos": [[round(lat0 + n / m_lat, 6), round(lon0 + e / m_lon, 6)] for e, n in pontos_m]}


def vias_teste(centro: tuple[float, float] = (LAT, LON)) -> list[dict[str, Any]]:
    """Rodovia em diagonal, acesso de terra, estradas vicinais, rua de bairro e um córrego."""
    return [
        _via("primary", "MT-339", [(-900, 700), (0, -150), (420, -560), (520, -720)], centro),
        _via("track", None, [(30, 15), (10, -60), (-20, -160)], centro),
        _via("unclassified", "Estrada Vicinal Boa Esperança", [(560, 900), (570, 400), (590, -100), (610, -900)], centro),
        _via("residential", "Rua Jacarandá Rosa", [(-900, -620), (-200, -640), (500, -680)], centro),
        _via("service", None, [(570, 120), (640, 110)], centro),
        _via("corrego", "Córrego Fundo", [(-900, 300), (-600, 260), (-300, 380), (-100, 600), (100, 900)], centro),
    ]


def croqui_teste(modo: str = "desenho", zoom: int = 15, centro: tuple[float, float] = (LAT, LON), **extra: Any) -> dict[str, Any]:
    base = {"modo": modo, "zoom": zoom, "vias": vias_teste(centro) if modo == "desenho" else None,
            "imagemBase64": None, "imagemTipo": None, "imagemRotacao": None,
            "credito": "© colaboradores do OpenStreetMap" if modo == "desenho" else None}
    return {**base, **extra}


def documento(revisao: Optional[str] = None, croqui: Optional[dict[str, Any]] = None,
              entrada: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Documento da prancha com a lat/long tirada da UTM da `entrada` (sem ela, a do caso 2)."""
    lat, lon = latlon_da_entrada(entrada)
    return {"codigo": "PFV-2026-0099", "revisao": revisao, "dataEmissao": "2026-12-21", "latitude": lat, "longitude": lon,
            "croqui": croqui if croqui is not None else croqui_teste(centro=(lat, lon))}


# Cenários nomeados (também usados para gerar os PDFs de exemplo).
def cenarios() -> dict[str, dict[str, Any]]:
    c: dict[str, dict[str, Any]] = {}
    c["1inv_2strings_novo"] = projeto([inversor(SOLIS_7K, [10, 10])], disjuntor=63)
    c["2inv_novo"] = projeto([inversor(GROWATT_8K, [9, 9], modulo=JINKO_470), inversor(HYPONTECH, [11, 11, None], modulo=DAH_610)], disjuntor=100)
    c["3inv_novo"] = projeto(
        [inversor(SOLIS_7K, [10, 10]), inversor(SOLIS_7K, [10, 10]), inversor(HYPONTECH, [11, 11, 10], modulo=DAH_610)], disjuntor=125)
    c["1inv_1string"] = projeto([inversor(SOLIS_7K, [8, None])], disjuntor=50)
    c["1inv_3strings_16mod"] = projeto([inversor(HYPONTECH, [16, 16, 16], modulo=JINKO_470)], disjuntor=100)
    c["1inv_4mppt"] = projeto([inversor(QUATRO_MPPT, [12, 12, 11, 10])], disjuntor=100)
    c["2inv_4mppt_16mod"] = projeto([inversor(QUATRO_MPPT, [16, 16, 16, 16], modulo=JINKO_470), inversor(SOLIS_7K, [4, 4])], disjuntor=125)
    c["3inv_16mod"] = projeto([inversor(HYPONTECH, [16, 16, 16], modulo=JINKO_470) for _ in range(3)], disjuntor=200)
    c["3inv_4mppt"] = projeto([inversor(QUATRO_MPPT, [13, 13, 13, 13], modulo=JINKO_470) for _ in range(3)], disjuntor=200)
    c["mono_fn"] = projeto([inversor(MONO_FN, [6, 6], fases=["F1", "N"])], ligacao="monofasica", disjuntor=63)
    c["ampliacao_mista"] = projeto(
        [inversor(SOLIS_7K, [10, 10], status="existente"), inversor(MONO_FN, [6, None], fases=["F2", "N"])], tipo="ampliacao")
    epr_a = inversor(SOLIS_7K, [10, 10], cabos={"ccMm2": 6, "caInversorQdcaMm2": 6, "caQdcaQdgMm2": 10, "peMm2": 10})
    epr_b = inversor(GROWATT_8K, [9, 9], modulo=JINKO_470)
    for inv_epr in (epr_a, epr_b):
        inv_epr["isolacaoCa"] = "epr_90"
    c["isolacao_epr"] = projeto([epr_a, epr_b], disjuntor=100)
    c["paralelo_growatt"] = projeto([inversor(GROWATT_8K, [9, [9, 9]], modulo=JINKO_470)], disjuntor=63)
    c["paralelo_3_no_mppt"] = projeto([inversor(SOLIS_10K, [[8, 8, 8], 10, None])], disjuntor=100)
    c["paralelo_3mppt_6strings"] = projeto([inversor(QUATRO_MPPT, [[10, 10]] * 3 + [None], modulo=JINKO_470)], disjuntor=200)
    c["paralelo_4mppt_5strings"] = projeto([inversor(QUATRO_MPPT, [[12, 12], 12, 11, 10])], disjuntor=200)
    # (3 − 1) × Isc 14,15 A = 28,3 A > fusível de 25 A do Jinko: proteção por string obrigatória.
    c["paralelo_3_jinko"] = projeto(
        [inversor(PARALELO_3X, [[9, 9, 9], 9, None], modulo=JINKO_470, protecoes={**PROTECOES, "disjuntorCcA": 63})], disjuntor=100)
    c["3inv_paralelo"] = projeto([inversor(GROWATT_8K, [9, [9, 9]], modulo=JINKO_470) for _ in range(3)], disjuntor=200)
    tri = ["F1", "F2", "F3", "N"]
    c["trifasico_1inv"] = projeto([inversor(TRIFASICO, [10, 10, 10], fases=tri)], ligacao="trifasica", disjuntor=63)
    c["trifasico_misto"] = projeto(
        [inversor(TRIFASICO, [10, [10, 10], None], fases=tri), inversor(SOLIS_7K, [10, 10], fases=["F1", "F3"]),
         inversor(MONO_FN, [6, 6], fases=["F2", "N"])], ligacao="trifasica", disjuntor=125)
    c["trifasico_3mono"] = projeto(
        [inversor(SOLIS_7K, [10, 10], fases=f) for f in (["F1", "F2"], ["F2", "F3"], ["F1", "F3"])], ligacao="trifasica", disjuntor=125)
    c["trifasico_sem_neutro"] = projeto(
        [inversor(SOLIS_7K, [10, 10], status="existente", fases=["F1", "F2"]), inversor(TRIFASICO, [10, 10, 10], fases=["F1", "F2", "F3"])],
        ligacao="trifasica", disjuntor=63, tipo="ampliacao")
    c["mureta_aereo"] = projeto([inversor(SOLIS_7K, [10, 10])], disjuntor=63)
    c["mureta_aereo"]["dados"]["padrao"]["montagem"] = "mureta"
    c["mureta_subterraneo"] = projeto([inversor(TRIFASICO, [10, 10, 10], fases=tri)], ligacao="trifasica", disjuntor=63)
    c["mureta_subterraneo"]["dados"]["padrao"].update(montagem="mureta", ramal={"tipo": "subterraneo", "bitolaFaseMm2": 16, "bitolaNeutroMm2": 16})
    c["4inv_novo"] = projeto([inversor(SOLIS_7K, [10, 10]) for _ in range(4)], disjuntor=200)
    c["5inv_ampliacao"] = projeto(
        [inversor(SOLIS_7K, [10, 10], status="existente") for _ in range(3)] + [inversor(SOLIS_10K, [10, 10, 9]) for _ in range(2)],
        tipo="ampliacao", disjuntor=225)
    c["6inv_trifasico_misto"] = projeto(
        [inversor(SOLIS_7K, [10, 10], fases=f, status="existente") for f in (["F1", "F2"], ["F2", "F3"], ["F1", "F3"])]
        + [inversor(TRIFASICO, [10, [10, 10], None], fases=tri), inversor(GROWATT_8K, [9, [9, 9]], modulo=JINKO_470, fases=["F1", "F2"]),
           inversor(MONO_FN, [6, 6], fases=["F3", "N"])], tipo="ampliacao", ligacao="trifasica", disjuntor=250)
    c["dados_faltando"] = projeto(
        [inversor(SOLIS_7K, [10, 10], protecoes={**PROTECOES, "dpsCcInKa": None, "disjuntorCaKa": None},
                  distancias={"moduloInversorM": 30, "inversorQdgM": 25})])
    return c
