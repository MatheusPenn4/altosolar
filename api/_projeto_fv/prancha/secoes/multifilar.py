"""Diagrama multifilar: uma linha por inversor, de cima para baixo:
strings → string box CC → inversor → QDCA → barramentos do QDG → padrão → rede.

A geometria segue a prancha de referência (3 inversores × 2 strings × 10
módulos) e se adapta a 1–3 inversores, 1–4 strings por inversor e ao número
de módulos de cada string.
"""

from __future__ import annotations

from dataclasses import dataclass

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
    return GEOMETRIA_POR_N_INV.get(len(m.invs_folha), (PASSO_MAX, ALTURA_MOD))
SB_X0, SB_X1 = 172.0, 248.0
INV_X, INV_W = 255.0, 42.0
QDCA_X0, QDCA_X1 = 310.0, 372.0
X_QDG_ENTRADA = 388.0
BARRAS = {"F1": 396.0, "F2": 403.0, "N": 410.0, "PE": 418.0}
BARRAS_TRI = {"F1": 394.0, "F2": 400.0, "F3": 406.0, "N": 412.0, "PE": 419.0}


def barras_qdg(m: Modelo) -> dict[str, float]:
    """x de cada barramento do QDG (fases do padrão, N e PE)."""
    tabela = BARRAS_TRI if "F3" in m.fases_padrao else BARRAS
    return {f: tabela[f] for f in m.fases_padrao + ["PE"]}


def y_saidas(inv: InversorV, r: float) -> list[float]:
    """y de cada condutor de saída do inversor (fases e neutro), de cima para baixo."""
    n = len(inv.condutores)
    if n <= 2:
        return [r + 72, r + 64][:n]
    passo = 7.0 if n == 3 else 6.0
    return [r + 74 - passo * i for i in range(n)]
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
    polos = f"{inv.polos_ca} " if inv.polos_ca else ""
    return f"{inv.q_ca}: disj. {polos}{iu(inv.prot('disjuntorCaA'), 'A')} – {iu(inv.prot('disjuntorCaKa'), 'kA')}"


def cabos_ca_txt(m: Modelo, inv: InversorV) -> list[str]:
    a, b, pe = inv.cabo("caInversorQdcaMm2"), inv.cabo("caQdcaQdgMm2"), inv.cabo("peMm2")
    ex = " (existente)" if (m.ampliacao and inv.existente) else ""
    if a == b:
        return [f"Inversor–QDCA–QDG: {len(inv.condutores)} × Cu {mm2(a)} {inv.isolacao}{ex}", f"+ PE Cu {mm2(pe)} (eletroduto exclusivo)"]
    return [f"Inversor–QDCA: Cu {mm2(a)} {inv.isolacao}{ex}", f"QDCA–QDG: Cu {mm2(b)} {inv.isolacao}{ex}", f"+ PE Cu {mm2(pe)}"]


def alturas_linhas(m: Modelo) -> tuple[list[float], float]:
    """y da base de cada linha (de cima para baixo) e a altura de cada uma."""
    n_inv = len(m.invs_folha)
    disponivel = Y_ALTO - Y_BAIXO
    altura = disponivel / n_inv
    # Linhas com altura de sobra: usa só o necessário (módulos no passo máximo),
    # centralizando o conjunto na faixa.
    necessaria = max(_altura_necessaria(inv, *_geometria_base(m)) for inv in m.invs_folha)
    altura = min(altura, max(H_REF, necessaria))
    total = altura * n_inv
    topo = Y_ALTO - (disponivel - total) / 2
    return [topo - altura * (i + 1) for i in range(n_inv)], altura


def _extra_topo(k: int) -> float:
    return 4.0 * k if k <= 2 else 3.0 * k


def _extra_fusivel(inv: InversorV) -> float:
    """Altura a mais acima das strings para desenhar a proteção por string."""
    return 5.0 if inv.f_strings else 0.0


def _extra_fusivel_base(inv: InversorV) -> float:
    """Altura a mais abaixo das strings para o fusível do polo − (dois polos)."""
    return 5.0 if inv.f_dois_polos else 0.0


def _altura_necessaria(inv: InversorV, passo_max: float = PASSO_MAX, altura_mod: float = ALTURA_MOD) -> float:
    k = len(inv.circuitos)
    n = max(s.n for s in inv.strings)
    pilha = (n - 1) * passo_max + altura_mod
    return 12 + pilha + _extra_topo(k) + _extra_fusivel(inv) + _extra_fusivel_base(inv) + 2.4 + 5.2


