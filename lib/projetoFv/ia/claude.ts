/**
 * Chamada ao Claude (Anthropic) para ler um PDF ou uma foto e devolver os
 * dados no formato do esquema. Só roda no servidor: a chave vem de
 * ANTHROPIC_API_KEY e nunca vai para o navegador nem para o log.
 *
 * - Resposta estruturada (output_config.format): o modelo só pode responder no
 *   formato do esquema; mesmo assim a resposta é validada de novo com o Zod.
 * - Com o Claude Sonnet 5.6, se o filtro de segurança recusar o pedido, a
 *   própria API repete no Claude Sonnet 5.5 (mesmo preço) — parâmetro
 *   `fallbacks`. Os tokens de todas as tentativas entram no custo.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type * as z from "zod";
import { custoUsd, type UsoTokens } from "./precos";
import { ESFORCO_PADRAO, type EsforcoIa } from "./limites";

export type MimeArquivoIA = "application/pdf" | "image/png" | "image/jpeg" | "image/webp";

export type CategoriaErroClaude = "sem_chave" | "credencial" | "quota" | "modelo" | "entrada_invalida" | "recusa" | "transitorio" | "parsing" | "desconhecido";

export interface UsoChamada {
  tentativas: UsoTokens[];
  tokensEntrada: number;
  tokensSaida: number;
  custoUsd: number | null;
}

export type ResultadoClaude<T> =
  | { ok: true; dados: T; modelo: string; uso: UsoChamada; duracaoMs: number }
  | {
      ok: false;
      /** Mensagem para o usuário (sem detalhe técnico). */
      erro: string;
      categoria: CategoriaErroClaude;
      codigoHttp: number | null;
      /** Mensagem sanitizada para o log (sem a chave e sem o documento). */
      mensagemLog: string;
      modelo: string;
      uso: UsoChamada;
      duracaoMs: number;
    };

const MENSAGENS: Record<CategoriaErroClaude, string> = {
  sem_chave: "A leitura com IA não está configurada no servidor (falta a chave da Anthropic).",
  credencial: "A chave da Anthropic foi recusada. Confira a variável ANTHROPIC_API_KEY na Vercel.",
  quota: "A Anthropic recusou por limite de uso ou de crédito. Tente mais tarde ou confira o saldo no Claude Console.",
  modelo: "O modelo configurado não foi encontrado na Anthropic. Confira em Configurações → Inteligência Artificial.",
  entrada_invalida: "A Anthropic não aceitou este arquivo. Confira se o PDF abre normalmente e tem menos de 100 páginas.",
  recusa: "O modelo não leu este documento (recusa do filtro de segurança). Preencha à mão.",
  transitorio: "A Anthropic está indisponível ou demorou demais. Tente de novo em alguns minutos.",
  parsing: "A IA não conseguiu devolver os dados num formato válido. Tente de novo ou preencha à mão.",
  desconhecido: "Não foi possível ler o documento agora. Tente de novo em alguns minutos.",
};

/** Modelos que, ao serem recusados, podem ser repetidos noutro modelo de mesmo preço. */
const FALLBACK: Record<string, string> = { "claude-sonnet-5-6": "claude-sonnet-5-5" };
const BETA_FALLBACK = "server-side-fallback-2026-07-01";

export function chaveAnthropicConfigurada(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

function sanitizar(mensagem: string): string {
  return mensagem
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, "[chave removida]")
    .replace(/[A-Za-z0-9_-]{40,}/g, "[valor longo removido]")
    .slice(0, 500);
}

function classificar(erro: unknown): { categoria: CategoriaErroClaude; codigoHttp: number | null; mensagem: string } {
  if (erro instanceof Anthropic.APIConnectionTimeoutError) return { categoria: "transitorio", codigoHttp: null, mensagem: "timeout" };
  if (erro instanceof Anthropic.APIConnectionError) return { categoria: "transitorio", codigoHttp: null, mensagem: sanitizar(erro.message) };
  if (erro instanceof Anthropic.APIError) {
    const s = erro.status ?? null;
    const mensagem = sanitizar(erro.message);
    if (s === 401 || s === 403) return { categoria: "credencial", codigoHttp: s, mensagem };
    if (s === 404) return { categoria: "modelo", codigoHttp: s, mensagem };
    if (s === 402 || s === 429) return { categoria: "quota", codigoHttp: s, mensagem };
    if (s === 400 || s === 413 || s === 422) return { categoria: "entrada_invalida", codigoHttp: s, mensagem };
    if (s != null && s >= 500) return { categoria: "transitorio", codigoHttp: s, mensagem };
    return { categoria: "desconhecido", codigoHttp: s, mensagem };
  }
  return { categoria: "desconhecido", codigoHttp: null, mensagem: sanitizar(erro instanceof Error ? erro.message : String(erro)) };
}

