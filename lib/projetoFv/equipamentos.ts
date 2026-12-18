/**
 * Cadastro técnico de equipamentos (módulos e inversores) do projeto FV.
 *
 * Regra central: nenhum dado técnico é inventado. Campo sem valor fica `null`
 * e vira uma PENDÊNCIA. Pendência em campo que o motor de cálculo usa
 * ("crítico") impede o equipamento de ser escolhido num projeto; pendência em
 * campo não crítico (peso, coeficiente de Pmáx…) só é sinalizada.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Tipos (camelCase, como a aplicação usa)
// ---------------------------------------------------------------------------

export const FONTES_EQUIPAMENTO = ["datasheet", "plaqueta", "manual_fabricante", "site", "informado"] as const;
export type FonteEquipamento = (typeof FONTES_EQUIPAMENTO)[number];

export const LABEL_FONTE: Record<FonteEquipamento, string> = {
  datasheet: "Datasheet do fabricante",
  plaqueta: "Foto da plaqueta",
  manual_fabricante: "Manual do fabricante",
  site: "Datasheet publicado na internet",
  informado: "Informado (sem documento anexado)",
};

export const CONEXOES_CA = ["mono_fn", "mono_ff", "trifasico"] as const;
export type ConexaoCa = (typeof CONEXOES_CA)[number];

export const LABEL_CONEXAO_CA: Record<ConexaoCa, string> = {
  mono_fn: "Monofásico F-N",
  mono_ff: "Monofásico F-F (220 V)",
  trifasico: "Trifásico",
};

export interface PendenciaManual {
  campo: string;
  motivo: string;
}

const numeroOpcional = z.number().finite().nullable();
const positivoOpcional = z.number().finite().positive("Deve ser maior que zero.").nullable();
const textoOpcional = z.string().trim().nullable();

const camposComuns = {
  id: z.string().uuid().optional(),
  fabricante: z.string().trim().min(1, "Informe o fabricante."),
  modelo: z.string().trim().min(1, "Informe o modelo."),
  energisaFabricante: textoOpcional,
  energisaModelo: textoOpcional,
  fonteTipo: z.enum(FONTES_EQUIPAMENTO),
  fonteDescricao: textoOpcional,
  fonteArquivoPath: textoOpcional,
  fonteSha256: textoOpcional,
  pendencias: z.array(z.object({ campo: z.string(), motivo: z.string().trim().min(1) })),
  observacoes: textoOpcional,
  ativo: z.boolean(),
};

export const moduloSchema = z
  .object({
    ...camposComuns,
    pmaxW: positivoOpcional,
    vocV: positivoOpcional,
    vmpV: positivoOpcional,
    iscA: positivoOpcional,
    impA: positivoOpcional,
    coefVocPctC: numeroOpcional,
    coefIscPctC: numeroOpcional,
    coefPmaxPctC: numeroOpcional,
    tensaoMaxSistemaV: positivoOpcional,
    fusivelMaxA: positivoOpcional,
    comprimentoMm: positivoOpcional,
    larguraMm: positivoOpcional,
    espessuraMm: positivoOpcional,
    pesoKg: positivoOpcional,
    inmetroCodigo: textoOpcional,
  })
  .superRefine((m, ctx) => {
    const erro = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (m.vmpV != null && m.vocV != null && m.vmpV >= m.vocV) erro("vmpV", "Vmp deve ser menor que Voc.");
    if (m.impA != null && m.iscA != null && m.impA >= m.iscA) erro("impA", "Imp deve ser menor que Isc.");
    if (m.coefVocPctC != null && (m.coefVocPctC >= 0 || m.coefVocPctC < -1))
      erro("coefVocPctC", "O coeficiente de Voc é negativo e em %/°C (ex.: −0,25).");
    if (m.coefPmaxPctC != null && (m.coefPmaxPctC >= 0 || m.coefPmaxPctC < -1))
      erro("coefPmaxPctC", "O coeficiente de Pmáx é negativo e em %/°C (ex.: −0,30).");
    if (m.coefIscPctC != null && (m.coefIscPctC < -0.2 || m.coefIscPctC > 0.2))
      erro("coefIscPctC", "O coeficiente de Isc costuma ser pequeno e positivo, em %/°C (ex.: 0,046).");
    if (m.vocV != null && m.tensaoMaxSistemaV != null && m.tensaoMaxSistemaV < m.vocV)
      erro("tensaoMaxSistemaV", "A tensão máxima do sistema não pode ser menor que o Voc do módulo.");
  });

export type ModuloFormValues = z.infer<typeof moduloSchema>;

export const mpptEquipamentoSchema = z.object({
  strings: z.number().int().positive().nullable(),
  imaxA: positivoOpcional,
  iscMaxA: positivoOpcional,
});
export type MpptEquipamento = z.infer<typeof mpptEquipamentoSchema>;

export const PROTECOES_INVERSOR = ["dpsCc", "dpsCa", "seccionadoraCc", "afci", "antiIlhamento"] as const;
export type ProtecaoInversor = (typeof PROTECOES_INVERSOR)[number];
export const LABEL_PROTECAO: Record<ProtecaoInversor, string> = {
  dpsCc: "DPS CC integrado",
  dpsCa: "DPS CA integrado",
  seccionadoraCc: "Chave seccionadora CC",
  afci: "AFCI (detecção de arco)",
  antiIlhamento: "Proteção anti-ilhamento",
};

export const inversorSchema = z
  .object({
    ...camposComuns,
    potenciaCaW: positivoOpcional,
    potenciaCaTensaoConexaoW: positivoOpcional,
    potenciaCcMaxW: positivoOpcional,
    relacaoCcCaMax: positivoOpcional,
    tensaoCcMaxV: positivoOpcional,
    mpptMinV: positivoOpcional,
    mpptMaxV: positivoOpcional,
    tensaoPartidaV: positivoOpcional,
    mppts: z.array(mpptEquipamentoSchema).min(1, "Informe ao menos um MPPT.").max(12),
    conexaoCa: z.enum(CONEXOES_CA).nullable(),
    tensaoCaV: positivoOpcional,
    correnteCaMaxA: positivoOpcional,
    protecoes: z.object({
      dpsCc: z.boolean().nullable(),
      dpsCa: z.boolean().nullable(),
      seccionadoraCc: z.boolean().nullable(),
      afci: z.boolean().nullable(),
      antiIlhamento: z.boolean().nullable(),
    }),
    inmetroCertificado: z.boolean().nullable(),
    inmetroRegistro: textoOpcional,
  })
  .superRefine((i, ctx) => {
    const erro = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (i.mpptMinV != null && i.mpptMaxV != null && i.mpptMinV >= i.mpptMaxV)
      erro("mpptMinV", "A tensão mínima do MPPT deve ser menor que a máxima.");
    if (i.mpptMaxV != null && i.tensaoCcMaxV != null && i.mpptMaxV > i.tensaoCcMaxV)
      erro("mpptMaxV", "A tensão máxima do MPPT não pode passar da tensão CC máxima.");
    if (i.potenciaCaTensaoConexaoW != null && i.potenciaCaW != null && i.potenciaCaTensaoConexaoW > i.potenciaCaW)
      erro("potenciaCaTensaoConexaoW", "Deve ser menor ou igual à potência CA nominal.");
    i.mppts.forEach((m, idx) => {
      if (m.imaxA != null && m.iscMaxA != null && m.imaxA > m.iscMaxA)
        ctx.addIssue({ code: "custom", path: ["mppts", idx, "imaxA"], message: "Corrente máx. de entrada maior que a Isc máx." });
    });
  });

export type InversorFormValues = z.infer<typeof inversorSchema>;

// ---------------------------------------------------------------------------
// Pendências
// ---------------------------------------------------------------------------

export interface PendenciaEquipamento {
  campo: string;
  label: string;
  /** true = o motor de cálculo precisa deste dado; o equipamento não pode ser usado. */
  critica: boolean;
  motivo?: string;
}

