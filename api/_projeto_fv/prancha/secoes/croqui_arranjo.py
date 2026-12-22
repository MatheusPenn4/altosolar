"""Arranjo fotovoltaico em escala."""

from __future__ import annotations

from dataclasses import dataclass

from reportlab.lib.colors import HexColor

from calculo.motor import br
from prancha.base import C_GRY, C_INK, D
from prancha.modelo import InversorV, Modelo

VERMELHO = HexColor("#C0392B")


# ---------------------------------------------------------------------------
# Arranjo
# ---------------------------------------------------------------------------

ESCALAS = [100, 125, 150, 200, 250, 300, 400, 500, 750, 1000]
CORES_EXISTENTE = ["#B9B9B9", "#F2C14E", "#8D6E63", "#90A4AE"]
CORES_NOVO = ["#18A3B0", "#E07A00", "#7CB342", "#C2185B"]
AREA_X0, AREA_X1 = 698.0, 827.0
AREA_TOPO, AREA_BASE = 378.0, 282.0
INFO_LARG, INFO_ALT = 64.0, 6 * 2.75


@dataclass
class Bloco:
    inv: InversorV
    largura: float
    altura: float
    x: float = 0.0
    y: float = 0.0  # base dos módulos


def _cores(m: Modelo, inv: InversorV) -> list:
    paleta = CORES_EXISTENTE if (m.ampliacao and inv.existente) else CORES_NOVO
    return [HexColor(paleta[i % len(paleta)]) for i in range(len(inv.strings))]


def _dim_modulo(inv: InversorV) -> tuple[float, float] | None:
    """(largura, altura) em metros do maior módulo do inversor (retrato)."""
    dims = [(s.modulo.largura_mm, s.modulo.comprimento_mm) for s in inv.strings]
    if any(a is None or b is None for a, b in dims):
        return None
    return max(a for a, _ in dims) / 1000, max(b for _, b in dims) / 1000


def _empacotar(blocos: list[Bloco], fator: float) -> tuple[bool, float, float]:
    """Prateleiras da esquerda para a direita, de cima para baixo.
    Cada bloco ocupa: nome acima (+4), cota abaixo (−7) e cota lateral (+7).
    Retorna (coube, x livre na última prateleira, y da base da última prateleira)."""
    x = AREA_X0
    topo = AREA_TOPO
    alt_prateleira = 0.0
    for b in blocos:
        larg = b.largura * fator + 7
        alt = b.altura * fator + 4 + 7
        if x + larg > AREA_X1 and x > AREA_X0:
            topo -= alt_prateleira + 2
            x = AREA_X0
            alt_prateleira = 0.0
        if x + larg > AREA_X1:
            return False, 0, 0
        b.x = x
        b.y = topo - 4 - b.altura * fator
        alt_prateleira = max(alt_prateleira, alt)
        x += larg + 2
    base = topo - alt_prateleira
    if base < AREA_BASE:
        return False, 0, 0
    return True, x, base