function somarUso(tentativas: UsoTokens[]): UsoChamada {
  return {
    tentativas,
    tokensEntrada: tentativas.reduce((s, t) => s + t.entrada, 0),
    tokensSaida: tentativas.reduce((s, t) => s + t.saida, 0),
    custoUsd: tentativas.length ? custoUsd(tentativas) : 0,
  };
}

/** Tokens de cada tentativa feita dentro de uma chamada (com fallback são duas). */
function usoDaResposta(msg: Anthropic.Beta.BetaMessage, modeloPedido: string): UsoTokens[] {
  const iteracoes = msg.usage.iterations ?? [];
  const porTentativa: UsoTokens[] = [];
  for (const it of iteracoes) {
    if (it.type !== "message" && it.type !== "fallback_message") continue;
    porTentativa.push({
      modelo: String(it.model ?? msg.model ?? modeloPedido),
      entrada: (it.input_tokens ?? 0) + (it.cache_creation_input_tokens ?? 0) + (it.cache_read_input_tokens ?? 0),
      saida: it.output_tokens ?? 0,
    });
  }
  if (porTentativa.length) return porTentativa;
  const u = msg.usage;
  return [
    {
      modelo: String(msg.model ?? modeloPedido),
      entrada: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      saida: u.output_tokens ?? 0,
    },
  ];
}

const MAX_TOKENS_POR_ESFORCO: Record<EsforcoIa, number> = { low: 16_000, medium: 24_000, high: 32_000 };

export interface OpcoesExtracao<T> {
  modelo: string;
  arquivo: { bytes: Buffer; mime: MimeArquivoIA };
  instrucoes: string;
  esquema: z.ZodType<T>;
  /** Prazo total (ms) — a rota da Vercel tem limite de duração. */
  prazoMs: number;
  /** Esforço de raciocínio (Configurações → Inteligência Artificial). Padrão: baixo. */
  esforco?: EsforcoIa;
  /** Só para testes: um cliente falso no lugar do SDK real. */
  cliente?: Pick<Anthropic, "beta">;
}