export const CAMPOS_MODULO: { campo: keyof ModuloFormValues; label: string; critica: boolean }[] = [
  { campo: "pmaxW", label: "Pmáx (W)", critica: true },
  { campo: "vocV", label: "Voc (V)", critica: true },
  { campo: "vmpV", label: "Vmp (V)", critica: true },
  { campo: "iscA", label: "Isc (A)", critica: true },
  { campo: "impA", label: "Imp (A)", critica: true },
  { campo: "coefVocPctC", label: "Coeficiente de temperatura de Voc", critica: true },
  { campo: "coefIscPctC", label: "Coeficiente de temperatura de Isc", critica: false },
  { campo: "coefPmaxPctC", label: "Coeficiente de temperatura de Pmáx", critica: false },
  { campo: "tensaoMaxSistemaV", label: "Tensão máxima do sistema", critica: true },
  { campo: "fusivelMaxA", label: "Fusível máximo em série", critica: true },
  { campo: "comprimentoMm", label: "Comprimento (mm)", critica: true },
  { campo: "larguraMm", label: "Largura (mm)", critica: true },
  { campo: "espessuraMm", label: "Espessura (mm)", critica: false },
  { campo: "pesoKg", label: "Peso (kg)", critica: false },
];

export const CAMPOS_INVERSOR: { campo: keyof InversorFormValues; label: string; critica: boolean }[] = [
  { campo: "potenciaCaW", label: "Potência nominal CA", critica: true },
  { campo: "potenciaCcMaxW", label: "Potência CC máxima", critica: false },
  { campo: "tensaoCcMaxV", label: "Tensão CC máxima", critica: true },
  { campo: "mpptMinV", label: "Tensão mínima do MPPT", critica: true },
  { campo: "mpptMaxV", label: "Tensão máxima do MPPT", critica: true },
  { campo: "tensaoPartidaV", label: "Tensão de partida", critica: false },
  { campo: "conexaoCa", label: "Tipo de conexão CA", critica: true },
  { campo: "tensaoCaV", label: "Tensão nominal CA", critica: true },
  { campo: "correnteCaMaxA", label: "Corrente máxima de saída CA", critica: true },
  { campo: "inmetroCertificado", label: "Certificação INMETRO", critica: false },
];

