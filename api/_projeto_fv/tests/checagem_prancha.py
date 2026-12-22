"""Conferências geométricas da prancha: textos sobrepostos e textos fora da sua área."""

from __future__ import annotations

from prancha.base import REGIOES, Registro

FOLGA = 0.15  # mm


def sobreposicoes(reg: Registro) -> list[str]:
    textos = [t for t in reg.textos()]
    problemas = []
    for i, a in enumerate(textos):
        ax0, ay0, ax1, ay1 = a.caixa
        for b in textos[i + 1 :]:
            if a.pagina != b.pagina:
                continue
            bx0, by0, bx1, by1 = b.caixa
            dx = min(ax1, bx1) - max(ax0, bx0)
            dy = min(ay1, by1) - max(ay0, by0)
            if dx > FOLGA and dy > FOLGA:
                problemas.append(f"[{a.regiao}{'' if a.pagina == 1 else f' f{a.pagina}'}] {a.conteudo!r} × [{b.regiao}] {b.conteudo!r} ({dx:.2f}×{dy:.2f} mm)")
    return problemas


def fora_da_area(reg: Registro) -> list[str]:
    problemas = []
    for t in reg.textos():
        x0, y0, x1, y1 = REGIOES[t.regiao]
        bx0, by0, bx1, by1 = t.caixa
        if bx0 < x0 - FOLGA or by0 < y0 - FOLGA or bx1 > x1 + FOLGA or by1 > y1 + FOLGA:
            problemas.append(f"[{t.regiao}] {t.conteudo!r} {tuple(round(v, 1) for v in t.caixa)}")
    return problemas