export async function extrairComClaude<T>(op: OpcoesExtracao<T>): Promise<ResultadoClaude<T>> {
  const inicio = Date.now();
  const tentativas: UsoTokens[] = [];
  const falha = (categoria: CategoriaErroClaude, codigoHttp: number | null, mensagemLog: string): ResultadoClaude<T> => ({
    ok: false,
    erro: MENSAGENS[categoria],
    categoria,
    codigoHttp,
    mensagemLog,
    modelo: op.modelo,
    uso: somarUso(tentativas),
    duracaoMs: Date.now() - inicio,
  });

  if (!op.cliente && !chaveAnthropicConfigurada()) return falha("sem_chave", null, "ANTHROPIC_API_KEY ausente");

  const cliente = op.cliente ?? new Anthropic({ maxRetries: 0 });
  const formato = zodOutputFormat(op.esquema as z.ZodType);
  const dados64 = op.arquivo.bytes.toString("base64");
  const blocoArquivo: Anthropic.Beta.BetaContentBlockParam =
    op.arquivo.mime === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: dados64 } }
      : { type: "image", source: { type: "base64", media_type: op.arquivo.mime, data: dados64 } };
  const fallback = FALLBACK[op.modelo];

  // "schema_enforcement_failed" é raro e uma segunda tentativa costuma passar.
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const restante = op.prazoMs - (Date.now() - inicio);
    if (restante < 5_000) return falha("transitorio", null, "sem tempo para nova tentativa");

    let msg: Anthropic.Beta.BetaMessage;
    try {
      msg = await cliente.beta.messages.create(
        {
          model: op.modelo,
          // O raciocínio conta em max_tokens: com esforço maior sobra espaço para a resposta.
          max_tokens: MAX_TOKENS_POR_ESFORCO[op.esforco ?? ESFORCO_PADRAO],
          system: op.instrucoes,
          messages: [{ role: "user", content: [blocoArquivo, { type: "text", text: "Leia o documento anexado e devolva os dados no formato pedido." }] }],
          // Extração de dados: esforço baixo (padrão) responde rápido e gasta menos tokens de raciocínio;
          // dá para subir em Configurações → Inteligência Artificial se a leitura vier fraca.
          output_config: { effort: op.esforco ?? ESFORCO_PADRAO, format: { type: "json_schema", schema: formato.schema } },
          ...(fallback ? { betas: [BETA_FALLBACK], fallbacks: [{ model: fallback }] } : {}),
        },
        { timeout: restante }
      );
    } catch (erro) {
      const c = classificar(erro);
      return falha(c.categoria, c.codigoHttp, c.mensagem);
    }

    tentativas.push(...usoDaResposta(msg, op.modelo));
    const motivo = msg.stop_reason as string | null;
    if (motivo === "schema_enforcement_failed" && tentativa === 1) continue;
    if (motivo === "refusal") return falha("recusa", null, `recusa (${msg.stop_details?.category ?? "sem categoria"})`);
    if (motivo === "max_tokens") return falha("parsing", null, "resposta cortada (max_tokens)");
    if (motivo !== "end_turn") return falha("parsing", null, `stop_reason=${motivo}`);

    const texto = msg.content
      .filter((c): c is Anthropic.Beta.BetaTextBlock => c.type === "text")
      .map((c) => c.text)
      .join("");
    let json: unknown;
    try {
      json = JSON.parse(texto);
    } catch {
      return falha("parsing", null, "resposta não é JSON");
    }
    const validado = op.esquema.safeParse(json);
    if (!validado.success) return falha("parsing", null, sanitizar(`schema: ${validado.error.issues[0]?.message ?? ""}`));
    return { ok: true, dados: validado.data, modelo: String(msg.model ?? op.modelo), uso: somarUso(tentativas), duracaoMs: Date.now() - inicio };
  }
  return falha("parsing", null, "schema_enforcement_failed duas vezes");
}

/**
 * Confere a chave e o ID do modelo sem gastar tokens (consulta a lista de
 * modelos da Anthropic).
 */
/**
 * Testar conexão: lê a lista de modelos da Anthropic disponíveis para a chave
 * (sem gastar tokens) e confere se o modelo configurado — e o reserva, quando
 * houver — aparece nela.
 */
export async function testarConexaoClaude(
  modelo: string,
  cliente?: Pick<Anthropic, "models">
): Promise<{ ok: boolean; mensagem: string; categoria: CategoriaErroClaude | null; codigoHttp: number | null; nomeModelo?: string }> {
  if (!cliente && !chaveAnthropicConfigurada())
    return { ok: false, mensagem: MENSAGENS.sem_chave, categoria: "sem_chave", codigoHttp: null };
  try {
    const c = cliente ?? new Anthropic({ maxRetries: 1, timeout: 15_000 });
    const lista: { id: string; display_name: string }[] = [];
    for await (const m of c.models.list({ limit: 100 })) {
      lista.push({ id: m.id, display_name: m.display_name });
      if (lista.length >= 1000) break;
    }
    const achado = lista.find((m) => m.id === modelo);
    if (!achado)
      return {
        ok: false,
        mensagem: `Chave aceita, mas o modelo ${modelo} não aparece na lista de modelos da Anthropic para esta chave (${lista.length} modelos na lista). Confira o ID.`,
        categoria: "modelo",
        codigoHttp: null,
      };
    const reserva = FALLBACK[modelo];
    const txtReserva = reserva
      ? lista.some((m) => m.id === reserva)
        ? ` O modelo reserva ${reserva} também aparece.`
        : ` Atenção: o modelo reserva ${reserva} não aparece na lista.`
      : "";
    return {
      ok: true,
      mensagem: `Conexão funcionando. ${achado.id} (${achado.display_name}) aparece na lista de modelos da Anthropic (${lista.length} modelos para esta chave).${txtReserva}`,
      categoria: null,
      codigoHttp: null,
      nomeModelo: achado.display_name,
    };
  } catch (erro) {
    const cl = classificar(erro);
    return { ok: false, mensagem: MENSAGENS[cl.categoria], categoria: cl.categoria, codigoHttp: cl.codigoHttp };
  }
}
