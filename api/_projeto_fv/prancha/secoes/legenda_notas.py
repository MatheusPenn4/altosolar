"""Legenda e notas."""

from __future__ import annotations

from calculo.motor import br, lista_br
from prancha.base import C_DCN, C_DCP, C_INK, C_PE, COR_FASE, D
from prancha.modelo import Modelo, inteiro_ou, kw, mm2

TRACEJADO = [2.2, 1.2]


def legenda(d: D, m: Modelo) -> None:
    d.regiao = "legenda"
    d.title(352, 229, "LEGENDA", 3.6)
    itens1 = [
        ("mod", "Módulo fotovoltaico"),
        ("inv", "Inversor CC/CA"),
        ("brk", "Disjuntor (Q)"),
        ("dps", "Dispositivo de proteção contra surtos (DPS)"),
        ("met", "Medidor bidirecional"),
        ("gnd", "Aterramento"),
        ("bar", "Barramento"),
        ("box", "Limite de quadro / caixa"),
    ]
    nomes_fase = {"F1": "Fase F1", "F2": "Fase F2", "F3": "Fase F3", "N": "Neutro (N)"}
    itens2: list[tuple[object, str]] = [(C_DCP, "Condutor CC positivo (+)"), (C_DCN, "Condutor CC negativo (−)")]
    itens2 += [(COR_FASE[f], nomes_fase[f]) for f in m.fases_padrao]
    itens2 += [(C_PE, "Condutor de proteção (PE)"), ("eq", "Equipotencialização de molduras"), ("dot", "Conexão (junção)")]
    y = 219.0
    for k, t in itens1:
        x = 354
        if k == "mod":
            d.module(x, y - 3, 12, 6.5, "", "")
        elif k == "inv":
            d.inverter(x + 1, y - 3.8, 10, 7.6)
        elif k == "brk":
            d.line(x, y, x + 12, y, C_INK, 0.35)
            d.breaker(x + 3, y, C_INK, 6)
        elif k == "dps":
            d.dps(x + 6, y + 3.6, y - 3.6, C_INK, h=5, ym=y)
        elif k == "met":
            d.meter(x, y - 3.8, 12, 7.6)
        elif k == "gnd":
            d.line(x + 6, y + 2.5, x + 6, y + 1, C_PE, 0.35)
            d.gnd(x + 6, y + 1, C_PE, 1.0)
        elif k == "bar":
            d.line(x, y, x + 12, y, C_INK, 1.4)
        elif k == "box":
            d.rect(x, y - 3, 12, 6, C_INK, 0.35, dash=TRACEJADO)
        d.text(x + 16, y - 0.8, t, 2.3, maxw=80)
        y -= 8.5
    y = 219.0
    passo2 = min(8.5, 68.0 / (len(itens2) - 1))  # com F3 a lista tem um item a mais
    for k, t in itens2:
        x = 452
        if k == "eq":
            d.line(x, y, x + 12, y, C_PE, 0.35, dash=[1.6, 0.8])
        elif k == "dot":
            d.line(x, y, x + 12, y, C_INK, 0.35)
            d.line(x + 6, y, x + 6, y - 3, C_INK, 0.35)
            d.dot(x + 6, y)
        else:
            d.line(x, y, x + 12, y, k, 0.8)
        d.text(x + 16, y - 0.8, t, 2.3, maxw=80)
        y -= passo2


# ---------------------------------------------------------------------------
# Notas
# ---------------------------------------------------------------------------


def _itens_existentes(invs) -> str:
    rot = [i.rotulo for i in invs]
    nums = [str(i.numero) for i in invs]
    plural = len(invs) > 1
    arr = f"Arranjo{'s' if plural else ''} {lista_br(nums)}"
    sb = f"string box{'es' if plural else ''} {lista_br(['CC-' + n for n in nums])}"
    qd = lista_br([f"QDCA-{n}" for n in nums])
    return f"{arr}, {lista_br(rot)}, {sb}, {qd}"


def _composicao(m: Modelo, invs) -> str:
    mods = lista_br([t.replace(" × ", " módulos ", 1) for t in m.descricao_modulos(invs)])
    contagem: dict[str, int] = {}
    for i in invs:
        nome = f"{i.eq.fabricante} {i.eq.modelo} de {kw(i.eq.potencia_ca_w)}"
        contagem[nome] = contagem.get(nome, 0) + 1
    inversores = lista_br([nome if q == 1 else f"{q} × {nome}" for nome, q in contagem.items()])
    nums = [str(i.numero) for i in invs]
    plural = len(invs) > 1
    return (
        f"{mods}, inversor{'es' if plural else ''} {inversores}, "
        f"string box{'es' if plural else ''} {lista_br(['CC-' + n for n in nums])} e {lista_br([f'QDCA-{n}' for n in nums])}"
    )


