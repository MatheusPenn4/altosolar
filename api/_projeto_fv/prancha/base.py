"""Primitivas de desenho e símbolos elétricos da prancha (A1 paisagem, unidades em mm).

Adaptado de `codigo_referencia/base.py` (o código que gerou as pranchas de
referência). Diferenças:
  * fontes DejaVu Sans Condensed embutidas a partir de `assets/fonts` (a Vercel
    não tem fontes do sistema);
  * cada texto e símbolo desenhado é registrado com a seção a que pertence, para
    o teste automático de sobreposição e de limites (`Registro`);
  * o PDF é gerado em memória.
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass, field
from pathlib import Path

from reportlab.lib.colors import Color, HexColor, white
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONTES = Path(__file__).resolve().parents[1] / "assets" / "fonts"
_FONTES_OK = False


def registrar_fontes() -> None:
    global _FONTES_OK
    if _FONTES_OK:
        return
    pdfmetrics.registerFont(TTFont("F", str(FONTES / "DejaVuSansCondensed.ttf")))
    pdfmetrics.registerFont(TTFont("FB", str(FONTES / "DejaVuSansCondensed-Bold.ttf")))
    pdfmetrics.registerFont(TTFont("FI", str(FONTES / "DejaVuSansCondensed-Oblique.ttf")))
    _FONTES_OK = True


PAGE_W, PAGE_H = 841, 594  # A1 paisagem (mm)

# Paleta (cores de condutores e destaques) — a mesma da referência.
C_DCP = HexColor("#D62828")  # CC positivo
C_DCN = HexColor("#1B1B1B")  # CC negativo
C_F1 = HexColor("#B8650A")  # fase F1
C_F2 = HexColor("#6A3FA0")  # fase F2
C_F3 = HexColor("#C2185B")  # fase F3 (decisão Q8)
C_N = HexColor("#1E7FD8")  # neutro
C_PE = HexColor("#2E8B3E")  # proteção (PE)
C_INK = HexColor("#1B1B1B")
C_GRY = HexColor("#6B6B6B")
C_LGR = HexColor("#BDBDBD")
C_ACC = HexColor("#0F6E78")  # novo / ampliação
C_EXI = HexColor("#7A7A7A")  # existente
C_MOD = HexColor("#DCE8F5")
C_MODD = HexColor("#24456E")
C_YEL = HexColor("#F7D417")

COR_FASE = {"F1": C_F1, "F2": C_F2, "F3": C_F3, "N": C_N, "PE": C_PE}

# Áreas da folha (x0, y0, x1, y1), como no mapa de `codigo_referencia/main.py`.
REGIOES: dict[str, tuple[float, float, float, float]] = {
    "multifilar": (25, 240, 549.5, 584),
    "unifilar": (25, 10, 347.5, 240),
    "legenda": (347.5, 149, 549.5, 240),
    "notas": (347.5, 10, 549.5, 149),
    "padrao": (549.5, 392.5, 831, 584),
    "croqui": (549.5, 252.5, 690.5, 392.5),
    "arranjo": (690.5, 252.5, 831, 392.5),
    "quadro": (549.5, 99, 831, 252.5),
    "carimbo": (549.5, 10, 831, 99),
    "folha": (0, 0, PAGE_W, PAGE_H),
}

# Proporções da fonte DejaVu (em relação ao tamanho): parte acima e abaixo da linha de base.
ASCENDENTE = 0.76
DESCENDENTE = 0.24


@dataclass
class Item:
    tipo: str  # "texto" ou "forma"
    regiao: str
    caixa: tuple[float, float, float, float]  # x0, y0, x1, y1
    conteudo: str = ""
    pagina: int = 1


@dataclass
class Registro:
    itens: list[Item] = field(default_factory=list)

    def textos(self) -> list[Item]:
        return [i for i in self.itens if i.tipo == "texto"]


def _caixa_pontos(pts) -> tuple[float, float, float, float]:
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


class D:
    """Canvas em mm com registro do que foi desenhado."""

    def __init__(self, titulo: str = "", autor: str = "") -> None:
        registrar_fontes()
        self.buffer = io.BytesIO()
        self.c = canvas.Canvas(self.buffer, pagesize=(PAGE_W * mm, PAGE_H * mm), pageCompression=1, invariant=1)
        self.c.setTitle(titulo)
        self.c.setAuthor(autor)
        self.c.setCreator("Alto Solar – Projeto FV")
        self.registro = Registro()
        self.regiao = "folha"
        self.pagina = 1
        self._iniciar_pagina()

    def _iniciar_pagina(self) -> None:
        self.c.scale(mm, mm)
        self.c.setLineCap(0)
        self.c.setLineJoin(0)

    def nova_pagina(self) -> None:
        self.c.showPage()
        self.pagina += 1
        self._iniciar_pagina()

    def pdf(self) -> bytes:
        self.c.save()
        return self.buffer.getvalue()

    # ---------- registro ----------
    def _forma(self, caixa) -> None:
        self.registro.itens.append(Item("forma", self.regiao, caixa, pagina=self.pagina))

    def _texto(self, caixa, s: str) -> None:
        self.registro.itens.append(Item("texto", self.regiao, caixa, s, self.pagina))

    # ---------- primitivas ----------
    def line(self, x1, y1, x2, y2, col=C_INK, w=0.3, dash=None):
        c = self.c
        c.setStrokeColor(col)
        c.setLineWidth(w)
        c.setDash(dash if dash else [])
        c.line(x1, y1, x2, y2)
        c.setDash([])
        self._forma(_caixa_pontos([(x1, y1), (x2, y2)]))

    def wire(self, pts, col=C_INK, w=0.35, dash=None):
        c = self.c
        c.setStrokeColor(col)
        c.setLineWidth(w)
        c.setDash(dash if dash else [])
        p = c.beginPath()
        p.moveTo(*pts[0])
        for q in pts[1:]:
            p.lineTo(*q)
        c.drawPath(p, stroke=1, fill=0)
        c.setDash([])
        self._forma(_caixa_pontos(pts))

    def rect(self, x, y, w, h, col=C_INK, lw=0.3, fill=None, dash=None, r=0):
        c = self.c
        if col is not None:
            c.setStrokeColor(col)
        c.setLineWidth(lw)
        c.setDash(dash if dash else [])
        if fill is not None:
            c.setFillColor(fill)
        stroke = 1 if col else 0
        dofill = 1 if fill is not None else 0
        if r:
            c.roundRect(x, y, w, h, r, stroke=stroke, fill=dofill)
        else:
            c.rect(x, y, w, h, stroke=stroke, fill=dofill)
        c.setDash([])
        self._forma((x, y, x + w, y + h))

    def frect(self, x, y, w, h, fill):
        c = self.c
        c.setFillColor(fill)
        c.rect(x, y, w, h, stroke=0, fill=1)
        self._forma((x, y, x + w, y + h))

    def dot(self, x, y, col=C_INK, r=0.75):
        c = self.c
        c.setFillColor(col)
        c.setStrokeColor(col)
        c.circle(x, y, r, stroke=0, fill=1)
        self._forma((x - r, y - r, x + r, y + r))

    def circle(self, x, y, r, col=C_INK, lw=0.3, fill=None):
        c = self.c
        c.setStrokeColor(col)
        c.setLineWidth(lw)
        if fill is not None:
            c.setFillColor(fill)
        c.circle(x, y, r, stroke=1, fill=1 if fill is not None else 0)
        self._forma((x - r, y - r, x + r, y + r))

    def curva(self, pts_bezier, col=C_INK, w=0.35):
        """Curva de Bézier: [p0, (c1, c2, p1), (c1, c2, p2), ...]."""
        c = self.c
        c.setStrokeColor(col)
        c.setLineWidth(w)
        p = c.beginPath()
        p.moveTo(*pts_bezier[0])
        todos = [pts_bezier[0]]
        for c1, c2, q in pts_bezier[1:]:
            p.curveTo(c1[0], c1[1], c2[0], c2[1], q[0], q[1])
            todos += [c1, c2, q]
        c.drawPath(p, stroke=1, fill=0)
        self._forma(_caixa_pontos(todos))

    def poligono(self, pts, col=C_INK, fill=None, lw=0.3):
        c = self.c
        if col is not None:
            c.setStrokeColor(col)
        c.setLineWidth(lw)
        if fill is not None:
            c.setFillColor(fill)
        p = c.beginPath()
        p.moveTo(*pts[0])
        for q in pts[1:]:
            p.lineTo(*q)
        p.close()
        c.drawPath(p, stroke=1 if col else 0, fill=1 if fill is not None else 0)
        self._forma(_caixa_pontos(pts))

    # ---------- texto ----------
    def tw(self, s, size=2.4, font="F"):
        return pdfmetrics.stringWidth(s, font, size)

    def ajustar(self, s, size, font, maxw, minimo=1.4) -> float:
        """Maior tamanho (até `size`) em que o texto cabe em `maxw`."""
        if maxw is None:
            return size
        w = self.tw(s, size, font)
        if w <= maxw:
            return size
        return max(minimo, size * maxw / w * 0.999)

    def text(self, x, y, s, size=2.4, font="F", col=C_INK, anchor="l", rot=0, maxw=None, minimo=1.4):
        s = str(s)
        if not s:
            return
        size = self.ajustar(s, size, font, maxw, minimo)
        c = self.c
        c.setFillColor(col)
        c.setFont(font, size)
        w = self.tw(s, size, font)
        x0 = {"c": -w / 2, "r": -w}.get(anchor, 0)
        if rot:
            c.saveState()
            c.translate(x, y)
            c.rotate(rot)
            c.drawString(x0, 0, s)
            c.restoreState()
            cantos = [(x0, -DESCENDENTE * size), (x0 + w, -DESCENDENTE * size), (x0, ASCENDENTE * size), (x0 + w, ASCENDENTE * size)]
            a = math.radians(rot)
            pts = [(x + px * math.cos(a) - py * math.sin(a), y + px * math.sin(a) + py * math.cos(a)) for px, py in cantos]
            self._texto(_caixa_pontos(pts), s)
            return
        c.drawString(x + x0, y, s)
        self._texto((x + x0, y - DESCENDENTE * size, x + x0 + w, y + ASCENDENTE * size), s)

    def lines(self, x, y, items, size=2.4, lead=None, anchor="l", maxw=None):
        """items: lista de str ou (str, fonte, cor). Retorna o y abaixo da última linha."""
        lead = lead or size * 1.35
        for i, it in enumerate(items):
            if isinstance(it, str):
                it = (it, "F", C_INK)
            s, f, col = (list(it) + ["F", C_INK])[:3]
            self.text(x, y - i * lead, s, size, f, col, anchor, maxw=maxw)
        return y - len(items) * lead

    def quebrar(self, s, width, size=2.4, font="F", indent=0) -> list[str]:
        linhas, linha, primeira = [], "", True
        for palavra in s.split(" "):
            teste = (linha + " " + palavra).strip()
            disponivel = width - (0 if primeira else indent)
            if self.tw(teste, size, font) > disponivel and linha:
                linhas.append(linha)
                linha, primeira = palavra, False
            else:
                linha = teste
        if linha:
            linhas.append(linha)
        return linhas

    def para(self, x, y, s, width, size=2.4, font="F", col=C_INK, lead=None, indent=0):
        """Parágrafo com quebra automática de linha. Retorna o y da próxima linha."""
        lead = lead or size * 1.32
        yy = y
        for i, linha in enumerate(self.quebrar(s, width, size, font, indent)):
            self.text(x + (indent if i else 0), yy, linha, size, font, col)
            yy -= lead
        return yy

    # ---------- símbolos ----------
    def breaker(self, x, y, col=C_INK, L=6, vertical=False):
        """Disjuntor sobre um condutor (horizontal: de x até x+L). Retorna o ponto médio da alavanca."""
        if not vertical:
            self.frect(x, y - 0.6, L, 1.2, white)
            self.line(x, y, x + L * 0.15, y, col, 0.35)
            self.line(x + L * 0.15, y, x + L * 0.85, y + L * 0.42, C_INK, 0.35)
            self.line(x + L * 0.85, y, x + L, y, col, 0.35)
            a = 0.8
            xc = x + L * 0.85
            self.line(xc - a, y - a, xc + a, y + a, C_INK, 0.3)
            self.line(xc - a, y + a, xc + a, y - a, C_INK, 0.3)
            return (x + L * 0.5, y + L * 0.21)
        self.frect(x - 0.6, y, 1.2, L, white)
        self.line(x, y, x, y + L * 0.15, col, 0.35)
        self.line(x, y + L * 0.15, x - L * 0.42, y + L * 0.85, C_INK, 0.35)
        self.line(x, y + L * 0.85, x, y + L, col, 0.35)
        a = 0.8
        yc = y + L * 0.85
        self.line(x - a, yc - a, x + a, yc + a, C_INK, 0.3)
        self.line(x - a, yc + a, x + a, yc - a, C_INK, 0.3)
        return (x - L * 0.21, y + L * 0.5)

    def fuse(self, x, y, col=C_INK, L=3.4, w=1.5):
        """Fusível vertical sobre um condutor, de y a y+L (retângulo com o condutor passando)."""
        self.frect(x - w / 2, y, w, L, white)
        self.rect(x - w / 2, y, w, L, C_INK, 0.3)
        self.line(x, y - 0.4, x, y + L + 0.4, col, 0.35)

    def dps(self, x, ytop, ybot, col_top=C_INK, h=7, ym=None):
        """DPS em derivação vertical: do condutor (ytop) até a barra PE (ybot)."""
        ym = ym if ym is not None else (ytop + ybot) / 2
        self.line(x, ytop, x, ym + h / 2, col_top, 0.3)
        self.rect(x - 1.8, ym - h / 2, 3.6, h, C_INK, 0.3, fill=white)
        self.line(x - 1.2, ym - 2.2, x + 1.2, ym + 2.2, C_INK, 0.25)
        self.line(x + 1.2, ym + 2.2, x + 0.2, ym + 2.0, C_INK, 0.25)
        self.line(x + 1.2, ym + 2.2, x + 1.1, ym + 1.2, C_INK, 0.25)
        self.line(x, ym - h / 2, x, ybot, C_PE, 0.3)
        self.dot(x, ytop, col_top, 0.6)
        self.dot(x, ybot, C_PE, 0.6)

    def gnd(self, x, y, col=C_PE, s=1.0):
        self.line(x, y, x, y - 2 * s, col, 0.35)
        for i, w in enumerate([3.2, 2.2, 1.2]):
            self.line(x - w * s / 2, y - 2 * s - i * 0.9 * s, x + w * s / 2, y - 2 * s - i * 0.9 * s, col, 0.35)

    def fonte_modulo(self, w, h, label, watt) -> tuple[float, bool]:
        """Tamanho da fonte do rótulo do módulo e se a potência cabe ao lado.

        Diminui a fonte (até 1,3 pt) para caber rótulos longos (M100 em diante)
        junto com a potência; só abaixo disso a potência sai."""
        fs = min(2.0, h * 0.42)
        if not (label and watt):
            return fs, bool(watt)
        livre = w - 7.0
        precisa = self.tw(label, fs, "FB") + self.tw(watt, fs * 0.82)
        if precisa <= livre:
            return fs, True
        menor = fs * livre / precisa
        return (menor, True) if menor >= 1.3 else (fs, False)

    def module(self, x, y, w=17, h=8, label="", watt="", fill=C_MOD, fs=None):
        self.rect(x, y, w, h, C_MODD, 0.3, fill=fill)
        self.line(x + w - 3.6, y + 1.0, x + w - 1.0, y + h - 1.0, C_MODD, 0.2)
        if fs is None:
            fs, cabe = self.fonte_modulo(w, h, label, watt)
            if not cabe:
                watt = ""
        elif label and watt and self.tw(label, fs, "FB") + self.tw(watt, fs * 0.82) > w - 7.0 + 1e-6:
            # Módulo estreito: a potência (que também está no texto da string) sai se não couber.
            watt = ""
        if label:
            self.text(x + 1.0, y + h / 2 - fs * 0.35, label, fs, "FB", C_MODD, maxw=w * 0.5, minimo=1.2)
        if watt:
            self.text(x + w - 4.0, y + h / 2 - fs * 0.3, watt, fs * 0.82, "F", C_MODD, "r", maxw=w * 0.4, minimo=1.0)

    def inverter(self, x, y, w, h):
        self.rect(x, y, w, h, C_INK, 0.45, fill=HexColor("#F4F6F8"))
        self.line(x, y, x + w, y + h, C_INK, 0.3)
        k = min(1.0, w / 30.0)
        self.line(x + 2 * k, y + h - 3 * k, x + 6 * k, y + h - 3 * k, C_INK, 0.35)
        self.line(x + 2 * k, y + h - 4.3 * k, x + 6 * k, y + h - 4.3 * k, C_INK, 0.35, dash=[0.8 * k, 0.6 * k])
        xs = x + w - 7 * k
        ys = y + 3.2 * k
        self.curva(
            [
                (xs, ys),
                ((xs + 1 * k, ys + 1.6 * k), (xs + 2 * k, ys + 1.6 * k), (xs + 2.5 * k, ys)),
                ((xs + 3 * k, ys - 1.6 * k), (xs + 4 * k, ys - 1.6 * k), (xs + 5 * k, ys)),
            ]
        )

    def meter(self, x, y, w=16, h=12):
        self.rect(x, y, w, h, C_INK, 0.4, fill=white)
        fs = min(2.4, h * 0.27)
        self.text(x + w / 2, y + h * 0.56, "kWh", fs, "FB", C_INK, "c")
        ym = y + h * 0.28
        e = min(3, w * 0.18)
        self.line(x + e, ym, x + w - e, ym, C_INK, 0.3)
        self.wire([(x + e + 1.1, ym + 0.9), (x + e, ym), (x + e + 1.1, ym - 0.9)], C_INK, 0.3)
        self.wire([(x + w - e - 1.1, ym + 0.9), (x + w - e, ym), (x + w - e - 1.1, ym - 0.9)], C_INK, 0.3)

    def tag(self, x, y, s, col, size=2.6, pad=1.4):
        w = self.tw(s, size, "FB") + 2 * pad
        self.rect(x, y, w, size + 2 * pad - 0.4, None, 0, fill=col, r=0.8)
        self.text(x + pad, y + pad + 0.1, s, size, "FB", white)
        return w

    def north(self, x, y, s=1.0):
        self.poligono([(x, y + 7 * s), (x - 2.6 * s, y - 3 * s), (x, y - 1.2 * s)], C_INK, C_INK)
        self.poligono([(x, y + 7 * s), (x + 2.6 * s, y - 3 * s), (x, y - 1.2 * s)], C_INK, white)
        self.text(x, y + 8.2 * s, "N", 3.2 * s, "FB", C_INK, "c")

    def title(self, x, y, s, size=4.2, sub=None):
        self.text(x, y, s, size, "FB", C_INK)
        w = self.tw(s, size, "FB")
        self.line(x, y - 1.3, x + w, y - 1.3, C_INK, 0.5)
        if sub:
            self.text(x + w + 3, y, sub, size * 0.62, "FI", C_GRY)


def clarear(cor: Color, fator: float) -> Color:
    return Color(cor.red + (1 - cor.red) * fator, cor.green + (1 - cor.green) * fator, cor.blue + (1 - cor.blue) * fator)
