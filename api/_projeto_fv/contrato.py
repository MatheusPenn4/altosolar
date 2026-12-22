"""Contrato da entrada do motor de cálculo (espelho do Zod).

Espelha, campo a campo:
  * `dadosProjetoSchema`  (lib/projetoFv/schema.ts)  → DadosProjeto
  * `moduloSchema`        (lib/projetoFv/equipamentos.ts) → Modulo
  * `inversorSchema`      (lib/projetoFv/equipamentos.ts) → Inversor
  * `entradaCalculoSchema` (lib/projetoFv/calculo.ts) → EntradaCalculo

Os dois lados são testados contra a mesma assinatura
(`contrato_assinatura.json`): se um mudar e o outro não, um teste quebra.

Os nomes no JSON são camelCase (como no TypeScript); em Python os atributos
são snake_case.
"""

from __future__ import annotations

from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

UUID_RE = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"

Uuid = Annotated[str, Field(pattern=UUID_RE)]
Num = Optional[float]
NumPos = Optional[Annotated[float, Field(gt=0)]]
IntPos = Optional[Annotated[int, Field(gt=0)]]


class _Modelo(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        allow_inf_nan=False,
    )


# ---------------------------------------------------------------------------
# Projeto (pv_projetos.dados)
# ---------------------------------------------------------------------------

Classe = Literal["residencial", "comercial", "industrial", "rural", "poder_publico", "outra"]
Ligacao = Literal["monofasica", "bifasica", "trifasica"]
Fase = Literal["F1", "F2", "F3", "N"]
IsolacaoCa = Literal["pvc_70", "epr_90"]
Modalidade = Literal["autoconsumo_local", "autoconsumo_remoto", "geracao_compartilhada", "multiplas_ucs"]


class Uc(_Modelo):
    titular: str
    cpf_cnpj: str
    numero_uc: str
    classe: Optional[Classe]
    logradouro: str
    numero: str
    complemento: str
    bairro: str
    municipio: str
    uf: str
    cep: str
    email: str
    telefone: str


class Localizacao(_Modelo):
    fuso: Optional[Literal[20, 21, 22]]
    este: Num
    norte: Num


class Ramal(_Modelo):
    tipo: Optional[Literal["aereo", "subterraneo"]]
    bitola_fase_mm2: NumPos
    bitola_neutro_mm2: NumPos


class Aterramento(_Modelo):
    hastes: IntPos
    bitola_mm2: NumPos


class Padrao(_Modelo):
    ligacao: Optional[Ligacao]
    tensao: Literal["127/220"]
    disjuntor_geral_a: NumPos
    ramal: Ramal
    montagem: Optional[Literal["poste", "mureta"]]
    aterramento: Aterramento
    potencia_disponibilizada_kw: NumPos


class Ampliacao(_Modelo):
    projeto_anterior_numero: str


class StringFv(_Modelo):
    id: str
    modulo_id: Optional[Uuid]
    modulos_em_serie: IntPos


class MpptProjeto(_Modelo):
    strings: list[StringFv]


class ProtecoesInversor(_Modelo):
    disjuntor_cc_a: NumPos
    # Proteção por string (só com strings em paralelo, NBR 16690). Ausente em projetos antigos.
    protecao_string_a: NumPos = None
    disjuntor_cc_vcc: NumPos
    dps_cc_ucpv_v: NumPos
    dps_cc_in_ka: NumPos
    dps_cc_imax_ka: NumPos
    disjuntor_ca_a: NumPos
    disjuntor_ca_ka: NumPos
    dps_ca_uc_v: NumPos
    dps_ca_in_ka: NumPos
    dps_ca_imax_ka: NumPos


class CabosInversor(_Modelo):
    cc_mm2: NumPos
    ca_inversor_qdca_mm2: NumPos
    ca_qdca_qdg_mm2: NumPos
    pe_mm2: NumPos
    # Strings em paralelo: cabo CC da junção das strings até o inversor
    # (protegido pelo disjuntor CC do MPPT). Em branco = sugerido pelo cálculo.
    cc_juncao_mm2: NumPos = None