def _geometria_pilha(n_max: int, disponivel: float, passo_max: float = PASSO_MAX,
                     altura_mod: float = ALTURA_MOD) -> tuple[float, float, bool]:
    """(passo, altura do módulo, resumida?) para caber `n_max` módulos em `disponivel` mm."""
    if (n_max - 1) * passo_max + altura_mod <= disponivel:
        return passo_max, altura_mod, False
    passo = disponivel / (n_max - 0.2)
    if passo >= PASSO_MIN:
        return passo, passo * 0.8, False
    return PASSO_MAX, ALTURA_MOD, True


GAP_PARALELO = 5.0  # entre strings do mesmo MPPT (cabe a equipotencialização)
TEXTO_MAX, TEXTO_MIN = 24.0, 13.0  # largura do texto de cada MPPT com strings em paralelo
MODULO_MIN_CONFORTAVEL = 9.0


@dataclass
class Grupo:
    """Posição horizontal de um MPPT: x de cada string, largura do módulo e do texto."""

    xs: list[float]
    w: float
    x_texto: float
    largura_texto: float


def grupos_de_strings(inv: InversorV) -> list[Grupo]:
    """Distribui os MPPTs na largura das strings; strings em paralelo ficam lado a lado."""
    gs = [len(c.strings) for c in inv.circuitos]
    total, k = sum(gs), len(gs)
    x0, largura = (40.0, 120.0) if total <= 2 else (34.0, 118.0)
    if not inv.paralelo:
        # Uma string por MPPT: a disposição da prancha de referência.
        u = min(60.0, 118.0 / k)
        w = min(17.0, u * 0.43)
        return [Grupo([x0 + i * u], w, x0 + i * u + w + 2.5, u - w - 7.0) for i in range(k)]
    gaps = sum(g - 1 for g in gs) * GAP_PARALELO
    # Mesmo texto para todos os MPPTs; o módulo fica com o resto (máx. 17 mm).
    texto = TEXTO_MAX
    w = (largura - gaps - k * (texto + 7.0)) / total
    if w < MODULO_MIN_CONFORTAVEL:
        texto = max(TEXTO_MIN, (largura - gaps - total * MODULO_MIN_CONFORTAVEL) / k - 7.0)
        w = (largura - gaps - k * (texto + 7.0)) / total
    if w > 17.0:
        w = 17.0
        texto = min(60.0, (largura - gaps - total * w) / k - 7.0)
    grupos = []
    x = x0
    for g in gs:
        xs = [x + j * (w + GAP_PARALELO) for j in range(g)]
        x_texto = xs[-1] + w + 2.5
        grupos.append(Grupo(xs, w, x_texto, texto))
        x = x_texto + texto + 4.5
    return grupos


def _textos_grupo(c, watt: str) -> list:
    """Texto ao lado do grupo: o da string ou, em paralelo, o do conjunto no MPPT."""
    s = c.strings[0]
    calc = s.calc
    if not c.paralelo:
        return [
            (f"STRING {s.indice}", "FB", C_INK),
            (f"→ MPPT {s.mppt}", "FB", None),
            f"{s.n} × {watt}p",
            num(calc.get("potenciaW") and calc["potenciaW"] / 1000, 2, "kWp"),
            f"Vmp {num(calc.get('vmpStcV'), 1, 'V')}",
            f"Imp {num(calc.get('impA'), 2, 'A')}",
            f"Voc {num(calc.get('vocStcV'), 1, 'V')}",
            f"Isc {num(calc.get('iscA'), 2, 'A')}",
        ]
    g = len(c.strings)
    indices = [x.indice for x in c.strings]
    nomes = f"STRINGS {indices[0]} e {indices[1]}" if g == 2 else f"STRINGS {indices[0]} a {indices[-1]}"
    ns = {x.n for x in c.strings}
    serie = f"{g} × {s.n} × {watt}p" if len(ns) == 1 else " + ".join(f"{x.n}" for x in c.strings) + f" × {watt}p"
    pot = sum((x.calc.get("potenciaW") or 0) for x in c.strings) / 1000
    return [
        (nomes, "FB", C_INK),
        (f"→ MPPT {s.mppt}", "FB", None),
        serie,
        num(pot, 2, "kWp"),
        f"Vmp {num(calc.get('vmpStcV'), 1, 'V')}",
        f"Imp {g}×{num(calc.get('impA'), 2, 'A')}",
        f"Voc {num(calc.get('vocStcV'), 1, 'V')}",
        f"Isc {g}×{num(calc.get('iscA'), 2, 'A')}",
    ]


