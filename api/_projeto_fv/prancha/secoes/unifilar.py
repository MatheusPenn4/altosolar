"""Diagrama unifilar e resumo da central geradora."""

from __future__ import annotations

from reportlab.lib.colors import HexColor, white

from calculo.motor import lista_br
from prancha.base import C_GRY, C_INK, C_LGR, C_MODD, C_PE, D
from prancha.modelo import TRACO, InversorV, Modelo, faixa_numeros, inteiro_ou, iu, kw, kwp, mm2, num

TRACEJADO = [2.2, 1.2]


def ticks(d: D, x: float, y: float, n: int, col=C_INK, passo: float = 1.6) -> None:
    """Marcas de quantidade de condutores."""
    for i in range(n):
        xx = x + i * passo
        d.line(xx - 1.0, y - 1.8, xx + 1.0, y + 1.8, col, 0.3)


def posicoes_ramos(n: int) -> tuple[list[float], float]:
    """y de cada ramo de inversor e y da saída para as cargas."""
    if n == 1:
        return [150.0], 186.0
    if n == 2:
        return [186.0, 114.0], 150.0
    return [198.0, 150.0, 102.0], 174.0


def _cabo_ca(inv: InversorV) -> str:
    a, b = inv.cabo("caInversorQdcaMm2"), inv.cabo("caQdcaQdgMm2")
    if a == b:
        return mm2(a)
    return f"{inteiro_ou(a)}/{inteiro_ou(b)} mm²"


def _strings_txt(inv: InversorV) -> str:
    ns = [s.n for s in inv.strings]
    k = len(ns)
    pot = kwp(inv.res.get("potenciaCcW"))
    if len(set(ns)) == 1:
        txt = f"{k} string{'s' if k > 1 else ''} × {ns[0]} = {pot}"
    else:
        txt = f"{k} strings ({' + '.join(str(n) for n in ns)}) = {pot}"
    if inv.paralelo:
        txt += " – " + lista_br([f"{len(c.strings)} em paralelo no MPPT{c.mppt}" for c in inv.circuitos if c.paralelo])
    return txt


def ramo(d: D, m: Modelo, inv: InversorV, yb: float) -> None:
    d.dot(125, yb, C_INK, 0.9)
    d.line(125, yb, 262, yb, C_INK, 0.45)
    d.rect(132, yb - 15, 38, 26, C_INK, 0.35, dash=TRACEJADO)
    d.text(133, yb + 12.8, f"QDCA-{inv.numero}", 2.0, "FB")
    d.breaker(137, yb, C_INK, 8)
    d.text(141, yb + 5.6, f"{inv.q_ca} – {iu(inv.prot('disjuntorCaA'), 'A')}", 1.9, "FB", C_INK, "c", maxw=17)
    d.dps(160, yb, yb - 11, C_INK, h=5.5, ym=yb - 5.5)
    d.gnd(160, yb - 11, C_PE, 0.9)
    d.text(162.5, yb - 6.4, "DPS", 1.8, "F")
    n_ca = len(inv.condutores) + 1  # fases, neutro e PE
    ticks(d, 173 - (0.6 if n_ca > 3 else 0), yb, n_ca, passo=1.6 if n_ca <= 3 else 1.1)
    d.text(175, yb + 3.2, inv.condutores_txt, 1.8, "F", C_INK, "c", maxw=11)
    d.text(175, yb - 4.8, _cabo_ca(inv), 1.8, "F", C_INK, "c", maxw=11)
    d.inverter(181, yb - 9, 22, 18)
    d.text(192, yb + 11.0, inv.rotulo, 2.0, "FB", inv.cor, "c")
    d.text(192, yb - 12.2, f"{inv.eq.fabricante} {kw(inv.eq.potencia_ca_w)}", 1.85, "F", C_INK, "c", maxw=26)
    d.rect(211, yb - 15, 40, 26, C_INK, 0.35, dash=TRACEJADO)
    d.text(212, yb + 12.8, f"SB CC-{inv.numero}", 2.0, "FB")
    d.breaker(216, yb, C_INK, 8)
    d.text(220, yb + 5.6, f"{faixa_numeros(inv.q_sb)} {iu(inv.prot('disjuntorCcA'), 'A')}", 1.9, "FB", C_INK, "c", maxw=17)
    if inv.f_strings:
        d.text(220, yb - 8.0, f"{inv.f_txt} gPV {iu(inv.prot('protecaoStringA'), 'A')}", 1.7, "F", C_INK, "c", maxw=17)
    d.dps(240, yb, yb - 11, C_INK, h=5.5, ym=yb - 5.5)
    d.gnd(240, yb - 11, C_PE, 0.9)
    d.text(242.5, yb - 6.4, "DPS", 1.8, "F")
    n_cond = 2 * len(inv.circuitos)  # strings em paralelo chegam unidas à string box
    ticks(d, 254, yb, n_cond, passo=1.6 if n_cond <= 4 else 1.0)
    d.text(256.5, yb + 3.2, "CC", 1.8, "F", C_INK, "c")
    ccj = inv.cabo("ccJuncaoMm2")
    if inv.tem_juncao and ccj is not None and ccj != inv.cabo("ccMm2"):
        # Strings unidas antes da string box: o trecho até o inversor tem outra seção.
        d.text(256.5, yb - 4.8, f"{mm2(inv.cabo('ccMm2'))} / {mm2(ccj)}", 1.8, "F", C_INK, "c", maxw=11)
        d.text(256.5, yb - 7.0, "strings / junção", 1.4, "FI", C_GRY, "c", maxw=11)
    else:
        d.text(256.5, yb - 4.8, mm2(inv.cabo("ccMm2")), 1.8, "F", C_INK, "c", maxw=11)
    for i in range(3):
        d.module(263 + i * 9, yb - 4, 8, 8, "", "")
    d.text(291, yb - 1.2, "…", 2.6, "FB", C_MODD)
    d.lines(263, yb + 13.0, [(m.titulo_arranjo(inv), "FB", inv.cor)], 2.0, maxw=82)
    d.lines(263, yb - 7.4, m.descricao_modulos([inv]) + [_strings_txt(inv)], 1.85, 2.45, maxw=82)


