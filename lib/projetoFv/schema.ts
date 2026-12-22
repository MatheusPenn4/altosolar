/**
 * Contrato dos dados de entrada de um projeto FV (coluna pv_projetos.dados).
 *
 * O schema é TOLERANTE: aceita rascunhos incompletos (quase tudo pode ser
 * null), porque o editor salva automaticamente enquanto o usuário preenche.
 * O que falta para emitir a prancha é apontado por `pendenciasDoProjeto`
 * (lib/projetoFv/pendencias.ts), não por erro de validação.
 *
 * Proteções e cabos: `null` significa "usar o valor sugerido pelo motor de
 * cálculo" (Fase 2). Um número significa valor definido/editado pelo usuário.
 *
 * Este contrato é espelhado em Python (api/_projeto_fv/contrato.py, Fase 2);
 * as fixtures em lib/projetoFv/__fixtures__ são validadas pelos dois lados.
 */
import { z } from "zod";

export const VERSAO_DADOS = 1;

const num = z.number().finite().nullable();
const numPos = z.number().finite().positive().nullable();
const intPos = z.number().int().positive().nullable();
const texto = z.string();

export const TIPOS_PROJETO = ["novo", "ampliacao"] as const;
export type TipoProjeto = (typeof TIPOS_PROJETO)[number];

export const LIGACOES = ["monofasica", "bifasica", "trifasica"] as const;
export type Ligacao = (typeof LIGACOES)[number];
export const LABEL_LIGACAO: Record<Ligacao, string> = {
  monofasica: "Monofásica",
  bifasica: "Bifásica",
  trifasica: "Trifásica",
};

export const TENSOES = ["127/220"] as const;

export const FASES = ["F1", "F2", "F3", "N"] as const;
export type Fase = (typeof FASES)[number];

export const CLASSES_UC = ["residencial", "comercial", "industrial", "rural", "poder_publico", "outra"] as const;
export const LABEL_CLASSE: Record<(typeof CLASSES_UC)[number], string> = {
  residencial: "Residencial",
  comercial: "Comercial",
  industrial: "Industrial",
  rural: "Rural",
  poder_publico: "Poder público",
  outra: "Outra",
};

export const MODALIDADES = ["autoconsumo_local", "autoconsumo_remoto", "geracao_compartilhada", "multiplas_ucs"] as const;
export const LABEL_MODALIDADE: Record<(typeof MODALIDADES)[number], string> = {
  autoconsumo_local: "Autoconsumo local",
  autoconsumo_remoto: "Autoconsumo remoto",
  geracao_compartilhada: "Geração compartilhada",
  multiplas_ucs: "Empreendimento com múltiplas UCs",
};

export const stringSchema = z.object({
  id: texto,
  moduloId: z.string().uuid().nullable(),
  modulosEmSerie: intPos,
});
export type StringFv = z.infer<typeof stringSchema>;

export const mpptProjetoSchema = z.object({
  strings: z.array(stringSchema),
});
export type MpptProjeto = z.infer<typeof mpptProjetoSchema>;

export const protecoesInversorSchema = z.object({
  /** String box */
  disjuntorCcA: numPos,
  /** Proteção por string (fusível gPV), só com strings em paralelo. Ausente em projetos antigos. */
  protecaoStringA: numPos.default(null),
  disjuntorCcVcc: numPos,
  dpsCcUcpvV: numPos,
  dpsCcInKa: numPos,
  dpsCcImaxKa: numPos,
  /** QDCA */
  disjuntorCaA: numPos,
  disjuntorCaKa: numPos,
  dpsCaUcV: numPos,
  dpsCaInKa: numPos,
  dpsCaImaxKa: numPos,
});
export type ProtecoesInversor = z.infer<typeof protecoesInversorSchema>;

export const cabosInversorSchema = z.object({
  ccMm2: numPos,
  /** Inversor → QDCA */
  caInversorQdcaMm2: numPos,
  /** QDCA → QDG (em branco = mesma bitola do trecho inversor → QDCA) */
  caQdcaQdgMm2: numPos,
  peMm2: numPos,
  /** Strings em paralelo: junção das strings → inversor (em branco = sugerido pelo cálculo). */
  ccJuncaoMm2: numPos.default(null),
});
export type CabosInversor = z.infer<typeof cabosInversorSchema>;

/** Isolação dos condutores do circuito CA (inversor → QDCA → QDG); define a Iz (NBR 5410, B1). */
export const ISOLACOES_CA = ["pvc_70", "epr_90"] as const;
export type IsolacaoCa = (typeof ISOLACOES_CA)[number];
export const LABEL_ISOLACAO_CA: Record<IsolacaoCa, string> = {
  pvc_70: "PVC 750 V (70 °C)",
  epr_90: "EPR/HEPR 0,6/1 kV (90 °C)",
};

