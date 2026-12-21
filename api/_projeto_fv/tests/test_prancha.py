"""Testes do gerador da prancha: geometria, regra do ✓, casos não suportados e determinismo."""

from __future__ import annotations

import copy
import re

import pytest
from apoio import entrada_json
from cenarios import DAH_585, PROTECOES, SOLIS_7K, cenarios, documento, inversor, projeto
from checagem_prancha import fora_da_area, sobreposicoes

from calculo import calcular
from contrato import DocumentoPrancha, EntradaCalculo, PedidoPrancha, assinatura_documento
from prancha import PranchaIndisponivel, gerar_prancha
from prancha.modelo import montar_modelo, nome_arquivo
from prancha.secoes.quadro_carimbo import CHECK, agrupar, celula_valor, linhas_quadro

TODOS = {**cenarios(), "caso1": entrada_json("caso1"), "caso2": entrada_json("caso2")}


def gerar(entrada: dict, revisao=None):
    return gerar_prancha(EntradaCalculo.model_validate(entrada), DocumentoPrancha.model_validate(documento(revisao)))


@pytest.mark.parametrize("nome", sorted(TODOS))
def test_sem_textos_sobrepostos_nem_fora_da_area(nome):
    p = gerar(TODOS[nome])
    assert p.pdf.startswith(b"%PDF")
    assert sobreposicoes(p.registro) == []
    assert fora_da_area(p.registro) == []


@pytest.mark.parametrize("n", [4, 6, 9, 12, 14, 16, 18, 22])
@pytest.mark.parametrize("n_inv", [1, 2, 3])
def test_strings_de_varios_tamanhos(n, n_inv):
    p = gerar(projeto([inversor(SOLIS_7K, [n, n]) for _ in range(n_inv)], disjuntor=200))
    assert sobreposicoes(p.registro) == []
    assert fora_da_area(p.registro) == []
    textos = [t.conteudo for t in p.registro.textos()]
    # Numeração contínua dos módulos: o último aparece sempre (mesmo na string resumida).
    assert f"M{2 * n * n_inv}" in textos


def test_nunca_escreve_erro_nem_atencao():
    # Caso 2 tem 3 erros e 7 atenções no motor; a prancha não os escreve.
    p = gerar(TODOS["caso2"])
    assert p.resultado["contagem"]["erro"] > 0
    for t in p.registro.textos():
        assert not re.search(r"\b(ERRO|ATENÇÃO|Erro|Atenção)\b", t.conteudo), t.conteudo


def _celulas(entrada: dict) -> dict[str, list[str]]:
    e = EntradaCalculo.model_validate(entrada)
    m = montar_modelo(e, calcular(e), DocumentoPrancha.model_validate(documento()))
    grupos = agrupar(m)
    return {ln.parametro: [celula_valor(m, ln, g) for g in grupos] for ln in linhas_quadro(m)}


def test_check_so_nos_itens_aprovados_caso2():
    c = _celulas(TODOS["caso2"])
    # Colunas: [INV-1 e INV-2 existentes, INV-3 ampliação]
    assert len(c["Módulo"]) == 2
    # Voc a 0 °C com margem de 1,7 V é ATENÇÃO nos três: sem ✓.
    assert all(CHECK not in v for v in c["Voc da string a 0 °C"])
    # Relação 1,67 (atenção) sem ✓; 1,17 (ok) com ✓.
    assert c["Relação CC/CA"] == ["1,67", f"1,17  {CHECK}"]
    # Cabo CA existente de 6 mm² com disjuntor de 50 A é ERRO: sem ✓; o novo tem ✓.
    assert CHECK not in c["Condutores CA"][0] and CHECK in c["Condutores CA"][1]
    # Potência CC máx. do INV-3 não cadastrada (atenção): sem ✓.
    assert CHECK in c["Potência CC / CA"][0] and CHECK not in c["Potência CC / CA"][1]
    # Itens descritivos nunca têm ✓.
    assert all(CHECK not in v for v in c["Módulo"] + c["Inversor"] + c["Voc da string a 25 °C"])


