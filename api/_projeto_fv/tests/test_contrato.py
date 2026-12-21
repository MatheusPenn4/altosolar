"""Paridade do contrato de entrada com o Zod e validação das fixtures."""

from __future__ import annotations

import copy

import pytest
from pydantic import ValidationError

from apoio import CASOS, PACOTE, catalogo, entrada_json, ler_json
from contrato import EntradaCalculo, assinatura_entrada


def test_assinatura_igual_a_do_zod():
    # O Vitest compara o lado TypeScript com o mesmo arquivo.
    esperado = ler_json(PACOTE / "contrato_assinatura.json")
    assert assinatura_entrada() == esperado


@pytest.mark.parametrize("caso", sorted(CASOS))
def test_fixtures_validas(caso):
    EntradaCalculo.model_validate(entrada_json(caso))


def test_catalogo_do_pre_cadastro_valido():
    eq = catalogo()
    assert len(eq["modulos"]) == 3 and len(eq["inversores"]) == 4


def test_campo_desconhecido_e_recusado():
    entrada = entrada_json("caso1")
    entrada["dados"]["campoInventado"] = 1
    with pytest.raises(ValidationError):
        EntradaCalculo.model_validate(entrada)


def test_numero_negativo_e_recusado():
    entrada = copy.deepcopy(entrada_json("caso1"))
    entrada["dados"]["padrao"]["disjuntorGeralA"] = -63
    with pytest.raises(ValidationError):
        EntradaCalculo.model_validate(entrada)


def test_assinatura_do_documento_da_prancha_igual_a_do_zod():
    from contrato import assinatura_documento

    # O Vitest confere `documentoPranchaSchema` contra o mesmo arquivo.
    assert assinatura_documento() == ler_json(PACOTE / "contrato_assinatura_documento.json")
