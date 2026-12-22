/**
 * O que a IA deve devolver ao ler cada tipo de documento (resposta
 * estruturada: o modelo só pode responder neste formato).
 *
 * Regra do módulo: a IA COPIA o que está escrito. Não calcula, não converte
 * unidade, não deduz nem completa com valor típico. Por isso alguns campos
 * vêm com a unidade escrita no documento (ex.: potência em W ou kW) e a
 * conversão é feita depois, em código (lib/projetoFv/ia/projeto.ts e
 * equipamento.ts). Campo não encontrado = null.
 *
 * Ao mudar um esquema ou instrução, suba a VERSAO correspondente: as leituras
 * de datasheet guardadas no cache (pv_ia_extracoes) com a versão antiga deixam
 * de ser usadas.
 */
import * as z from "zod";

const n = z.number().nullable();
const t = z.string().nullable();
const b = z.boolean().nullable();

const REGRAS_GERAIS = `Regras obrigatórias:
- Copie os valores exatamente como estão no documento. Não calcule, não some, não converta unidades e não deduza valores.
- Se um dado não estiver no documento, ou estiver ilegível, devolva null. Nunca use valores típicos ou de outro equipamento.
- Números em JSON usam ponto decimal: "13,42" no documento vira 13.42; "1.600" (milhar) vira 1600.
- Se o mesmo dado aparece com valores diferentes em lugares diferentes do documento, use o que aparece primeiro e registre a diferença em "divergencias".
- Use "observacoes" para avisar de algo que impediu a leitura (página cortada, foto desfocada, tabela confusa). Deixe vazio se não houver.`;

// ---------------------------------------------------------------------------
// Projeto: formulários da Energisa ou prancha antiga
// ---------------------------------------------------------------------------

export const VERSAO_EXTRACAO_PROJETO = "projeto-1";

const linhaModulo = z.object({
  fabricante: t.describe('Como escrito, inclusive o código da Energisa. Ex.: "254 - JINKO".'),
  modelo: t.describe('Como escrito, inclusive o código da Energisa. Ex.: "1930 - JKM470N-60HL4-V".'),
  quantidade: n,
  potenciaUnitaria: n.describe("Potência de UM módulo, como escrita."),
  unidadePotencia: z.enum(["W", "kW", "kWp"]).nullable().describe("Unidade do cabeçalho ou do valor da potência unitária."),
  subtotalKw: n.describe("Subtotal da linha como escrito (kW ou kWp)."),
  areaM2: n.describe("Área do arranjo como escrita (0 se estiver 0)."),
});

const linhaInversor = z.object({
  fabricante: t,
  modelo: t,
  quantidade: n,
  potenciaUnitaria: n.describe("Potência de UM inversor, exatamente como escrita."),
  unidadePotencia: z.enum(["W", "kW"]).nullable().describe("Unidade escrita no cabeçalho ou ao lado do valor (mesmo que pareça errada)."),
  subtotal: n.describe("Subtotal como escrito, na mesma unidade."),
  tensaoNominalV: n,
});

const geracao = z.object({
  modulos: z.array(linhaModulo),
  inversores: z.array(linhaInversor),
});

