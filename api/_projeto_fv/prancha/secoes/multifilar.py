"""Diagrama multifilar: uma linha por inversor, de cima para baixo:
strings → string box CC → inversor → QDCA → barramentos do QDG → padrão → rede.

A geometria segue a prancha de referência (3 inversores × 2 strings × 10
módulos) e se adapta a 1–3 inversores, 1–4 strings por inversor e ao número
de módulos de cada string.
"""

from __future__ import annotations

from calculo.motor import lista_br
from reportlab.lib.colors import white

from prancha.base import C_DCN, C_DCP, C_GRY, C_INK, C_PE, COR_FASE, D
from prancha.modelo import TRACO, InversorV, Modelo, faixa_numeros, inteiro_ou, iu, kw, lista_mppts, mm2, num

# Faixa útil das linhas (y) e altura de referência de uma linha.
Y_BAIXO, Y_ALTO = 244.0, 568.0
H_REF = 108.0
PASSO_MAX, ALTURA_MOD, PASSO_MIN = 8.2, 6.6, 5.0
# Com 1 ou 2 inversores sobra altura: módulos maiores (passo, altura) para
# ocupar melhor a área. A largura já é toda usada pelo diagrama.
GEOMETRIA_POR_N_INV = {1: (11.0, 9.0), 2: (9.6, 7.8)}


def _geometria_base(m: Modelo) -> tuple[float, float]:
    return GEOMETRIA_POR_N_INV.get(len(m.inversores), (PASSO_MAX, ALTURA_MOD))
SB_X0, SB_X1 = 172.0, 248.0
INV_X, INV_W = 255.0, 42.0
QDCA_X0, QDCA_X1 = 310.0, 372.0
X_QDG_ENTRADA = 388.0
BARRAS = {"F1": 396.0, "F2": 403.0, "N": 410.0, "PE": 418.0}
TRACEJADO = [2.2, 1.2]
X_REDE = 516.0


def _desc_dps_cc(inv: InversorV) -> str:
    u, i_n, imax = inv.prot("dpsCcUcpvV"), inv.prot("dpsCcInKa"), inv.prot("dpsCcImaxKa")
    corr = f"In/Imáx {iu(i_n, 'kA')}" if i_n is not None and i_n == imax else f"In {iu(i_n, 'kA')} / Imáx {iu(imax, 'kA')}"
    return f"DPS CC {iu(u, 'Vcc')} – {corr}"


def _desc_dps_ca(inv: InversorV) -> str:
    u, i_n, imax = inv.prot("dpsCaUcV"), inv.prot("dpsCaInKa"), inv.prot("dpsCaImaxKa")
    return f"DPS CA {iu(u, 'V')} – In {iu(i_n, 'kA')} / Imáx {iu(imax, 'kA')}"


def _desc_disj_ca(inv: InversorV) -> str:
    polos = "bipolar " if inv.ff else ""
    return f"{inv.q_ca}: disj. {polos}{iu(inv.prot('disjuntorCaA'), 'A')} – {iu(inv.prot('disjuntorCaKa'), 'kA')}"


def cabos_ca_txt(m: Modelo, inv: InversorV) -> list[str]:
    a, b, pe = inv.cabo("caInversorQdcaMm2"), inv.cabo("caQdcaQdgMm2"), inv.cabo("peMm2")
    ex = " (existente)" if (m.ampliacao and inv.existente) else ""
    if a == b:
        return [f"Inversor–QDCA–QDG: 2 × Cu {mm2(a)} {inv.isolacao}{ex}", f"+ PE Cu {mm2(pe)} (eletroduto exclusivo)"]
    return [f"Inversor–QDCA: Cu {mm2(a)} {inv.isolacao}{ex}", f"QDCA–QDG: Cu {mm2(b)} {inv.isolacao}{ex}", f"+ PE Cu {mm2(pe)}"]


