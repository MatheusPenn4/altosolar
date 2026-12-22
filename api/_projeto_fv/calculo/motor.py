"""Motor de cálculo do projeto FV (seção 5 do pedido).

Funções puras: recebem a entrada validada (`contrato.EntradaCalculo`) e
devolvem um dicionário JSON-serializável no formato de
`resultadoCalculoSchema` (lib/projetoFv/calculo.ts).

Toda verificação gera status "ok", "atencao" ou "erro" com mensagem em
português. Nenhum dado técnico é presumido: se faltar no cadastro, a
verificação que dependia dele aponta a falta em vez de calcular.

Interpretações adotadas (PLANO.md §5 e decisões aprovadas):
  * Lmáx CC usa a Vmp da string a 25 °C; Lmáx CA usa a corrente máxima de
    saída do inversor. Comprimentos máximos arredondados para baixo.
  * Strings em paralelo (NBR 16690, 5.3.11.1): proteção por string só quando
    (Sp − 1) × Isc passa do fusível máximo do módulo, com
    1,5 × Isc < In < 2,4 × Isc e In ≤ fusível. O disjuntor CC por MPPT segue
    só In ≥ 1,25 × Isc total (revisão da regra aprovada na Fase 2).
  * Relação CC/CA acima de 1,5 vira ATENÇÃO, e não ERRO, quando a potência CC
    máxima do inversor está cadastrada e é respeitada (Q4).
  * Correntes CA somadas por fase (cada inversor soma a sua corrente máxima
    em cada fase em que se liga) e comparadas com o disjuntor geral.
  * Margens exibidas arredondadas para baixo (a favor da segurança).
"""

from __future__ import annotations

import itertools
import math
from decimal import ROUND_HALF_UP, Decimal
from dataclasses import dataclass, field
from typing import Any, Optional

from contrato import DadosProjeto, EntradaCalculo, Inversor, InversorProjeto, Modulo
from calculo import tabelas as T

VERSAO_MOTOR = "1.4.0"

OK, ATENCAO, ERRO = "ok", "atencao", "erro"
_PESO = {OK: 0, ATENCAO: 1, ERRO: 2}


# ---------------------------------------------------------------------------
# Formatação
# ---------------------------------------------------------------------------


def br(valor: float, casas: int = 1) -> str:
    """Número em pt-BR (vírgula decimal, ponto de milhar, sinal de menos tipográfico).

    Arredonda "meio para cima" sobre o valor decimal que o número representa
    (548,25 → 548,3), como numa planilha, e não pelo binário do float.
    """
    d = Decimal(repr(float(valor))).quantize(Decimal(1).scaleb(-casas), rounding=ROUND_HALF_UP)
    if d == 0:
        d = abs(d)
    texto = f"{d:,.{casas}f}"
    return texto.replace(",", "§").replace(".", ",").replace("§", ".").replace("-", "\u2212")


def piso(valor: float, casas: int = 1) -> float:
    f = 10**casas
    return math.floor(valor * f + 1e-9) / f


def r3(valor: Optional[float]) -> Optional[float]:
    return None if valor is None else round(valor, 3)


def lista_br(itens: list[str]) -> str:
    if len(itens) <= 1:
        return "".join(itens)
    return ", ".join(itens[:-1]) + " e " + itens[-1]


# ---------------------------------------------------------------------------
# Verificações
# ---------------------------------------------------------------------------


@dataclass
class Verificacoes:
    itens: list[dict[str, Any]] = field(default_factory=list)

    def add(self, codigo: str, status: str, etapa: str, alvo: str, titulo: str, mensagem: str,
            conferido: bool = True, **valores: Any) -> None:
        """`conferido=False`: o item não pôde ser conferido por falta de dado."""
        self.itens.append(
            {
                "codigo": codigo,
                "status": status,
                "etapa": etapa,
                "alvo": alvo,
                "titulo": titulo,
                "mensagem": mensagem,
                "conferido": conferido,
                "valores": {k: (r3(v) if isinstance(v, float) else v) for k, v in valores.items()},
            }
        )

    def contagem(self) -> dict[str, int]:
        c = {OK: 0, ATENCAO: 0, ERRO: 0}
        for v in self.itens:
            c[v["status"]] += 1
        return c


def valor_adotado(sugerido: Optional[float], informado: Optional[float]) -> dict[str, Any]:
    adotado = informado if informado is not None else sugerido
    origem = "usuario" if informado is not None else ("sugerido" if sugerido is not None else "faltando")
    return {"sugerido": r3(sugerido), "informado": r3(informado), "adotado": r3(adotado), "origem": origem}


# ---------------------------------------------------------------------------
# Cálculos elementares (seção 5)
# ---------------------------------------------------------------------------


@dataclass
class StringCalc:
    id: str
    mppt: int  # 1-based
    modulo: Modulo
    n: int
    voc_stc: float
    voc_frio: float
    vmp_stc: float
    vmp_quente: float
    vmp_frio: float
    potencia_w: float
    temp_limite: Optional[float] = None
    lmax_cc: Optional[float] = None
    queda_cc: Optional[float] = None


def calcular_string(id_: str, mppt: int, modulo: Modulo, n: int, t_min: float, t_cel: float) -> StringCalc:
    beta = modulo.coef_voc_pct_c / 100  # %/°C → fração
    voc, vmp = modulo.voc_v, modulo.vmp_v
    return StringCalc(
        id=id_,
        mppt=mppt,
        modulo=modulo,
        n=n,
        voc_stc=n * voc,
        voc_frio=n * voc * (1 + beta * (t_min - 25)),
        vmp_stc=n * vmp,
        # Seção 5: usar o β de Voc como aproximação para a Vmp (como na referência).
        vmp_quente=n * vmp * (1 + beta * (t_cel - 25)),
        vmp_frio=n * vmp * (1 + beta * (t_min - 25)),
        potencia_w=n * modulo.pmax_w,
    )


def temperatura_limite(s: StringCalc, vmax: float) -> Optional[float]:
    """Temperatura em que o Voc da string atinge `vmax`: 25 + (Vmáx/(n·Voc) − 1)/β."""
    beta = s.modulo.coef_voc_pct_c / 100
    if beta == 0:
        return None
    return 25 + (vmax / s.voc_stc - 1) / beta


def queda_pct(l_m: float, i_a: float, rho: float, s_mm2: float, v: float, trifasico: bool = False) -> float:
    """Queda de tensão (%): 2·L·I·ρ/S/V·100 (√3 no lugar de 2 no trifásico)."""
    k = math.sqrt(3) if trifasico else 2
    return k * l_m * i_a * rho / s_mm2 / v * 100


def comprimento_maximo(queda_max_pct: float, v: float, s_mm2: float, i_a: float, rho: float, trifasico: bool = False) -> float:
    """Lmáx = ΔV%·V·S/(2·I·ρ), arredondado para baixo (metro inteiro)."""
    k = math.sqrt(3) if trifasico else 2
    return float(math.floor(queda_max_pct / 100 * v * s_mm2 / (k * i_a * rho) + 1e-9))