export const extracaoProjetoSchema = z.object({
  tipoDocumento: z.enum(["formularios_energisa", "prancha", "outro"]),
  uc: z.object({
    numeroUc: t.describe('Código do cliente / UC, como escrito. Ex.: "837.043.017-93".'),
    classe: t.describe("Classe da UC como escrita (residencial, comercial, rural…)."),
    titular: t,
    cpfCnpj: t,
    logradouro: t.describe("Rua/avenida e complemento como escritos, sem o número."),
    numero: t,
    bairro: t,
    municipio: t,
    uf: t,
    cep: t,
    email: t,
    telefone: t.describe("Telefone ou celular do titular (não o da distribuidora nem o do responsável técnico)."),
  }),
  localizacao: z.object({
    fuso: t.describe('Fuso UTM como escrito. Ex.: "21K", "21".'),
    coordenadas: z
      .array(
        z.object({
          rotulo: t.describe('Rótulo escrito ao lado do valor. Ex.: "X (LONG)", "Latitude (X)", "Norte".'),
          valor: n.describe("Valor da coordenada UTM em metros, como escrito."),
        })
      )
      .describe("Coordenadas UTM do padrão de entrada, uma por valor encontrado (normalmente duas)."),
  }),
  padrao: z.object({
    tipoConexao: z.enum(["monofasico", "bifasico", "trifasico"]).nullable().describe("Tipo de conexão / n.º de fases da UC."),
    tensaoV: t.describe('Tensão de atendimento como escrita. Ex.: "220", "127/220".'),
    disjuntorGeralA: n.describe("Disjuntor geral / proteção geral da UC, em A."),
    tipoRamal: z.enum(["aereo", "subterraneo"]).nullable(),
    bitolaFaseMm2: n,
    bitolaNeutroMm2: n,
    bitolaTerraMm2: n,
    numeroHastes: n,
    montagem: z.enum(["poste", "mureta"]).nullable().describe("Só se o documento disser se o padrão é em poste ou em mureta."),
    potenciaDisponibilizadaKw: n.describe("Potência máxima disponibilizada (kW), se informada."),
    potenciaInstaladaUcKw: n.describe("Potência instalada da UC (carga) declarada no cabeçalho, em kW."),
  }),
  geracao: z.object({
    potenciaTotalDeclaradaKwp: n.describe("Potência instalada de geração total declarada no formulário (kWp)."),
    existente: geracao.describe("Geração que já existe na UC (formulário de geração existente / prancha anterior)."),
    nova: geracao.describe("Geração solicitada agora (memorial descritivo / prancha nova)."),
  }),
  cargas: z.object({
    itens: z.array(
      z.object({
        descricao: t,
        quantidade: n,
        potenciaUnitariaW: n.describe("Potência instalada por unidade, em W."),
        potenciaTotalKw: n,
        fatorDemanda: n,
        demandaKw: n,
      })
    ),
    totalInstaladoKw: n,
    demandaTotalKw: n,
  }),
  beneficiarias: z.object({
    modalidade: t.describe('Modalidade escrita no formulário. Ex.: "Geração compartilhada", "Autoconsumo remoto".'),
    itens: z.array(z.object({ uc: t, titular: t, cpfCnpj: t, percentual: n })),
  }),
  divergencias: z.array(z.object({ campo: z.string(), valores: z.array(z.string()), onde: z.string() })),
  observacoes: z.string(),
});
export type ExtracaoProjeto = z.infer<typeof extracaoProjetoSchema>;

export const INSTRUCOES_PROJETO = `Você lê documentos de projetos de microgeração fotovoltaica conectados à rede da Energisa Mato Grosso: o conjunto de formulários da Energisa (orçamento de conexão, relação de carga, geração existente, memorial descritivo, beneficiárias, unifilar automático) ou uma prancha de projeto antiga.
Extraia os dados da unidade consumidora (UC), do padrão de entrada, da geração (existente e nova), da relação de cargas e das UCs beneficiárias.
${REGRAS_GERAIS}
- Os códigos da Energisa antes do nome (ex.: "250 - DAH") fazem parte do fabricante/modelo: copie-os.
- Geração existente: só o que o documento indica como já instalado. Geração nova: o que está sendo solicitado.
- Linhas vazias das tabelas não entram nas listas.
- Coordenadas: copie cada valor com o rótulo escrito ao lado; não decida qual é a norte ou a leste.`;

// ---------------------------------------------------------------------------
// Módulo: datasheet (pode trazer vários modelos de potência)
// ---------------------------------------------------------------------------

export const VERSAO_EXTRACAO_MODULO = "modulo-1";