const ROTULOS_EXTRAS: Record<string, string> = { mppts: "MPPTs (strings e correntes)" };

function comMotivo(
  lista: PendenciaEquipamento[],
  manuais: PendenciaManual[],
  campos: { campo: string | number | symbol; label: string }[]
): PendenciaEquipamento[] {
  const resultado = [...lista];
  for (const p of manuais) {
    const existente = resultado.find((r) => r.campo === p.campo);
    if (existente) existente.motivo = p.motivo;
    else {
      const label = campos.find((c) => c.campo === p.campo)?.label ?? ROTULOS_EXTRAS[p.campo] ?? p.campo;
      resultado.push({ campo: p.campo, label: `Confirmar: ${label}`, critica: false, motivo: p.motivo });
    }
  }
  return resultado;
}

export function pendenciasModulo(m: ModuloFormValues): PendenciaEquipamento[] {
  const faltando = CAMPOS_MODULO.filter((c) => m[c.campo] == null).map((c) => ({ ...c, campo: String(c.campo) }));
  return comMotivo(faltando, m.pendencias, CAMPOS_MODULO);
}

export function pendenciasInversor(i: InversorFormValues): PendenciaEquipamento[] {
  const faltando: PendenciaEquipamento[] = CAMPOS_INVERSOR.filter((c) => i[c.campo] == null).map((c) => ({
    ...c,
    campo: String(c.campo),
  }));
  if (i.mppts.length === 0) faltando.push({ campo: "mppts", label: "MPPTs", critica: true });
  i.mppts.forEach((m, idx) => {
    const n = idx + 1;
    if (m.imaxA == null) faltando.push({ campo: `mppts.${idx}.imaxA`, label: `MPPT ${n}: corrente máx. de entrada`, critica: true });
    if (m.iscMaxA == null) faltando.push({ campo: `mppts.${idx}.iscMaxA`, label: `MPPT ${n}: Isc máx.`, critica: true });
    if (m.strings == null) faltando.push({ campo: `mppts.${idx}.strings`, label: `MPPT ${n}: nº de strings (entradas)`, critica: false });
  });
  for (const p of PROTECOES_INVERSOR) {
    if (i.protecoes[p] == null) faltando.push({ campo: `protecoes.${p}`, label: LABEL_PROTECAO[p], critica: false });
  }
  return comMotivo(faltando, i.pendencias, CAMPOS_INVERSOR);
}