def alturas_linhas(m: Modelo) -> tuple[list[float], float]:
    """y da base de cada linha (de cima para baixo) e a altura de cada uma."""
    n_inv = len(m.inversores)
    disponivel = Y_ALTO - Y_BAIXO
    altura = disponivel / n_inv
    # Linhas com altura de sobra: usa só o necessário (módulos no passo máximo),
    # centralizando o conjunto na faixa.
    necessaria = max(_altura_necessaria(inv, *_geometria_base(m)) for inv in m.inversores)
    altura = min(altura, max(H_REF, necessaria))
    total = altura * n_inv
    topo = Y_ALTO - (disponivel - total) / 2
    return [topo - altura * (i + 1) for i in range(n_inv)], altura


def _extra_topo(k: int) -> float:
    return 4.0 * k if k <= 2 else 3.0 * k


def _altura_necessaria(inv: InversorV, passo_max: float = PASSO_MAX, altura_mod: float = ALTURA_MOD) -> float:
    k = len(inv.strings)
    n = max(s.n for s in inv.strings)
    pilha = (n - 1) * passo_max + altura_mod
    return 12 + pilha + _extra_topo(k) + 2.4 + 5.2


def _geometria_pilha(n_max: int, disponivel: float, passo_max: float = PASSO_MAX,
                     altura_mod: float = ALTURA_MOD) -> tuple[float, float, bool]:
    """(passo, altura do módulo, resumida?) para caber `n_max` módulos em `disponivel` mm."""
    if (n_max - 1) * passo_max + altura_mod <= disponivel:
        return passo_max, altura_mod, False
    passo = disponivel / (n_max - 0.2)
    if passo >= PASSO_MIN:
        return passo, passo * 0.8, False
    return PASSO_MAX, ALTURA_MOD, True


