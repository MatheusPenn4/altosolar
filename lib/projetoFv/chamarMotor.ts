/**
 * Chama o motor de cálculo em Python (`api/projeto-fv-calcular.py`).
 *
 * Mesmo padrão do gerador de propostas (`lib/proposalTemplate/chamarGerador.ts`):
 * HTTP entre funções da mesma implantação, autenticado pelo segredo
 * compartilhado `PROPOSAL_PDF_INTERNAL_SECRET`. Em desenvolvimento,
 * `PROJETO_FV_PY_URL` aponta para o servidor local (`npm run dev:python`),
 * porque `next dev` não executa funções Python. Só importar no servidor.
 */
import { createHash } from "node:crypto";
import { resolverUrlBaseInterna } from "@/lib/proposalTemplate/chamarGerador";
import type { CatalogoCompleto } from "./catalogo";
import { resultadoCalculoSchema, type EntradaCalculo, type RegrasCalculo, type ResultadoCalculo } from "./calculo";
import { ErroPrancha, respostaPranchaSchema, type DocumentoPrancha, type PranchaGerada } from "./prancha";
import type { DadosProjeto } from "./schema";

export type TipoErroMotor = "validacao" | "auth" | "interno" | "rede" | "metodo" | "formato" | "desconhecido";

export class ErroMotorCalculo extends Error {
  constructor(message: string, public readonly tipo: TipoErroMotor) {
    super(message);
    this.name = "ErroMotorCalculo";
  }
}

/**
 * Só os equipamentos usados no projeto (a cópia vai junto com o resultado) e as
 * regras ajustáveis de Configurações → Projeto FV. As regras entram no hash:
 * trocar uma regra deixa a verificação desatualizada.
 */
export function montarEntradaCalculo(dados: DadosProjeto, catalogo: CatalogoCompleto, regras: RegrasCalculo): EntradaCalculo {
  const idsInversores = new Set(dados.inversores.map((i) => i.equipamentoId).filter(Boolean));
  const idsModulos = new Set(
    dados.inversores.flatMap((i) => i.mppts.flatMap((m) => m.strings.map((s) => s.moduloId))).filter(Boolean),
  );
  return {
    dados,
    equipamentos: {
      modulos: catalogo.modulos.filter((m) => idsModulos.has(m.id ?? null)),
      inversores: catalogo.inversores.filter((i) => idsInversores.has(i.id ?? null)),
    },
    regras,
  };
}

/** Impressão digital da entrada: diz se a última verificação ainda vale para os dados atuais. */
export function hashEntrada(entrada: EntradaCalculo): string {
  return createHash("sha256").update(jsonEstavel(entrada)).digest("hex");
}

function jsonEstavel(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonEstavel).join(",")}]`;
  if (valor && typeof valor === "object") {
    const chaves = Object.keys(valor as Record<string, unknown>)
      .filter((k) => (valor as Record<string, unknown>)[k] !== undefined)
      .sort();
    return `{${chaves.map((k) => `${JSON.stringify(k)}:${jsonEstavel((valor as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

export function urlMotor(headers: Headers): string {
  const base = process.env.PROJETO_FV_PY_URL || resolverUrlBaseInterna(headers);
  return `${base.replace(/\/$/, "")}/api/projeto-fv-calcular`;
}

export async function chamarMotorCalculo(entrada: EntradaCalculo, url: string): Promise<ResultadoCalculo> {
  const segredo = process.env.PROPOSAL_PDF_INTERNAL_SECRET;
  if (!segredo) throw new ErroMotorCalculo("PROPOSAL_PDF_INTERNAL_SECRET não configurado no servidor.", "interno");

  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Internal-Secret": segredo },
      body: JSON.stringify({ entrada }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : "falha de rede";
    throw new ErroMotorCalculo(`Não foi possível contatar o motor de cálculo (${detalhe}).`, "rede");
  }

  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok || !corpo?.sucesso) {
    throw new ErroMotorCalculo(corpo?.erro ?? `Falha no cálculo (HTTP ${resposta.status}).`, corpo?.tipo ?? "desconhecido");
  }
  const lido = resultadoCalculoSchema.safeParse(corpo.resultado);
  if (!lido.success) {
    throw new ErroMotorCalculo("O motor de cálculo devolveu um formato inesperado.", "formato");
  }
  return lido.data;
}

// ---------------------------------------------------------------------------
// Prancha (api/projeto-fv-gerar-pdf.py)
// ---------------------------------------------------------------------------

export function urlGeradorPrancha(headers: Headers): string {
  const base = process.env.PROJETO_FV_PY_URL || resolverUrlBaseInterna(headers);
  return `${base.replace(/\/$/, "")}/api/projeto-fv-gerar-pdf`;
}

export async function chamarGeradorPrancha(entrada: EntradaCalculo, documento: DocumentoPrancha, url: string): Promise<PranchaGerada> {
  const segredo = process.env.PROPOSAL_PDF_INTERNAL_SECRET;
  if (!segredo) throw new ErroPrancha("PROPOSAL_PDF_INTERNAL_SECRET não configurado no servidor.", "interno");

  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Internal-Secret": segredo },
      body: JSON.stringify({ entrada, documento }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (erro) {
    const detalhe = erro instanceof Error ? erro.message : "falha de rede";
    throw new ErroPrancha(`Não foi possível contatar o gerador da prancha (${detalhe}).`, "rede");
  }

  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok || !corpo?.sucesso) {
    throw new ErroPrancha(corpo?.erro ?? `Falha ao gerar a prancha (HTTP ${resposta.status}).`, corpo?.tipo ?? "desconhecido");
  }
  const lido = respostaPranchaSchema.safeParse(corpo);
  if (!lido.success) throw new ErroPrancha("O gerador da prancha devolveu um formato inesperado.", "formato");
  const pdf = Buffer.from(lido.data.pdfBase64, "base64");
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-" || createHash("sha256").update(pdf).digest("hex") !== lido.data.sha256) {
    throw new ErroPrancha("O PDF recebido do gerador está corrompido.", "formato");
  }
  const { sha256, tamanhoBytes, folhas, nomeArquivo, versaoGerador, resultado, faltasEmissao } = lido.data;
  return { pdf, sha256, tamanhoBytes, folhas, nomeArquivo, versaoGerador, resultado, faltasEmissao };
}