def _resumo(m: Modelo) -> list[tuple[str, str]]:
    t = m.totais
    invs = m.inversores
    if m.ampliacao:
        cc = f"{kwp(t['existente']['potenciaCcW'])} (existente) + {kwp(t['novo']['potenciaCcW'])} (ampliação) = {kwp(t['potenciaCcW'])}"
        ca = f"{kw(t['existente']['potenciaCaW'])} (existente) + {kw(t['novo']['potenciaCaW'])} (ampliação) = {kw(t['potenciaCaW'])}"
        n_ex = sum(sum(s.n for s in i.strings) for i in invs if i.existente)
        n_nv = sum(sum(s.n for s in i.strings) for i in invs if not i.existente)
        qtd_extra = f" ({n_ex} existentes + {n_nv} novos)"
    else:
        cc = kwp(t["potenciaCcW"])
        ca = kw(t["potenciaCaW"])
        qtd_extra = ""
    area = f"  –  área total ≈ {num(t.get('areaM2'), 1, 'm²')}" if t.get("areaM2") else ""
    qtd = " + ".join(m.descricao_modulos(invs)) + qtd_extra + area

    numerais = {1: "um", 2: "dois", 3: "três", 4: "quatro", 5: "cinco", 6: "seis"}
    grupos: dict[tuple[str, str], list[str]] = {}
    for inv in invs:
        grupos.setdefault((inv.tipo_txt, f"{iu(inv.res['ca'].get('tensaoV'), 'V')} {m.conexao_txt(inv)}"), []).append(inv.rotulo)
    if len(grupos) == 1:
        (tipo, lig), = grupos
        n = len(invs)
        nome = f"inversor {tipo}" if n == 1 else f"inversores {tipo}s"
        conexao_inv = f"{numerais.get(n, str(n))} {nome} {lig}"
    else:
        conexao_inv = "; ".join(f"{lista_br(v)}: {tipo} {lig}" for (tipo, lig), v in grupos.items())
    conexao = f"Baixa tensão, {m.ligacao_txt(minusculo=True)} – {conexao_inv}"

    classe = "Microgeração distribuída (≤ 75 kW)" if t.get("classificacao") == "microgeracao" else "Minigeração distribuída (> 75 kW)"

    vivas = {tuple(i.fases_vivas) for i in invs}
    if len(vivas) == 1:
        partes = [f"{num(i.eq.corrente_ca_max_a, 1, 'A')} ({i.rotulo})" for i in invs]
        soma = sum(i.eq.corrente_ca_max_a or 0 for i in invs)
        corrente = (" + ".join(partes) + f" = {num(soma, 1, 'A')}") if len(invs) > 1 else partes[0]
        rotulo_corrente = "Corrente CA nominal somada" if len(invs) > 1 else "Corrente CA nominal"
    else:
        rotulo_corrente = "Corrente CA somada por fase"
        corrente = " · ".join(f"{f}: {num(v, 1, 'A')}" for f, v in m.corrente_por_fase().items())
    return [
        ("Potência de módulos (CC)", cc),
        ("Potência de inversores (CA)", f"{ca}  →  potência instalada da GD"),
        ("Quantidade de módulos", qtd),
        ("Conexão", conexao),
        ("Classificação", f"{classe} – REN ANEEL nº 1.000/2021"),
        (rotulo_corrente, corrente),
    ]