def linha_inversor(d: D, m: Modelo, inv: InversorV, r: float, H: float) -> None:
    k = len(inv.strings)
    unidade = min(60.0, 118.0 / k)
    w = min(17.0, unidade * 0.43)
    x_col = [40.0 + i * unidade for i in range(k)] if k <= 2 else [34.0 + i * unidade for i in range(k)]
    passo_lane = 5.0 if k <= 3 else 4.0
    lanes = [166.0 - passo_lane * i for i in range(k)]

    tag_y = r + H - 5.2
    yb = r + 12
    yt_max = tag_y - 2.4 - _extra_topo(k)
    n_max = max(s.n for s in inv.strings)
    passo, h, resumida = _geometria_pilha(n_max, yt_max - yb, *_geometria_base(m))
    slots = 4 if resumida else n_max
    yt = yb + (slots - 1) * passo + h

    def loop_topo(i: int) -> float:
        return yt + (4 + 4 * (k - 1 - i) if k <= 2 else 3 + 3 * (k - 1 - i))

    db = 4.0 if k <= 2 else (2.8 if k == 3 else 2.2)

    def loop_base(i: int) -> float:
        return r + 3 + db * i

    s_niv = 8.0 if k <= 2 else (6.0 if k == 3 else 5.0)
    nivel_pos = [r + 76 - s_niv * i for i in range(k)]
    nivel_neg = [r + 42 + s_niv * i for i in range(k)]

    # ---------------- strings ----------------
    fundos: list[float] = []
    for i, s in enumerate(inv.strings):
        x0 = x_col[i]
        cx = x0 + w / 2
        watt = f"{inteiro_ou(s.modulo.pmax_w)} W"
        if resumida:
            # M1, M2, ⋮, Mn
            posicoes = [(0, s.m0), (1, s.m0 + 1), (3, s.m0 + s.n - 1)]
        else:
            posicoes = [(j, s.m0 + j) for j in range(s.n)]
        ys = []
        for slot, numero in posicoes:
            y = yt - h - slot * passo
            ys.append(y)
            d.module(x0, y, w, h, f"M{numero}", watt)
        if resumida:
            d.line(cx, ys[0], cx, ys[1] + h, C_INK, 0.3)
            d.line(cx, ys[1], cx, ys[2] + h, C_INK, 0.3, dash=[0.8, 0.8])
            yv = yt - h - 2 * passo + h / 2
            d.frect(cx - 1.4, yv - 1.6, 2.8, 3.2, white)
            d.text(cx, yv - 1.0, "⋮", 3.0, "FB", C_GRY, "c")
        else:
            for a, b in zip(ys, ys[1:]):
                d.line(cx, a, cx, b + h, C_INK, 0.3)
        fundo = ys[-1]
        fundos.append(fundo)
        gx = x0 - 3.5  # equipotencialização das molduras
        d.wire([(gx, yt - 1), (gx, r + 0.8)], C_PE, 0.3, dash=[1.6, 0.8])
        for y in ys:
            d.line(gx, y + h / 2, x0, y + h / 2, C_PE, 0.25, dash=[0.8, 0.6])

        d.wire([(cx, yt), (cx, loop_topo(i)), (lanes[i], loop_topo(i)), (lanes[i], nivel_pos[i]), (SB_X1, nivel_pos[i])], C_DCP, 0.4)
        d.wire([(cx, fundo), (cx, loop_base(i)), (lanes[i], loop_base(i)), (lanes[i], nivel_neg[i]), (SB_X1, nivel_neg[i])], C_DCN, 0.4)
        d.text(cx - 1.5, yt + 0.8, "+", 2.8, "FB", C_DCP, "r")
        d.text(cx - 1.5, fundo - 2.9, "−", 2.8, "FB", C_DCN, "r")

        c = s.calc
        d.lines(
            x0 + w + 2.5,
            yt - 2.4,
            [
                (f"STRING {s.indice}", "FB", C_INK),
                (f"→ MPPT {s.mppt}", "FB", inv.cor),
                f"{s.n} × {watt}p",
                num(c.get("potenciaW") and c["potenciaW"] / 1000, 2, "kWp"),
                f"Vmp {num(c.get('vmpStcV'), 1, 'V')}",
                f"Imp {num(c.get('impA'), 2, 'A')}",
                f"Voc {num(c.get('vocStcV'), 1, 'V')}",
                f"Isc {num(c.get('iscA'), 2, 'A')}",
            ],
            2.15,
            2.85,
            maxw=unidade - w - 7.0,
        )
    d.wire([(x_col[0] - 3.5, r + 0.8), (204, r + 0.8), (204, r + 14)], C_PE, 0.3, dash=[1.6, 0.8])

    # ---------------- STRING BOX ----------------
    d.rect(SB_X0, r + 10, SB_X1 - SB_X0, 72, C_INK, 0.35, dash=TRACEJADO)
    d.line(SB_X0 + 30, r + 14, SB_X1 - 3, r + 14, C_PE, 0.9)
    passo_q = 10.0 if k <= 2 else (8.0 if k == 3 else 7.0)
    x_q0 = 180.0 if k <= 2 else (178.0 if k == 3 else 176.0)
    for i in range(k):
        xq = x_q0 + passo_q * i
        a = d.breaker(xq, nivel_pos[i], C_DCP)
        b = d.breaker(xq, nivel_neg[i], C_DCN)
        d.line(a[0], b[1], a[0], a[1], C_INK, 0.25, dash=[1, 0.8])
        d.text(xq + 3, nivel_pos[i] + 3.3, inv.q_sb[i], 2.0, "FB", anchor="c")
    ordem = [(nivel_pos[i], C_DCP) for i in range(k)] + [(nivel_neg[i], C_DCN) for i in reversed(range(k))]
    x_dps0 = 214.0 if k <= 2 else 206.0
    passo_dps = 6.0 if k <= 3 else 5.0
    for j, (y, cor) in enumerate(ordem):
        d.dps(x_dps0 + passo_dps * j, y, r + 14, cor, h=6.5, ym=r + 27)
    d.text(SB_X0 + 1.5, r + 11.4, "PE", 2.0, "FB", C_PE)
    sb_linhas = [
        (f"STRING BOX CC-{inv.numero}{m.sufixo(inv, feminino=True)}", "FB", C_INK),
        f"{faixa_numeros(inv.q_sb)}: disj. CC bipolar {iu(inv.prot('disjuntorCcA'), 'A')} – {iu(inv.prot('disjuntorCcVcc'), 'Vcc')}",
        _desc_dps_cc(inv),
    ]
    d.lines(SB_X0, r + 92.3, sb_linhas, 2.15, 2.8, maxw=INV_X - SB_X0 - 3)

    # ---------------- INVERSOR ----------------
    d.inverter(INV_X, r + 36, INV_W, 46)
    for i, s in enumerate(inv.strings):
        d.dot(INV_X, nivel_pos[i], C_DCP, 0.55)
        d.dot(INV_X, nivel_neg[i], C_DCN, 0.55)
        d.text(INV_X + 1.2, nivel_pos[i] - 0.8, f"MPPT{s.mppt} +", 1.9, "FB", C_DCP, maxw=18)
        d.text(INV_X + 1.2, nivel_neg[i] + (0.8 if i == 0 else -0.8), f"MPPT{s.mppt} −", 1.9, "FB", C_DCN, maxw=18)
    if inv.mppts_sem_uso:
        y_meio = (nivel_pos[-1] + nivel_neg[-1]) / 2 - 0.6
        d.text(INV_X + 1.2, y_meio, f"{lista_mppts(inv.mppts_sem_uso)} – sem uso", 1.8, "FI", C_GRY, maxw=INV_W - 3)
    saidas = inv.condutores[:2]
    rotulos = ["L1", "L2"] if inv.ff else ["L", "N"]
    y_saida = [r + 72, r + 64]
    for cond, rot, y in zip(saidas, rotulos, y_saida):
        d.text(INV_X + INV_W - 1.2, y + 0.7, rot, 1.9, "FB", COR_FASE[cond], "r")
    e = inv.eq
    conexao = "monofásico (F–F)" if inv.ff else "monofásico (F–N)"
    inv_linhas = [
        (f"{inv.rotulo}  {e.fabricante.upper()} {e.modelo.upper()}", "FB", inv.cor),
        f"{kw(e.potencia_ca_w)} – {iu(inv.res['ca'].get('tensaoV'), 'V')} – {conexao}",
        f"{len(e.mppts)} MPPT – {inteiro_ou(e.mppt_min_v)} a {iu(e.mppt_max_v, 'V')} – "
        f"{iu(e.tensao_cc_max_v, 'Vcc')} máx. – {num(e.corrente_ca_max_a, 1, 'A')} CA",
    ]
    d.lines(INV_X, r + 92.3, inv_linhas, 2.15, 2.8, maxw=QDCA_X0 - INV_X - 2)

    # ---------------- QDCA ----------------
    for cond, y in zip(saidas, y_saida):
        d.wire([(INV_X + INV_W, y), (X_QDG_ENTRADA, y)], COR_FASE[cond], 0.45)
    d.wire([(INV_X + INV_W / 2 + 6, r + 36), (INV_X + INV_W / 2 + 6, r + 30), (313, r + 30)], C_PE, 0.35)
    d.wire([(SB_X1 - 3, r + 14), (306, r + 14), (306, r + 30), (313, r + 30)], C_PE, 0.35)
    d.rect(QDCA_X0, r + 24, QDCA_X1 - QDCA_X0, 58, C_INK, 0.35, dash=TRACEJADO)
    d.line(313, r + 30, 368, r + 30, C_PE, 0.9)
    q1 = d.breaker(318, y_saida[0], COR_FASE[saidas[0]])
    if inv.ff:
        q2 = d.breaker(318, y_saida[1], COR_FASE[saidas[1]])
        d.line(q1[0], q2[1], q1[0], q1[1], C_INK, 0.25, dash=[1, 0.8])
    d.text(316, r + 77.0, inv.q_ca, 2.0, "FB")
    for x, cond, y in zip((345, 353), saidas, y_saida):
        d.dps(x, y, r + 30, COR_FASE[cond], h=7, ym=r + 48)
    d.text(QDCA_X0 + 1.5, r + 26.0, "PE", 2.0, "FB", C_PE)
    qd_linhas = [(f"QDCA-{inv.numero}{m.sufixo(inv)}", "FB", C_INK), _desc_disj_ca(inv), _desc_dps_ca(inv)]
    d.lines(QDCA_X0, r + 92.3, qd_linhas, 2.15, 2.8, maxw=X_QDG_ENTRADA - QDCA_X0 - 1)
    d.lines(QDCA_X0 + 1.5, r + 20.8, [(s, "FI", C_GRY) for s in cabos_ca_txt(m, inv)], 1.9, 2.5, maxw=X_QDG_ENTRADA - QDCA_X0 - 3)
    d.wire([(368, r + 30), (BARRAS["PE"], r + 30)], C_PE, 0.4)

    # ---------------- identificação da linha ----------------
    largura = d.tag(32, tag_y, m.titulo_arranjo(inv), inv.cor, 2.5, 1.2)
    cc = mm2(inv.cabo("ccMm2"))
    if m.ampliacao and inv.existente:
        sub = f"em operação – sem alteração  ·  cabo solar Cu estanhado {cc} – 1,8 kVcc"
    elif m.ampliacao:
        sub = f"objeto desta solicitação  ·  cabo solar Cu estanhado {cc} – 1,8 kVcc (NBR 16612)"
    else:
        sub = f"cabo solar Cu estanhado {cc} – 1,8 kVcc (NBR 16612)"
    d.text(32 + largura + 3, tag_y + 1.2, sub, 2.1, "FI", C_GRY, maxw=SB_X0 - 32 - largura - 6)


