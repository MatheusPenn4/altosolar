"""Modelo da prancha: junta a entrada, o resultado do motor e os dados do documento.

Tudo o que a prancha escreve sai daqui: numeração (M1…Mn, Q0, Q1…), rótulos,
textos formatados e a regra do ✓ do quadro. As seções só desenham.

Regras:
  * nenhum dado técnico é inventado: valor ausente vira "—";
  * a prancha nunca escreve "ERRO" nem "ATENÇÃO". O ✓ aparece em todo item que
    atende o limite, inclusive os que no painel são ATENÇÃO; ficam sem ✓ os itens
    com ERRO e os não conferidos por falta de dado (`Modelo.aprovado`).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional

from calculo import tabelas as T
from calculo.motor import br, lista_br
from contrato import DadosProjeto, DocumentoPrancha, EntradaCalculo, Inversor, InversorProjeto, Modulo
from prancha.base import C_ACC, C_EXI

TRACO = "—"
MAX_INVERSORES = 6
INVERSORES_POR_FOLHA = 3  # acima disso a prancha sai em duas folhas
# Multifilar: até 4 MPPTs em uso por inversor, até 3 strings em paralelo por
# MPPT e até 6 strings por inversor (acima disso os textos das strings não cabem).
MAX_CIRCUITOS_POR_INVERSOR = 4
MAX_STRINGS_POR_MPPT = 3
MAX_STRINGS_POR_INVERSOR = 6

# ATENÇÃO que passa do limite escrito no quadro, mesmo sendo tolerada:
# Imp acima da corrente máxima do MPPT (o inversor limita a corrente).
ATENCAO_FORA_DO_LIMITE = {"mppt_corrente_imp"}


from prancha.geo import TOLERANCIA_COORDENADAS_M, distancia_m, utm_para_latlon  # noqa: E402


class PranchaIndisponivel(Exception):
    """A prancha não pode ser gerada com estes dados. `tipo` diz por quê."""

    def __init__(self, tipo: str, mensagem: str) -> None:
        super().__init__(mensagem)
        self.tipo = tipo  # "nao_suportado", "dados_incompletos" ou "coordenadas_divergentes"
        self.mensagem = mensagem


# ---------------------------------------------------------------------------
# Formatação
# ---------------------------------------------------------------------------


def num(valor: Optional[float], casas: int = 1, unidade: str = "") -> str:
    if valor is None:
        return TRACO
    return br(valor, casas) + (f" {unidade}" if unidade else "")


def inteiro_ou(valor: Optional[float], casas: int = 1) -> str:
    """Sem casas quando o valor é inteiro (40 A, 1000 Vcc); senão com `casas`."""
    if valor is None:
        return TRACO
    if abs(valor - round(valor)) < 1e-9:
        return br(valor, 0).replace(".", "") if valor < 10000 else br(valor, 0)
    return br(valor, casas)


def iu(valor: Optional[float], unidade: str) -> str:
    """Valor sem casas desnecessárias com unidade; ausente vira só "—"."""
    return TRACO if valor is None else f"{inteiro_ou(valor)} {unidade}"


def kw(watts: Optional[float], unidade: str = "kW") -> str:
    """Potência de inversor: 7,0 kW · 10,5 kW · 3,68 kW (sem arredondar o nominal)."""
    if watts is None:
        return TRACO
    v = watts / 1000
    casas = 1
    while casas < 3 and abs(v * 10**casas - round(v * 10**casas)) > 1e-6:
        casas += 1
    return f"{br(v, casas)} {unidade}"


def kwp(watts: Optional[float]) -> str:
    return TRACO if watts is None else f"{br(watts / 1000, 2)} kWp"


def mm2(valor: Optional[float]) -> str:
    return TRACO if valor is None else f"{inteiro_ou(valor)} mm²"


def data_br(iso: str) -> str:
    a, m, d = iso[:10].split("-")
    return f"{d}/{m}/{a}"


def nome_modulo(m: Modulo) -> str:
    return f"{m.fabricante} {m.modelo}"


def nome_inversor(e: Inversor) -> str:
    return f"{e.fabricante} {e.modelo}"


def faixa_numeros(rotulos: list[str]) -> str:
    """["Q1", "Q2"] → "Q1/Q2"; ["Q1", "Q2", "Q3"] → "Q1 a Q3"."""
    if len(rotulos) <= 2:
        return "/".join(rotulos)
    return f"{rotulos[0]} a {rotulos[-1]}"


def lista_mppts(indices: list[int]) -> str:
    nomes = [f"MPPT{i}" for i in indices]
    if len(indices) > 2 and indices == list(range(indices[0], indices[-1] + 1)):
        return f"{nomes[0]} a {nomes[-1]}"
    return lista_br(nomes)


# ---------------------------------------------------------------------------
# Estruturas
# ---------------------------------------------------------------------------


@dataclass
class StringV:
    indice: int  # 1.. dentro do inversor
    mppt: int  # índice do MPPT (1..)
    n: int
    modulo: Modulo
    calc: dict[str, Any]  # saída do motor para a string
    m0: int  # número do primeiro módulo (M1…)


@dataclass
class CircuitoV:
    """Um MPPT em uso: as strings ligadas a ele (em paralelo, se mais de uma) e o disjuntor CC."""

    mppt: int
    strings: list[StringV]
    q: str
    # Proteção por string (FS1, FS2…), uma por string, quando obrigatória ou informada.
    f: list[str] = field(default_factory=list)
    # Fusível também no polo − (arranjo não aterrado): FS1+ e FS1−.
    f_dois_polos: bool = False

    @property
    def paralelo(self) -> bool:
        return len(self.strings) > 1


@dataclass
class InversorV:
    idx: int
    rotulo: str  # INV-1
    numero: int  # 1, 2, 3 (arranjo, string box, QDCA)
    proj: InversorProjeto
    eq: Inversor
    res: dict[str, Any]
    strings: list[StringV]
    mppts_sem_uso: list[int]
    circuitos: list[CircuitoV]  # um por MPPT em uso, com o disjuntor CC da string box
    q_ca: str  # disjuntor do QDCA
    existente: bool
    cor: Any

    @property
    def q_sb(self) -> list[str]:
        return [c.q for c in self.circuitos]

    @property
    def paralelo(self) -> bool:
        return any(c.paralelo for c in self.circuitos)

    @property
    def f_strings(self) -> list[str]:
        """Proteções por string do inversor (FS1, FS2…), na ordem."""
        return [f for c in self.circuitos for f in c.f]

    @property
    def f_dois_polos(self) -> bool:
        return any(c.f_dois_polos for c in self.circuitos if c.f)

    @property
    def f_txt(self) -> str:
        """"FS1 a FS3" ou, nos dois polos, "FS1+/− a FS3+/−"."""
        rot = [f"{f}+/−" for f in self.f_strings] if self.f_dois_polos else self.f_strings
        return faixa_numeros(rot)

    @property
    def tem_juncao(self) -> bool:
        return any(c.paralelo for c in self.circuitos)

    @property
    def fases_vivas(self) -> list[str]:
        return [f for f in self.proj.fases if f != "N"]

    @property
    def condutores(self) -> list[str]:
        """Condutores de saída na ordem de desenho: fases e, se houver, o neutro."""
        return self.fases_vivas + (["N"] if "N" in self.proj.fases else [])

    @property
    def ff(self) -> bool:
        return self.eq.conexao_ca == "mono_ff"

    @property
    def tri(self) -> bool:
        return self.eq.conexao_ca == "trifasico"

    @property
    def tipo_txt(self) -> str:
        return "trifásico" if self.tri else "monofásico"

    @property
    def polos_ca(self) -> str:
        """Polos do disjuntor CA (o neutro não é seccionado)."""
        return {1: "", 2: "bipolar", 3: "tripolar"}.get(len(self.fases_vivas), "")

    @property
    def rotulos_saida(self) -> list[str]:
        """Bornes de saída do inversor, na ordem de `condutores`."""
        if self.tri:
            return ["L1", "L2", "L3"] + (["N"] if "N" in self.proj.fases else [])
        return ["L1", "L2"] if self.ff else ["L", "N"]

    @property
    def condutores_txt(self) -> str:
        """2F+PE, F+N+PE, 3F+N+PE…"""
        vivas = len(self.fases_vivas)
        base = "F" if vivas == 1 else f"{vivas}F"
        return base + ("+N" if "N" in self.proj.fases else "") + "+PE"

    def prot(self, campo: str) -> Optional[float]:
        return (self.res["protecoes"].get(campo) or {}).get("adotado")

    def cabo(self, campo: str) -> Optional[float]:
        return (self.res["cabos"].get(campo) or {}).get("adotado")

    @property
    def isolacao(self) -> str:
        """Isolação dos condutores CA como vai na prancha: "PVC 750 V" ou "EPR/HEPR 0,6/1 kV"."""
        return T.ISOLACAO_CABO[self.proj.isolacao_ca]

    @property
    def criterio_iz(self) -> str:
        return T.ISOLACAO_CRITERIO[self.proj.isolacao_ca]

    @property
    def modulos(self) -> list[Modulo]:
        vistos: dict[str, Modulo] = {}
        for s in self.strings:
            vistos.setdefault(s.modulo.id or nome_modulo(s.modulo), s.modulo)
        return list(vistos.values())


@dataclass
class Modelo:
    entrada: EntradaCalculo
    resultado: dict[str, Any]
    doc: DocumentoPrancha
    inversores: list[InversorV] = field(default_factory=list)
    folha: int = 1  # folha em desenho (1 ou 2)

    @property
    def folhas(self) -> int:
        return 1 if len(self.inversores) <= INVERSORES_POR_FOLHA else 2

    def inversores_da_folha(self, folha: int) -> list[InversorV]:
        """Com duas folhas, os inversores se dividem ao meio (4 → 2 + 2, 5 → 3 + 2, 6 → 3 + 3)."""
        if self.folhas == 1:
            return list(self.inversores)
        corte = (len(self.inversores) + 1) // 2
        return self.inversores[:corte] if folha == 1 else self.inversores[corte:]

    @property
    def invs_folha(self) -> list[InversorV]:
        """Inversores desenhados na folha atual (multifilar, unifilar, quadro e arranjo)."""
        return self.inversores_da_folha(self.folha)

    def outra_folha_txt(self) -> str:
        """"INV-4 e INV-5: ver folha 02/02" (vazio com uma folha)."""
        if self.folhas == 1:
            return ""
        outra = 2 if self.folha == 1 else 1
        rot = [i.rotulo for i in self.inversores_da_folha(outra)]
        return f"{lista_br(rot)}: ver folha {outra:02d}/{self.folhas:02d}"

    @property
    def dados(self) -> DadosProjeto:
        return self.entrada.dados

    @property
    def ampliacao(self) -> bool:
        return self.dados.tipo == "ampliacao"

    @property
    def totais(self) -> dict[str, Any]:
        return self.resultado["totais"]

    @property
    def fases_padrao(self) -> list[str]:
        return {"monofasica": ["F1", "N"], "trifasica": ["F1", "F2", "F3", "N"]}.get(self.dados.padrao.ligacao or "", ["F1", "F2", "N"])

    @property
    def previa(self) -> bool:
        return self.doc.revisao is None

    # -- regra do ✓ ---------------------------------------------------------

    def aprovado(self, rotulo: str, codigos: tuple[str, ...], exige_ok: bool = True) -> bool:
        """✓ quando o item atende o limite: OK ou ATENÇÃO dentro do limite.

        Sem ✓: ERRO, item não conferido por falta de dado e ATENÇÃO que passa do
        limite escrito no quadro. Com `exige_ok`, o item precisa ter sido
        conferido ao menos uma vez."""
        achadas = [
            v
            for v in self.resultado["verificacoes"]
            if v["codigo"] in codigos and (v["alvo"] == rotulo or v["alvo"].startswith(rotulo + " "))
        ]
        for v in achadas:
            if v["status"] == "erro" or not v.get("conferido", True):
                return False
            if v["status"] == "atencao" and v["codigo"] in ATENCAO_FORA_DO_LIMITE:
                return False
        return bool(achadas) or not exige_ok

    # -- textos comuns ------------------------------------------------------

    def ligacao_txt(self, minusculo: bool = False) -> str:
        nome = {"monofasica": "Monofásica", "bifasica": "Bifásica", "trifasica": "Trifásica"}.get(self.dados.padrao.ligacao or "", TRACO)
        nome = nome.lower() if minusculo else nome
        return f"{nome} {self.dados.padrao.tensao} V"

    def polos_geral(self) -> str:
        return {"monofasica": "monopolar", "bifasica": "bipolar", "trifasica": "tripolar"}.get(self.dados.padrao.ligacao or "", "")

    def montagem_txt(self) -> str:
        return {"poste": "em poste", "mureta": "em mureta"}.get(self.dados.padrao.montagem or "", "")

    def endereco(self) -> str:
        uc = self.dados.uc
        rua = ", ".join(p for p in [uc.logradouro.strip(), uc.numero.strip()] if p)
        partes = [rua, uc.complemento.strip(), uc.bairro.strip()]
        cidade = "/".join(p for p in [uc.municipio.strip(), uc.uf.strip()] if p)
        partes.append(cidade)
        return " – ".join(p for p in partes if p)

    def utm_txt(self) -> str:
        loc = self.dados.localizacao
        if loc.fuso is None or loc.este is None or loc.norte is None:
            return TRACO
        return f"UTM fuso {loc.fuso} S: E {br(loc.este, 2)} m · N {br(loc.norte, 2)} m"

    def latlong_txt(self) -> str:
        if self.doc.latitude is None or self.doc.longitude is None:
            return ""
        return f"Lat {br(self.doc.latitude, 5)}° · Long {br(self.doc.longitude, 5)}°"

    def titulo_arranjo(self, inv: InversorV) -> str:
        if not self.ampliacao:
            return f"ARRANJO {inv.numero}"
        return f"ARRANJO {inv.numero} – {'EXISTENTE' if inv.existente else 'AMPLIAÇÃO'}"

    def sufixo(self, inv: InversorV, feminino: bool = False) -> str:
        """" (existente)" / " (novo|nova)" só em ampliação."""
        if not self.ampliacao:
            return ""
        if inv.existente:
            return " (existente)"
        return " (nova)" if feminino else " (novo)"

    def conexao_txt(self, inv: InversorV) -> str:
        if inv.tri:
            return "em " + lista_br(inv.condutores)
        ligacao = " e ".join(inv.fases_vivas) if inv.ff else f"{inv.fases_vivas[0]} e N" if inv.fases_vivas else TRACO
        return f"entre {ligacao}"

    def descricao_modulos(self, invs: list[InversorV]) -> list[str]:
        """["20 × DAH DHN-72X16/DG 585 Wp"] somando módulos iguais."""
        cont: dict[str, list[Any]] = {}
        for inv in invs:
            for s in inv.strings:
                chave = s.modulo.id or nome_modulo(s.modulo)
                cont.setdefault(chave, [s.modulo, 0])[1] += s.n
        return [f"{q} × {nome_modulo(m)} {inteiro_ou(m.pmax_w)} Wp" for m, q in cont.values()]

    def corrente_por_fase(self) -> dict[str, float]:
        return self.totais.get("correntePorFaseA") or {}


# ---------------------------------------------------------------------------
# Montagem
# ---------------------------------------------------------------------------


def montar_modelo(entrada: EntradaCalculo, resultado: dict[str, Any], doc: DocumentoPrancha) -> Modelo:
    dados = entrada.dados
    m = Modelo(entrada, resultado, doc)

    # 1. O que ainda não é suportado (Fase 5).
    fase5: list[str] = []
    if len(dados.inversores) > MAX_INVERSORES:
        fase5.append(f"mais de {MAX_INVERSORES} inversores")
    eqs = {e.id: e for e in entrada.equipamentos.inversores if e.id}
    for i, inv in enumerate(dados.inversores):
        if sum(1 for mp in inv.mppts if mp.strings) > MAX_CIRCUITOS_POR_INVERSOR:
            fase5.append(f"INV-{i + 1}: mais de {MAX_CIRCUITOS_POR_INVERSOR} MPPTs em uso")
        if any(len(mp.strings) > MAX_STRINGS_POR_MPPT for mp in inv.mppts):
            fase5.append(f"INV-{i + 1}: mais de {MAX_STRINGS_POR_MPPT} strings em paralelo no mesmo MPPT")
        if sum(len(mp.strings) for mp in inv.mppts) > MAX_STRINGS_POR_INVERSOR:
            fase5.append(f"INV-{i + 1}: mais de {MAX_STRINGS_POR_INVERSOR} strings")
    if fase5:
        raise PranchaIndisponivel(
            "nao_suportado",
            "A prancha não desenha: " + lista_br(fase5) + ". Fale com o suporte para ampliar o desenho.",
        )

    # Lat/long do documento (croqui, carimbo) tem de ser o mesmo ponto da UTM informada.
    loc = dados.localizacao
    if None not in (loc.fuso, loc.este, loc.norte, doc.latitude, doc.longitude):
        ponto = utm_para_latlon(int(loc.fuso), loc.este, loc.norte)
        dist = distancia_m(ponto, (doc.latitude, doc.longitude))
        if dist > TOLERANCIA_COORDENADAS_M:
            raise PranchaIndisponivel(
                "coordenadas_divergentes",
                f"A latitude/longitude ({br(doc.latitude, 5)}; {br(doc.longitude, 5)}) não corresponde à UTM do padrão "
                f"(fuso {loc.fuso}: {br(ponto[0], 5)}; {br(ponto[1], 5)}), a {br(dist, 0)} m de distância. "
                "Confira as coordenadas na etapa Localização e gere de novo.",
            )

    # 2. Dados mínimos para desenhar (o resto aparece como "—").
    faltam: list[str] = []
    if not dados.inversores:
        faltam.append("inclua ao menos um inversor")
    if not dados.padrao.ligacao:
        faltam.append("informe a ligação do padrão de entrada")
    impeditivos = {"inversor_sem_equipamento", "inversor_dados_faltando", "string_incompleta", "modulo_dados_faltando", "mppt_inexistente"}
    for v in resultado["verificacoes"]:
        if v["codigo"] in impeditivos:
            faltam.append(v["mensagem"].rstrip("."))
    res_por_id = {r["id"]: r for r in resultado["inversores"]}
    for i, inv in enumerate(dados.inversores):
        rot = f"INV-{i + 1}"
        if not any(mp.strings for mp in inv.mppts):
            faltam.append(f"{rot}: inclua ao menos uma string")
        vivas = [f for f in inv.fases if f != "N"]
        if not vivas:
            faltam.append(f"{rot}: informe as fases de conexão")
        else:
            e = eqs.get(inv.equipamento_id or "")
            permitidas = {"monofasica": {"F1", "N"}, "trifasica": {"F1", "F2", "F3", "N"}}.get(dados.padrao.ligacao or "", {"F1", "F2", "N"})
            if not set(inv.fases) <= permitidas:
                faltam.append(f"{rot}: fases {lista_br(sorted(set(inv.fases) - permitidas))} não existem na ligação do padrão")
            if e is not None and e.conexao_ca == "trifasico" and sorted(vivas) != ["F1", "F2", "F3"]:
                faltam.append(f"{rot}: inversor trifásico exige as fases F1, F2 e F3")
            if e is not None and e.conexao_ca == "mono_ff" and len(vivas) != 2:
                faltam.append(f"{rot}: inversor monofásico F–F deve ser ligado entre duas fases")
            if e is not None and e.conexao_ca == "mono_fn" and (len(vivas) != 1 or "N" not in inv.fases):
                faltam.append(f"{rot}: inversor monofásico F–N deve ser ligado entre uma fase e o neutro")
        if inv.id not in res_por_id and not any(rot in f for f in faltam):
            faltam.append(f"{rot}: não foi calculado")
    if faltam:
        unicos = list(dict.fromkeys(faltam))
        raise PranchaIndisponivel("dados_incompletos", "Para gerar a prancha: " + "; ".join(unicos) + ".")

    # 3. Numeração: M1…Mn em todos os inversores; Q0 geral, depois Q das string
    #    boxes e do QDCA de cada inversor, em ordem.
    mods = {mo.id: mo for mo in entrada.equipamentos.modulos if mo.id}
    proximo_m = 1
    proximo_q = 1
    proximo_f = 1
    for i, inv in enumerate(dados.inversores):
        res = res_por_id[inv.id]
        e = eqs[inv.equipamento_id or ""]
        calc_strings = {s["id"]: s for mp in res["mppts"] for s in mp["strings"]}
        strings: list[StringV] = []
        circuitos: list[CircuitoV] = []
        sem_uso: list[int] = []
        for mi, mp in enumerate(inv.mppts):
            if not mp.strings:
                sem_uso.append(mi + 1)
                continue
            do_mppt: list[StringV] = []
            for s in mp.strings:
                calc = calc_strings[s.id]
                n = int(s.modulos_em_serie or 0)
                do_mppt.append(StringV(len(strings) + 1, mi + 1, n, mods[s.modulo_id or ""], calc, proximo_m))
                strings.append(do_mppt[-1])
                proximo_m += n
            # Strings em paralelo são unidas antes da string box: um disjuntor CC por MPPT.
            circuitos.append(CircuitoV(mi + 1, do_mppt, f"Q{proximo_q}"))
            proximo_q += 1
            # Proteção por string (NBR 16690): um dispositivo em cada string do paralelo.
            if len(do_mppt) > 1 and (res["protecoes"].get("protecaoStringA") or {}).get("adotado") is not None:
                circuitos[-1].f = [f"FS{proximo_f + j}" for j in range(len(do_mppt))]
                circuitos[-1].f_dois_polos = entrada.regras.protecao_string_polos == "ambos"
                proximo_f += len(do_mppt)
        # MPPTs do equipamento além dos descritos no projeto também ficam sem uso.
        sem_uso += list(range(len(inv.mppts) + 1, len(e.mppts) + 1))
        q_ca = f"Q{proximo_q}"
        proximo_q += 1
        existente = inv.status == "existente"
        cor = C_EXI if (existente and dados.tipo == "ampliacao") else C_ACC
        m.inversores.append(
            InversorV(i, f"INV-{i + 1}", i + 1, inv, e, res, strings, sorted(set(sem_uso)), circuitos, q_ca, existente, cor)
        )
    return m


def nome_arquivo(dados: DadosProjeto) -> str:
    """PROJETO_UFV_<NOME>_UC<numero>.pdf, sem acentos nem caracteres especiais."""
    import re
    import unicodedata

    def limpar(s: str) -> str:
        s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
        s = s.replace("/", "-").replace(".", "")
        s = re.sub(r"[^A-Za-z0-9-]+", "_", s.strip())
        return re.sub(r"_+", "_", s).strip("_-").upper()

    nome = limpar(dados.uc.titular) or "SEM_TITULAR"
    uc = limpar(dados.uc.numero_uc) or "SEM_UC"
    return f"PROJETO_UFV_{nome}_UC{uc}.pdf"