def _maior_modulo(m: Modelo) -> int:
    return max(s.m0 + s.n - 1 for inv in m.invs_folha for s in inv.strings)


def linha_inversor(d: D, m: Modelo, inv: InversorV, r: float, H: float) -> None:
    k = len(inv.circuitos)
    grupos = grupos_de_strings(inv)
    w = grupos[0].w
    passo_lane = 5.0 if k <= 3 else 4.0
    lanes = [166.0 - passo_lane * i for i in range(k)]

    tag_y = r + H - 5.2
    yb = r + 12 + _extra_fusivel_base(inv)
    ext_f = _extra_fusivel(inv)
    yt_max = tag_y - 2.4 - _extra_topo(k) - ext_f
    n_max = max(s.n for s in inv.strings)
    passo, h, resumida = _geometria_pilha(n_max, yt_max - yb, *_geometria_base(m))
    slots = 4 if resumida else n_max
    yt = yb + (slots - 1) * passo + h

    def loop_topo(i: int) -> float:
        return yt + ext_f + (4 + 4 * (k - 1 - i) if k <= 2 else 3 + 3 * (k - 1 - i))

    db = 4.0 if k <= 2 else (2.8 if k == 3 else 2.2)

    def loop_base(i: int) -> float:
        return r + 3 + db * i

    s_niv = 8.0 if k <= 2 else (6.0 if k == 3 else 5.0)
    nivel_pos = [r + 76 - s_niv * i for i in range(k)]
    nivel_neg = [r + 42 + s_niv * i for i in range(k)]

    # ---------------- strings ----------------
    for i, (c, gr) in enumerate(zip(inv.circuitos, grupos)):
        cxs = [x + w / 2 for x in gr.xs]
        for s, x0 in zip(c.strings, gr.xs):
            _string(d, s, x0, w, h, yt, passo, resumida, r + 0.8, _maior_modulo(m))
        # Strings em paralelo: unidas no alto (+) e embaixo (−) antes de seguir para a string box.
        topo, base = loop_topo(i), loop_base(i)
        d.wire([(cxs[0], topo), (lanes[i], topo), (lanes[i], nivel_pos[i]), (SB_X1, nivel_pos[i])], C_DCP, 0.4)
        d.wire([(cxs[0], base), (lanes[i], base), (lanes[i], nivel_neg[i]), (SB_X1, nivel_neg[i])], C_DCN, 0.4)
        for j, (s, cx) in enumerate(zip(c.strings, cxs)):
            fundo = yt - h - ((3 if resumida else s.n - 1) * passo)
            d.wire([(cx, yt), (cx, topo)], C_DCP, 0.4)
            d.wire([(cx, fundo), (cx, base)], C_DCN, 0.4)
            if j > 0:
                d.dot(cx, topo, C_DCP, 0.55)
                d.dot(cx, base, C_DCN, 0.55)
            if c.f:
                # Proteção da string antes da união com as outras do MPPT (no + e, em
                # arranjo não aterrado, também no −).
                d.fuse(cx, yt + 1.0, C_DCP)
                d.text(cx + 1.2, yt + 1.7, c.f[j] + ("+" if c.f_dois_polos else ""), 1.6, "FB", C_INK)
                if c.f_dois_polos:
                    d.fuse(cx, fundo - 1.0 - 3.4, C_DCN)
                    d.text(cx + 1.2, fundo - 3.6, c.f[j] + "−", 1.6, "FB", C_INK)
        watt = f"{inteiro_ou(c.strings[0].modulo.pmax_w)} W"
        linhas = [(t[0], t[1], t[2] or inv.cor) if isinstance(t, tuple) else (t, "F", C_INK) for t in _textos_grupo(c, watt)]
        # Um só tamanho para o bloco: o da linha que mais precisa reduzir.
        tam = min(d.ajustar(t, 2.15, f, gr.largura_texto) for t, f, _ in linhas)
        d.lines(gr.x_texto, yt - 2.4, linhas, tam, 2.85 * tam / 2.15, maxw=gr.largura_texto)
    d.wire([(grupos[0].xs[0] - 3.5, r + 0.8), (204, r + 0.8), (204, r + 14)], C_PE, 0.3, dash=[1.6, 0.8])
    _resto_da_linha(d, m, inv, r, H, k, nivel_pos, nivel_neg, tag_y)


