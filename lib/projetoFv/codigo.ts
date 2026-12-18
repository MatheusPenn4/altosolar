/**
 * Código dos projetos FV: `PFV-{ano}-{sequencial com 4 dígitos}`, ex.: PFV-2026-0001.
 * Mesmo esquema das propostas (lib/domain/numeracao.ts), prefixo próprio.
 */
export function gerarCodigoProjetoFv(ano: number, ultimoSequencialDoAno: number): string {
  return `PFV-${ano}-${String(ultimoSequencialDoAno + 1).padStart(4, "0")}`;
}

export function sequencialDoCodigoProjetoFv(codigo: string): { ano: number; sequencial: number } | null {
  const m = codigo.match(/^PFV-(\d{4})-(\d{4,})$/);
  return m ? { ano: Number(m[1]), sequencial: Number(m[2]) } : null;
}

/** "R00", "R01"… */
export function rotuloRevisao(revisao: number): string {
  return `R${String(revisao).padStart(2, "0")}`;
}
