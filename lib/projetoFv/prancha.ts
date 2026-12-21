/**
 * Prancha A1: contrato com o gerador Python (`api/projeto-fv-gerar-pdf.py`).
 *
 * O Node monta a entrada (a mesma do cálculo) e os dados do documento
 * (código, revisão, data e latitude/longitude calculadas aqui a partir das
 * coordenadas UTM); o Python calcula e desenha. A assinatura de
 * `documentoPranchaSchema` é conferida contra o pydantic pelos dois lados
 * (`contrato_assinatura_documento.json`).
 */
import { z } from "zod";
import { assinaturaDoSchema, resultadoCalculoSchema, type ResultadoCalculo } from "./calculo";
import { utmParaLatLon } from "./geo";
import type { DadosProjeto } from "./schema";

export const documentoPranchaSchema = z
  .object({
    codigo: z.string(),
    /** null = prévia (sem revisão). */
    revisao: z.string().regex(/^R\d{2}$/).nullable(),
    dataEmissao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    latitude: z.number().finite().min(-90).max(90).nullable(),
    longitude: z.number().finite().min(-180).max(180).nullable(),
  })
  .strict();

export type DocumentoPrancha = z.infer<typeof documentoPranchaSchema>;

export function assinaturaDocumentoPrancha(): string[] {
  return assinaturaDoSchema(z.toJSONSchema(documentoPranchaSchema, { io: "input" }) as Parameters<typeof assinaturaDoSchema>[0]);
}

/** Data de hoje no fuso de Cuiabá (AAAA-MM-DD). */
export function hojeCuiaba(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Cuiaba", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

export function montarDocumento(codigo: string, revisao: string | null, dados: DadosProjeto, agora = new Date()): DocumentoPrancha {
  const { fuso, este, norte } = dados.localizacao;
  let latitude: number | null = null;
  let longitude: number | null = null;
  if (fuso != null && este != null && norte != null) {
    const p = utmParaLatLon(fuso, este, norte);
    if (Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180) {
      latitude = p.lat;
      longitude = p.lon;
    }
  }
  return { codigo, revisao, dataEmissao: hojeCuiaba(agora), latitude, longitude };
}

export const respostaPranchaSchema = z.object({
  sucesso: z.literal(true),
  pdfBase64: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  tamanhoBytes: z.number().int().positive(),
  folhas: z.number().int().positive(),
  nomeArquivo: z.string().min(1),
  versaoGerador: z.string(),
  resultado: resultadoCalculoSchema,
});

export interface PranchaGerada {
  pdf: Buffer;
  sha256: string;
  tamanhoBytes: number;
  folhas: number;
  nomeArquivo: string;
  versaoGerador: string;
  resultado: ResultadoCalculo;
}

export type TipoErroPrancha =
  | "validacao"
  | "auth"
  | "interno"
  | "rede"
  | "metodo"
  | "formato"
  | "nao_suportado"
  | "dados_incompletos"
  | "desconhecido";

/** Status HTTP de cada tipo de erro do gerador (o resto é 500). */
export const STATUS_ERRO_PRANCHA: Record<string, number> = { validacao: 422, nao_suportado: 422, dados_incompletos: 422, rede: 502 };

export class ErroPrancha extends Error {
  constructor(message: string, public readonly tipo: TipoErroPrancha) {
    super(message);
    this.name = "ErroPrancha";
  }
}

/** Nome do PDF de uma revisão emitida: PROJETO_UFV_X_UC1.pdf → PROJETO_UFV_X_UC1_R00.pdf. */
export function nomeArquivoRevisao(nomeArquivo: string, revisao: string): string {
  return nomeArquivo.replace(/\.pdf$/i, "") + `_${revisao}.pdf`;
}

/** Verificações que não estão OK (vão para `pv_projeto_revisoes.alertas`). */
export function alertasDoResultado(resultado: ResultadoCalculo) {
  return resultado.verificacoes.filter((v) => v.status !== "ok");
}