class Distancias(_Modelo):
    modulo_inversor_m: NumPos
    inversor_qdg_m: NumPos


class InversorProjeto(_Modelo):
    id: str
    equipamento_id: Optional[Uuid]
    status: Literal["existente", "novo"]
    fases: list[Fase]
    mppts: list[MpptProjeto]
    protecoes: ProtecoesInversor
    cabos: CabosInversor
    distancias: Distancias
    # Isolação dos condutores do circuito CA (inversor → QDCA → QDG). Projetos
    # salvos antes deste campo usam PVC 750 V.
    isolacao_ca: IsolacaoCa = "pvc_70"


class Carga(_Modelo):
    id: str
    descricao: str
    quantidade: IntPos
    potencia_w: NumPos
    fator_demanda: NumPos


class Cargas(_Modelo):
    itens: list[Carga]
    demanda_kw: NumPos


class Beneficiaria(_Modelo):
    id: str
    uc: str
    titular: str
    cpf_cnpj: str
    percentual: NumPos


class Beneficiarias(_Modelo):
    modalidade: Optional[Modalidade]
    itens: list[Beneficiaria]


class Premissas(_Modelo):
    t_min_c: float
    t_cel_max_c: float
    rho_cu: Annotated[float, Field(gt=0)]
    queda_max_cc_pct: Annotated[float, Field(gt=0)]
    queda_alerta_cc_pct: Annotated[float, Field(gt=0)]
    queda_max_ca_pct: Annotated[float, Field(gt=0)]
    queda_alerta_ca_pct: Annotated[float, Field(gt=0)]


class SugestaoProposta(_Modelo):
    tipo: Literal["modulo", "inversor"]
    equipamento_id: Uuid
    nome: str


class ItemProposta(_Modelo):
    descricao: str
    fabricante: Optional[str]
    quantidade: float
    potencia_unitaria_w: Optional[float]
    sugestao: Optional[SugestaoProposta]


class OrigemProposta(_Modelo):
    proposal_id: Uuid
    codigo: str
    itens: list[ItemProposta]


ModoCroqui = Literal["desenho", "mapa", "satelite", "imagem"]
RotacaoImagem = Literal[0, 90, 180, 270]
ZOOM_MIN, ZOOM_MAX, ZOOM_PADRAO = 14, 18, 16
Zoom = Annotated[int, Field(ge=ZOOM_MIN, le=ZOOM_MAX)]


class Croqui(_Modelo):
    """Como o croqui sai na prancha (escolhido na aba Croqui). Projetos antigos: desenho, zoom 16."""

    modo: ModoCroqui = "desenho"
    # Zoom do mapa (como no Leaflet): a área da prancha mostra o mesmo que a prévia da tela.
    zoom: Zoom = ZOOM_PADRAO
    # Imagem enviada pelo usuário (bucket projetos-fv).
    imagem_path: Optional[str] = None
    # Giro da imagem enviada, em graus no sentido horário, para o norte ficar
    # para cima. None = o usuário ainda não confirmou a orientação.
    imagem_rotacao: Optional[RotacaoImagem] = None


class DadosProjeto(_Modelo):
    versao: Literal[1]
    tipo: Literal["novo", "ampliacao"]
    uc: Uc
    localizacao: Localizacao
    padrao: Padrao
    ampliacao: Ampliacao
    inversores: list[InversorProjeto]
    cargas: Cargas
    beneficiarias: Beneficiarias
    premissas: Premissas
    data_projeto: Optional[str]
    observacoes: str
    origem_proposta: Optional[OrigemProposta]
    croqui: Croqui = Field(default_factory=Croqui)


# ---------------------------------------------------------------------------
# Equipamentos (cópia dos dados técnicos no momento do cálculo)
# ---------------------------------------------------------------------------

FonteTipo = Literal["datasheet", "plaqueta", "manual_fabricante", "site", "informado"]


class PendenciaManual(_Modelo):
    campo: str
    motivo: str