def test_check_exige_valores_preenchidos():
    c = _celulas(TODOS["dados_faltando"])
    assert "—" in c["Disjuntor CC / DPS CC"][0] and CHECK not in c["Disjuntor CC / DPS CC"][0]
    assert CHECK not in c["Corrente CA / disjuntor CA"][0]
    assert CHECK in c["DPS CA"][0]


def test_agrupa_inversores_identicos():
    c = _celulas(TODOS["3inv_novo"])
    assert len(c["Módulo"]) == 2  # dois Solis 7K iguais + um Hypontech


@pytest.mark.parametrize(
    "ajuste, trecho",
    [
        (lambda d: d["dados"]["padrao"].update(ligacao="trifasica"), "ligação trifásica"),
        (lambda d: d["dados"]["padrao"].update(montagem="mureta"), "mureta"),
        (lambda d: d["dados"]["inversores"].extend(copy.deepcopy(d["dados"]["inversores"][:1]) * 3), "mais de 3 inversores"),
        (lambda d: d["dados"]["inversores"][0]["mppts"][0]["strings"].append(
            {"id": "par", "moduloId": DAH_585, "modulosEmSerie": 10}), "strings em paralelo"),
    ],
)
def test_casos_da_fase_5_dao_erro_claro(ajuste, trecho):
    e = projeto([inversor(SOLIS_7K, [10, 10])])
    ajuste(e)
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(e)
    assert ex.value.tipo == "nao_suportado"
    assert trecho in ex.value.mensagem and "Fase 5" in ex.value.mensagem


def test_dados_incompletos():
    e = projeto([inversor(SOLIS_7K, [10, 10])])
    e["dados"]["inversores"][0]["equipamentoId"] = None
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(e)
    assert ex.value.tipo == "dados_incompletos"
    assert "INV-1" in ex.value.mensagem

    e = projeto([inversor(SOLIS_7K, [10, 10])])
    e["dados"]["inversores"][0]["mppts"] = [{"strings": []}, {"strings": []}]
    with pytest.raises(PranchaIndisponivel) as ex:
        gerar(e)
    assert "inclua ao menos uma string" in ex.value.mensagem


def test_valor_ausente_vira_traco_e_nao_e_inventado():
    e = projeto([inversor(SOLIS_7K, [10, 10], protecoes={**PROTECOES, "dpsCcInKa": None})])
    p = gerar(e)
    textos = " ".join(t.conteudo for t in p.registro.textos())
    assert "DPS CC 1000 Vcc – In — kA / Imáx 40 kA" not in textos  # sem unidade solta
    assert "In — / Imáx 40 kA" in textos


def test_deterministico_e_revisao_no_carimbo():
    a = gerar(TODOS["caso2"], "R00")
    b = gerar(TODOS["caso2"], "R00")
    assert a.sha256 == b.sha256 and a.pdf == b.pdf
    textos = [t.conteudo for t in a.registro.textos()]
    assert "R00" in textos and not any("PRÉVIA" in t for t in textos)
    previa = [t.conteudo for t in gerar(TODOS["caso2"]).registro.textos()]
    assert "PRÉVIA" in previa


def test_nome_do_arquivo():
    e = EntradaCalculo.model_validate(TODOS["caso2"])
    assert nome_arquivo(e.dados) == "PROJETO_UFV_CLIENTE_TESTE_2_UC6-20760-5.pdf"
    e.dados.uc.titular = "José D'Ávila  Filho"
    e.dados.uc.numero_uc = "1.234/5"
    assert nome_arquivo(e.dados) == "PROJETO_UFV_JOSE_D_AVILA_FILHO_UC1234-5.pdf"


def test_pedido_e_assinatura_do_documento():
    PedidoPrancha.model_validate({"entrada": TODOS["caso1"], "documento": documento("R01")})
    with pytest.raises(Exception):
        DocumentoPrancha.model_validate({**documento(), "revisao": "R1"})
    assert "revisao: string|null" in assinatura_documento()
