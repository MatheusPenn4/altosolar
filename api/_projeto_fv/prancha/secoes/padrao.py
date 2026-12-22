"""Detalhe do padrão de entrada (em poste ou em mureta) e modelo da placa de advertência."""

from __future__ import annotations

from typing import Optional

from reportlab.lib.colors import HexColor, white

from prancha.base import C_GRY, C_INK, C_YEL, D
from prancha.modelo import Modelo, inteiro_ou, iu, mm2

COBRE = HexColor("#B87333")


def _ramal_txt(m: Modelo) -> str:
    r = m.dados.padrao.ramal
    if r.tipo == "aereo":
        ramal = "Ramal de ligação aéreo multiplexado (Energisa)"
    elif r.tipo == "subterraneo":
        ramal = "Ramal de ligação subterrâneo (Energisa)"
    else:
        ramal = "Ramal de ligação (Energisa)"
    if r.bitola_fase_mm2 is not None and r.bitola_neutro_mm2 is not None:
        ramal += f" – fase {mm2(r.bitola_fase_mm2)} / neutro {mm2(r.bitola_neutro_mm2)}"
    return ramal


def _hastes_txt(m: Modelo) -> str:
    at = m.dados.padrao.aterramento
    if at.hastes is None:
        return "Haste(s) de aterramento com caixa de inspeção"
    return f"{at.hastes} haste{'s' if at.hastes != 1 else ''} de aterramento com caixa de inspeção"


def _itens(m: Modelo) -> list[str]:
    pd = m.dados.padrao
    r = pd.ramal
    ramal = _ramal_txt(m)
    at = pd.aterramento
    if at.hastes is None:
        hastes = "Haste(s) de aterramento com caixa de inspeção"
    else:
        hastes = f"{at.hastes} haste{'s' if at.hastes != 1 else ''} de aterramento com caixa de inspeção"
    return [
        ramal,
        "Armação secundária com isolador roldana",
        "Poste particular",
        "Eletroduto de entrada com curva de 180° (pingadeira)" if r.tipo != "subterraneo" else "Eletroduto de entrada (ramal subterrâneo)",
        "Caixa de medição padrão Energisa com medidor bidirecional",
        f"Disjuntor geral {m.polos_geral()} {iu(pd.disjuntor_geral_a, 'A')}".replace("  ", " "),
        "Placa de advertência 25 × 18 cm (ver modelo)",
        "Eletroduto do ramal de saída (para o QDG)",
        hastes,
        f"Condutor de aterramento Cu nu {mm2(at.bitola_mm2)} (BEP)",
        "Base de concretagem do poste",
    ]


def _chamada(d: D, n, xp, yp, xl, yl) -> None:
    d.line(xp, yp, xl, yl, C_GRY, 0.25)
    d.dot(xp, yp, C_GRY, 0.45)
    d.circle(xl, yl, 2.2, C_INK, 0.3, fill=white)
    d.text(xl, yl - 0.85, str(n), 2.2, "FB", C_INK, "c")


def _lista(d: D, itens: list[str]) -> None:
    y = 562.0
    for i, t in enumerate(itens, 1):
        d.circle(700, y + 0.8, 2.0, C_INK, 0.3, fill=white)
        d.text(700, y, str(i), 2.0, "FB", C_INK, "c")
        d.text(704, y, t, 2.15, maxw=826 - 704)
        y -= 5.6


def _solo(d: D, g: float) -> None:
    d.frect(553, 398, 140, g - 398, HexColor("#EFE9E1"))
    for i in range(0, 136, 4):
        d.line(553 + i, 398.3, 553 + i + 4, g - 0.3, HexColor("#CDBFAE"), 0.2)
    d.line(553, g, 693, g, C_INK, 0.5)


def _caixa_medicao(d: D, x: float, y: float) -> None:
    """Caixa de medição (26 × 33) com o medidor e o disjuntor geral."""
    d.rect(x, y, 26, 33, C_INK, 0.5, fill=HexColor("#F2F5F7"))
    d.rect(x + 4, y + 12, 12, 15, C_INK, 0.3, fill=white)
    d.text(x + 10, y + 21.5, "kWh", 2.0, "FB", C_INK, "c")
    d.text(x + 10, y + 14, "⇄", 3.0, "F", C_INK, "c")
    d.rect(x + 18, y + 15, 5, 9, C_INK, 0.3, fill=HexColor("#3A3A3A"))  # disjuntor
    d.rect(x + 19.6, y + 18, 1.8, 3, None, 0, fill=white)


