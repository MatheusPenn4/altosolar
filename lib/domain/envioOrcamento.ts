/**
 * A Vercel recusa pedidos acima de ~4,5 MB antes de chegarem ao servidor.
 * O limite deixa folga para o restante do formulário.
 */
export const TAMANHO_MAXIMO_LEITURA_BYTES = 4.4 * 1024 * 1024 - 100_000;

/** Mensagem quando a resposta não veio do painel (JSON), e sim da hospedagem. */
export function mensagemRespostaInvalida(status: number): string {
  if (status === 413) return "O arquivo é grande demais para enviar. Reduza o PDF ou preencha manualmente.";
  if (status === 504) return "A leitura demorou demais e foi interrompida. Tente novamente ou preencha manualmente.";
  if (status === 401 || status === 403) return "Sua sessão expirou. Entre de novo no painel.";
  return "O servidor não respondeu como esperado. Tente novamente ou preencha manualmente.";
}