def textos_notas(m: Modelo) -> list[str]:
    dados = m.dados
    invs = m.inversores
    existentes = [i for i in invs if i.existente]
    novos = [i for i in invs if not i.existente]
    notas: list[str] = []
    if m.ampliacao:
        anterior = dados.ampliacao.projeto_anterior_numero.strip()
        ref = f" (projeto aprovado nº {anterior})" if anterior else ""
        notas.append(
            f"Projeto de AMPLIAÇÃO de central de microgeração existente{ref}. Os itens indicados como “existente” "
            f"({_itens_existentes(existentes)}) estão em operação e permanecem inalterados."
        )
        arranjos = lista_br([str(i.numero) for i in novos])
        notas.append(f"A ampliação (Arranjo{'s' if len(novos) > 1 else ''} {arranjos}) compreende {_composicao(m, novos)}.")
    else:
        notas.append(f"Central de microgeração composta por {_composicao(m, invs)}.")
    notas += [
        "Instalações conforme ABNT NBR 5410:2004, ABNT NBR 16690:2019, ABNT NBR 5419:2015, normas NDU-001 e NDU-013 da Energisa "
        "e REN ANEEL nº 1.000/2021.",
        "Inversores com certificação INMETRO e ensaios conforme ABNT NBR 16149 / NBR 16150 e IEC 62116 (anti-ilhamento).",
        "Parametrização dos inversores: V < 0,8 pu ou V > 1,1 pu – desligar em 0,2 s; f < 57,5 Hz ou f > 62,0 Hz – desligar em 0,2 s; "
        "perda da rede (ilhamento) – cessar em até 2 s; reconexão somente 180 s após a normalização.",
        f"A injeção de energia {'pela ampliação ' if m.ampliacao else ''}somente será permitida após a aprovação e a vistoria da Energisa.",
    ]
    secoes_cc = sorted({inv.cabo("ccMm2") for inv in (novos if m.ampliacao else invs)} - {None})
    cc = lista_br([mm2(s) for s in secoes_cc]) if secoes_cc else mm2(None)
    notas.append(
        f"Circuitos CC em cabo solar Cu estanhado {cc}, dupla isolação 1,8 kVcc (ABNT NBR 16612), em eletroduto exclusivo, "
        "sem compartilhar com circuitos CA. Conectores MC4 do mesmo fabricante nos dois lados de cada conexão."
    )
    circuitos: dict[str, list] = {}
    for inv in novos if m.ampliacao else invs:
        a, b, pe = inv.cabo("caInversorQdcaMm2"), inv.cabo("caQdcaQdgMm2"), inv.cabo("peMm2")
        if inv.tri:
            fases = "três fases e neutro" if "N" in inv.condutores else "três fases"
        else:
            fases = "fases" if inv.ff else "fase e neutro"
        if a == b:
            cabo = f"{fases} Cu {mm2(a)} {inv.isolacao} + PE Cu {mm2(pe)} verde-amarelo em todo o percurso (inversor – QDCA – QDG)"
        else:
            cabo = (
                f"{fases} Cu {mm2(a)} (inversor – QDCA) e Cu {mm2(b)} (QDCA – QDG), {inv.isolacao}, "
                f"+ PE Cu {mm2(pe)} verde-amarelo em todo o percurso"
            )
        circuitos.setdefault(cabo, []).append(inv.rotulo)
    for cabo, rotulos in circuitos.items():
        quem = f"Circuitos CA do {lista_br(rotulos)}" if len(rotulos) > 1 else f"Circuito CA do {rotulos[0]}"
        notas.append(f"{quem}: {cabo}, em eletroduto exclusivo.")
    notas.append(
        "Esquema de aterramento TN-C-S: PEN até o padrão; N e PE separados a partir do BEP. Molduras e estruturas dos módulos "
        "equipotencializadas ao PE com Cu 6 mm²."
    )
    ucpv = [v for v in (i.prot("dpsCcUcpvV") for i in invs) if v is not None]
    uc = sorted({v for v in (i.prot("dpsCaUcV") for i in invs) if v is not None})
    partes = ["Disjuntores e DPS com certificação INMETRO."]
    if ucpv:
        partes.append(f"DPS CC com Ucpv ≥ {br(min(ucpv), 0)} Vcc;")
    if uc:
        partes.append(f"DPS CA com Uc = {' / '.join(inteiro_ou(v) for v in uc)} V.")
    notas.append(" ".join(partes).rstrip(";") + ("" if partes[-1].endswith(".") else "."))
    notas += [
        "Placa de advertência “CUIDADO – RISCO DE CHOQUE ELÉTRICO – GERAÇÃO PRÓPRIA”, 25 × 18 cm, em PVC ou acrílico com espessura "
        "mínima de 1 mm, gravação indelével (adesivo não aceito), junto à caixa de medição.",
        "Trajetos e comprimentos dos circuitos a confirmar em campo, respeitando os comprimentos máximos do quadro de dimensionamento.",
        f"Identificar quadros, string boxes, strings e circuitos com etiquetas indeléveis (ex.: “SB CC-{invs[-1].numero} – MPPT1”) "
        "e manter o diagrama unifilar junto ao QDCA.",
        "Execução condicionada à emissão de TRT/ART de projeto e execução pelo responsável técnico.",
    ]
    if dados.observacoes.strip():
        notas.append(dados.observacoes.strip())
    return notas


def notas(d: D, m: Modelo) -> None:
    d.regiao = "notas"
    d.title(352, 142, "NOTAS", 3.6)
    textos = textos_notas(m)
    # Maior fonte (até 2,25) em que todas as notas cabem acima de y = 13.
    tamanho = 2.25
    while tamanho > 1.5:
        lead = tamanho * 1.29
        y = 133.5
        for n in textos:
            y -= lead * len(d.quebrar(n, 186, tamanho)) + tamanho * 0.45
        if y + lead >= 13:
            break
        tamanho -= 0.05
    lead = tamanho * 1.29
    y = 133.5
    for i, n in enumerate(textos, 1):
        d.text(352, y, f"{i}.", tamanho, "FB")
        y = d.para(358, y, n, 186, tamanho, lead=lead) - tamanho * 0.45