def unifilar(d: D, m: Modelo) -> None:
    d.regiao = "unifilar"
    pd = m.dados.padrao
    d.title(32, 229, "DIAGRAMA UNIFILAR", 4.4, "sem escala")
    y0 = 150
    d.line(38, 132, 38, 168, C_INK, 1.2)
    d.lines(33.5, 128.5, [("REDE BT", "FB", C_INK), ("ENERGISA", "FB", C_INK), f"{pd.tensao} V", "60 Hz"], 2.1, 2.7)
    d.line(38, y0, 125, y0, C_INK, 0.45)
    d.dot(38, y0)
    d.rect(45, 134, 57, 34, C_INK, 0.35, dash=TRACEJADO)
    d.text(46, 170, "PADRÃO DE ENTRADA", 2.1, "FB")
    d.circle(60, y0, 6.2, C_INK, 0.4, fill=white)
    d.text(60, y0 + 0.6, "kWh", 2.2, "FB", C_INK, "c")
    d.line(56.3, y0 - 2.4, 63.7, y0 - 2.4, C_INK, 0.3)
    d.wire([(57.4, y0 - 1.6), (56.3, y0 - 2.4), (57.4, y0 - 3.2)], C_INK, 0.3)
    d.wire([(62.6, y0 - 1.6), (63.7, y0 - 2.4), (62.6, y0 - 3.2)], C_INK, 0.3)
    d.text(60, 137.2, "Medidor bidirecional", 1.9, "F", C_INK, "c")
    d.breaker(78, y0, C_INK, 8)
    d.text(82, y0 + 5.8, f"Q0 – {iu(pd.disjuntor_geral_a, 'A')}", 2.0, "FB", C_INK, "c")
    d.text(82, 140.5, "Disj. geral", 1.9, "F", C_INK, "c")
    d.text(82, 137.2, m.polos_geral() or TRACO, 1.9, "F", C_INK, "c")
    d.dot(94, y0)
    d.wire([(94, y0), (94, 140)], C_PE, 0.35)
    d.gnd(94, 140, C_PE, 1.0)
    d.text(96, 137.2, "BEP", 1.9, "FB", C_PE)
    n_fases = {"monofasica": 1, "trifasica": 3}.get(pd.ligacao or "", 2)
    ticks(d, 108 - (0.6 if n_fases == 3 else 0), y0, n_fases + 1, passo=1.6 if n_fases < 3 else 1.2)
    d.text(110, y0 + 3.2, "F + N" if n_fases == 1 else f"{n_fases}F + N", 1.9, "F", C_INK, "c")
    d.line(125, 84, 125, 212, C_INK, 1.4)
    d.text(125, 214.5, "QDG", 2.4, "FB", C_INK, "c")
    d.dot(125, y0, C_INK, 0.9)

    ys, yc = posicoes_ramos(len(m.invs_folha))
    d.dot(125, yc, C_INK, 0.9)
    d.wire([(125, yc), (140, yc)], C_INK, 0.4)
    d.wire([(138.6, yc + 1), (140.2, yc), (138.6, yc - 1)], C_INK, 0.35)
    d.text(142, yc - 0.8, "Cargas da UC (existentes)", 2.0, "FB")
    for inv, yb in zip(m.invs_folha, ys):
        ramo(d, m, inv, yb)
    if m.folhas > 1:
        d.text(128, 80.5, f"Também ligados ao QDG – {m.outra_folha_txt()}", 2.0, "FB", C_INK)

    # resumo
    d.rect(32, 16, 310, 54, C_LGR, 0.3, fill=HexColor("#F6F7F8"))
    titulo = "RESUMO DA CENTRAL GERADORA" + (" (após a ampliação)" if m.ampliacao else "")
    d.text(35, 64.2, titulo, 2.5, "FB")
    yy = 57.6
    for a, b in _resumo(m):
        d.text(35, yy, a, 2.15, "FB", maxw=52)
        d.text(88, yy, b, 2.15, "F", maxw=252)
        yy -= 6.8