def _string(d: D, s, x0: float, w: float, h: float, yt: float, passo: float, resumida: bool, y_pe: float,
            maior_numero: int) -> None:
    """Módulos de uma string (do + no alto ao − embaixo) e a equipotencialização das molduras."""
    cx = x0 + w / 2
    watt = f"{inteiro_ou(s.modulo.pmax_w)} W"
    # Mesma fonte em todos os módulos da folha: a do maior número (M100 em diante é mais largo).
    fs, cabe = d.fonte_modulo(w, h, f"M{maior_numero}", watt)
    if not cabe:
        fs = None
    if resumida:
        # M1, M2, ⋮, Mn
        posicoes = [(0, s.m0), (1, s.m0 + 1), (3, s.m0 + s.n - 1)]
    else:
        posicoes = [(j, s.m0 + j) for j in range(s.n)]
    ys = []
    for slot, numero in posicoes:
        y = yt - h - slot * passo
        ys.append(y)
        d.module(x0, y, w, h, f"M{numero}", watt, fs=fs)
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
    gx = x0 - 3.5  # equipotencialização das molduras
    d.wire([(gx, yt - 1), (gx, y_pe)], C_PE, 0.3, dash=[1.6, 0.8])
    for y in ys:
        d.line(gx, y + h / 2, x0, y + h / 2, C_PE, 0.25, dash=[0.8, 0.6])
    d.text(cx - 1.5, yt + 0.8, "+", 2.8, "FB", C_DCP, "r")
    d.text(cx - 1.5, fundo - 2.9, "−", 2.8, "FB", C_DCN, "r")


