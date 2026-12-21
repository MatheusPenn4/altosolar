"""Detalhe do padrão de entrada (em poste) e modelo da placa de advertência."""

from __future__ import annotations

from reportlab.lib.colors import HexColor, white

from prancha.base import C_GRY, C_INK, C_YEL, D
from prancha.modelo import Modelo, inteiro_ou, iu, mm2

COBRE = HexColor("#B87333")


def _itens(m: Modelo) -> list[str]:
    pd = m.dados.padrao
    r = pd.ramal
    if r.tipo == "aereo":
        ramal = "Ramal de ligação aéreo multiplexado (Energisa)"
    elif r.tipo == "subterraneo":
        ramal = "Ramal de ligação subterrâneo (Energisa)"
    else:
        ramal = "Ramal de ligação (Energisa)"
    if r.bitola_fase_mm2 is not None and r.bitola_neutro_mm2 is not None:
        ramal += f" – fase {mm2(r.bitola_fase_mm2)} / neutro {mm2(r.bitola_neutro_mm2)}"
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


def padrao(d: D, m: Modelo) -> None:
    d.regiao = "padrao"
    sub = ("existente, " if m.ampliacao else "") + "em poste – sem escala"
    d.title(553, 573, "DETALHE DO PADRÃO DE ENTRADA", 3.8, sub)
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
    y = 562.0
    for i, t in enumerate(_itens(m), 1):
        d.circle(700, y + 0.8, 2.0, C_INK, 0.3, fill=white)
        d.text(700, y, str(i), 2.0, "FB", C_INK, "c")
        d.text(704, y, t, 2.15, maxw=826 - 704)
        y -= 5.6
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
