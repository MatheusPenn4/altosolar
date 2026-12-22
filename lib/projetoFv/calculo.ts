/**
 * Contrato com o motor de cálculo (função Python `api/projeto-fv-calcular.py`).
 *
 * ENTRADA: os dados do projeto + a cópia dos dados técnicos de cada
 * equipamento usado naquele momento (snapshot). O Python não acessa o banco.
 * Espelhado em `api/_projeto_fv/contrato.py`; os dois lados são testados
 * contra `api/_projeto_fv/contrato_assinatura.json`.
 *
 * SAÍDA: `resultadoCalculoSchema`. O pytest grava a saída dos dois casos de
 * referência em `api/_projeto_fv/tests/saidas/*.json` e o Vitest valida esses
 * arquivos com este schema — se o Python mudar o formato, um teste quebra.
 */
import { z } from "zod";
import { inversorSchema, moduloSchema } from "./equipamentos";
import { dadosProjetoSchema, ISOLACOES_CA } from "./schema";

/**
 * Regras ajustáveis pelo responsável técnico (Configurações → Projeto FV,
 * colunas de `pv_configuracoes`). O padrão é o lado conservador.
 */
export const CRITERIOS_PROTECAO_STRING = ["isc_max", "isc_stc"] as const;
export const POLOS_PROTECAO_STRING = ["ambos", "positivo"] as const;
export const regrasCalculoSchema = z.object({
  /** (Sp − 1) × 1,25 × Isc ("isc_max") ou (Sp − 1) × Isc STC ("isc_stc") > fusível do módulo → obrigatória. */
  protecaoStringCriterio: z.enum(CRITERIOS_PROTECAO_STRING).default("isc_max"),
  /** Fusível de string nos dois polos (arranjo não aterrado) ou só no +. */
  protecaoStringPolos: z.enum(POLOS_PROTECAO_STRING).default("ambos"),
});
export type RegrasCalculo = z.infer<typeof regrasCalculoSchema>;
export const REGRAS_PADRAO: RegrasCalculo = { protecaoStringCriterio: "isc_max", protecaoStringPolos: "ambos" };

export const entradaCalculoSchema = z.object({
  dados: dadosProjetoSchema,
  equipamentos: z.object({
    modulos: z.array(moduloSchema),
    inversores: z.array(inversorSchema),
  }),
  regras: regrasCalculoSchema.default(REGRAS_PADRAO),
});
export type EntradaCalculo = z.infer<typeof entradaCalculoSchema>;

// ---------------------------------------------------------------------------
// Saída
// ---------------------------------------------------------------------------

export const STATUS_VERIFICACAO = ["ok", "atencao", "erro"] as const;
export type StatusVerificacao = (typeof STATUS_VERIFICACAO)[number];

export const verificacaoSchema = z.object({
  codigo: z.string(),
  status: z.enum(STATUS_VERIFICACAO),
  /** Onde corrigir no editor. */
  etapa: z.enum(["padrao", "geracao", "protecoes", "demais"]),
  /** "INV-1", "INV-1 MPPT2", "Geral"… */
  alvo: z.string(),
  titulo: z.string(),
  mensagem: z.string(),
  /** false = não deu para conferir por falta de dado (motor 1.2.0+). */
  conferido: z.boolean().default(true),
  valores: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
});
export type Verificacao = z.infer<typeof verificacaoSchema>;

const num = z.number();
const numNulo = z.number().nullable();

/** Valor de proteção/cabo: o sugerido pelo cálculo e o que vale (usuário ou sugerido). */
export const valorAdotadoSchema = z.object({
  sugerido: numNulo,
  informado: numNulo,
  adotado: numNulo,
  origem: z.enum(["usuario", "sugerido", "faltando"]),
});
export type ValorAdotado = z.infer<typeof valorAdotadoSchema>;

