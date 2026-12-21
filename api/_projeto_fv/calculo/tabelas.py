"""Tabelas fixas do motor de cálculo (seção 5 do pedido e decisões aprovadas)."""

from __future__ import annotations

# NBR 5410, cobre, PVC 70 °C, método de referência B1.
# 2 condutores carregados (mono F-N e F-F): tabela da seção 5 do pedido.
IZ_2_CONDUTORES: dict[float, float] = {
    1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101, 35: 125,
}
# 3 condutores carregados (trifásico): coluna B1 da NBR 5410 (decisão Q8).
IZ_3_CONDUTORES: dict[float, float] = {
    1.5: 15.5, 2.5: 21, 4: 28, 6: 36, 10: 50, 16: 68, 25: 89, 35: 110,
}
SECOES_MM2: list[float] = sorted(IZ_2_CONDUTORES)

# Escalas comerciais.
DISJUNTOR_CC_A: list[float] = [16, 20, 25, 32, 40, 50, 63]  # seção 5
# Seção 5: "32, 40, 50, 63 A…" — completada com a série usual de disjuntores
# termomagnéticos (IEC 60898 / NBR NM 60898).
DISJUNTOR_CA_A: list[float] = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125]
# DPS CC: "valor comercial ≥ 1.000 Vcc". A mesma escala vale para a tensão
# nominal do disjuntor CC (que precisa ser ≥ Voc frio).
TENSAO_CC_COMERCIAL_V: list[float] = [1000, 1500]

DPS_CA_UC_V = 275.0  # seção 5: Uc = 275 V, Classe II

# Rede 127/220 V.
TENSAO_FN_V = 127.0
TENSAO_FF_V = 220.0

FATOR_DISJUNTOR_CC = 1.25
LIMITE_MICROGERACAO_W = 75_000  # REN ANEEL 1.000/2021

# Limiares das verificações (seção 5).
MARGEM_VOC_ATENCAO = 0.02  # margem < 2 % da tensão CC máx. do inversor
MARGEM_MPPT_ATENCAO = 0.05  # a menos de 5 % de um limite da faixa de MPPT
RELACAO_CC_CA_ATENCAO = 1.3
RELACAO_CC_CA_ERRO = 1.5
FRACAO_DISJUNTOR_GERAL_ATENCAO = 0.8


def proximo_comercial(valor: float, escala: list[float]) -> float | None:
    """Menor valor da escala ≥ valor (None se passar do maior)."""
    for v in escala:
        if v >= valor - 1e-9:
            return v
    return None


def iz(secao_mm2: float, trifasico: bool) -> float | None:
    tabela = IZ_3_CONDUTORES if trifasico else IZ_2_CONDUTORES
    return tabela.get(float(secao_mm2))


def pe_minimo(secao_fase_mm2: float) -> float:
    """NBR 5410 (tabela 58): PE igual à fase até 16 mm²; 16 mm² até 35 mm²; metade acima."""
    if secao_fase_mm2 <= 16:
        return secao_fase_mm2
    if secao_fase_mm2 <= 35:
        return 16.0
    return secao_fase_mm2 / 2