export const inversorProjetoSchema = z.object({
  id: texto,
  equipamentoId: z.string().uuid().nullable(),
  status: z.enum(["existente", "novo"]),
  /** Ex.: ["F1", "F2"] (monofásico 220 V F-F), ["F1", "N"] (F-N), ["F1", "F2", "F3"] (trifásico). */
  fases: z.array(z.enum(FASES)),
  mppts: z.array(mpptProjetoSchema),
  protecoes: protecoesInversorSchema,
  cabos: cabosInversorSchema,
  distancias: z.object({
    moduloInversorM: numPos,
    inversorQdgM: numPos,
  }),
  /** Projetos salvos antes deste campo usam PVC 750 V. */
  isolacaoCa: z.enum(ISOLACOES_CA).default("pvc_70"),
});
export type InversorProjeto = z.infer<typeof inversorProjetoSchema>;

/** Croqui de localização: como sai na prancha (aba Croqui). */
export const MODOS_CROQUI = ["desenho", "mapa", "satelite", "imagem"] as const;
export type ModoCroqui = (typeof MODOS_CROQUI)[number];
export const ZOOM_MIN = 14;
export const ZOOM_MAX = 18;
export const ZOOM_PADRAO = 16;
export const ROTACOES_IMAGEM = [0, 90, 180, 270] as const;
export type RotacaoImagem = (typeof ROTACOES_IMAGEM)[number];
export const croquiSchema = z.object({
  modo: z.enum(MODOS_CROQUI).default("desenho"),
  /** Zoom do mapa (como no Leaflet): a prancha mostra a mesma área da prévia da tela. */
  zoom: z.number().int().min(ZOOM_MIN).max(ZOOM_MAX).default(ZOOM_PADRAO),
  /** Imagem enviada pelo usuário (bucket projetos-fv). */
  imagemPath: z.string().nullable().default(null),
  /** Giro da imagem enviada (graus, horário) para o norte ficar para cima; null = orientação não confirmada. */
  imagemRotacao: z.literal(ROTACOES_IMAGEM).nullable().default(null),
});
export type Croqui = z.infer<typeof croquiSchema>;
export const CROQUI_PADRAO: Croqui = { modo: "desenho", zoom: ZOOM_PADRAO, imagemPath: null, imagemRotacao: null };

export const dadosProjetoSchema = z.object({
  versao: z.literal(VERSAO_DADOS),
  tipo: z.enum(TIPOS_PROJETO),

  uc: z.object({
    titular: texto,
    cpfCnpj: texto,
    numeroUc: texto,
    classe: z.enum(CLASSES_UC).nullable(),
    logradouro: texto,
    numero: texto,
    complemento: texto,
    bairro: texto,
    municipio: texto,
    uf: texto,
    cep: texto,
    email: texto,
    telefone: texto,
  }),

  localizacao: z.object({
    fuso: z.union([z.literal(20), z.literal(21), z.literal(22)]).nullable(),
    este: num,
    norte: num,
  }),

  padrao: z.object({
    ligacao: z.enum(LIGACOES).nullable(),
    tensao: z.enum(TENSOES),
    disjuntorGeralA: numPos,
    ramal: z.object({
      tipo: z.enum(["aereo", "subterraneo"]).nullable(),
      bitolaFaseMm2: numPos,
      bitolaNeutroMm2: numPos,
    }),
    montagem: z.enum(["poste", "mureta"]).nullable(),
    aterramento: z.object({
      hastes: intPos,
      bitolaMm2: numPos,
    }),
    potenciaDisponibilizadaKw: numPos,
  }),

  ampliacao: z.object({
    projetoAnteriorNumero: texto,
  }),

  inversores: z.array(inversorProjetoSchema),

  cargas: z.object({
    itens: z.array(
      z.object({
        id: texto,
        descricao: texto,
        quantidade: intPos,
        potenciaW: numPos,
        fatorDemanda: numPos,
      })
    ),
    demandaKw: numPos,
  }),

  beneficiarias: z.object({
    modalidade: z.enum(MODALIDADES).nullable(),
    itens: z.array(
      z.object({
        id: texto,
        uc: texto,
        titular: texto,
        cpfCnpj: texto,
        percentual: numPos,
      })
    ),
  }),

  premissas: z.object({
    tMinC: z.number().finite(),
    tCelMaxC: z.number().finite(),
    rhoCu: z.number().finite().positive(),
    quedaMaxCcPct: z.number().finite().positive(),
    quedaAlertaCcPct: z.number().finite().positive(),
    quedaMaxCaPct: z.number().finite().positive(),
    quedaAlertaCaPct: z.number().finite().positive(),
  }),

  /** Data que sai no carimbo (YYYY-MM-DD). A revisão (R00, R01…) é controlada na emissão. */
  dataProjeto: z.string().nullable(),
  observacoes: texto,

  /** Preenchido quando o projeto nasce de uma proposta comercial aceita. */
  origemProposta: z
    .object({
      proposalId: z.string().uuid(),
      codigo: texto,
      itens: z.array(
        z.object({
          descricao: texto,
          fabricante: z.string().nullable(),
          quantidade: z.number(),
          potenciaUnitariaW: z.number().nullable(),
          sugestao: z
            .object({ tipo: z.enum(["modulo", "inversor"]), equipamentoId: z.string().uuid(), nome: texto })
            .nullable(),
        })
      ),
    })
    .nullable(),

  /** Projetos salvos antes da Fase 4: desenho do OpenStreetMap, zoom 16. */
  croqui: croquiSchema.default(CROQUI_PADRAO),
});