def multifilar(d: D, m: Modelo) -> None:
    d.regiao = "multifilar"
    d.title(32, 575, "DIAGRAMA MULTIFILAR", 4.4, "sem escala")
    bases, H = alturas_linhas(m)
    for inv, r in zip(m.inversores, bases):
        linha_inversor(d, m, inv, r, H)

    # ---------------- QDG ----------------
    fases = m.fases_padrao
    barras = {f: BARRAS[f] for f in fases}
    barras["PE"] = BARRAS["PE"]
    r_min = min(bases)
    y0, y1 = r_min + 20, 538.0
    existente = " (existente)" if m.ampliacao else ""
    d.rect(389, y0 - 6, 36, y1 - y0 + 10, C_INK, 0.35, dash=TRACEJADO)
    for f, x in barras.items():
        cor = COR_FASE[f]
        d.line(x, y0, x, y1, cor, 1.1)
        d.text(x + 0.9, y0 + 2.0, f, 1.8, "FB", cor)
        d.line(x, y0, x, y0 - 14, cor, 0.4)
        d.wire([(x - 0.9, y0 - 12.4), (x, y0 - 14.6), (x + 0.9, y0 - 12.4)], cor, 0.35)
    for inv, r in zip(m.inversores, bases):
        for cond, y in zip(inv.condutores[:2], (r + 72, r + 64)):
            d.line(X_QDG_ENTRADA, y, barras[cond], y, COR_FASE[cond], 0.45)
            d.dot(barras[cond], y, COR_FASE[cond], 0.8)
        d.dot(barras["PE"], r + 30, C_PE, 0.8)

    rotulos = [i.rotulo for i in m.inversores]
    grupos: dict[str, list[str]] = {}
    for inv in m.inversores:
        grupos.setdefault(m.conexao_txt(inv), []).append(inv.rotulo)
    if len(grupos) == 1:
        ligacao = next(iter(grupos))
        tensao = inteiro_ou(m.inversores[0].res["ca"].get("tensaoV"))
        quem = f"({'todas ' if len(rotulos) > 1 else ''}{ligacao} – {tensao} V)"
    else:
        quem = "(" + "; ".join(f"{' e '.join(v)} {k}" for k, v in grupos.items()) + ")"
    plural = len(rotulos) > 1
    d.lines(
        428,
        432,
        [
            (f"QDG{existente}", "FB", C_INK),
            "Quadro de distribuição geral",
            "Barramentos " + " / ".join(list(barras)),
            f"Ponto de acoplamento {'das' if plural else 'da'}",
            f"{'gerações' if plural else 'geração'} {lista_br(rotulos)}",
            quem,
        ],
        2.1,
        2.7,
        maxw=86,
    )
    d.lines(428, y0 - 7.5, [("Circuitos de cargas", "FB", C_INK), "da UC (existentes)"], 2.1, 2.7)

    # ---------------- PADRÃO ----------------
    pd = m.dados.padrao
    px0, px1, py0, py1 = 444, 506, 500, 562
    d.rect(px0, py0, px1 - px0, py1 - py0, C_INK, 0.4, dash=TRACEJADO)
    niveis = {"F1": 553.0, "F2": 546.0, "N": 539.0}
    desloc = {f: 6.0 * i for i, f in enumerate(fases)}
    for f in fases:
        x = barras[f]
        d.wire([(x, y1), (x, niveis[f]), (518 + desloc[f], niveis[f])], COR_FASE[f], 0.45)
        d.dot(518 + desloc[f], niveis[f], COR_FASE[f], 0.75)
    vivas = [f for f in fases if f != "N"]
    alavancas = [d.breaker(452, niveis[f], COR_FASE[f], 7) for f in vivas]
    if len(alavancas) > 1:
        d.line(alavancas[0][0], alavancas[-1][1], alavancas[0][0], alavancas[0][1], C_INK, 0.25, dash=[1, 0.8])
    d.text(450, 557.0, "Q0", 2.0, "FB")
    d.meter(472, 534, 18, 23)
    d.lines(px0, 564.6, [(f"PADRÃO DE ENTRADA{existente}", "FB", C_INK)], 2.15)
    geral = f"Q0: disj. geral {m.polos_geral()} {iu(pd.disjuntor_geral_a, 'A')}".replace("  ", " ")
    d.lines(px0 + 1, py0 - 3.2, [geral, "Medidor bidirecional (Energisa)", f"Ligação {m.ligacao_txt().lower()} – {m.montagem_txt()}".rstrip(" –")],
            2.0, 2.6, maxw=X_REDE - px0 - 3)
    d.dot(462, niveis["N"], COR_FASE["N"], 0.7)
    d.wire([(462, niveis["N"]), (462, 480)], COR_FASE["N"], 0.4)
    d.line(BARRAS["PE"], 480, 470, 480, C_PE, 1.1)
    d.dot(BARRAS["PE"], 480, C_PE, 0.8)
    d.dot(462, 480, COR_FASE["N"], 0.7)
    d.text(472, 479.2, "BEP", 2.1, "FB", C_PE)
    d.wire([(466, 480), (466, 472)], C_PE, 0.45)
    d.gnd(466, 472, C_PE, 1.2)
    at = pd.aterramento
    hastes = TRACO if at.hastes is None else f"{at.hastes} haste{'s' if at.hastes != 1 else ''} de aterramento"
    d.lines(472, 474.5, [hastes, f"Cabo Cu nu {mm2(at.bitola_mm2)}", "TN-C-S: N e PE separados", "a partir do BEP"], 1.95, 2.55, maxw=X_REDE - 474)

    # ---------------- REDE ----------------
    for i, f in enumerate(fases):
        x = 518 + i * 6
        d.line(x, 290, x, 566, COR_FASE[f], 1.0)
        d.text(x, 285.5, f, 1.9, "FB", COR_FASE[f], "c")
    d.text(543, 428, f"REDE BT ENERGISA  –  {pd.tensao} V  –  60 Hz", 2.6, "FB", C_INK, "c", rot=90)