export function podeSerUsado(pendencias: PendenciaEquipamento[]): boolean {
  return !pendencias.some((p) => p.critica);
}

// ---------------------------------------------------------------------------
// Conversão banco (snake_case) ↔ aplicação (camelCase)
// ---------------------------------------------------------------------------

type Linha = Record<string, unknown>;
const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));
const txt = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const bool = (v: unknown): boolean | null => (v == null ? null : Boolean(v));

function comunsDaLinha(l: Linha) {
  return {
    id: String(l.id),
    fabricante: String(l.fabricante ?? ""),
    modelo: String(l.modelo ?? ""),
    energisaFabricante: txt(l.energisa_fabricante),
    energisaModelo: txt(l.energisa_modelo),
    fonteTipo: (l.fonte_tipo as FonteEquipamento) ?? "datasheet",
    fonteDescricao: txt(l.fonte_descricao),
    fonteArquivoPath: txt(l.fonte_arquivo_path),
    fonteSha256: txt(l.fonte_sha256),
    pendencias: Array.isArray(l.pendencias) ? (l.pendencias as PendenciaManual[]) : [],
    observacoes: txt(l.observacoes),
    ativo: l.ativo !== false,
  };
}

function comunsParaLinha(v: ModuloFormValues | InversorFormValues) {
  return {
    fabricante: v.fabricante.trim(),
    modelo: v.modelo.trim(),
    energisa_fabricante: v.energisaFabricante || null,
    energisa_modelo: v.energisaModelo || null,
    fonte_tipo: v.fonteTipo,
    fonte_descricao: v.fonteDescricao || null,
    fonte_arquivo_path: v.fonteArquivoPath || null,
    fonte_sha256: v.fonteSha256 || null,
    pendencias: v.pendencias,
    observacoes: v.observacoes || null,
    ativo: v.ativo,
  };
}

export function moduloDaLinha(l: Linha): ModuloFormValues {
  return {
    ...comunsDaLinha(l),
    pmaxW: num(l.pmax_w),
    vocV: num(l.voc_v),
    vmpV: num(l.vmp_v),
    iscA: num(l.isc_a),
    impA: num(l.imp_a),
    coefVocPctC: num(l.coef_voc_pct_c),
    coefIscPctC: num(l.coef_isc_pct_c),
    coefPmaxPctC: num(l.coef_pmax_pct_c),
    tensaoMaxSistemaV: num(l.tensao_max_sistema_v),
    fusivelMaxA: num(l.fusivel_max_a),
    comprimentoMm: num(l.comprimento_mm),
    larguraMm: num(l.largura_mm),
    espessuraMm: num(l.espessura_mm),
    pesoKg: num(l.peso_kg),
    inmetroCodigo: txt(l.inmetro_codigo),
  };
}

export function moduloParaLinha(m: ModuloFormValues) {
  return {
    ...comunsParaLinha(m),
    pmax_w: m.pmaxW,
    voc_v: m.vocV,
    vmp_v: m.vmpV,
    isc_a: m.iscA,
    imp_a: m.impA,
    coef_voc_pct_c: m.coefVocPctC,
    coef_isc_pct_c: m.coefIscPctC,
    coef_pmax_pct_c: m.coefPmaxPctC,
    tensao_max_sistema_v: m.tensaoMaxSistemaV,
    fusivel_max_a: m.fusivelMaxA,
    comprimento_mm: m.comprimentoMm,
    largura_mm: m.larguraMm,
    espessura_mm: m.espessuraMm,
    peso_kg: m.pesoKg,
    inmetro_codigo: m.inmetroCodigo || null,
  };
}