export const stringCalculadaSchema = z.object({
  id: z.string(),
  moduloId: z.string(),
  modulo: z.string(),
  modulosEmSerie: num,
  potenciaW: num,
  vocStcV: num,
  vocFrioV: num,
  vmpStcV: num,
  vmpQuenteV: num,
  vmpFrioV: num,
  impA: num,
  iscA: num,
  /** Temperatura em que o Voc da string atinge a tensão CC máx. do inversor. */
  tempLimiteC: numNulo,
  lmaxCcM: numNulo,
  quedaCcPct: numNulo,
});

export const mpptCalculadoSchema = z.object({
  indice: num,
  emUso: z.boolean(),
  strings: z.array(stringCalculadaSchema),
  impTotalA: num,
  iscTotalA: num,
  /** Só em MPPTs com strings em paralelo e fusível cadastrado (motor 1.3.0+). */
  protecaoString: z
    .object({
      strings: num,
      iscA: num,
      fusivelMaxA: num,
      correnteReversaA: num,
      minA: num,
      maxA: num,
      obrigatoria: z.boolean(),
      /** Fator sobre o Isc na corrente reversa: 1,25 (Isc máx.) ou 1 (Isc STC). Motor 1.4.0+. */
      fatorIsc: num.optional(),
      /** "ambos" ou "positivo". Motor 1.4.0+. */
      polos: z.enum(POLOS_PROTECAO_STRING).optional(),
    })
    .optional(),
});

export const inversorCalculadoSchema = z.object({
  id: z.string(),
  rotulo: z.string(),
  equipamentoId: z.string(),
  nome: z.string(),
  status: z.enum(["existente", "novo"]),
  fases: z.array(z.string()),
  modulos: num,
  areaM2: num,
  potenciaCcW: num,
  potenciaCaW: num,
  relacaoCcCa: numNulo,
  mppts: z.array(mpptCalculadoSchema),
  ca: z.object({
    correnteMaxA: num,
    tensaoV: num,
    trifasico: z.boolean(),
    /** Ausente em resultados do motor anterior à 1.2.0 (PVC). */
    isolacao: z.enum(ISOLACOES_CA).default("pvc_70"),
    lmaxM: numNulo,
    quedaPct: numNulo,
  }),
  protecoes: z.object({
    disjuntorCcA: valorAdotadoSchema,
    /** Ausente em resultados do motor anterior à 1.3.0. */
    protecaoStringA: valorAdotadoSchema.optional(),
    disjuntorCcVcc: valorAdotadoSchema,
    dpsCcUcpvV: valorAdotadoSchema,
    dpsCcInKa: valorAdotadoSchema,
    dpsCcImaxKa: valorAdotadoSchema,
    disjuntorCaA: valorAdotadoSchema,
    disjuntorCaKa: valorAdotadoSchema,
    dpsCaUcV: valorAdotadoSchema,
    dpsCaInKa: valorAdotadoSchema,
    dpsCaImaxKa: valorAdotadoSchema,
  }),
  cabos: z.object({
    ccMm2: valorAdotadoSchema,
    caInversorQdcaMm2: valorAdotadoSchema,
    caQdcaQdgMm2: valorAdotadoSchema,
    peMm2: valorAdotadoSchema,
    /** Só com strings em paralelo (motor 1.4.0+). */
    ccJuncaoMm2: valorAdotadoSchema.optional(),
  }),
});
export type InversorCalculado = z.infer<typeof inversorCalculadoSchema>;

export const resultadoCalculoSchema = z.object({
  versaoMotor: z.string(),
  inversores: z.array(inversorCalculadoSchema),
  totais: z.object({
    inversores: num,
    modulos: num,
    areaM2: num,
    potenciaCcW: num,
    potenciaCaW: num,
    existente: z.object({ potenciaCcW: num, potenciaCaW: num }),
    novo: z.object({ potenciaCcW: num, potenciaCaW: num }),
    correntePorFaseA: z.record(z.string(), num),
    classificacao: z.enum(["microgeracao", "minigeracao"]),
  }),
  verificacoes: z.array(verificacaoSchema),
  contagem: z.object({ ok: num, atencao: num, erro: num }),
});
export type ResultadoCalculo = z.infer<typeof resultadoCalculoSchema>;

