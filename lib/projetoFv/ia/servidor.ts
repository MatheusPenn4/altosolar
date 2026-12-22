/**
 * Importar de PDF com IA — parte que só roda no servidor: liga/desliga,
 * modelo configurado, validação do arquivo e registro de uso no log que já
 * existe (ai_events).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { chaveAnthropicConfigurada, type CategoriaErroClaude, type MimeArquivoIA, type UsoChamada } from "./claude";
import { ESFORCO_PADRAO, esforcoValido, type EsforcoIa } from "./limites";
import { MODELO_PADRAO } from "./precos";

export interface ConfigImportacaoIa {
  /** A migration 0012 foi aplicada (as colunas existem). */
  migrationAplicada: boolean;
  /** Chave liga/desliga em Configurações → Projeto FV. */
  ativa: boolean;
  modelo: string;
  /** Esforço de raciocínio na leitura (padrão: baixo). */
  esforco: EsforcoIa;
  /** ANTHROPIC_API_KEY existe no servidor (o valor nunca sai daqui). */
  chaveConfigurada: boolean;
  /** O botão "Importar de PDF" aparece. */
  disponivel: boolean;
}

export async function lerConfigImportacaoIa(supabase: SupabaseClient): Promise<ConfigImportacaoIa> {
  const chaveConfigurada = chaveAnthropicConfigurada();
  const { data, error } = await supabase.from("pv_configuracoes").select("ia_importacao_ativa, ia_modelo, ia_esforco").maybeSingle();
  if (error || !data)
    return { migrationAplicada: false, ativa: false, modelo: MODELO_PADRAO, esforco: ESFORCO_PADRAO, chaveConfigurada, disponivel: false };
  const ativa = data.ia_importacao_ativa === true;
  const modelo = typeof data.ia_modelo === "string" && data.ia_modelo.trim() ? data.ia_modelo.trim() : MODELO_PADRAO;
  return { migrationAplicada: true, ativa, modelo, esforco: esforcoValido(data.ia_esforco), chaveConfigurada, disponivel: ativa && chaveConfigurada };
}

export { MENSAGEM_ARQUIVO_GRANDE, PRAZO_IA_MS, TAMANHO_MAXIMO_IMPORTACAO } from "./limites";

const ASSINATURAS: { mime: MimeArquivoIA; ext: string; confere: (b: Buffer) => boolean }[] = [
  { mime: "application/pdf", ext: "pdf", confere: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mime: "image/png", ext: "png", confere: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", ext: "jpg", confere: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/webp", ext: "webp", confere: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
];

/** Tipo real do arquivo pelo conteúdo (não pela extensão). */
export function tipoDoArquivo(bytes: Buffer): { mime: MimeArquivoIA; ext: string } | null {
  const t = ASSINATURAS.find((a) => a.confere(bytes));
  return t ? { mime: t.mime, ext: t.ext } : null;
}

export type OperacaoImportacao = "pv_importar_projeto" | "pv_importar_modulo" | "pv_importar_inversor";

export interface RegistroUsoIa {
  operacao: OperacaoImportacao | "testar_conexao";
  modelo: string;
  resultado: "sucesso" | "erro";
  categoriaErro?: CategoriaErroClaude | null;
  codigoHttp?: number | null;
  /** Já sanitizada: sem a chave e sem o conteúdo do documento. */
  mensagem?: string | null;
  duracaoMs: number;
  uso?: UsoChamada | null;
  camposExtraidos?: string[] | null;
  arquivoSha256?: string | null;
  userId: string | null;
}

/**
 * Grava a chamada no log de IA (ai_events), com tokens e custo. Se o log
 * falhar, a importação continua (só fica o aviso no log do servidor).
 */
export async function registrarUsoIa(supabase: SupabaseClient, r: RegistroUsoIa): Promise<void> {
  const { error } = await supabase.from("ai_events").insert({
    provider: "anthropic",
    modelo: r.modelo,
    operacao: r.operacao,
    resultado: r.resultado,
    categoria_erro: r.categoriaErro ?? null,
    codigo_http: r.codigoHttp ?? null,
    mensagem: r.mensagem ?? null,
    duracao_ms: r.duracaoMs,
    tentativa: r.uso ? r.uso.tentativas.length || null : null,
    user_id: r.userId,
    tokens_entrada: r.uso ? r.uso.tokensEntrada : null,
    tokens_saida: r.uso ? r.uso.tokensSaida : null,
    custo_usd: r.uso ? r.uso.custoUsd : null,
    campos_extraidos: r.camposExtraidos ?? null,
    arquivo_sha256: r.arquivoSha256 ?? null,
  });
  if (error) console.error("[ia projeto-fv] falha ao registrar uso:", error.message);
}