export function inversorDaLinha(l: Linha): InversorFormValues {
  const protecoes = (l.protecoes ?? {}) as Record<string, unknown>;
  const mppts = Array.isArray(l.mppts) ? (l.mppts as Linha[]) : [];
  return {
    ...comunsDaLinha(l),
    potenciaCaW: num(l.potencia_ca_w),
    potenciaCaTensaoConexaoW: num(l.potencia_ca_tensao_conexao_w),
    potenciaCcMaxW: num(l.potencia_cc_max_w),
    relacaoCcCaMax: num(l.relacao_cc_ca_max),
    tensaoCcMaxV: num(l.tensao_cc_max_v),
    mpptMinV: num(l.mppt_min_v),
    mpptMaxV: num(l.mppt_max_v),
    tensaoPartidaV: num(l.tensao_partida_v),
    mppts: mppts.map((m) => ({ strings: num(m.strings), imaxA: num(m.imax_a), iscMaxA: num(m.isc_max_a) })),
    conexaoCa: (txt(l.conexao_ca) as ConexaoCa | null) ?? null,
    tensaoCaV: num(l.tensao_ca_v),
    correnteCaMaxA: num(l.corrente_ca_max_a),
    protecoes: {
      dpsCc: bool(protecoes.dps_cc),
      dpsCa: bool(protecoes.dps_ca),
      seccionadoraCc: bool(protecoes.seccionadora_cc),
      afci: bool(protecoes.afci),
      antiIlhamento: bool(protecoes.anti_ilhamento),
    },
    inmetroCertificado: bool(l.inmetro_certificado),
    inmetroRegistro: txt(l.inmetro_registro),
  };
}

export function inversorParaLinha(i: InversorFormValues) {
  return {
    ...comunsParaLinha(i),
    potencia_ca_w: i.potenciaCaW,
    potencia_ca_tensao_conexao_w: i.potenciaCaTensaoConexaoW,
    potencia_cc_max_w: i.potenciaCcMaxW,
    relacao_cc_ca_max: i.relacaoCcCaMax,
    tensao_cc_max_v: i.tensaoCcMaxV,
    mppt_min_v: i.mpptMinV,
    mppt_max_v: i.mpptMaxV,
    tensao_partida_v: i.tensaoPartidaV,
    mppts: i.mppts.map((m) => ({ strings: m.strings, imax_a: m.imaxA, isc_max_a: m.iscMaxA })),
    conexao_ca: i.conexaoCa,
    tensao_ca_v: i.tensaoCaV,
    corrente_ca_max_a: i.correnteCaMaxA,
    protecoes: {
      dps_cc: i.protecoes.dpsCc,
      dps_ca: i.protecoes.dpsCa,
      seccionadora_cc: i.protecoes.seccionadoraCc,
      afci: i.protecoes.afci,
      anti_ilhamento: i.protecoes.antiIlhamento,
    },
    inmetro_certificado: i.inmetroCertificado,
    inmetro_registro: i.inmetroRegistro || null,
  };
}

export function moduloVazio(): ModuloFormValues {
  return {
    fabricante: "",
    modelo: "",
    energisaFabricante: null,
    energisaModelo: null,
    fonteTipo: "datasheet",
    fonteDescricao: null,
    fonteArquivoPath: null,
    fonteSha256: null,
    pendencias: [],
    observacoes: null,
    ativo: true,
    pmaxW: null,
    vocV: null,
    vmpV: null,
    iscA: null,
    impA: null,
    coefVocPctC: null,
    coefIscPctC: null,
    coefPmaxPctC: null,
    tensaoMaxSistemaV: null,
    fusivelMaxA: null,
    comprimentoMm: null,
    larguraMm: null,
    espessuraMm: null,
    pesoKg: null,
    inmetroCodigo: null,
  };
}

export function inversorVazio(): InversorFormValues {
  return {
    fabricante: "",
    modelo: "",
    energisaFabricante: null,
    energisaModelo: null,
    fonteTipo: "datasheet",
    fonteDescricao: null,
    fonteArquivoPath: null,
    fonteSha256: null,
    pendencias: [],
    observacoes: null,
    ativo: true,
    potenciaCaW: null,
    potenciaCaTensaoConexaoW: null,
    potenciaCcMaxW: null,
    relacaoCcCaMax: null,
    tensaoCcMaxV: null,
    mpptMinV: null,
    mpptMaxV: null,
    tensaoPartidaV: null,
    mppts: [{ strings: null, imaxA: null, iscMaxA: null }],
    conexaoCa: null,
    tensaoCaV: null,
    correnteCaMaxA: null,
    protecoes: { dpsCc: null, dpsCa: null, seccionadoraCc: null, afci: null, antiIlhamento: null },
    inmetroCertificado: null,
    inmetroRegistro: null,
  };
}

export function nomeEquipamento(e: { fabricante: string; modelo: string }): string {
  return `${e.fabricante} ${e.modelo}`;
}
