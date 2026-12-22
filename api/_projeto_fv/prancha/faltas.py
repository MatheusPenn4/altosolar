"""O que falta preencher para EMITIR a prancha.

A prévia sai mesmo com campos vazios (eles aparecem como "—"). Uma revisão
emitida não pode ter "—": a emissão fica travada até preencher o que esta
lista aponta.

Duas camadas:
  1. lista explícita dos dados que a prancha escreve, com nomes que o usuário
     reconhece no editor;
  2. rede de segurança: qualquer texto desenhado com "—" que a lista não
     explicou também trava a emissão, indicando a seção da prancha.
"""

from __future__ import annotations

from typing import Optional

from prancha.base import Registro
from prancha.modelo import TRACO, Modelo, nome_inversor, nome_modulo
from prancha.secoes.croqui import falta_croqui

NOME_REGIAO = {
    "multifilar": "Diagrama multifilar",
    "unifilar": "Diagrama unifilar",
    "legenda": "Legenda",
    "notas": "Notas",
    "padrao": "Detalhe do padrão de entrada",
    "croqui": "Croqui de localização",
    "arranjo": "Arranjo fotovoltaico",
    "quadro": "Quadro de dimensionamento",
    "carimbo": "Carimbo",
    "folha": "Folha",
}

# Rótulos iguais aos da etapa "Proteções e cabos" do editor.
PROTECOES = [
    ("disjuntorCcA", "disjuntor CC"),
    ("disjuntorCcVcc", "tensão do disjuntor CC"),
    ("dpsCcUcpvV", "DPS CC — Ucpv"),
    ("dpsCcInKa", "DPS CC — In"),
    ("dpsCcImaxKa", "DPS CC — Imax"),
    ("disjuntorCaA", "disjuntor CA"),
    ("disjuntorCaKa", "capacidade de interrupção do disjuntor CA"),
    ("dpsCaUcV", "DPS CA — Uc"),
    ("dpsCaInKa", "DPS CA — In"),
    ("dpsCaImaxKa", "DPS CA — Imax"),
]
CABOS = [
    ("ccMm2", "cabo CC (módulos → inversor)"),
    ("caInversorQdcaMm2", "cabo CA (inversor → QDCA)"),
    ("caQdcaQdgMm2", "cabo CA (QDCA → QDG)"),
    ("peMm2", "condutor de proteção (PE)"),
]
INVERSOR = [
    ("potencia_ca_w", "potência CA"),
    ("potencia_cc_max_w", "potência CC máxima"),
    ("corrente_ca_max_a", "corrente máxima de saída CA"),
    ("tensao_cc_max_v", "tensão CC máxima"),
    ("mppt_min_v", "faixa de MPPT (mínimo)"),
    ("mppt_max_v", "faixa de MPPT (máximo)"),
    ("tensao_partida_v", "tensão de partida"),
]
MPPT = [("imax_a", "corrente máxima de entrada"), ("isc_max_a", "corrente de curto máxima")]
MODULO = [
    ("pmax_w", "potência"),
    ("voc_v", "Voc"),
    ("vmp_v", "Vmp"),
    ("isc_a", "Isc"),
    ("imp_a", "Imp"),
    ("coef_voc_pct_c", "coeficiente de temperatura do Voc"),
    ("comprimento_mm", "comprimento"),
    ("largura_mm", "largura"),
]


def _vazio(v: Optional[object]) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def faltas_explicitas(m: Modelo) -> list[str]:
    dados = m.dados
    faltas: list[str] = []

    uc = dados.uc
    for valor, rotulo in (
        (uc.titular, "titular da UC"),
        (uc.cpf_cnpj, "CPF/CNPJ do titular"),
        (uc.numero_uc, "número da UC"),
        (m.endereco(), "endereço da instalação"),
    ):
        if _vazio(valor):
            faltas.append(f"Cliente e UC: {rotulo}")
    if not m.ampliacao and uc.classe is None:
        faltas.append("Cliente e UC: classe da UC")

    loc = dados.localizacao
    if loc.fuso is None or loc.este is None or loc.norte is None:
        faltas.append("Localização: coordenadas UTM do padrão de entrada")
    falta_mapa = falta_croqui(m)
    if falta_mapa:
        faltas.append(f"Croqui: {falta_mapa}")

    pd = dados.padrao
    if pd.disjuntor_geral_a is None:
        faltas.append("Padrão de entrada: disjuntor geral")
    if pd.aterramento.hastes is None:
        faltas.append("Padrão de entrada: nº de hastes de aterramento")
    if pd.aterramento.bitola_mm2 is None:
        faltas.append("Padrão de entrada: bitola do condutor de aterramento")

    equipamentos_vistos: set[str] = set()
    for inv in m.inversores:
        rot = inv.rotulo
        for campo, rotulo in PROTECOES:
            if inv.prot(campo) is None:
                faltas.append(f"{rot} – Proteções: {rotulo}")
        obrigatoria = any((mp.get("protecaoString") or {}).get("obrigatoria") for mp in inv.res["mppts"])
        if obrigatoria and inv.prot("protecaoStringA") is None:
            faltas.append(f"{rot} – Proteções: proteção por string (fusível gPV)")
        if inv.tem_juncao and inv.cabo("ccJuncaoMm2") is None:
            faltas.append(f"{rot} – Cabos: cabo CC depois da junção das strings")
        for campo, rotulo in CABOS:
            if inv.cabo(campo) is None:
                faltas.append(f"{rot} – Cabos: {rotulo}")

        e = inv.eq
        chave_eq = f"inv:{e.id or nome_inversor(e)}"
        if chave_eq not in equipamentos_vistos:
            equipamentos_vistos.add(chave_eq)
            nomes = [rotulo for campo, rotulo in INVERSOR if getattr(e, campo) is None]
            usados = sorted({s.mppt for s in inv.strings})
            for i in usados:
                if i - 1 < len(e.mppts):
                    mp = e.mppts[i - 1]
                    nomes += [f"MPPT{i}: {rotulo}" for campo, rotulo in MPPT if getattr(mp, campo) is None]
            if nomes:
                faltas.append(f"Equipamentos – inversor {nome_inversor(e)}: {', '.join(nomes)}")

        for mo in inv.modulos:
            chave_mo = f"mod:{mo.id or nome_modulo(mo)}"
            if chave_mo in equipamentos_vistos:
                continue
            equipamentos_vistos.add(chave_mo)
            nomes = [rotulo for campo, rotulo in MODULO if getattr(mo, campo) is None]
            if nomes:
                faltas.append(f"Equipamentos – módulo {nome_modulo(mo)}: {', '.join(nomes)}")
    return list(dict.fromkeys(faltas))


def faltas_no_desenho(registro: Registro) -> list[str]:
    """Rede de segurança: textos com "—" desenhados na folha."""
    saida: list[str] = []
    for item in registro.textos():
        if TRACO in item.conteudo:
            texto = item.conteudo if len(item.conteudo) <= 70 else item.conteudo[:67] + "…"
            saida.append(f"{NOME_REGIAO.get(item.regiao, item.regiao)}: valor sem dado em “{texto}”")
    return list(dict.fromkeys(saida))


def faltas_para_emissao(m: Modelo, registro: Registro) -> list[str]:
    explicitas = faltas_explicitas(m)
    if explicitas:
        return explicitas
    return faltas_no_desenho(registro)
