"""Monta a entrada do motor a partir das fixtures compartilhadas com o Vitest."""

from __future__ import annotations

import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
FIXTURES = RAIZ / "lib" / "projetoFv" / "__fixtures__"
PACOTE = Path(__file__).resolve().parents[1]
SAIDAS = Path(__file__).resolve().parent / "saidas"

CASOS = {
    "caso1": "caso1-ampliacao-growatt-hypontech.json",
    "caso2": "caso2-ampliacao-tres-solis.json",
}

def ler_json(caminho: Path):
    return json.loads(caminho.read_text(encoding="utf-8"))


def catalogo() -> dict:
    """Equipamentos do pré-cadastro como o Node os envia (`moduloDaLinha`/`inversorDaLinha`).

    O Vitest garante que `catalogo-entrada.json` é exatamente essa conversão
    de `catalogo-seed.json`.
    """
    return ler_json(FIXTURES / "catalogo-entrada.json")


def entrada_json(caso: str) -> dict:
    return {"dados": ler_json(FIXTURES / CASOS[caso]), "equipamentos": catalogo()}