# ---------------------------------------------------------------------------
# Motor
# ---------------------------------------------------------------------------


CAMPOS_MODULO_CALCULO = {
    "pmax_w": "Pmáx",
    "voc_v": "Voc",
    "vmp_v": "Vmp",
    "isc_a": "Isc",
    "imp_a": "Imp",
    "coef_voc_pct_c": "coeficiente de Voc",
}
CAMPOS_INVERSOR_CALCULO = {
    "potencia_ca_w": "potência CA",
    "tensao_cc_max_v": "tensão CC máxima",
    "mppt_min_v": "faixa de MPPT (mínima)",
    "mppt_max_v": "faixa de MPPT (máxima)",
    "corrente_ca_max_a": "corrente CA máxima",
    "conexao_ca": "tipo de conexão CA",
}


def _faltando(obj: Any, campos: dict[str, str]) -> list[str]:
    return [rotulo for campo, rotulo in campos.items() if getattr(obj, campo) is None]


class Motor:
    def __init__(self, entrada: EntradaCalculo) -> None:
        self.dados: DadosProjeto = entrada.dados
        self.p = entrada.dados.premissas
        self.regras = entrada.regras
        self.modulos = {m.id: m for m in entrada.equipamentos.modulos if m.id}
        self.inversores_eq = {i.id: i for i in entrada.equipamentos.inversores if i.id}
        self.v = Verificacoes()
        self.saida_inversores: list[dict[str, Any]] = []
        # Para os totais e a verificação do disjuntor geral.
        self.corrente_por_inversor: list[tuple[str, list[str], float]] = []

    # -- inversor ------------------------------------------------------------

    def calcular(self) -> dict[str, Any]:
        for idx, inv in enumerate(self.dados.inversores):
            self._inversor(idx, inv)
        totais = self._totais_e_gerais()
        return {
            "versaoMotor": VERSAO_MOTOR,
            "inversores": self.saida_inversores,
            "totais": totais,
            "verificacoes": self.v.itens,
            "contagem": self.v.contagem(),
        }

    def _inversor(self, idx: int, inv: InversorProjeto) -> None:
        rot = f"INV-{idx + 1}"
        eq = self.inversores_eq.get(inv.equipamento_id or "")
        if eq is None:
            self.v.add("inversor_sem_equipamento", ERRO, "geracao", rot, "Modelo do inversor",
                       f"{rot}: escolha um modelo de inversor cadastrado; sem ele nada deste inversor pode ser calculado.")
            return
        faltam = _faltando(eq, CAMPOS_INVERSOR_CALCULO)
        if faltam or any(m.imax_a is None or m.isc_max_a is None for m in eq.mppts):
            if any(m.imax_a is None or m.isc_max_a is None for m in eq.mppts):
                faltam.append("correntes por MPPT")
            self.v.add("inversor_dados_faltando", ERRO, "geracao", rot, "Cadastro do inversor incompleto",
                       f"{rot}: faltam no cadastro do {eq.fabricante} {eq.modelo}: {lista_br(faltam)}. "
                       "Complete o cadastro do equipamento para calcular este inversor.")
            return

        p = self.p
        nome = f"{eq.fabricante} {eq.modelo}"
        strings: list[StringCalc] = []
        mppts_saida: list[dict[str, Any]] = []
        for mi, mppt in enumerate(inv.mppts):
            calc_mppt: list[StringCalc] = []
            for s in mppt.strings:
                mod = self.modulos.get(s.modulo_id or "")
                if mod is None or s.modulos_em_serie is None:
                    self.v.add("string_incompleta", ERRO, "geracao", f"{rot} MPPT{mi + 1}", "String incompleta",
                               f"{rot} MPPT{mi + 1}: a string precisa do módulo e do nº de módulos em série.")
                    continue
                faltam_mod = _faltando(mod, CAMPOS_MODULO_CALCULO)
                if faltam_mod:
                    self.v.add("modulo_dados_faltando", ERRO, "geracao", f"{rot} MPPT{mi + 1}", "Cadastro do módulo incompleto",
                               f"Faltam no cadastro do {mod.fabricante} {mod.modelo}: {lista_br(faltam_mod)}.")
                    continue
                sc = calcular_string(s.id, mi + 1, mod, s.modulos_em_serie, p.t_min_c, p.t_cel_max_c)
                sc.temp_limite = temperatura_limite(sc, eq.tensao_cc_max_v)
                calc_mppt.append(sc)
            strings.extend(calc_mppt)
            mppts_saida.append(self._mppt(rot, mi, calc_mppt, eq))

        if mi_excedente := [i + 1 for i in range(len(eq.mppts), len(inv.mppts)) if inv.mppts[i].strings]:
            self.v.add("mppt_inexistente", ERRO, "geracao", rot, "MPPT inexistente",
                       f"{rot}: o {nome} tem {len(eq.mppts)} MPPT(s); há strings no MPPT {lista_br([str(m) for m in mi_excedente])}.")

        self._verificar_tensoes(rot, strings, eq)

        potencia_cc = sum(s.potencia_w for s in strings)
        potencia_ca = eq.potencia_ca_w
        self._verificar_potencia(rot, nome, potencia_cc, eq)

        trifasico = eq.conexao_ca == "trifasico"
        tensao_ca = T.TENSAO_FF_V if eq.conexao_ca in ("mono_ff", "trifasico") else T.TENSAO_FN_V
        protecoes, cabos, ca = self._protecoes_e_cabos(rot, inv, eq, strings, mppts_saida, trifasico, tensao_ca)

        for m in mppts_saida:
            m["strings"] = [_string_saida(s) for s in strings if s.mppt == m["indice"]]

        fases_vivas = [f for f in inv.fases if f != "N"]
        self.corrente_por_inversor.append((rot, fases_vivas, eq.corrente_ca_max_a))

        area = sum(s.n * (s.modulo.comprimento_mm or 0) * (s.modulo.largura_mm or 0) / 1e6 for s in strings)
        if any(s.modulo.comprimento_mm is None or s.modulo.largura_mm is None for s in strings):
            self.v.add("area_incompleta", ATENCAO, "geracao", rot, "Área do arranjo",
                       f"{rot}: dimensões do módulo não cadastradas; a área do arranjo ficou incompleta.", conferido=False)

        self.saida_inversores.append(
            {
                "id": inv.id,
                "rotulo": rot,
                "equipamentoId": eq.id,
                "nome": nome,
                "status": inv.status,
                "fases": list(inv.fases),
                "modulos": sum(s.n for s in strings),
                "areaM2": r3(area),
                "potenciaCcW": r3(potencia_cc),
                "potenciaCaW": r3(potencia_ca),
                "relacaoCcCa": r3(potencia_cc / potencia_ca) if potencia_ca else None,
                "mppts": mppts_saida,
                "ca": ca,
                "protecoes": protecoes,
                "cabos": cabos,
            }
        )

    # -- MPPT ----------------------------------------------------------------

    def _mppt(self, rot: str, mi: int, strings: list[StringCalc], eq: Inversor) -> dict[str, Any]:
        alvo = f"{rot} MPPT{mi + 1}"
        imp_total = sum(s.modulo.imp_a for s in strings)
        isc_total = sum(s.modulo.isc_a for s in strings)
        saida = {
            "indice": mi + 1,
            "emUso": bool(strings),
            "strings": [],
            "impTotalA": r3(imp_total),
            "iscTotalA": r3(isc_total),
        }
        if not strings or mi >= len(eq.mppts):
            return saida
        mppt_eq = eq.mppts[mi]

        if len({(s.modulo.id, s.n) for s in strings}) > 1:
            self.v.add("mppt_strings_diferentes", ERRO, "geracao", alvo, "Strings em paralelo",
                       f"{alvo}: strings em paralelo no mesmo MPPT precisam ter o mesmo módulo e o mesmo nº de módulos em série.")

        if imp_total > mppt_eq.imax_a + 1e-9:
            perda_a = imp_total - mppt_eq.imax_a
            vmp = max(s.vmp_stc for s in strings)
            self.v.add("mppt_corrente_imp", ATENCAO, "geracao", alvo, "Corrente de entrada do MPPT",
                       f"{alvo}: Imp somada {br(imp_total, 2)} A acima da corrente máxima de entrada ({br(mppt_eq.imax_a, 2)} A). "
                       f"O inversor limita a corrente: perda estimada de {br(perda_a, 2)} A (≈ {br(perda_a * vmp, 0)} W em STC).",
                       impTotalA=imp_total, imaxA=mppt_eq.imax_a, perdaA=perda_a, perdaW=perda_a * vmp)
        else:
            self.v.add("mppt_corrente_imp", OK, "geracao", alvo, "Corrente de entrada do MPPT",
                       f"{alvo}: Imp {br(imp_total, 2)} A ≤ {br(mppt_eq.imax_a, 2)} A.", impTotalA=imp_total, imaxA=mppt_eq.imax_a)

        if isc_total > mppt_eq.isc_max_a + 1e-9:
            self.v.add("mppt_corrente_isc", ERRO, "geracao", alvo, "Corrente de curto do MPPT",
                       f"{alvo}: Isc somada {br(isc_total, 2)} A acima da Isc máxima do MPPT ({br(mppt_eq.isc_max_a, 2)} A).",
                       iscTotalA=isc_total, iscMaxA=mppt_eq.isc_max_a)
        else:
            self.v.add("mppt_corrente_isc", OK, "geracao", alvo, "Corrente de curto do MPPT",
                       f"{alvo}: Isc {br(isc_total, 2)} A ≤ {br(mppt_eq.isc_max_a, 2)} A.", iscTotalA=isc_total, iscMaxA=mppt_eq.isc_max_a)
        return saida

    # -- tensões (por string, agrupadas por inversor) -------------------------

    def _agrupar(self, codigo: str, etapa: str, rot: str, titulo: str, resultados: list[tuple]) -> None:
        """Uma verificação por inversor: status do pior MPPT, mensagens distintas listadas.

        Cada resultado é (string, status, mensagem, valores[, conferido]); o item
        só conta como conferido se todas as strings puderam ser conferidas.
        """
        if not resultados:
            return
        pior = max(resultados, key=lambda r: _PESO[r[1]])[1]
        conferido = all(r[4] if len(r) > 4 else True for r in resultados)
        mensagens: dict[str, list[str]] = {}
        for s, status, msg, *_ in resultados:
            if status == pior:
                mensagens.setdefault(msg, [])
                rotulo = f"MPPT{s.mppt}"
                if rotulo not in mensagens[msg]:
                    mensagens[msg].append(rotulo)
        partes = [f"{lista_br(mppts)}: {msg}" for msg, mppts in mensagens.items()]
        valores = next(r[3] for r in resultados if r[1] == pior)
        self.v.add(codigo, pior, etapa, rot, titulo, f"{rot} " + " ".join(partes), conferido=conferido, **valores)

    def _verificar_tensoes(self, rot: str, strings: list[StringCalc], eq: Inversor) -> None:
        p = self.p
        tmin = br(p.t_min_c, 0)
        tcel = br(p.t_cel_max_c, 0)
        voc_inv, voc_mod, faixa, partida = [], [], [], []
        vmax = eq.tensao_cc_max_v
        for s in strings:
            # Voc frio × tensão CC máx. do inversor
            margem = vmax - s.voc_frio
            valores = {"vocFrioV": s.voc_frio, "tensaoCcMaxV": vmax, "margemV": piso(margem), "tempLimiteC": s.temp_limite}
            if s.voc_frio > vmax + 1e-9:
                voc_inv.append((s, ERRO, f"Voc a {tmin} °C = {br(s.voc_frio)} V, acima da tensão CC máxima do inversor ({br(vmax, 0)} V). "
                                         f"Reduza o nº de módulos em série.", valores))
            elif margem / vmax < T.MARGEM_VOC_ATENCAO:
                lim = f" O Voc atinge {br(vmax, 0)} V a {br(s.temp_limite)} °C." if s.temp_limite is not None else ""
                voc_inv.append((s, ATENCAO, f"Voc a {tmin} °C = {br(s.voc_frio)} V, margem de {br(piso(margem))} V para os "
                                            f"{br(vmax, 0)} V do inversor.{lim}", valores))
            else:
                voc_inv.append((s, OK, f"Voc a {tmin} °C = {br(s.voc_frio)} V ≤ {br(vmax, 0)} V.", valores))

            # Voc frio × tensão máx. do sistema do módulo
            vsist = s.modulo.tensao_max_sistema_v
            if vsist is None:
                voc_mod.append((s, ATENCAO, "tensão máxima do sistema do módulo não cadastrada; não foi possível conferir.", {}, False))
            elif s.voc_frio > vsist + 1e-9:
                voc_mod.append((s, ERRO, f"Voc a {tmin} °C = {br(s.voc_frio)} V acima da tensão máxima do sistema do módulo ({br(vsist, 0)} V).",
                                {"vocFrioV": s.voc_frio, "tensaoMaxSistemaV": vsist}))
            else:
                voc_mod.append((s, OK, f"Voc a {tmin} °C = {br(s.voc_frio)} V ≤ {br(vsist, 0)} V do módulo.",
                                {"vocFrioV": s.voc_frio, "tensaoMaxSistemaV": vsist}))

            # Vmp quente e frio × faixa de MPPT
            vmin_m, vmax_m = eq.mppt_min_v, eq.mppt_max_v
            vals = {"vmpQuenteV": s.vmp_quente, "vmpFrioV": s.vmp_frio, "mpptMinV": vmin_m, "mpptMaxV": vmax_m}
            faixa_txt = f"faixa de MPPT {br(vmin_m, 0)}–{br(vmax_m, 0)} V"
            if s.vmp_quente < vmin_m - 1e-9:
                faixa.append((s, ERRO, f"Vmp a {tcel} °C = {br(s.vmp_quente)} V abaixo da {faixa_txt}.", vals))
            elif s.vmp_frio > vmax_m + 1e-9:
                faixa.append((s, ERRO, f"Vmp a {tmin} °C = {br(s.vmp_frio)} V acima da {faixa_txt}.", vals))
            elif (s.vmp_quente - vmin_m) / vmin_m < T.MARGEM_MPPT_ATENCAO:
                faixa.append((s, ATENCAO, f"Vmp a {tcel} °C = {br(s.vmp_quente)} V a menos de 5 % do limite inferior da {faixa_txt}.", vals))
            elif (vmax_m - s.vmp_frio) / vmax_m < T.MARGEM_MPPT_ATENCAO:
                faixa.append((s, ATENCAO, f"Vmp a {tmin} °C = {br(s.vmp_frio)} V a menos de 5 % do limite superior da {faixa_txt}.", vals))
            else:
                faixa.append((s, OK, f"Vmp {br(s.vmp_quente)} V ({tcel} °C) a {br(s.vmp_frio)} V ({tmin} °C), dentro da {faixa_txt}.", vals))

            # Vmp quente × tensão de partida
            vp = eq.tensao_partida_v
            if vp is None:
                partida.append((s, ATENCAO, "tensão de partida do inversor não cadastrada; não foi possível conferir.", {}, False))
            elif s.vmp_quente < vp - 1e-9:
                partida.append((s, ERRO, f"Vmp a {tcel} °C = {br(s.vmp_quente)} V abaixo da tensão de partida ({br(vp, 0)} V).",
                                {"vmpQuenteV": s.vmp_quente, "tensaoPartidaV": vp}))
            else:
                partida.append((s, OK, f"Vmp a {tcel} °C = {br(s.vmp_quente)} V ≥ partida de {br(vp, 0)} V.",
                                {"vmpQuenteV": s.vmp_quente, "tensaoPartidaV": vp}))

        self._agrupar("voc_inversor", "geracao", rot, "Voc no frio × inversor", voc_inv)
        self._agrupar("voc_modulo", "geracao", rot, "Voc no frio × módulo", voc_mod)
        self._agrupar("faixa_mppt", "geracao", rot, "Faixa de MPPT", faixa)
        self._agrupar("tensao_partida", "geracao", rot, "Tensão de partida", partida)

    # -- potência ------------------------------------------------------------

    def _verificar_potencia(self, rot: str, nome: str, cc: float, eq: Inversor) -> None:
        ca = eq.potencia_ca_w
        pmax = eq.potencia_cc_max_w
        if pmax is None:
            self.v.add("potencia_cc_max", ATENCAO, "geracao", rot, "Potência CC máxima",
                       f"{rot}: potência CC máxima do {nome} não cadastrada; não foi possível conferir {br(cc / 1000, 2)} kWp.", conferido=False)
        elif cc > pmax + 1e-9:
            self.v.add("potencia_cc_max", ERRO, "geracao", rot, "Potência CC máxima",
                       f"{rot}: {br(cc / 1000, 2)} kWp acima da potência CC máxima do inversor ({br(pmax / 1000, 2)} kW).",
                       potenciaCcW=cc, potenciaCcMaxW=pmax)
        else:
            self.v.add("potencia_cc_max", OK, "geracao", rot, "Potência CC máxima",
                       f"{rot}: {br(cc / 1000, 2)} kWp ≤ {br(pmax / 1000, 2)} kW.", potenciaCcW=cc, potenciaCcMaxW=pmax)

        if not ca or cc == 0:
            return
        r = cc / ca
        limite = eq.relacao_cc_ca_max
        base = f"{rot}: relação CC/CA {br(r, 2)} ({br(cc / 1000, 2)} kWp / {br(ca / 1000, 2)} kW)"
        vals = {"relacao": r, "potenciaCcW": cc, "potenciaCaW": ca, "relacaoMaxFabricante": limite}
        if limite is not None and r > limite + 1e-9:
            self.v.add("relacao_cc_ca", ERRO, "geracao", rot, "Relação CC/CA", f"{base}, acima do limite do fabricante ({br(limite, 2)}).", **vals)
        elif r > T.RELACAO_CC_CA_ERRO:
            if limite is not None:
                self.v.add("relacao_cc_ca", ATENCAO, "geracao", rot, "Relação CC/CA", f"{base}: acima de 1,5, dentro do limite do fabricante ({br(limite, 2)}).", **vals)
            elif pmax is not None and cc <= pmax + 1e-9:
                self.v.add("relacao_cc_ca", ATENCAO, "geracao", rot, "Relação CC/CA",
                           f"{base}: acima de 1,5, mas dentro da potência CC máxima admitida pelo fabricante ({br(pmax / 1000, 2)} kW).", **vals)
            else:
                self.v.add("relacao_cc_ca", ERRO, "geracao", rot, "Relação CC/CA", f"{base}: acima de 1,5 sem limite do fabricante cadastrado.", **vals)
        elif r > T.RELACAO_CC_CA_ATENCAO:
            self.v.add("relacao_cc_ca", ATENCAO, "geracao", rot, "Relação CC/CA", f"{base}: entre 1,3 e 1,5.", **vals)
        else:
            self.v.add("relacao_cc_ca", OK, "geracao", rot, "Relação CC/CA", f"{base}.", **vals)

    # -- proteções e cabos ---------------------------------------------------

    def _protecoes_e_cabos(self, rot, inv: InversorProjeto, eq: Inversor, strings: list[StringCalc],
                           mppts_saida: list[dict], trifasico: bool, tensao_ca: float):
        p = self.p
        pr = inv.protecoes
        cb = inv.cabos
        voc_frio_max = max((s.voc_frio for s in strings), default=0.0)

        # Disjuntor CC por MPPT: In ≥ 1,25 × Isc total do MPPT.
        # Strings em paralelo (NBR 16690): a corrente reversa possível numa string
        # é (Sp − 1) × Isc máx. (1,25 × Isc STC; ou Isc STC, conforme as regras).
        # Se passar do fusível máximo do módulo, cada string precisa de proteção
        # própria com 1,5 × Isc < In < 2,4 × Isc (Isc STC) e In ≤ fusível.
        requeridos: list[float] = []
        paralelos: list[dict] = []  # MPPTs com strings em paralelo e fusível cadastrado
        juncao = False  # algum MPPT com strings unidas antes do inversor
        fator = T.FATOR_ISC_MAX if self.regras.protecao_string_criterio == "isc_max" else 1.0
        polos = self.regras.protecao_string_polos
        for m in mppts_saida:
            if not m["emUso"]:
                continue
            requeridos.append(T.FATOR_DISJUNTOR_CC * m["iscTotalA"])
            mppt_strings = [s for s in strings if s.mppt == m["indice"]]
            sp = len(mppt_strings)
            if sp < 2:
                continue
            juncao = True
            fus = [s.modulo.fusivel_max_a for s in mppt_strings]
            if any(f is None for f in fus):
                self.v.add("fusivel_nao_cadastrado", ATENCAO, "protecoes", f"{rot} MPPT{m['indice']}", "Fusível máximo do módulo",
                           f"{rot} MPPT{m['indice']}: fusível máximo do módulo não cadastrado; não foi possível conferir se as strings em paralelo "
                           "precisam de proteção individual.", conferido=False)
                continue
            isc = max(s.modulo.isc_a for s in mppt_strings)
            info = {
                "indice": m["indice"], "strings": sp, "iscA": isc, "fusivelMaxA": min(fus),
                "correnteReversaA": (sp - 1) * fator * isc, "minA": T.FATOR_STRING_MIN * isc, "maxA": T.FATOR_STRING_MAX * isc,
                "fatorIsc": fator, "polos": polos,
            }
            info["obrigatoria"] = info["correnteReversaA"] > info["fusivelMaxA"] + 1e-9
            m["protecaoString"] = {k: (r3(v) if isinstance(v, float) else v) for k, v in info.items() if k != "indice"}
            paralelos.append(info)
        req_cc = max(requeridos, default=0.0)
        sug_cc = T.proximo_comercial(req_cc, T.DISJUNTOR_CC_A) if requeridos else None

        obrigatorios = [i for i in paralelos if i["obrigatoria"]]
        sug_str = None
        if obrigatorios:
            lo = max(i["minA"] for i in paralelos)
            hi = min(i["maxA"] for i in paralelos)
            teto = min(i["fusivelMaxA"] for i in paralelos)
            sug_str = next((v for v in T.PROTECAO_STRING_A if v > lo + 1e-9 and v < hi - 1e-9 and v <= teto + 1e-9), None)

        sug_vcc = T.proximo_comercial(voc_frio_max, T.TENSAO_CC_COMERCIAL_V) if strings else None
        corrente_ca = eq.corrente_ca_max_a
        sug_ca = T.proximo_comercial(corrente_ca, T.DISJUNTOR_CA_A)

        protecoes = {
            "disjuntorCcA": valor_adotado(sug_cc, pr.disjuntor_cc_a),
            # Só entra quando há strings em paralelo (obrigatória ou informada pelo usuário).
            "protecaoStringA": valor_adotado(sug_str, pr.protecao_string_a if paralelos else None),
            "disjuntorCcVcc": valor_adotado(sug_vcc, pr.disjuntor_cc_vcc),
            "dpsCcUcpvV": valor_adotado(sug_vcc, pr.dps_cc_ucpv_v),
            # Seção 5 não define In/Imax dos DPS nem a capacidade de interrupção:
            # vêm do fabricante do componente (sem sugestão).
            "dpsCcInKa": valor_adotado(None, pr.dps_cc_in_ka),
            "dpsCcImaxKa": valor_adotado(None, pr.dps_cc_imax_ka),
            "disjuntorCaA": valor_adotado(sug_ca, pr.disjuntor_ca_a),
            "disjuntorCaKa": valor_adotado(None, pr.disjuntor_ca_ka),
            "dpsCaUcV": valor_adotado(T.DPS_CA_UC_V, pr.dps_ca_uc_v),
            "dpsCaInKa": valor_adotado(None, pr.dps_ca_in_ka),
            "dpsCaImaxKa": valor_adotado(None, pr.dps_ca_imax_ka),
        }

        # --- verificações das proteções CC
        disj_cc = protecoes["disjuntorCcA"]["adotado"]
        if requeridos:
            if sug_cc is None and pr.disjuntor_cc_a is None:
                self.v.add("disjuntor_cc", ERRO, "protecoes", rot, "Disjuntor CC",
                           f"{rot}: 1,25 × Isc = {br(req_cc, 2)} A passa do maior valor da escala ({br(T.DISJUNTOR_CC_A[-1], 0)} A).")
            elif disj_cc < req_cc - 1e-9:
                self.v.add("disjuntor_cc", ERRO, "protecoes", rot, "Disjuntor CC",
                           f"{rot}: disjuntor CC de {br(disj_cc, 0)} A abaixo de 1,25 × Isc total do MPPT ({br(req_cc, 2)} A).",
                           disjuntorA=disj_cc, minimoA=req_cc)
            else:
                self.v.add("disjuntor_cc", OK, "protecoes", rot, "Disjuntor CC",
                           f"{rot}: {br(disj_cc, 0)} A ≥ 1,25 × Isc ({br(req_cc, 2)} A).", disjuntorA=disj_cc, minimoA=req_cc)

            self._protecao_string(rot, paralelos, protecoes["protecaoStringA"]["adotado"])

            for chave, titulo in (("disjuntorCcVcc", "Tensão do disjuntor CC"), ("dpsCcUcpvV", "DPS CC (Ucpv)")):
                adot = protecoes[chave]["adotado"]
                if adot is None:
                    continue
                if adot < voc_frio_max - 1e-9:
                    self.v.add(chave, ERRO, "protecoes", rot, titulo,
                               f"{rot}: {titulo.lower()} de {br(adot, 0)} V abaixo do Voc a {br(p.t_min_c, 0)} °C ({br(voc_frio_max)} V).",
                               valorV=adot, vocFrioV=voc_frio_max)
                else:
                    self.v.add(chave, OK, "protecoes", rot, titulo,
                               f"{rot}: {br(adot, 0)} V ≥ Voc a {br(p.t_min_c, 0)} °C ({br(voc_frio_max)} V).", valorV=adot, vocFrioV=voc_frio_max)

        # --- disjuntor CA
        disj_ca = protecoes["disjuntorCaA"]["adotado"]
        if disj_ca is not None and disj_ca < corrente_ca - 1e-9:
            self.v.add("disjuntor_ca", ERRO, "protecoes", rot, "Disjuntor CA",
                       f"{rot}: disjuntor CA de {br(disj_ca, 0)} A abaixo da corrente máxima de saída do inversor ({br(corrente_ca)} A).",
                       disjuntorA=disj_ca, correnteA=corrente_ca)
        elif disj_ca is not None:
            self.v.add("disjuntor_ca", OK, "protecoes", rot, "Disjuntor CA",
                       f"{rot}: {br(disj_ca, 0)} A ≥ corrente máxima de saída ({br(corrente_ca)} A).", disjuntorA=disj_ca, correnteA=corrente_ca)

        uc = protecoes["dpsCaUcV"]["adotado"]
        if pr.dps_ca_uc_v is not None and abs(uc - T.DPS_CA_UC_V) > 1e-9:
            self.v.add("dps_ca_uc", ATENCAO, "protecoes", rot, "DPS CA (Uc)",
                       f"{rot}: DPS CA com Uc de {br(uc, 0)} V; o padrão do projeto é {br(T.DPS_CA_UC_V, 0)} V, Classe II.", ucV=uc)

        faltando = [rotulo for chave, rotulo in (
            ("dpsCcInKa", "DPS CC In"), ("dpsCcImaxKa", "DPS CC Imax"), ("disjuntorCaKa", "capacidade de interrupção do disjuntor CA"),
            ("dpsCaInKa", "DPS CA In"), ("dpsCaImaxKa", "DPS CA Imax"),
        ) if protecoes[chave]["adotado"] is None]
        if faltando:
            self.v.add("protecoes_sem_valor", ATENCAO, "protecoes", rot, "Dados dos componentes",
                       f"{rot}: informe {lista_br(faltando)} (dado do fabricante do componente; o cálculo não sugere).", conferido=False)

        # --- cabos
        cabos, ca = self._cabos(rot, inv, eq, strings, trifasico, tensao_ca, disj_ca)
        if juncao:
            cabos["ccJuncaoMm2"] = self._cabo_juncao(rot, inv, cabos["ccMm2"]["adotado"], disj_cc)
        return protecoes, cabos, ca

    def _protecao_string(self, rot: str, paralelos: list[dict], adotado: Optional[float]) -> None:
        """Proteção individual das strings em paralelo (NBR 16690, 5.3.11.1)."""
        if not paralelos:
            return
        usa = adotado is not None
        for i in paralelos:
            alvo = f"{rot} MPPT{i['indice']}"
            isc_txt = "1,25 × Isc" if i["fatorIsc"] > 1 else "Isc"
            base = (f"{alvo}: {i['strings']} strings em paralelo, corrente reversa ({i['strings']} − 1) × {isc_txt} = "
                    f"{br(i['correnteReversaA'], 2)} A")
            onde = "nos polos + e −" if i["polos"] == "ambos" else "no polo +"
            vals = {"correnteReversaA": i["correnteReversaA"], "fusivelMaxA": i["fusivelMaxA"],
                    "minimoA": i["minA"], "maximoA": i["maxA"], "protecaoA": adotado}
            faixa = f"{br(i['minA'], 2)} A < In < {br(i['maxA'], 2)} A e In ≤ {br(i['fusivelMaxA'], 0)} A"
            if not i["obrigatoria"] and not usa:
                self.v.add("protecao_string", OK, "protecoes", alvo, "Proteção por string",
                           f"{base} ≤ fusível máximo do módulo ({br(i['fusivelMaxA'], 0)} A): proteção por string não obrigatória.", **vals)
                continue
            motivo = (f"{base} > fusível máximo do módulo ({br(i['fusivelMaxA'], 0)} A): proteção por string obrigatória"
                      if i["obrigatoria"] else f"{base}: proteção por string informada")
            if adotado is None:
                self.v.add("protecao_string", ERRO, "protecoes", alvo, "Proteção por string",
                           f"{motivo}, com {faixa}. Nenhum valor da escala usual de fusíveis gPV atende: informe o dispositivo.", **vals)
            elif not (adotado > i["minA"] + 1e-9 and adotado < i["maxA"] - 1e-9 and adotado <= i["fusivelMaxA"] + 1e-9):
                self.v.add("protecao_string", ERRO, "protecoes", alvo, "Proteção por string",
                           f"{motivo}; {br(adotado, 0)} A fora da faixa {faixa}.", **vals)
            else:
                self.v.add("protecao_string", OK, "protecoes", alvo, "Proteção por string",
                           f"{motivo}; {br(adotado, 0)} A em cada string, {onde} ({faixa}).", **vals)

    def _cabo_juncao(self, rot, inv: InversorProjeto, s_cc: Optional[float], disj_cc: Optional[float]) -> dict:
        """Cabo CC da junção das strings em paralelo até o inversor: Iz ≥ In do disjuntor CC do MPPT."""
        cb = inv.cabos
        base = s_cc or 0.0
        sug = next((s for s in T.SECOES_MM2 if s >= base - 1e-9 and (disj_cc is None or T.iz_cc(s) >= disj_cc - 1e-9)), None)
        valor = valor_adotado(sug, cb.cc_juncao_mm2)
        s = valor["adotado"]
        titulo = "Cabo CC depois da junção"
        criterio = "NBR 5410, B1, 90 °C, 2 condutores carregados"
        if disj_cc is None:
            return valor
        if s is None:
            self.v.add("cabo_cc_juncao", ERRO, "protecoes", rot, titulo,
                       f"{rot}: nenhuma seção até 35 mm² tem Iz ≥ {br(disj_cc, 0)} A (disjuntor CC do MPPT) entre a junção das strings e o inversor.",
                       disjuntorA=disj_cc)
            return valor
        iz_s = T.iz_cc(s)
        if iz_s is None:
            self.v.add("cabo_cc_juncao", ATENCAO, "protecoes", rot, titulo,
                       f"{rot}: seção de {br(s, 1)} mm² depois da junção fora da tabela de Iz (1,5 a 35 mm²); confira manualmente.",
                       conferido=False, secaoMm2=s)
        elif disj_cc > iz_s + 1e-9:
            self.v.add("cabo_cc_juncao", ERRO, "protecoes", rot, titulo,
                       f"{rot}: disjuntor CC de {br(disj_cc, 0)} A maior que a Iz de {br(iz_s, 0)} A do cabo de {br(s, 0)} mm² entre a junção "
                       f"das strings e o inversor ({criterio}). O cabo não fica protegido: aumente a seção.",
                       disjuntorA=disj_cc, izA=iz_s, secaoMm2=s)
        else:
            self.v.add("cabo_cc_juncao", OK, "protecoes", rot, titulo,
                       f"{rot}: disjuntor CC de {br(disj_cc, 0)} A ≤ Iz de {br(iz_s, 0)} A do cabo de {br(s, 0)} mm² entre a junção das "
                       f"strings e o inversor ({criterio}).", disjuntorA=disj_cc, izA=iz_s, secaoMm2=s)
        return valor

    def _cabos(self, rot, inv: InversorProjeto, eq: Inversor, strings: list[StringCalc], trifasico: bool, tensao_ca: float,
               disj_ca: Optional[float]):
        p = self.p
        cb = inv.cabos
        dist = inv.distancias
        corrente_ca = eq.corrente_ca_max_a

        # CC: 6 mm² solar (NBR 16612) como padrão; queda com Imp e Vmp (25 °C).
        cc = valor_adotado(6.0, cb.cc_mm2)
        s_cc = cc["adotado"]
        piores: list[tuple[str, str, dict]] = []
        for s in strings:
            s.lmax_cc = comprimento_maximo(p.queda_max_cc_pct, s.vmp_stc, s_cc, s.modulo.imp_a, p.rho_cu)
            if dist.modulo_inversor_m is not None:
                s.queda_cc = queda_pct(dist.modulo_inversor_m, s.modulo.imp_a, p.rho_cu, s_cc, s.vmp_stc)
        if strings:
            lmax = min(s.lmax_cc for s in strings)
            if dist.modulo_inversor_m is None:
                self.v.add("queda_cc", OK, "protecoes", rot, "Queda de tensão CC",
                           f"{rot}: distância módulos → inversor não informada; comprimento máximo do cabo CC de {br(s_cc, 0)} mm² "
                           f"para {br(p.queda_max_cc_pct, 0)} %: {br(lmax, 0)} m.", lmaxM=lmax, secaoMm2=s_cc)
            else:
                q = max(s.queda_cc for s in strings)
                vals = {"quedaPct": q, "distanciaM": dist.modulo_inversor_m, "lmaxM": lmax, "secaoMm2": s_cc}
                txt = f"{rot}: queda CC de {br(q, 2)} % em {br(dist.modulo_inversor_m, 0)} m com cabo de {br(s_cc, 0)} mm² (máx. {br(lmax, 0)} m para {br(p.queda_max_cc_pct, 0)} %)"
                if q > p.queda_alerta_cc_pct + 1e-9:
                    self.v.add("queda_cc", ERRO, "protecoes", rot, "Queda de tensão CC", f"{txt}: acima de {br(p.queda_alerta_cc_pct, 0)} %.", **vals)
                elif q > p.queda_max_cc_pct + 1e-9:
                    self.v.add("queda_cc", ATENCAO, "protecoes", rot, "Queda de tensão CC", f"{txt}: acima do limite de projeto de {br(p.queda_max_cc_pct, 0)} %.", **vals)
                else:
                    self.v.add("queda_cc", OK, "protecoes", rot, "Queda de tensão CC", f"{txt}.", **vals)

        # CA inversor → QDCA: menor seção com Iz ≥ In do disjuntor e queda ≤ limite.
        # A Iz depende da isolação escolhida para o circuito (NBR 5410, B1).
        isol = inv.isolacao_ca
        isol_txt = T.ISOLACAO_CURTA[isol]
        l_ca = dist.inversor_qdg_m
        sug_ca = None
        for s in T.SECOES_MM2:
            iz_s = T.iz(s, trifasico, isol)
            if disj_ca is not None and iz_s < disj_ca - 1e-9:
                continue
            if l_ca is not None and queda_pct(l_ca, corrente_ca, p.rho_cu, s, tensao_ca, trifasico) > p.queda_max_ca_pct + 1e-9:
                continue
            sug_ca = s
            break
        ca1 = valor_adotado(sug_ca, cb.ca_inversor_qdca_mm2)
        # QDCA → QDG: em branco = mesma bitola do trecho inversor → QDCA.
        ca2 = valor_adotado(ca1["adotado"], cb.ca_qdca_qdg_mm2)
        if sug_ca is None and cb.ca_inversor_qdca_mm2 is None:
            self.v.add("cabo_ca", ERRO, "protecoes", rot, "Cabo CA",
                       f"{rot}: nenhuma seção até 35 mm² atende o disjuntor e a queda de tensão. Revise a distância ou a proteção.")

        for trecho, valor in (("inversor → QDCA", ca1), ("QDCA → QDG", ca2)):
            s = valor["adotado"]
            if s is None or disj_ca is None:
                continue
            iz_s = T.iz(s, trifasico, isol)
            existente = " existente" if inv.status == "existente" else ""
            if iz_s is None:
                self.v.add("cabo_ca_iz", ATENCAO, "protecoes", rot, f"Cabo CA {trecho}",
                           f"{rot}: seção de {br(s, 1)} mm² fora da tabela de Iz (1,5 a 35 mm²); confira manualmente.", conferido=False)
            elif disj_ca > iz_s + 1e-9:
                self.v.add("cabo_ca_iz", ERRO, "protecoes", rot, f"Cabo CA {trecho}",
                           f"{rot}: disjuntor de {br(disj_ca, 0)} A maior que a Iz de {br(iz_s, 1)} A do cabo{existente} de {br(s, 0)} mm² {isol_txt} ({trecho}). "
                           "O cabo não fica protegido: troque o cabo ou o disjuntor.",
                           disjuntorA=disj_ca, izA=iz_s, secaoMm2=s)
            else:
                self.v.add("cabo_ca_iz", OK, "protecoes", rot, f"Cabo CA {trecho}",
                           f"{rot}: disjuntor de {br(disj_ca, 0)} A ≤ Iz de {br(iz_s, 1)} A do cabo de {br(s, 0)} mm² {isol_txt} ({trecho}).",
                           disjuntorA=disj_ca, izA=iz_s, secaoMm2=s)

        secoes = [x for x in (ca1["adotado"], ca2["adotado"]) if x is not None]
        s_min = min(secoes) if secoes else None
        lmax_ca = comprimento_maximo(p.queda_max_ca_pct, tensao_ca, s_min, corrente_ca, p.rho_cu, trifasico) if s_min else None
        queda_ca = queda_pct(l_ca, corrente_ca, p.rho_cu, s_min, tensao_ca, trifasico) if (s_min and l_ca is not None) else None
        if s_min is not None:
            if l_ca is None:
                self.v.add("queda_ca", OK, "protecoes", rot, "Queda de tensão CA",
                           f"{rot}: distância inversor → QDG não informada; comprimento máximo com {br(s_min, 0)} mm² para "
                           f"{br(p.queda_max_ca_pct, 0)} % a {br(corrente_ca)} A: {br(lmax_ca, 0)} m.", lmaxM=lmax_ca, secaoMm2=s_min)
            elif queda_ca > p.queda_max_ca_pct + 1e-9:
                # Na geração, a queda vira elevação de tensão no inversor, que desliga em 1,1 pu.
                status = ERRO if queda_ca > p.queda_alerta_ca_pct + 1e-9 else ATENCAO
                limite = p.queda_alerta_ca_pct if status == ERRO else p.queda_max_ca_pct
                self.v.add("queda_ca", status, "protecoes", rot, "Queda de tensão CA",
                           f"{rot}: queda CA de {br(queda_ca, 2)} % em {br(l_ca, 0)} m com {br(s_min, 0)} mm², acima de {br(limite, 0)} % "
                           f"(máx. {br(lmax_ca, 0)} m para {br(p.queda_max_ca_pct, 0)} %). Na geração a queda vira elevação de tensão "
                           "no inversor, que desliga acima de 1,1 pu: aumente a seção do cabo.",
                           quedaPct=queda_ca, lmaxM=lmax_ca, secaoMm2=s_min)
            else:
                self.v.add("queda_ca", OK, "protecoes", rot, "Queda de tensão CA",
                           f"{rot}: queda CA de {br(queda_ca, 2)} % em {br(l_ca, 0)} m com {br(s_min, 0)} mm².",
                           quedaPct=queda_ca, lmaxM=lmax_ca, secaoMm2=s_min)

        # PE: igual à fase até 16 mm² (NBR 5410).
        s_fase = max(secoes) if secoes else None
        sug_pe = T.pe_minimo(s_fase) if s_fase else None
        pe = valor_adotado(sug_pe, cb.pe_mm2)
        if cb.pe_mm2 is not None and sug_pe is not None and cb.pe_mm2 < sug_pe - 1e-9:
            self.v.add("cabo_pe", ERRO, "protecoes", rot, "Condutor de proteção (PE)",
                       f"{rot}: PE de {br(cb.pe_mm2, 0)} mm² menor que o exigido para fase de {br(s_fase, 0)} mm² ({br(sug_pe, 0)} mm², NBR 5410).",
                       peMm2=cb.pe_mm2, minimoMm2=sug_pe)

        cabos = {"ccMm2": cc, "caInversorQdcaMm2": ca1, "caQdcaQdgMm2": ca2, "peMm2": pe}
        ca = {
            "correnteMaxA": r3(corrente_ca),
            "tensaoV": tensao_ca,
            "trifasico": trifasico,
            "isolacao": isol,
            "lmaxM": lmax_ca,
            "quedaPct": r3(queda_ca),
        }
        # Strings na saída (depois de calcular Lmáx e queda CC).
        return cabos, ca

    # -- gerais --------------------------------------------------------------

    def _totais_e_gerais(self) -> dict[str, Any]:
        pd = self.dados.padrao
        invs = self.saida_inversores
        total_cc = sum(i["potenciaCcW"] for i in invs)
        total_ca = sum(i["potenciaCaW"] for i in invs)
        por_status = {
            st: {
                "potenciaCcW": r3(sum(i["potenciaCcW"] for i in invs if i["status"] == st)),
                "potenciaCaW": r3(sum(i["potenciaCaW"] for i in invs if i["status"] == st)),
            }
            for st in ("existente", "novo")
        }

        # Corrente CA somada por fase × disjuntor geral.
        por_fase: dict[str, float] = {}
        for _, fases, corrente in self.corrente_por_inversor:
            for f in fases:
                por_fase[f] = por_fase.get(f, 0.0) + corrente
        dg = pd.disjuntor_geral_a
        if dg is not None and por_fase:
            grupos: dict[float, list[str]] = {}
            for f in sorted(por_fase):
                grupos.setdefault(round(por_fase[f], 3), []).append(f)
            for soma, fases in sorted(grupos.items(), reverse=True):
                rotulo = ("Fase " if len(fases) == 1 else "Fases ") + lista_br(fases)
                vals = {"correnteA": soma, "disjuntorGeralA": dg}
                if soma > dg + 1e-9:
                    self.v.add("disjuntor_geral", ERRO, "padrao", "Geral", "Corrente CA × disjuntor geral",
                               f"{rotulo}: {br(soma)} A somados dos inversores, acima do disjuntor geral de {br(dg, 0)} A. "
                               "Avalie o aumento de carga (padrão e disjuntor geral) junto à Energisa.", **vals)
                elif soma > T.FRACAO_DISJUNTOR_GERAL_ATENCAO * dg + 1e-9:
                    self.v.add("disjuntor_geral", ATENCAO, "padrao", "Geral", "Corrente CA × disjuntor geral",
                               f"{rotulo}: {br(soma)} A somados dos inversores, acima de 80 % do disjuntor geral de {br(dg, 0)} A. "
                               "Avalie o aumento de carga.", **vals)
                else:
                    self.v.add("disjuntor_geral", OK, "padrao", "Geral", "Corrente CA × disjuntor geral",
                               f"{rotulo}: {br(soma)} A ≤ 80 % do disjuntor geral de {br(dg, 0)} A.", **vals)

        disp = pd.potencia_disponibilizada_kw
        if disp is not None and invs:
            if total_ca > disp * 1000 + 1e-9:
                self.v.add("potencia_disponibilizada", ERRO, "padrao", "Geral", "Potência disponibilizada",
                           f"Potência CA dos inversores ({br(total_ca / 1000, 2)} kW) acima da potência disponibilizada ({br(disp, 2)} kW).",
                           potenciaCaW=total_ca, disponibilizadaKw=disp)
            else:
                self.v.add("potencia_disponibilizada", OK, "padrao", "Geral", "Potência disponibilizada",
                           f"Potência CA dos inversores ({br(total_ca / 1000, 2)} kW) ≤ {br(disp, 2)} kW disponibilizados.",
                           potenciaCaW=total_ca, disponibilizadaKw=disp)

        self._distribuicao_fases(por_fase)

        classificacao = "microgeracao" if total_ca <= T.LIMITE_MICROGERACAO_W else "minigeracao"
        if invs and classificacao == "minigeracao":
            self.v.add("classificacao", ATENCAO, "geracao", "Geral", "Microgeração",
                       f"{br(total_ca / 1000, 2)} kW passa de 75 kW: é minigeração (REN ANEEL 1.000/2021), fora do padrão deste projeto.")

        return {
            "inversores": len(invs),
            "modulos": sum(i["modulos"] for i in invs),
            "areaM2": r3(sum(i["areaM2"] for i in invs)),
            "potenciaCcW": r3(total_cc),
            "potenciaCaW": r3(total_ca),
            "existente": por_status["existente"],
            "novo": por_status["novo"],
            "correntePorFaseA": {f: r3(c) for f, c in sorted(por_fase.items())},
            "classificacao": classificacao,
        }

    def _distribuicao_fases(self, por_fase: dict[str, float]) -> None:
        """Trifásico: sugere a ligação dos inversores monofásicos que equilibra melhor as fases."""
        if self.dados.padrao.ligacao != "trifasica":
            return
        monos = [(rot, fases, i) for rot, fases, i in self.corrente_por_inversor if len(fases) in (1, 2)]
        tris = [(rot, fases, i) for rot, fases, i in self.corrente_por_inversor if len(fases) == 3]
        if len(monos) < 2 or len(monos) > 9:
            return
        opcoes_ff = [("F1", "F2"), ("F2", "F3"), ("F1", "F3")]
        opcoes_fn = [("F1",), ("F2",), ("F3",)]
        base = {"F1": 0.0, "F2": 0.0, "F3": 0.0}
        for _, _, i in tris:
            for f in base:
                base[f] += i
        melhor, melhor_max = None, math.inf
        escolhas = [opcoes_ff if len(f) == 2 else opcoes_fn for _, f, _ in monos]
        for combinacao in itertools.product(*escolhas):
            carga = dict(base)
            for (_, _, i), fases in zip(monos, combinacao):
                for f in fases:
                    carga[f] += i
            m = max(carga.values())
            if m < melhor_max - 1e-9:
                melhor, melhor_max = combinacao, m
        atual = max(por_fase.get(f, 0.0) for f in ("F1", "F2", "F3"))
        if melhor is not None and melhor_max < atual - 0.5:
            sugestao = "; ".join(f"{rot} em {'-'.join(fs)}" for (rot, _, _), fs in zip(monos, melhor))
            self.v.add("distribuicao_fases", ATENCAO, "geracao", "Geral", "Distribuição de fases",
                       f"Fase mais carregada com {br(atual)} A. Distribuição mais equilibrada: {sugestao} "
                       f"(fase mais carregada com {br(melhor_max)} A).", atualA=atual, sugeridaA=melhor_max)


def _string_saida(s: StringCalc) -> dict[str, Any]:
    m = s.modulo
    return {
        "id": s.id,
        "moduloId": m.id,
        "modulo": f"{m.fabricante} {m.modelo}",
        "modulosEmSerie": s.n,
        "potenciaW": r3(s.potencia_w),
        "vocStcV": r3(s.voc_stc),
        "vocFrioV": r3(s.voc_frio),
        "vmpStcV": r3(s.vmp_stc),
        "vmpQuenteV": r3(s.vmp_quente),
        "vmpFrioV": r3(s.vmp_frio),
        "impA": r3(m.imp_a),
        "iscA": r3(m.isc_a),
        "tempLimiteC": r3(s.temp_limite),
        "lmaxCcM": s.lmax_cc,
        "quedaCcPct": r3(s.queda_cc),
    }


def calcular(entrada: EntradaCalculo) -> dict[str, Any]:
    motor = Motor(entrada)
    resultado = motor.calcular()
    return resultado
