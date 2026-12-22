/**
 * Modelos do Claude que podem ser escolhidos para ler os PDFs e o preço de
 * cada um (US$ por milhão de tokens, tabela de preços da Anthropic de
 * dezembro de 2026). O custo mostrado no painel é tokens × preço: uma
 * estimativa fiel à tabela, não a fatura da Anthropic.
 *
 * Para incluir um modelo, use o ID exato publicado pela Anthropic e o preço
 * dele. O botão "Testar conexão" confere na API se o ID existe.
 */

export interface PrecoModelo {
  id: string;
  nome: string;
  /** US$ por milhão de tokens de entrada. */
  entrada: number;
  /** US$ por milhão de tokens de saída (inclui o raciocínio do modelo). */
  saida: number;
  /** Alguns modelos cobram mais quando o pedido passa de um tamanho. */
  acima?: { tokensEntrada: number; entrada: number; saida: number };
  descricao: string;
}

export const MODELO_PADRAO = "claude-sonnet-5-6";

export const MODELOS_CLAUDE: PrecoModelo[] = [
  { id: "claude-sonnet-5-6", nome: "Claude Sonnet 5.6", entrada: 2, saida: 10, descricao: "Padrão: bom equilíbrio entre leitura e custo." },
  {
    id: "claude-haiku-5-5",
    nome: "Claude Haiku 5.5",
    entrada: 0.1,
    saida: 0.5,
    acima: { tokensEntrada: 100_000, entrada: 0.5, saida: 2.5 },
    descricao: "Mais barato e mais rápido; pode errar mais em formulários escaneados.",
  },
  { id: "claude-opus-5-6", nome: "Claude Opus 5.6", entrada: 4, saida: 20, descricao: "O mais capaz; o dobro do custo do Sonnet." },
  { id: "claude-sonnet-5-5", nome: "Claude Sonnet 5.5", entrada: 2, saida: 10, descricao: "Versão anterior do Sonnet." },
];

export function precoDoModelo(id: string): PrecoModelo | null {
  return MODELOS_CLAUDE.find((m) => m.id === id) ?? null;
}

export interface UsoTokens {
  /** Modelo que atendeu (o da tentativa). */
  modelo: string;
  entrada: number;
  saida: number;
}

/** Custo em US$ de uma ou mais tentativas; null se algum modelo não tem preço cadastrado. */
export function custoUsd(tentativas: UsoTokens[]): number | null {
  let total = 0;
  for (const t of tentativas) {
    const p = precoDoModelo(t.modelo);
    if (!p) return null;
    const faixa = p.acima && t.entrada > p.acima.tokensEntrada ? p.acima : p;
    total += (t.entrada * faixa.entrada + t.saida * faixa.saida) / 1_000_000;
  }
  return Math.round(total * 1_000_000) / 1_000_000;
}

/** "US$ 0,0312" (4 casas: as chamadas custam centavos). */
export function formatarUsd(valor: number | null): string {
  if (valor == null) return "preço não cadastrado";
  return `US$ ${valor.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
}