export const extracaoModuloSchema = z.object({
  fabricante: t,
  variantes: z
    .array(
      z.object({
        modelo: t.describe("Modelo completo como escrito no datasheet."),
        pmaxW: n,
        vocV: n,
        vmpV: n,
        iscA: n,
        impA: n,
      })
    )
    .describe("Uma entrada por modelo/potência da tabela elétrica, nas condições STC (não NOCT/NMOT). Se houver colunas de face frontal e bifacial, use a frontal."),
  coeficientes: z.object({
    voc: n.describe("Coeficiente de temperatura de Voc, como escrito (com sinal)."),
    isc: n,
    pmax: n,
    unidade: z.enum(["%/°C", "%/K", "mV/°C", "outra"]).nullable().describe("Unidade dos coeficientes como escrita."),
  }),
  tensaoMaxSistemaV: n.describe("Tensão máxima do sistema (IEC). Se houver UL e IEC, use IEC."),
  fusivelMaxA: n.describe("Corrente máxima do fusível em série."),
  dimensoesMm: z.object({ comprimento: n, largura: n, espessura: n }).describe("Em mm, só se o datasheet trouxer em mm."),
  pesoKg: n,
  divergencias: z.array(z.object({ campo: z.string(), valores: z.array(z.string()), onde: z.string() })),
  observacoes: z.string(),
});
export type ExtracaoModulo = z.infer<typeof extracaoModuloSchema>;

export const INSTRUCOES_MODULO = `Você lê datasheets de módulos fotovoltaicos para o cadastro técnico de uma instaladora.
${REGRAS_GERAIS}
- Liste todas as potências/modelos da tabela elétrica (STC) em "variantes".`;

// ---------------------------------------------------------------------------
// Inversor: datasheet ou foto da plaqueta
// ---------------------------------------------------------------------------

export const VERSAO_EXTRACAO_INVERSOR = "inversor-1";

export const extracaoInversorSchema = z.object({
  fabricante: t,
  variantes: z.array(
    z.object({
      modelo: t.describe("Modelo completo como escrito."),
      potenciaCaNominal: n.describe("Potência nominal de saída CA, como escrita."),
      potenciaCaMaxima: n.describe("Potência aparente/ativa máxima de saída CA, se diferente da nominal."),
      potenciaCcMaxima: n.describe("Potência FV máxima de entrada (CC)."),
      unidadePotencia: z.enum(["W", "kW", "VA", "kVA"]).nullable().describe("Unidade das potências como escrita."),
      tensaoCcMaxV: n.describe("Tensão CC máxima de entrada."),
      mpptMinV: n.describe("Limite inferior da faixa de tensão do MPPT."),
      mpptMaxV: n.describe("Limite superior da faixa de tensão do MPPT."),
      tensaoPartidaV: n,
      mppts: z
        .array(
          z.object({
            strings: n.describe("Número de strings deste MPPT."),
            correnteEntradaMaxA: n.describe("Corrente máxima de entrada deste MPPT."),
            iscMaxA: n.describe("Corrente de curto-circuito máxima deste MPPT."),
          })
        )
        .describe('Uma entrada por MPPT, na ordem. Ex.: "16/16 A" com 2 MPPTs = duas entradas de 16. Vazio se o número de MPPTs não estiver escrito.'),
      saidaCa: z.enum(["monofasica", "trifasica"]).nullable().describe("Fases da saída CA."),
      tensaoCaV: t.describe('Tensão nominal de saída CA como escrita. Ex.: "220", "220/230", "380".'),
      correnteCaMaxA: n.describe("Corrente máxima de saída CA."),
    })
  ),
  protecoes: z.object({
    dpsCc: b.describe("DPS CC integrado (surge protection DC)."),
    dpsCa: b,
    seccionadoraCc: b.describe("Chave seccionadora CC integrada (DC switch)."),
    afci: b,
    antiIlhamento: b,
  }),
  divergencias: z.array(z.object({ campo: z.string(), valores: z.array(z.string()), onde: z.string() })),
  observacoes: z.string(),
});
export type ExtracaoInversor = z.infer<typeof extracaoInversorSchema>;

export const INSTRUCOES_INVERSOR = `Você lê datasheets e fotos de plaqueta de inversores fotovoltaicos para o cadastro técnico de uma instaladora.
${REGRAS_GERAIS}
- Datasheet com vários modelos: uma entrada por modelo em "variantes". Plaqueta: uma entrada.
- Proteção integrada: true só se o documento disser que existe; false só se disser que não existe; senão null.`;