// ---------------------------------------------------------------------------
// Assinatura do contrato (teste de paridade com o pydantic)
// ---------------------------------------------------------------------------

type NoSchema = Record<string, unknown>;

/**
 * Reduz um JSON Schema a linhas `caminho: tipo`. Mesma regra de
 * `assinatura_json_schema` em api/_projeto_fv/contrato.py.
 */
export function assinaturaDoSchema(schema: NoSchema): string[] {
  const defs = (schema.$defs ?? schema.definitions ?? {}) as Record<string, NoSchema>;
  const linhas: string[] = [];

  const resolver = (no: NoSchema): NoSchema => {
    let atual = no;
    while (typeof atual.$ref === "string") atual = defs[(atual.$ref as string).split("/").pop()!];
    return atual;
  };
  const variantes = (no: NoSchema): NoSchema[] => {
    const r = resolver(no);
    const alternativas = (r.anyOf ?? r.oneOf) as NoSchema[] | undefined;
    if (alternativas) return alternativas.flatMap(variantes);
    // `type: ["string", "null"]` equivale a anyOf de dois tipos.
    if (Array.isArray(r.type)) return (r.type as string[]).map((t) => ({ ...r, type: t }));
    return [r];
  };

  const visitar = (no: NoSchema, caminho: string, obrigatorio: boolean) => {
    const todas = variantes(no);
    const nulo = todas.some((v) => v.type === "null");
    const vs = todas.filter((v) => v.type !== "null");
    const sufixo = (nulo ? "|null" : "") + (obrigatorio ? "" : "?");
    if (vs.length > 0 && vs.every((v) => "const" in v || "enum" in v)) {
      const valores = vs.flatMap((v) => ("const" in v ? [v.const] : (v.enum as unknown[])));
      linhas.push(`${caminho}: enum(${valores.map(String).sort().join("|")})${sufixo}`);
      return;
    }
    if (vs.length !== 1) {
      linhas.push(`${caminho}: misto${sufixo}`);
      return;
    }
    const v = vs[0];
    if (v.type === "object") {
      linhas.push(`${caminho}: object${sufixo}`);
      const requeridos = new Set((v.required as string[] | undefined) ?? []);
      for (const [nome, filho] of Object.entries((v.properties ?? {}) as Record<string, NoSchema>)) {
        visitar(filho, caminho ? `${caminho}.${nome}` : nome, requeridos.has(nome));
      }
    } else if (v.type === "array") {
      linhas.push(`${caminho}: array${sufixo}`);
      visitar((v.items ?? {}) as NoSchema, `${caminho}[]`, true);
    } else {
      linhas.push(`${caminho}: ${String(v.type)}${sufixo}`);
    }
  };

  visitar(schema, "", true);
  // Mesma ordem do `sorted()` do Python (por ponto de código, não por localidade).
  return linhas.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function assinaturaEntradaCalculo(): string[] {
  return assinaturaDoSchema(z.toJSONSchema(entradaCalculoSchema, { io: "input" }) as NoSchema);
}

// ---------------------------------------------------------------------------
// O que fica guardado em pv_projetos.ultima_verificacao
// ---------------------------------------------------------------------------

export const ultimaVerificacaoSchema = z.object({
  verificadoEm: z.string(),
  /** sha256 da entrada (dados + equipamentos): se mudar, a verificação está desatualizada. */
  entradaSha256: z.string(),
  resultado: resultadoCalculoSchema,
});
export type UltimaVerificacao = z.infer<typeof ultimaVerificacaoSchema>;

/** Lê o jsonb do banco; formato antigo ou inválido conta como "não verificado". */
export function lerUltimaVerificacao(bruto: unknown): UltimaVerificacao | null {
  const r = ultimaVerificacaoSchema.safeParse(bruto);
  return r.success ? r.data : null;
}