def _placa_pequena(d: D, x: float, y: float) -> None:
    d.rect(x, y, 20, 12, C_INK, 0.3, fill=C_YEL)
    d.frect(x + 2, y + 7.5, 16, 3, C_INK)
    d.text(x + 10, y + 8.3, "CUIDADO", 1.9, "FB", C_YEL, "c")
    d.text(x + 10, y + 4.6, "RISCO DE CHOQUE", 1.35, "FB", C_INK, "c")
    d.text(x + 10, y + 2.6, "ELÉTRICO – GER. PRÓPRIA", 1.35, "FB", C_INK, "c")


def _mureta(d: D, m: Modelo) -> None:
    """Mureta de alvenaria com a caixa de medição embutida; no ramal aéreo, pontalete de aço na mureta."""
    pd = m.dados.padrao
    subterraneo = pd.ramal.tipo == "subterraneo"
    g = 420
    _solo(d, g)
    mx0, mx1, mtopo = 590.0, 644.0, 486.0
    d.rect(mx0 - 3, 408, mx1 - mx0 + 6, g - 408 + 1.0, C_GRY, 0.3, fill=HexColor("#D8D8D8"))  # fundação
    d.rect(mx0, g, mx1 - mx0, mtopo - g, C_INK, 0.45, fill=HexColor("#E3C9B5"))  # mureta
    for j, y in enumerate(range(int(g) + 6, int(mtopo), 6)):  # fiadas de tijolo
        d.line(mx0, y, mx1, y, HexColor("#C9A68C"), 0.2)
    d.rect(mx0 - 1.5, mtopo, mx1 - mx0 + 3, 2.2, C_INK, 0.3, fill=HexColor("#BDBDBD"))  # capa
    bx, by = 604.0, 447.0
    _caixa_medicao(d, bx, by)
    itens: list[tuple[str, Optional[tuple[float, float, float, float]]]] = []
    if not subterraneo:
        px = 596.0  # pontalete de aço engastado na mureta
        d.rect(px, mtopo + 2.2, 5, 560 - mtopo - 2.2, C_INK, 0.4, fill=HexColor("#C9CED3"))
        d.rect(px - 7, 552.5, 7, 2, C_INK, 0.3, fill=HexColor("#9AA0A6"))  # armação
        d.circle(px - 8, 553.5, 1.7, C_INK, 0.3, fill=white)  # isolador
        d.curva([(553, 566), ((563, 558), (575, 555.5), (px - 9.6, 553.8))], C_INK, 0.6)
        d.text(555, 569, "da rede Energisa", 2.0, "FI", C_GRY)
        d.wire([(px - 8, 551.8), (px - 8, 548), (px + 8.2, 548)], C_INK, 0.45)
        d.rect(px + 6.5, by + 33, 3.4, 548 - by - 33 + 2, C_INK, 0.3, fill=HexColor("#E8E8E8"))  # eletroduto de entrada
        d.wire([(px + 6.5, 550), (px + 8.2, 552.5), (px + 9.9, 550)], C_INK, 0.3)
        itens += [
            (_ramal_txt(m), (572, 558.0, 572, 545)),
            ("Armação secundária com isolador roldana", (px - 8, 555.2, px - 14, 565)),
            ("Pontalete de aço galvanizado fixado na mureta", (px + 2.5, 520, 580, 522)),
            ("Eletroduto de entrada com curva de 180° (pingadeira)", (px + 8.2, 515, 622, 530)),
        ]
    else:
        d.rect(bx + 3, g - 6, 3.4, by - g + 6, C_INK, 0.3, fill=HexColor("#E8E8E8"))  # eletroduto subterrâneo
        d.wire([(bx + 4.7, g - 5), (bx + 4.7, 402), (556, 402)], C_INK, 0.5, dash=[2, 1])
        d.text(556, 404, "da rede Energisa", 2.0, "FI", C_GRY)
        itens += [
            (_ramal_txt(m), (575, 402, 575, 410)),
            ("Eletroduto de entrada (ramal subterrâneo)", (bx + 4.7, 432, 582, 442)),
        ]
    d.rect(bx + 11.5, g - 6, 3.4, by - g + 6, C_INK, 0.3, fill=HexColor("#E8E8E8"))  # eletroduto de saída
    d.wire([(bx + 13.2, g - 5), (bx + 13.2, 409), (690, 409)], C_INK, 0.5, dash=[2, 1])
    d.text(690, 411, "ao QDG (ramal de saída)", 2.0, "FI", C_GRY, "r")
    _placa_pequena(d, 620, 428)
    d.rect(655, g - 2.5, 9, 4, C_INK, 0.35, fill=HexColor("#BFBFBF"))  # caixa de inspeção
    d.line(659.5, g - 2.5, 659.5, 399.5, COBRE, 1.0)  # haste
    d.wire([(bx + 26, 451), (659.5, 451), (659.5, g + 1.5)], COBRE, 0.45)
    itens += [
        ("Mureta de alvenaria com a caixa de medição embutida", (mx0 + 3, 475, 580, 478)),
        ("Caixa de medição padrão Energisa com medidor bidirecional", (bx + 10, 472, 622, 495) if subterraneo else (bx + 10, 472, 640, 500)),
        (f"Disjuntor geral {m.polos_geral()} {iu(pd.disjuntor_geral_a, 'A')}".replace("  ", " "), (bx + 20.5, 466, 650, 485)),
        ("Placa de advertência 25 × 18 cm (ver modelo)", (630, 434, 652, 440)),
        ("Eletroduto do ramal de saída (para o QDG)", (bx + 13.2, 432, 600, 432) if not subterraneo else (bx + 13.2, 438, 628, 414.5)),
        (_hastes_txt(m), (659.5, 403, 675, 405.5)),
        (f"Condutor de aterramento Cu nu {mm2(pd.aterramento.bitola_mm2)} (BEP)", (659.5, 440, 675, 445)),
        ("Fundação da mureta", (mx0 - 1, 414, 579, 428)),
    ]
    for n, (_, pt) in enumerate(itens, 1):
        if pt is not None:
            _chamada(d, n, *pt)
    _lista(d, [t for t, _ in itens])