def arranjo(d: D, m: Modelo) -> None:
    d.regiao = "arranjo"
    invs = m.invs_folha
    dims = [_dim_modulo(i) for i in invs]
    total_mod = sum(sum(s.n for s in i.strings) for i in invs)
    if any(x is None for x in dims):
        d.title(694, 384, "ARRANJO FOTOVOLTAICO", 3.8, "esquemático")
        d.text(698, 330, "Dimensões do módulo não cadastradas: o arranjo não pode ser desenhado em escala.", 2.0, "FI", C_GRY, maxw=128)
        return

    blocos = []
    for inv, (wm, hm) in zip(invs, dims):
        n = max(s.n for s in inv.strings)
        blocos.append(Bloco(inv, n * wm, len(inv.strings) * hm))

    escolhida = None
    for esc in ESCALAS:
        fator = 1000 / esc
        coube, x_livre, base = _empacotar(blocos, fator)
        if not coube:
            continue
        # Texto de resumo: à direita da última prateleira ou abaixo dela.
        if AREA_X1 - x_livre >= INFO_LARG:
            info = (x_livre, blocos[-1].y + blocos[-1].altura * fator)
        elif base - INFO_ALT - 2 >= AREA_BASE:
            info = (AREA_X0, base - 2)
        else:
            continue
        escolhida = (esc, fator, info)
        break
    if escolhida is None:
        esc = ESCALAS[-1]
        fator = 1000 / esc
        _empacotar(blocos, fator)
        info = (AREA_X0, AREA_BASE + INFO_ALT)
    else:
        esc, fator, info = escolhida
    d.title(694, 384, "ARRANJO FOTOVOLTAICO", 3.8, f"esquemático – esc. 1:{esc}")

    for b, (wm, hm) in zip(blocos, dims):
        cores = _cores(m, b.inv)
        mw, mh = wm * fator, hm * fator
        k = len(b.inv.strings)
        for r, s in enumerate(b.inv.strings):
            for i in range(s.n):
                x = b.x + i * mw
                y = b.y + (k - 1 - r) * mh
                d.rect(x + 0.12, y + 0.12, mw - 0.24, mh - 0.24, cores[r], 0.4 if mw > 2.5 else 0.25, fill=HexColor("#2C4F7C"))
                d.line(x + 0.4, y + mh / 2, x + mw - 0.4, y + mh / 2, HexColor("#5D7FAA"), 0.12)
        W, H = b.largura * fator, b.altura * fator
        d.line(b.x, b.y - 2, b.x + W, b.y - 2, C_INK, 0.2)
        d.line(b.x, b.y - 3, b.x, b.y - 1, C_INK, 0.2)
        d.line(b.x + W, b.y - 3, b.x + W, b.y - 1, C_INK, 0.2)
        d.text(b.x + W / 2, b.y - 5.0, f"{br(b.largura, 2)} m", 1.9, "F", C_INK, "c")
        d.line(b.x + W + 2, b.y, b.x + W + 2, b.y + H, C_INK, 0.2)
        d.text(b.x + W + 4.6, b.y + H / 2, f"{br(b.altura, 2)} m", 1.9, "F", C_INK, "c", rot=90)
        nome = m.titulo_arranjo(b.inv).replace("ARRANJO", "ARRANJO").replace("– EXISTENTE", "– existente").replace("– AMPLIAÇÃO", "– ampliação")
        n_mod = sum(s.n for s in b.inv.strings)
        sub = f"{n_mod} mód. · {br(b.inv.res.get('areaM2') or 0, 1)} m²"
        d.text(b.x, b.y + H + 2.0, nome, 2.1, "FB", maxw=W + 7)
        largura_nome = min(d.tw(nome, 2.1, "FB"), W + 7)
        if b.x + largura_nome + 2 + d.tw(sub, 1.9) <= b.x + W + 7:
            d.text(b.x + largura_nome + 2, b.y + H + 2.0, sub, 1.9, "F", C_GRY)

    # Legenda de cores (uma por status/string em uso).
    xx = 698.0
    vistos = []
    for inv in invs:
        rot = ("Existente" if inv.existente else "Ampliação") if m.ampliacao else ""
        for i, cor in enumerate(_cores(m, inv)):
            texto = f"{rot} – string {i + 1}" if rot else f"String {i + 1}"
            if texto in vistos:
                continue
            vistos.append(texto)
    passo = min(32.0, (827 - 698) / max(1, len(vistos)))
    for texto in vistos:
        status_novo = not texto.startswith("Existente")
        paleta = CORES_NOVO if (status_novo or not m.ampliacao) else CORES_EXISTENTE
        i = int(texto.rsplit(" ", 1)[-1]) - 1
        d.rect(xx, 275.2, 4, 2.6, HexColor(paleta[i % len(paleta)]), 0.6, fill=HexColor("#2C4F7C"))
        d.text(xx + 5, 275.6, texto, 1.9, maxw=passo - 6)
        xx += passo

    mods = m.descricao_modulos(invs)
    dims_txt = sorted({f"{br(s.modulo.comprimento_mm or 0, 0).replace('.', '')} × {br(s.modulo.largura_mm or 0, 0).replace('.', '')} mm"
                       for i in invs for s in i.strings})
    area = m.totais.get("areaM2")
    linhas = [(" + ".join(mods) if len(mods) > 1 else mods[0].replace(" × ", " módulos ", 1), "FB", C_INK)]
    linhas.append(f"{' / '.join(dims_txt)} cada – área total ≈ {br(area or 0, 1)} m²" if total_mod > 1 else f"{dims_txt[0]} – área {br(area or 0, 1)} m²")
    linhas += ["Módulos em retrato; contorno = string.", "Posição, azimute e inclinação conforme",
               "o local de instalação – confirmar em campo.", "Azimute ideal: Norte (0°)."]
    d.lines(info[0], info[1] - 2.0, linhas, 1.95, 2.75, maxw=827 - info[0])
    d.text(698, 268.5, "Disposição esquemática: representa quantidades e dimensões, não a posição real no telhado/estrutura.", 1.8, "FI", C_GRY,
           maxw=128)
