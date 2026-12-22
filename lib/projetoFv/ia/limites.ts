/**
 * Limites do "Importar de PDF" usados no servidor e no navegador.
 *
 * A Vercel recusa requisições com mais de 4,5 MB antes de chegarem ao código;
 * o limite aqui fica um pouco abaixo para a mensagem ser a nossa.
 */
export const TAMANHO_MAXIMO_IMPORTACAO = 4 * 1024 * 1024;

export const MENSAGEM_ARQUIVO_GRANDE =
  "Arquivo maior que 4 MB. Reduza o PDF (por exemplo, salvando de novo com qualidade menor) " +
  "ou envie só as páginas de especificação (dados técnicos) e tente de novo.";

/** Esforço de raciocínio do Claude na leitura. Mais alto: lê melhor, demora e custa mais. */
export const ESFORCOS_IA = ["low", "medium", "high"] as const;
export type EsforcoIa = (typeof ESFORCOS_IA)[number];
export const ESFORCO_PADRAO: EsforcoIa = "low";

export const LABEL_ESFORCO: Record<EsforcoIa, string> = {
  low: "Baixo (padrão) – mais rápido e barato",
  medium: "Médio – para leituras que vieram incompletas",
  high: "Alto – documentos difíceis (mais lento, custa mais)",
};

export function esforcoValido(v: unknown): EsforcoIa {
  return (ESFORCOS_IA as readonly string[]).includes(v as string) ? (v as EsforcoIa) : ESFORCO_PADRAO;
}

/**
 * Tempo da função na Vercel (Fluid compute permite até 300 s) e o prazo dado à
 * Anthropic, com folga para o upload, o registro do uso e a resposta.
 */
export const TEMPO_MAXIMO_ROTA_S = 120;
export const PRAZO_IA_MS = 110_000;