def padrao(d: D, m: Modelo) -> None:
    d.regiao = "padrao"
    mureta = m.dados.padrao.montagem == "mureta"
    sub = ("existente, " if m.ampliacao else "") + ("em mureta" if mureta else "em poste") + " – sem escala"
    d.title(553, 573, "DETALHE DO PADRÃO DE ENTRADA", 3.8, sub)
    if mureta:
        _mureta(d, m)
    else:
        _poste(d, m)
    _modelo_placa(d)


def _poste(d: D, m: Modelo) -> None:
    subterraneo = m.dados.padrao.ramal.tipo == "subterraneo"
    g = 420  # nível do solo
    d.frect(553, 398, 140, g - 398, HexColor("#EFE9E1"))
    for i in range(0, 136, 4):
        d.line(553 + i, 398.3, 553 + i + 4, g - 0.3, HexColor("#CDBFAE"), 0.2)
    d.line(553, g, 693, g, C_INK, 0.5)
    d.rect(591, 404, 22, g - 404 + 1.5, C_GRY, 0.3, fill=HexColor("#D8D8D8"))  # base de concreto
    d.rect(598, 407, 7, 562 - 407, C_INK, 0.4, fill=HexColor("#C9CED3"))  # poste
    d.rect(591, 553.5, 7, 2, C_INK, 0.3, fill=HexColor("#9AA0A6"))  # armação
    d.circle(590, 554.5, 1.7, C_INK, 0.3, fill=white)  # isolador
    if not subterraneo:
        d.curva([(553, 566), ((565, 558), (578, 556), (588.4, 554.8))], C_INK, 0.6)
        d.text(555, 569, "da rede Energisa", 2.0, "FI", C_GRY)
        d.wire([(590, 552.8), (590, 549), (607.5, 549)], C_INK, 0.45)
        d.rect(605.5, 521, 3.4, 30, C_INK, 0.3, fill=HexColor("#E8E8E8"))  # eletroduto de entrada
        d.wire([(605.5, 551), (607.2, 553.5), (608.9, 551)], C_INK, 0.3)
    else:
        d.rect(605.5, g - 6, 3.4, 521 - g + 6, C_INK, 0.3, fill=HexColor("#E8E8E8"))  # eletroduto subterrâneo
        d.wire([(607.2, g - 5), (607.2, 402), (556, 402)], C_INK, 0.5, dash=[2, 1])
        d.text(556, 404, "da rede Energisa", 2.0, "FI", C_GRY)
    d.rect(603, 488, 26, 33, C_INK, 0.5, fill=HexColor("#F2F5F7"))  # caixa de medição
    d.rect(607, 500, 12, 15, C_INK, 0.3, fill=white)
    d.text(613, 509.5, "kWh", 2.0, "FB", C_INK, "c")
    d.text(613, 502, "⇄", 3.0, "F", C_INK, "c")
    d.rect(621, 503, 5, 9, C_INK, 0.3, fill=HexColor("#3A3A3A"))  # disjuntor
    d.rect(622.6, 506, 1.8, 3, None, 0, fill=white)
    d.rect(614.5, g - 6, 3.4, 488 - g + 6, C_INK, 0.3, fill=HexColor("#E8E8E8"))  # eletroduto de saída
    d.wire([(616.2, g - 5), (616.2, 409), (690, 409)], C_INK, 0.5, dash=[2, 1])
    d.text(690, 411, "ao QDG (ramal de saída)", 2.0, "FI", C_GRY, "r")
    d.rect(606, 474, 20, 12, C_INK, 0.3, fill=C_YEL)  # placa
    d.frect(608, 481.5, 16, 3, C_INK)
    d.text(616, 482.3, "CUIDADO", 1.9, "FB", C_YEL, "c")
    d.text(616, 478.6, "RISCO DE CHOQUE", 1.35, "FB", C_INK, "c")
    d.text(616, 476.6, "ELÉTRICO – GER. PRÓPRIA", 1.35, "FB", C_INK, "c")
    d.rect(637, g - 2.5, 9, 4, C_INK, 0.35, fill=HexColor("#BFBFBF"))  # caixa de inspeção
    d.line(641.5, g - 2.5, 641.5, 399.5, COBRE, 1.0)  # haste
    d.wire([(629, 492), (641.5, 492), (641.5, g + 1.5)], COBRE, 0.45)

    def chamada(n, xp, yp, xl, yl):
        d.line(xp, yp, xl, yl, C_GRY, 0.25)
        d.dot(xp, yp, C_GRY, 0.45)
        d.circle(xl, yl, 2.2, C_INK, 0.3, fill=white)
        d.text(xl, yl - 0.85, str(n), 2.2, "FB", C_INK, "c")

    pontos = [
        (1, 572, 558.6, 572, 547) if not subterraneo else (1, 575, 402, 575, 410),
        (2, 590, 556.3, 583, 566),
        (3, 601.5, 450, 580, 452),
        (4, 607, 535, 625, 545) if not subterraneo else (4, 607.2, 440, 590, 432),
        (5, 613, 515, 640, 530),
        (6, 623.5, 509, 646, 518),
        (7, 626, 480, 646, 485),
        (8, 617.9, 450, 636, 455),
        (9, 641.5, 403, 660, 405.5),
        (10, 641.5, 470, 660, 470),
        (11, 592, 410, 572, 413),
    ]
    for args in pontos:
        chamada(*args)
    _lista(d, _itens(m))