export type DadosProjeto = z.infer<typeof dadosProjetoSchema>;

export const PREMISSAS_PADRAO: DadosProjeto["premissas"] = {
  tMinC: 0,
  tCelMaxC: 70,
  rhoCu: 0.0216,
  quedaMaxCcPct: 1,
  quedaAlertaCcPct: 3,
  quedaMaxCaPct: 2,
  quedaAlertaCaPct: 3,
};

export function novoId(): string {
  return globalThis.crypto.randomUUID();
}

export function protecoesVazias(): ProtecoesInversor {
  return {
    disjuntorCcA: null,
    protecaoStringA: null,
    disjuntorCcVcc: null,
    dpsCcUcpvV: null,
    dpsCcInKa: null,
    dpsCcImaxKa: null,
    disjuntorCaA: null,
    disjuntorCaKa: null,
    dpsCaUcV: null,
    dpsCaInKa: null,
    dpsCaImaxKa: null,
  };
}

export function novoInversor(status: "existente" | "novo" = "novo"): InversorProjeto {
  return {
    id: novoId(),
    equipamentoId: null,
    status,
    fases: ["F1", "F2"],
    mppts: [],
    protecoes: protecoesVazias(),
    cabos: { ccMm2: null, caInversorQdcaMm2: null, caQdcaQdgMm2: null, peMm2: null, ccJuncaoMm2: null },
    distancias: { moduloInversorM: null, inversorQdgM: null },
    isolacaoCa: "pvc_70",
  };
}

export function novaString(moduloId: string | null = null): StringFv {
  return { id: novoId(), moduloId, modulosEmSerie: null };
}

export function dadosIniciais(): DadosProjeto {
  return {
    versao: VERSAO_DADOS,
    tipo: "novo",
    uc: {
      titular: "",
      cpfCnpj: "",
      numeroUc: "",
      classe: null,
      logradouro: "",
      numero: "",
      complemento: "",
      bairro: "",
      municipio: "",
      uf: "MT",
      cep: "",
      email: "",
      telefone: "",
    },
    localizacao: { fuso: null, este: null, norte: null },
    padrao: {
      ligacao: null,
      tensao: "127/220",
      disjuntorGeralA: null,
      ramal: { tipo: null, bitolaFaseMm2: null, bitolaNeutroMm2: null },
      montagem: null,
      aterramento: { hastes: null, bitolaMm2: null },
      potenciaDisponibilizadaKw: null,
    },
    ampliacao: { projetoAnteriorNumero: "" },
    inversores: [],
    cargas: { itens: [], demandaKw: null },
    beneficiarias: { modalidade: null, itens: [] },
    premissas: { ...PREMISSAS_PADRAO },
    dataProjeto: null,
    observacoes: "",
    origemProposta: null,
    croqui: { ...CROQUI_PADRAO },
  };
}

/**
 * Lê `pv_projetos.dados` do banco de forma defensiva: completa chaves que
 * faltarem com os valores iniciais (projetos salvos por versões anteriores do
 * editor) antes de validar.
 *
 * Se mesmo assim algo não validar, NÃO troca pelos dados iniciais (o
 * salvamento automático apagaria o projeto): devolve o conteúdo mesclado e a
 * lista de problemas, e o editor bloqueia o salvamento até alguém corrigir.
 */
export function lerDadosProjeto(bruto: unknown): { dados: DadosProjeto; problemas: string[] } {
  const base = dadosIniciais();
  const entrada = (bruto && typeof bruto === "object" ? bruto : {}) as Partial<DadosProjeto>;
  const mesclado = {
    ...base,
    ...entrada,
    uc: { ...base.uc, ...(entrada.uc ?? {}) },
    localizacao: { ...base.localizacao, ...(entrada.localizacao ?? {}) },
    padrao: {
      ...base.padrao,
      ...(entrada.padrao ?? {}),
      ramal: { ...base.padrao.ramal, ...(entrada.padrao?.ramal ?? {}) },
      aterramento: { ...base.padrao.aterramento, ...(entrada.padrao?.aterramento ?? {}) },
    },
    ampliacao: { ...base.ampliacao, ...(entrada.ampliacao ?? {}) },
    cargas: { ...base.cargas, ...(entrada.cargas ?? {}) },
    beneficiarias: { ...base.beneficiarias, ...(entrada.beneficiarias ?? {}) },
    premissas: { ...base.premissas, ...(entrada.premissas ?? {}) },
    croqui: { ...base.croqui, ...(entrada.croqui ?? {}) },
    versao: VERSAO_DADOS,
  };
  const resultado = dadosProjetoSchema.safeParse(mesclado);
  if (resultado.success) return { dados: resultado.data, problemas: [] };
  return {
    dados: mesclado as DadosProjeto,
    problemas: resultado.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
  };
}