class _EquipamentoComum(_Modelo):
    # Opcional, mas nunca nulo (como `z.string().uuid().optional()`).
    id: Uuid = None  # type: ignore[assignment]
    fabricante: str
    modelo: str
    energisa_fabricante: Optional[str]
    energisa_modelo: Optional[str]
    fonte_tipo: FonteTipo
    fonte_descricao: Optional[str]
    fonte_arquivo_path: Optional[str]
    fonte_sha256: Optional[str]
    pendencias: list[PendenciaManual]
    observacoes: Optional[str]
    ativo: bool


class Modulo(_EquipamentoComum):
    pmax_w: NumPos
    voc_v: NumPos
    vmp_v: NumPos
    isc_a: NumPos
    imp_a: NumPos
    coef_voc_pct_c: Num
    coef_isc_pct_c: Num
    coef_pmax_pct_c: Num
    tensao_max_sistema_v: NumPos
    fusivel_max_a: NumPos
    comprimento_mm: NumPos
    largura_mm: NumPos
    espessura_mm: NumPos
    peso_kg: NumPos
    inmetro_codigo: Optional[str]


class MpptEquipamento(_Modelo):
    strings: IntPos
    imax_a: NumPos
    isc_max_a: NumPos


class ProtecoesIntegradas(_Modelo):
    dps_cc: Optional[bool]
    dps_ca: Optional[bool]
    seccionadora_cc: Optional[bool]
    afci: Optional[bool]
    anti_ilhamento: Optional[bool]


class Inversor(_EquipamentoComum):
    potencia_ca_w: NumPos
    potencia_ca_tensao_conexao_w: NumPos
    potencia_cc_max_w: NumPos
    relacao_cc_ca_max: NumPos
    tensao_cc_max_v: NumPos
    mppt_min_v: NumPos
    mppt_max_v: NumPos
    tensao_partida_v: NumPos
    mppts: Annotated[list[MpptEquipamento], Field(min_length=1, max_length=12)]
    conexao_ca: Optional[Literal["mono_fn", "mono_ff", "trifasico"]]
    tensao_ca_v: NumPos
    corrente_ca_max_a: NumPos
    protecoes: ProtecoesIntegradas
    inmetro_certificado: Optional[bool]
    inmetro_registro: Optional[str]


class Equipamentos(_Modelo):
    modulos: list[Modulo]
    inversores: list[Inversor]


# Regras de cálculo ajustáveis pelo responsável técnico (Configurações → Projeto FV).
# O padrão é o lado conservador.
CriterioProtecaoString = Literal["isc_max", "isc_stc"]
PolosProtecaoString = Literal["ambos", "positivo"]


class RegrasCalculo(_Modelo):
    # Corrente que decide se a proteção por string é obrigatória:
    # (Sp − 1) × 1,25 × Isc ("isc_max") ou (Sp − 1) × Isc STC ("isc_stc").
    protecao_string_criterio: CriterioProtecaoString = "isc_max"
    # Fusível de string nos dois polos (arranjo não aterrado) ou só no +.
    protecao_string_polos: PolosProtecaoString = "ambos"


class EntradaCalculo(_Modelo):
    dados: DadosProjeto
    equipamentos: Equipamentos
    regras: RegrasCalculo = Field(default_factory=RegrasCalculo)


# ---------------------------------------------------------------------------
# Assinatura (para o teste de paridade com o Zod)
# ---------------------------------------------------------------------------