def _resto_da_linha(d: D, m: Modelo, inv: InversorV, r: float, H: float, k: int, nivel_pos, nivel_neg, tag_y) -> None:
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
    ] + ([f"{inv.f_txt} (nas strings{', polos + e −' if inv.f_dois_polos else ''}): fusível gPV "
          f"{iu(inv.prot('protecaoStringA'), 'A')} – {iu(inv.prot('disjuntorCcVcc'), 'Vcc')}"] if inv.f_strings else [])
    d.lines(SB_X0, r + 92.3, sb_linhas, 2.15, 2.8, maxw=INV_X - SB_X0 - 3)

    # ---------------- INVERSOR ----------------
    d.inverter(INV_X, r + 36, INV_W, 46)
    for i, c in enumerate(inv.circuitos):
        d.dot(INV_X, nivel_pos[i], C_DCP, 0.55)
        d.dot(INV_X, nivel_neg[i], C_DCN, 0.55)
        d.text(INV_X + 1.2, nivel_pos[i] - 0.8, f"MPPT{c.mppt} +", 1.9, "FB", C_DCP, maxw=18)
        d.text(INV_X + 1.2, nivel_neg[i] + (0.8 if i == 0 else -0.8), f"MPPT{c.mppt} −", 1.9, "FB", C_DCN, maxw=18)
    if inv.mppts_sem_uso:
        y_meio = (nivel_pos[-1] + nivel_neg[-1]) / 2 - 0.6
        d.text(INV_X + 1.2, y_meio, f"{lista_mppts(inv.mppts_sem_uso)} – sem uso", 1.8, "FI", C_GRY, maxw=INV_W - 3)
    saidas = inv.condutores
    y_saida = y_saidas(inv, r)
    for cond, rot, y in zip(saidas, inv.rotulos_saida, y_saida):
        d.text(INV_X + INV_W - 1.2, y + 0.7, rot, 1.9, "FB", COR_FASE[cond], "r")
    e = inv.eq
    if inv.tri:
        conexao = "trifásico (3F+N)" if "N" in saidas else "trifásico (3F)"
    else:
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
    # Disjuntor nas fases (o neutro passa direto); polos ligados pela alavanca.
    alavancas = [d.breaker(318, y, COR_FASE[c]) for c, y in zip(saidas, y_saida) if c != "N"]
    if len(alavancas) > 1:
        d.line(alavancas[0][0], alavancas[-1][1], alavancas[0][0], alavancas[0][1], C_INK, 0.25, dash=[1, 0.8])
    d.text(316, r + (77.0 if len(saidas) <= 2 else 79.3), inv.q_ca, 2.0, "FB")
    xs_dps = {2: (345, 353), 3: (341, 348, 355), 4: (339, 345.5, 352, 358.5)}[len(saidas)]
    for x, cond, y in zip(xs_dps, saidas, y_saida):
        d.dps(x, y, r + 30, COR_FASE[cond], h=7, ym=r + 48)
    d.text(QDCA_X0 + 1.5, r + 26.0, "PE", 2.0, "FB", C_PE)
    qd_linhas = [(f"QDCA-{inv.numero}{m.sufixo(inv)}", "FB", C_INK), _desc_disj_ca(inv), _desc_dps_ca(inv)]
    d.lines(QDCA_X0, r + 92.3, qd_linhas, 2.15, 2.8, maxw=X_QDG_ENTRADA - QDCA_X0 - 1)
    d.lines(QDCA_X0 + 1.5, r + 20.8, [(s, "FI", C_GRY) for s in cabos_ca_txt(m, inv)], 1.9, 2.5, maxw=X_QDG_ENTRADA - QDCA_X0 - 3)
    d.wire([(368, r + 30), (barras_qdg(m)["PE"], r + 30)], C_PE, 0.4)

    # ---------------- identificação da linha ----------------
    largura = d.tag(32, tag_y, m.titulo_arranjo(inv), inv.cor, 2.5, 1.2)
    cc = mm2(inv.cabo("ccMm2"))
    ccj = inv.cabo("ccJuncaoMm2")
    if inv.tem_juncao and ccj is not None and ccj != inv.cabo("ccMm2"):
        cc += f" (da junção ao inversor: {mm2(ccj)})"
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
    for inv, r in zip(m.invs_folha, bases):
        linha_inversor(d, m, inv, r, H)

    # ---------------- QDG ----------------
    fases = m.fases_padrao
    barras = barras_qdg(m)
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
    for inv, r in zip(m.invs_folha, bases):
        for cond, y in zip(inv.condutores, y_saidas(inv, r)):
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
        ] + ([(m.outra_folha_txt(), "FB", C_INK)] if m.folhas > 1 else []),
        2.1,
        2.7,
        maxw=86,
    )
    d.lines(428, y0 - 7.5, [("Circuitos de cargas", "FB", C_INK), "da UC (existentes)"], 2.1, 2.7)

    # ---------------- PADRÃO ----------------
    pd = m.dados.padrao
    px0, px1, py0, py1 = 444, 506, 500, 562
    d.rect(px0, py0, px1 - px0, py1 - py0, C_INK, 0.4, dash=TRACEJADO)
    niveis = {"F1": 556.0, "F2": 550.0, "F3": 544.0, "N": 538.0} if "F3" in fases else {"F1": 553.0, "F2": 546.0, "N": 539.0}
    desloc = {f: 6.0 * i for i, f in enumerate(fases)}
    for f in fases:
        x = barras[f]
        d.wire([(x, y1), (x, niveis[f]), (518 + desloc[f], niveis[f])], COR_FASE[f], 0.45)
        d.dot(518 + desloc[f], niveis[f], COR_FASE[f], 0.75)
    vivas = [f for f in fases if f != "N"]
    alavancas = [d.breaker(452, niveis[f], COR_FASE[f], 7) for f in vivas]
    if len(alavancas) > 1:
        d.line(alavancas[0][0], alavancas[-1][1], alavancas[0][0], alavancas[0][1], C_INK, 0.25, dash=[1, 0.8])
    d.text(450, 559.3 if "F3" in fases else 557.0, "Q0", 2.0, "FB")
    d.meter(472, 534, 18, 23)
    d.lines(px0, 564.6, [(f"PADRÃO DE ENTRADA{existente}", "FB", C_INK)], 2.15)
    geral = f"Q0: disj. geral {m.polos_geral()} {iu(pd.disjuntor_geral_a, 'A')}".replace("  ", " ")
    d.lines(px0 + 1, py0 - 3.2, [geral, "Medidor bidirecional (Energisa)", f"Ligação {m.ligacao_txt(minusculo=True)} – {m.montagem_txt()}".rstrip(" –")],
            2.0, 2.6, maxw=X_REDE - px0 - 3)
    d.dot(462, niveis["N"], COR_FASE["N"], 0.7)
    d.wire([(462, niveis["N"]), (462, 480)], COR_FASE["N"], 0.4)
    d.line(barras["PE"], 480, 470, 480, C_PE, 1.1)
    d.dot(barras["PE"], 480, C_PE, 0.8)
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
