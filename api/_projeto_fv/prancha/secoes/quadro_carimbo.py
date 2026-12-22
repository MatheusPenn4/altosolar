"""Quadro de dimensionamento e verificações; carimbo.

O quadro nunca escreve "ERRO" nem "ATENÇÃO": traz os valores e o ✓ nos itens que
atendem o limite (veja `Modelo.aprovado`). Os alertas ficam no painel.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Callable, Optional

from reportlab.lib.colors import HexColor, white

from calculo import tabelas as T
from calculo.motor import br, lista_br
from prancha.base import C_ACC, C_GRY, C_INK, C_LGR, D
from prancha.modelo import TRACO, InversorV, Modelo, data_br, inteiro_ou, iu, kw, kwp, mm2, num

CHECK = "✓"
FONTE_TIPO = {
    "datasheet": "datasheet",
    "plaqueta": "plaqueta",
    "manual_fabricante": "manual do fabricante",
    "site": "site do fabricante",
    "informado": "dados informados",
}


@dataclass
class Grupo:
    invs: list[InversorV]

    @property
    def inv(self) -> InversorV:
        return self.invs[0]


def _chave(inv: InversorV) -> str:
    r = inv.res
    mppts = [(mp["indice"], [(s["moduloId"], s["modulosEmSerie"]) for s in mp["strings"]]) for mp in r["mppts"]]
    corpo = {
        "eq": r["equipamentoId"],
        "status": r["status"],
        "fases": r["fases"],
        "mppts": mppts,
        "prot": {k: v.get("adotado") for k, v in r["protecoes"].items()},
        "cabos": {k: v.get("adotado") for k, v in r["cabos"].items()},
        "ca": r["ca"],
        "dist": inv.proj.distancias.model_dump(),
    }
    return json.dumps(corpo, sort_keys=True)


def agrupar(m: Modelo) -> list[Grupo]:
    """Inversores idênticos (mesmo equipamento, strings, proteções e cabos) dividem a coluna."""
    grupos: dict[str, Grupo] = {}
    for inv in m.invs_folha:
        grupos.setdefault(_chave(inv), Grupo([])).invs.append(inv)
    return list(grupos.values())


def cabecalho_grupo(m: Modelo, g: Grupo) -> str:
    nums = [str(i.numero) for i in g.invs]
    plural = len(nums) > 1
    base = f"Arranjo{'s' if plural else ''} {lista_br(nums)}"
    if m.ampliacao:
        estado = ("existentes" if plural else "existente") if g.inv.existente else "ampliação"
        base += f" ({estado})"
    return base + (" – cada" if plural else "")


# ---------------------------------------------------------------------------
# Linhas do quadro
# ---------------------------------------------------------------------------


@dataclass
class Linha:
    parametro: str
    valor: Callable[[InversorV], str]
    limite: Callable[[InversorV], str]
    # Verificações ligadas ao item. None = item descritivo (sem ✓).
    codigos: Optional[tuple[str, ...]] = None
    exige_ok: bool = True
    # Valores que precisam estar preenchidos para o ✓.
    campos: tuple[str, ...] = ()
    # Limite escrito de uma vez para todas as colunas (no lugar de juntar os de cada uma).
    limite_todos: Optional[Callable[[list[InversorV]], str]] = None

    def limite_txt(self, invs: list[InversorV]) -> str:
        if self.limite_todos is not None:
            return self.limite_todos(invs)
        return _distintos([self.limite(i) for i in invs])


def _distintos(valores: list[str]) -> str:
    return " / ".join(dict.fromkeys(valores))


def _strings(inv: InversorV) -> list[dict]:
    return [s.calc for s in inv.strings]


def _faixa(inv: InversorV, chave: str, casas: int, unidade: str) -> str:
    vals = [c.get(chave) for c in _strings(inv)]
    return _distintos([num(v, casas, unidade) for v in vals])


def _config(inv: InversorV) -> str:
    ns = [s.n for s in inv.strings]
    k = len(ns)
    if inv.paralelo:
        mppts = ", ".join(f"{len(c.strings)} no MPPT{c.mppt}" for c in inv.circuitos)
    else:
        mppts = lista_br([f"MPPT{c.mppt}" for c in inv.circuitos])
    if len(set(ns)) == 1:
        return f"{k} string{'s' if k > 1 else ''} × {ns[0]} ({mppts})"
    return f"{k} strings ({' + '.join(str(n) for n in ns)}) ({mppts})"


def _config_lim(inv: InversorV) -> str:
    return _config_lim_todos([inv])


def _config_lim_todos(invs: list[InversorV]) -> str:
    paralelos = [i for i in invs if i.paralelo]
    if not paralelos:
        return "1 string por MPPT – sem fusível de string"
    fus = [s.modulo.fusivel_max_a for i in paralelos for c in i.circuitos if c.paralelo for s in c.strings]
    limite = ""
    if fus and None not in fus:
        limite = " (" + "/".join(inteiro_ou(v) for v in sorted(set(fus))) + " A)"
    com_f = [i for i in paralelos if i.f_strings]
    # Corrente reversa com o Isc máximo (1,25 × Isc STC) ou o Isc STC, conforme as regras do projeto.
    fatores = {(mp.get("protecaoString") or {}).get("fatorIsc", 1) for i in paralelos for mp in i.res["mppts"] if mp.get("protecaoString")}
    isc = "1,25·Isc" if max(fatores, default=1) > 1 else "Isc"
    if com_f:
        polos = " (+ e −)" if any(i.f_dois_polos for i in com_f) else ""
        regra = f"(Sp−1)·{isc} > fusível{limite} → fusível por string{polos}, 1,5·Isc < In < 2,4·Isc e ≤ fusível"
    else:
        regra = f"(Sp−1)·{isc} ≤ fusível do módulo{limite}: sem proteção por string"
    if len(paralelos) == len(invs):
        return f"em paralelo: {regra}"
    return f"em paralelo: {regra}; demais: 1 string por MPPT"


def _vmp(inv: InversorV) -> str:
    return _distintos([f"{num(c.get('vmpStcV'), 1)} / {num(c.get('vmpQuenteV'), 1)} / {num(c.get('vmpFrioV'), 1)} V" for c in _strings(inv)])


def _mppt_val(inv: InversorV, chave: str) -> str:
    return _distintos([num(mp.get(chave), 2, "A") for mp in inv.res["mppts"] if mp["emUso"]])


def _mppt_lim(inv: InversorV, attr: str) -> str:
    usados = {s.mppt for s in inv.strings}
    vals = [getattr(inv.eq.mppts[i - 1], attr) for i in sorted(usados) if i - 1 < len(inv.eq.mppts)]
    return "≤ " + _distintos([num(v, 1, "A").replace(",0 A", " A") for v in vals])


def _cc_val(inv: InversorV) -> str:
    dist = inv.proj.distancias.modulo_inversor_m
    quedas = [c.get("quedaCcPct") for c in _strings(inv)]
    lmax = min((c.get("lmaxCcM") for c in _strings(inv) if c.get("lmaxCcM") is not None), default=None)
    if dist is not None and all(q is not None for q in quedas):
        return f"{inteiro_ou(dist)} m: ΔV {br(max(quedas), 2)} % (máx. {num(lmax, 0, 'm')})"
    return f"{num(lmax, 0, 'm')} (Lmáx)"


def _ca_val(inv: InversorV) -> str:
    ca = inv.res["ca"]
    dist = inv.proj.distancias.inversor_qdg_m
    if dist is not None and ca.get("quedaPct") is not None:
        return f"{inteiro_ou(dist)} m: ΔV {br(ca['quedaPct'], 2)} % (máx. {num(ca.get('lmaxM'), 0, 'm')})"
    return f"{num(ca.get('lmaxM'), 0, 'm')} (Lmáx)"


def _juncao_val(inv: InversorV) -> str:
    if not inv.tem_juncao:
        return "– (1 string por MPPT)"
    s = inv.cabo("ccJuncaoMm2")
    iz = T.iz_cc(s) if s is not None else None
    return f"{mm2(s)}: Iz {num(iz, 0, 'A')} / disj. {iu(inv.prot('disjuntorCcA'), 'A')}"


def _condutores(inv: InversorV) -> str:
    a, b, pe = inv.cabo("caInversorQdcaMm2"), inv.cabo("caQdcaQdgMm2"), inv.cabo("peMm2")
    if a == b:
        return f"{mm2(a)} em todo o circuito + PE {mm2(pe)}"
    return f"{mm2(a)} (inv.–QDCA) / {mm2(b)} (QDCA–QDG) + PE {mm2(pe)}"


def _disj_cc(inv: InversorV) -> str:
    dps = inv.prot("dpsCcInKa"), inv.prot("dpsCcImaxKa")
    dps_txt = f"{iu(dps[0], 'kA')}" if dps[0] == dps[1] else f"{inteiro_ou(dps[0])}/{iu(dps[1], 'kA')}"
    f_txt = f" (string {iu(inv.prot('protecaoStringA'), 'A')})" if inv.f_strings else ""
    return (f"{iu(inv.prot('disjuntorCcA'), 'A')}{f_txt} – {iu(inv.prot('disjuntorCcVcc'), 'Vcc')} / "
            f"{iu(inv.prot('dpsCcUcpvV'), 'V')} – {dps_txt}")


def _dps_ca(inv: InversorV) -> str:
    return f"{iu(inv.prot('dpsCaUcV'), 'V')} – In {inteiro_ou(inv.prot('dpsCaInKa'))} / Imáx {iu(inv.prot('dpsCaImaxKa'), 'kA')}"


def linhas_quadro(m: Modelo) -> list[Linha]:
    p = m.dados.premissas
    tmin, tcel = inteiro_ou(p.t_min_c), inteiro_ou(p.t_cel_max_c)

    def modulo_lim(inv: InversorV) -> str:
        return " | ".join(
            f"Voc {num(mo.voc_v, 1, 'V')} · Vmp {num(mo.vmp_v, 1, 'V')} · Isc {num(mo.isc_a, 2, 'A')} · Imp {num(mo.imp_a, 2, 'A')}"
            for mo in inv.modulos
        )

    def inversor_lim(inv: InversorV) -> str:
        return f"{inv.tipo_txt} {iu(inv.res['ca'].get('tensaoV'), 'V')}, {m.conexao_txt(inv)}"

    def faixa_mppt(inv: InversorV) -> str:
        e = inv.eq
        return f"MPPT {inteiro_ou(e.mppt_min_v)}–{iu(e.mppt_max_v, 'V')} · partida {iu(e.tensao_partida_v, 'V')}"

    return [
        Linha("Módulo", lambda i: " / ".join(f"{mo.fabricante} {mo.modelo} {inteiro_ou(mo.pmax_w)} Wp" for mo in i.modulos), modulo_lim),
        Linha("Inversor", lambda i: f"{i.eq.fabricante} {i.eq.modelo} ({kw(i.eq.potencia_ca_w)})", inversor_lim),
        Linha("Configuração", _config, _config_lim, limite_todos=_config_lim_todos),
        Linha("Potência CC / CA", lambda i: f"{kwp(i.res.get('potenciaCcW'))} / {kw(i.res.get('potenciaCaW'))}",
              lambda i: f"CC máx. {kw(i.eq.potencia_cc_max_w)}", ("potencia_cc_max",)),
        Linha("Relação CC/CA", lambda i: num(i.res.get("relacaoCcCa"), 2),
              lambda i: f"≤ {br(i.eq.relacao_cc_ca_max, 2)} (fabricante)" if i.eq.relacao_cc_ca_max else "–", ("relacao_cc_ca",)),
        Linha("Voc da string a 25 °C", lambda i: _faixa(i, "vocStcV", 1, "V"), lambda i: "–"),
        Linha(f"Voc da string a {tmin} °C", lambda i: _faixa(i, "vocFrioV", 1, "V"),
              lambda i: f"≤ {iu(i.eq.tensao_cc_max_v, 'Vcc')}", ("voc_inversor", "voc_modulo")),
        Linha(f"Vmp a 25 / {tcel} / {tmin} °C (célula)", _vmp,
              faixa_mppt, ("faixa_mppt", "tensao_partida")),
        Linha("Imp por MPPT", lambda i: _mppt_val(i, "impTotalA"), lambda i: _mppt_lim(i, "imax_a"), ("mppt_corrente_imp",)),
        Linha("Isc por MPPT", lambda i: _mppt_val(i, "iscTotalA"), lambda i: _mppt_lim(i, "isc_max_a"), ("mppt_corrente_isc",)),
        Linha("Disjuntor CC / DPS CC", _disj_cc,
              lambda i: "In ≥ 1,25·Isc do MPPT; Vcc e Ucpv ≥ Voc frio" if i.paralelo else "In ≥ 1,25·Isc; Vcc e Ucpv ≥ Voc frio",
              ("disjuntor_cc", "disjuntorCcVcc", "dpsCcUcpvV", "fusivel_nao_cadastrado", "protecao_string"),
              campos=("disjuntorCcA", "disjuntorCcVcc", "dpsCcUcpvV", "dpsCcInKa", "dpsCcImaxKa")),
        Linha("Corrente CA / disjuntor CA",
              lambda i: f"{num(i.res['ca'].get('correnteMaxA'), 1, 'A')} / {iu(i.prot('disjuntorCaA'), 'A')} – {iu(i.prot('disjuntorCaKa'), 'kA')}",
              lambda i: "disjuntor ≥ corrente máx. de saída", ("disjuntor_ca",), campos=("disjuntorCaA", "disjuntorCaKa")),
        Linha("DPS CA", _dps_ca, lambda i: f"Classe II, Uc {iu(T.DPS_CA_UC_V, 'V')}", ("dps_ca_uc",), exige_ok=False,
              campos=("dpsCaUcV", "dpsCaInKa", "dpsCaImaxKa")),
        Linha("Condutores CA", _condutores, lambda i: f"Iz ≥ In do disjuntor (B1, {i.criterio_iz})", ("cabo_ca", "cabo_ca_iz", "cabo_pe")),
        Linha(f"Cabo CC {_distintos([mm2(i.cabo('ccMm2')) for i in m.invs_folha])}", _cc_val,
              lambda i: f"ΔV ≤ {br(p.queda_max_cc_pct, 0)} % (máx. {br(p.queda_alerta_cc_pct, 0)} %) · ρ {br(p.rho_cu, 4)} Ω·mm²/m",
              ("queda_cc",)),
    ] + ([
        Linha("Cabo CC da junção ao inversor", _juncao_val, lambda i: "Iz ≥ In do disjuntor CC (B1, 90 °C)" if i.tem_juncao else "–",
              ("cabo_cc_juncao",)),
    ] if any(i.tem_juncao for i in m.invs_folha) else []) + [
        Linha("Cabo CA até o QDG", _ca_val,
              lambda i: f"ΔV ≤ {br(p.queda_max_ca_pct, 0)} % (máx. {br(p.queda_alerta_ca_pct, 0)} %) · inversor → QDG", ("queda_ca",)),
        Linha("Área de módulos", lambda i: num(i.res.get("areaM2"), 1, "m²"),
              lambda i: f"Total ≈ {num(m.totais.get('areaM2'), 1, 'm²')} ({m.totais.get('modulos')} módulos)"),
    ]


def celula_valor(m: Modelo, linha: Linha, g: Grupo) -> str:
    valor = linha.valor(g.inv)
    if linha.codigos is None:
        return valor
    ok = all(m.aprovado(i.rotulo, linha.codigos, linha.exige_ok) for i in g.invs)
    ok = ok and all(i.prot(c) is not None for i in g.invs for c in linha.campos)
    ok = ok and TRACO not in valor
    return f"{valor}  {CHECK}" if ok else valor


def quadro(d: D, m: Modelo) -> None:
    d.regiao = "quadro"
    d.title(553, 244, "QUADRO DE DIMENSIONAMENTO E VERIFICAÇÕES", 3.8)
    grupos = agrupar(m)
    x0 = 553.0
    largura_valores = 128.0
    larguras = [56.0] + [largura_valores / len(grupos)] * len(grupos) + [88.0]
    xs = [x0]
    for w in larguras:
        xs.append(xs[-1] + w)
    cab = ["Parâmetro"] + [cabecalho_grupo(m, g) for g in grupos] + ["Limite / critério"]
    linhas = linhas_quadro(m)
    rh = 6.9
    topo = 236.0
    y = topo
    d.frect(x0, y - rh + 1.6, sum(larguras), rh, HexColor("#E3EEF0"))
    for i, h in enumerate(cab):
        cor = C_ACC if (0 < i <= len(grupos) and m.ampliacao and not grupos[i - 1].inv.existente) else C_INK
        d.text(xs[i] + 1.5, y - 2.6, h, 2.1, "FB", cor, maxw=larguras[i] - 3)
    y -= rh
    for j, linha in enumerate(linhas):
        if j % 2 == 1:
            d.frect(x0, y - rh + 1.6, sum(larguras), rh, HexColor("#F6F7F8"))
        celulas = [linha.parametro] + [celula_valor(m, linha, g) for g in grupos] + [linha.limite_txt([g.inv for g in grupos])]
        for i, s in enumerate(celulas):
            d.text(xs[i] + 1.5, y - 2.6, s, 1.98, "FB" if i == 0 else "F", C_INK, maxw=larguras[i] - 3, minimo=1.2)
        y -= rh
    base = y + 1.6
    d.rect(x0, base, sum(larguras), topo + 1.6 - base, C_LGR, 0.3)
    for xx in xs[1:-1]:
        d.line(xx, base, xx, topo + 1.6, C_LGR, 0.3)

    p = m.dados.premissas
    coefs = _distintos([f"{br(mo.coef_voc_pct_c, 2)} %/°C" if mo.coef_voc_pct_c is not None else TRACO
                        for inv in m.invs_folha for mo in inv.modulos])
    fontes: dict[str, list[str]] = {}
    for inv in m.invs_folha:
        fontes.setdefault(FONTE_TIPO.get(inv.eq.fonte_tipo, inv.eq.fonte_tipo), []).append(inv.rotulo)
    limites = "; ".join(f"limites do {lista_br(v)} conforme {k}" for k, v in fontes.items())
    texto = (
        f"Premissas: Tmín ambiente = {inteiro_ou(p.t_min_c)} °C; Tcél. máx = {inteiro_ou(p.t_cel_max_c)} °C; "
        f"coeficiente de Voc = {coefs} (datasheet do módulo); ρ Cu = {br(p.rho_cu, 4)} Ω·mm²/m. "
        f"{limites[0].upper() + limites[1:]} – conferir com a plaqueta. ✓ = item conferido pelo cálculo e dentro do limite."
    )
    d.para(x0, base - 3.2, texto, 272, 1.9, "FI", C_GRY, 2.45)


# ---------------------------------------------------------------------------
# Carimbo
# ---------------------------------------------------------------------------


def carimbo(d: D, m: Modelo) -> None:
    d.regiao = "carimbo"
    dados = m.dados
    t = m.totais
    x0, y0, x1, y1 = 553, 15, 826, 95
    d.rect(x0, y0, x1 - x0, y1 - y0, C_INK, 0.6)
    d.frect(x0, y1 - 13, x1 - x0, 13, C_INK)
    classe = "MICROGERAÇÃO" if t.get("classificacao") == "microgeracao" else "MINIGERAÇÃO"
    objeto = "AMPLIAÇÃO DE CENTRAL SOLAR FOTOVOLTAICA" if m.ampliacao else "CENTRAL SOLAR FOTOVOLTAICA"
    d.text(x0 + 3, y1 - 6.0, f"PROJETO DE {classe} DISTRIBUÍDA – {objeto}", 3.0, "FB", white, maxw=x1 - x0 - 6)
    d.text(x0 + 3, y1 - 10.6, "Conexão ao sistema de distribuição em baixa tensão – Energisa Mato Grosso", 2.2, "F", HexColor("#D0D0D0"))

    def cell(x, y, w, h, lab, val, vsize=2.3, vfont="FB"):
        d.rect(x, y, w, h, C_LGR, 0.3)
        d.text(x + 1.5, y + h - 2.6, lab, 1.75, "F", C_GRY, maxw=w - 3)
        if isinstance(val, str):
            val = [val]
        for i, v in enumerate(val):
            d.text(x + 1.5, y + h - 6.0 - i * 3.0, v, vsize, vfont, maxw=w - 3)

    uc = dados.uc
    pd = dados.padrao
    w_dir = x1 - x0 - 180
    yy = y1 - 13 - 10
    cell(x0, yy, 180, 10, "PROPRIETÁRIO / TITULAR DA UC", uc.titular.upper() or TRACO)
    cell(x0 + 180, yy, w_dir, 10, "CPF/CNPJ" if len(uc.cpf_cnpj) > 14 else "CPF", uc.cpf_cnpj or TRACO)
    yy -= 10
    cell(x0, yy, 180, 10, "ENDEREÇO DA INSTALAÇÃO", m.endereco() or TRACO, 2.15)
    cell(x0 + 180, yy, w_dir, 10, "UNIDADE CONSUMIDORA (UC)", uc.numero_uc or TRACO)
    yy -= 10
    ligacao = f"{m.ligacao_txt()} – {m.montagem_txt()}".rstrip(" –")
    cell(x0, yy, 64, 10, "LIGAÇÃO", ligacao, 2.15)
    cell(x0 + 64, yy, 56, 10, "DISJUNTOR GERAL", f"{iu(pd.disjuntor_geral_a, 'A')} {m.polos_geral()}".strip(), 2.15)
    n_inv = len(m.inversores)
    cell(x0 + 120, yy, 60, 10, "MÓDULOS / INVERSORES", f"{t.get('modulos')} módulos / {n_inv} inversor{'es' if n_inv > 1 else ''}", 2.15)
    cell(x0 + 180, yy, w_dir, 10, "POTÊNCIA DA GD (CC / CA)", f"{kwp(t.get('potenciaCcW'))} / {kw(t.get('potenciaCaW'))}", 2.15)
    yy -= 9
    coord = m.utm_txt()
    if m.latlong_txt():
        coord += f"  ({m.latlong_txt()})"
    cell(x0, yy, 180, 9, "COORDENADAS DO PADRÃO DE ENTRADA", coord, 2.05, "F")
    if m.ampliacao:
        ex = [i for i in m.inversores if i.existente]
        nums = lista_br([str(i.numero) for i in ex])
        cell(x0 + 180, yy, w_dir, 9, "SISTEMA EXISTENTE",
             f"Arranjo{'s' if len(ex) > 1 else ''} {nums} – {kwp(t['existente']['potenciaCcW'])} / {kw(t['existente']['potenciaCaW'])}", 2.05)
    else:
        cell(x0 + 180, yy, w_dir, 9, "CLASSE DA UC", (uc.classe or TRACO).replace("_", " ").capitalize(), 2.05)
    yy -= 15
    cell(x0, yy, 110, 15, "RESPONSÁVEL TÉCNICO", ["", ""], 2.2)  # em branco: o RT preenche
    cell(x0 + 110, yy, 70, 15, "REGISTRO (CFT/CREA) · TRT/ART nº", ["", ""], 2.2)
    cell(x0 + 180, yy, w_dir, 15, "ASSINATURA", "")
    yy -= 9
    # Data da emissão da revisão (na prévia, a data do dia), nunca a salva no projeto.
    data = m.doc.data_emissao
    cell(x0, yy, 86, 9, "CONTEÚDO", "Multifilar, unifilar, padrão, croqui, arranjo e dimensionamento", 1.95, "F")
    cell(x0 + 86, yy, 24, 9, "PROJETO", m.doc.codigo or TRACO, 2.0)
    cell(x0 + 110, yy, 22, 9, "FOLHA", f"{m.folha:02d}/{m.folhas:02d}", 2.1)
    cell(x0 + 132, yy, 24, 9, "FORMATO", "A1", 2.1)
    cell(x0 + 156, yy, 24, 9, "ESCALA", "Indicada", 2.1)
    cell(x0 + 180, yy, 46, 9, "DATA", data_br(data), 2.1)
    cell(x0 + 226, yy, x1 - x0 - 226, 9, "REVISÃO", m.doc.revisao or "PRÉVIA", 2.1)
