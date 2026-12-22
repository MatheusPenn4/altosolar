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
# NBR 5410, cobre, EPR/HEPR (XLPE) 90 °C, método de referência B1.
IZ_2_CONDUTORES_EPR: dict[float, float] = {
    1.5: 23, 2.5: 31, 4: 42, 6: 54, 10: 75, 16: 100, 25: 133, 35: 164,
}
IZ_3_CONDUTORES_EPR: dict[float, float] = {
    1.5: 20, 2.5: 28, 4: 37, 6: 48, 10: 66, 16: 88, 25: 117, 35: 144,
}
SECOES_MM2: list[float] = sorted(IZ_2_CONDUTORES)

# Isolação do circuito CA: texto curto (mensagens), texto da prancha e
# critério do quadro.
ISOLACAO_CURTA = {"pvc_70": "PVC", "epr_90": "EPR/HEPR"}
ISOLACAO_CABO = {"pvc_70": "PVC 750 V", "epr_90": "EPR/HEPR 0,6/1 kV"}
ISOLACAO_CRITERIO = {"pvc_70": "PVC 70 °C", "epr_90": "EPR/HEPR 90 °C"}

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
# Isc máximo do módulo = 1,25 × Isc STC (NBR 16690). Usado, por padrão, na corrente
# reversa que decide se a proteção por string é obrigatória (regra configurável).
FATOR_ISC_MAX = 1.25
# Proteção por string (NBR 16690, 5.3.11.1): 1,5 × Isc < In < 2,4 × Isc (Isc STC) e
# In ≤ fusível máximo do módulo. Obrigatória quando (Sp − 1) × Isc máx. (ou Isc STC,
# conforme a configuração) passa do fusível máximo.
FATOR_STRING_MIN = 1.5
FATOR_STRING_MAX = 2.4
# Correntes nominais usuais de fusíveis gPV (IEC 60269-6).
PROTECAO_STRING_A: list[float] = [10, 12, 15, 16, 20, 25, 30, 32]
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


def iz(secao_mm2: float, trifasico: bool, isolacao: str = "pvc_70") -> float | None:
    if isolacao == "epr_90":
        tabela = IZ_3_CONDUTORES_EPR if trifasico else IZ_2_CONDUTORES_EPR
    else:
        tabela = IZ_3_CONDUTORES if trifasico else IZ_2_CONDUTORES
    return tabela.get(float(secao_mm2))


def iz_cc(secao_mm2: float) -> float | None:
    """Iz do cabo CC (2 condutores carregados: + e −).

    Usa a coluna B1 de cobre a 90 °C da NBR 5410 (a mesma do EPR/HEPR), que é
    conservadora para o cabo solar da NBR 16612 (90 °C em regime, instalado ao ar
    costuma conduzir mais). Sem fatores de correção de temperatura ou agrupamento.
    """
    return iz(secao_mm2, False, "epr_90")


def pe_minimo(secao_fase_mm2: float) -> float:
    """NBR 5410 (tabela 58): PE igual à fase até 16 mm²; 16 mm² até 35 mm²; metade acima."""
    if secao_fase_mm2 <= 16:
        return secao_fase_mm2
    if secao_fase_mm2 <= 35:
        return 16.0
    return secao_fase_mm2 / 2