def _modelo_placa(d: D) -> None:
    d.text(700, 490, "MODELO DA PLACA DE ADVERTÊNCIA", 2.3, "FB")
    px, py, pw, ph = 704, 446, 50, 36
    d.rect(px, py, pw, ph, C_INK, 0.5, fill=C_YEL)
    d.frect(px + 5, py + ph - 12, pw - 10, 8, C_INK)
    d.text(px + pw / 2, py + ph - 9.6, "CUIDADO", 4.4, "FB", C_YEL, "c")
    d.text(px + pw / 2, py + 15.5, "RISCO DE CHOQUE", 3.4, "FB", C_INK, "c")
    d.text(px + pw / 2, py + 11.0, "ELÉTRICO", 3.4, "FB", C_INK, "c")
    d.text(px + pw / 2, py + 5.0, "GERAÇÃO PRÓPRIA", 3.4, "FB", C_INK, "c")
    d.line(px, py - 3, px + pw, py - 3, C_INK, 0.25)
    d.text(px + pw / 2, py - 6.2, "25 cm", 2.2, "F", C_INK, "c")
    d.line(px - 3, py, px - 3, py + ph, C_INK, 0.25)
    d.text(px - 4.2, py + ph / 2, "18 cm", 2.2, "F", C_INK, "c", rot=90)
    d.lines(
        759,
        478,
        ["PVC ou acrílico, espessura", "mínima de 1 mm; gravação", "indelével, tinta anticorrosiva", "(adesivo não aceito).", "",
         "Fixar junto à caixa de", "medição/proteção", "(NDU-013 Energisa)."],
        2.1,
        2.8,
    )
