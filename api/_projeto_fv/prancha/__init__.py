"""Gerador da prancha A1 do projeto fotovoltaico (código determinístico, sem rede nem banco)."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any

from calculo import VERSAO_MOTOR, calcular
from contrato import DocumentoPrancha, EntradaCalculo
from prancha.base import C_GRY, C_INK, C_LGR, D, Registro
from prancha.modelo import PranchaIndisponivel, montar_modelo, nome_arquivo
from prancha.secoes.croqui_arranjo import arranjo, croqui
from prancha.secoes.legenda_notas import legenda, notas
from prancha.secoes.multifilar import multifilar
from prancha.secoes.padrao import padrao
from prancha.secoes.quadro_carimbo import carimbo, quadro
from prancha.secoes.unifilar import unifilar

VERSAO_PRANCHA = "1.0.0"

__all__ = ["PranchaIndisponivel", "Prancha", "gerar_prancha", "VERSAO_PRANCHA", "nome_arquivo"]

DIVISORIAS = [
    (549.5, 10, 549.5, 584),
    (25, 240, 549.5, 240),
    (347.5, 10, 347.5, 240),
    (347.5, 149, 549.5, 149),
    (549.5, 392.5, 831, 392.5),
    (549.5, 252.5, 831, 252.5),
    (690.5, 252.5, 690.5, 392.5),
    (549.5, 99, 831, 99),
]


@dataclass
class Prancha:
    pdf: bytes
    sha256: str
    folhas: int
    nome_arquivo: str
    versao_gerador: str
    resultado: dict[str, Any]
    registro: Registro


def gerar_prancha(entrada: EntradaCalculo, documento: DocumentoPrancha, resultado: dict[str, Any] | None = None) -> Prancha:
    """Calcula (se `resultado` não vier) e desenha a prancha. Levanta PranchaIndisponivel."""
    resultado = resultado if resultado is not None else calcular(entrada)
    m = montar_modelo(entrada, resultado, documento)
    dados = entrada.dados
    tipo = "Ampliação" if m.ampliacao else "Projeto novo"
    d = D(
        titulo=f"Projeto UFV – {tipo} – {dados.uc.titular} – UC {dados.uc.numero_uc}",
        autor="Projeto elétrico de microgeração distribuída",
    )
    d.regiao = "folha"
    d.rect(25, 10, 806, 574, C_INK, 0.8)  # moldura
    d.rect(5, 5, 831, 584, C_LGR, 0.2)  # margem de corte
    for x1, y1, x2, y2 in DIVISORIAS:
        d.line(x1, y1, x2, y2, C_INK, 0.4)
    if m.previa:
        d.text(15, 297, "PRÉVIA – SEM VALOR PARA PROTOCOLO – revisão ainda não emitida", 3.2, "FB", C_GRY, "c", rot=90)

    multifilar(d, m)
    unifilar(d, m)
    legenda(d, m)
    notas(d, m)
    padrao(d, m)
    croqui(d, m)
    arranjo(d, m)
    quadro(d, m)
    carimbo(d, m)

    pdf = d.pdf()
    versao = f"prancha {VERSAO_PRANCHA} / motor {VERSAO_MOTOR}"
    return Prancha(pdf, hashlib.sha256(pdf).hexdigest(), 1, nome_arquivo(dados), versao, resultado, d.registro)