def assinatura_json_schema(schema: dict) -> list[str]:
    """Reduz um JSON Schema a linhas `caminho: tipo` comparáveis entre Zod e pydantic.

    Mesma regra de `assinaturaDoSchema` em lib/projetoFv/calculo.ts.
    """
    defs = schema.get("$defs", {})
    linhas: list[str] = []

    def resolver(no: dict) -> dict:
        while "$ref" in no:
            no = defs[no["$ref"].split("/")[-1]]
        return no

    def variantes(no: dict) -> list[dict]:
        no = resolver(no)
        if "anyOf" in no or "oneOf" in no:
            saida: list[dict] = []
            for v in no.get("anyOf", no.get("oneOf", [])):
                saida.extend(variantes(v))
            return saida
        # `type: ["string", "null"]` equivale a anyOf de dois tipos.
        if isinstance(no.get("type"), list):
            return [{**no, "type": t} for t in no["type"]]
        return [no]

    def visitar(no: dict, caminho: str, obrigatorio: bool) -> None:
        vs = variantes(no)
        nulo = any(v.get("type") == "null" for v in vs)
        vs = [v for v in vs if v.get("type") != "null"]
        sufixo = ("|null" if nulo else "") + ("" if obrigatorio else "?")
        if vs and all("const" in v or "enum" in v for v in vs):
            valores = [x for v in vs for x in ([v["const"]] if "const" in v else v["enum"])]
            tipo = "enum(" + "|".join(sorted(str(x) for x in valores)) + ")"
            linhas.append(f"{caminho}: {tipo}{sufixo}")
            return
        if len(vs) != 1:
            linhas.append(f"{caminho}: misto{sufixo}")
            return
        v = vs[0]
        tipo = v.get("type")
        if tipo == "object":
            linhas.append(f"{caminho}: object{sufixo}")
            requeridos = set(v.get("required", []))
            for nome, filho in v.get("properties", {}).items():
                visitar(filho, f"{caminho}.{nome}" if caminho else nome, nome in requeridos)
        elif tipo == "array":
            linhas.append(f"{caminho}: array{sufixo}")
            visitar(v.get("items", {}), f"{caminho}[]", True)
        else:
            linhas.append(f"{caminho}: {tipo}{sufixo}")

    visitar(schema, "", True)
    return sorted(linhas)


def assinatura_entrada() -> list[str]:
    return assinatura_json_schema(EntradaCalculo.model_json_schema(by_alias=True, mode="validation"))


# ---------------------------------------------------------------------------
# Pedido da prancha (entrada do cálculo + dados do documento)
# ---------------------------------------------------------------------------


class ViaCroqui(_Modelo):
    """Via do OpenStreetMap já simplificada pelo servidor Node."""

    # Valor de highway=* (primary, residential, track…) ou "rio"/"corrego".
    classe: str
    nome: Optional[str]
    # [[lat, lon], …]
    pontos: list[list[float]]

    @field_validator("pontos")
    @classmethod
    def _pares(cls, v: list[list[float]]) -> list[list[float]]:
        if len(v) < 2 or any(len(p) != 2 for p in v):
            raise ValueError("cada via precisa de 2 ou mais pontos [lat, lon]")
        return v


class CroquiPrancha(_Modelo):
    """Croqui já resolvido pelo servidor Node (o Python não acessa rede)."""

    modo: ModoCroqui
    zoom: Zoom
    # Modo desenho: vias da Overpass; None = não foi possível carregar.
    vias: Optional[list[ViaCroqui]]
    # Modos mapa, satélite e imagem: a imagem em base64.
    imagem_base64: Optional[str]
    imagem_tipo: Optional[Literal["image/png", "image/jpeg"]]
    # Modo imagem: giro confirmado pelo usuário (None = não confirmado).
    imagem_rotacao: Optional[RotacaoImagem]
    # Crédito que vai no canto do mapa ("© colaboradores do OpenStreetMap", "Imagem: Google").
    credito: Optional[str]


class DocumentoPrancha(_Modelo):
    """O que a prancha precisa além da entrada do cálculo (espelho de `documentoPranchaSchema`)."""

    codigo: str
    # None = prévia (sem revisão); "R00", "R01"… na emissão.
    revisao: Optional[Annotated[str, Field(pattern=r"^R\d{2}$")]]
    data_emissao: Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
    # Calculadas no servidor Node a partir das coordenadas UTM (lib/projetoFv/geo.ts).
    latitude: Optional[Annotated[float, Field(ge=-90, le=90)]]
    longitude: Optional[Annotated[float, Field(ge=-180, le=180)]]
    croqui: Optional[CroquiPrancha]


class PedidoPrancha(_Modelo):
    entrada: EntradaCalculo
    documento: DocumentoPrancha


def assinatura_documento() -> list[str]:
    return assinatura_json_schema(DocumentoPrancha.model_json_schema(by_alias=True, mode="validation"))
