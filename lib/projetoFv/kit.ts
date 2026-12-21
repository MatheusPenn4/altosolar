/**
 * Kit padrão de proteções (Configurações → Projeto FV, só administradores).
 *
 * São os valores que o cálculo NÃO sugere (DPS e capacidade de interrupção) e
 * as tensões de catálogo. Preenchem os campos vazios dos inversores NOVOS;
 * os existentes ficam com o que o usuário informar.
 */
import { z } from "zod";
import type { InversorProjeto, ProtecoesInversor } from "./schema";

const valor = z.number().finite().positive().nullable();

export const kitProtecoesSchema = z.object({
  disjuntorCcVcc: valor,
  dpsCcUcpvV: valor,
  dpsCcInKa: valor,
  dpsCcImaxKa: valor,
  disjuntorCaKa: valor,
  dpsCaUcV: valor,
  dpsCaInKa: valor,
  dpsCaImaxKa: valor,
});
export type KitProtecoes = z.infer<typeof kitProtecoesSchema>;
export type ChaveKit = keyof KitProtecoes;

export const CAMPOS_KIT: { chave: ChaveKit; label: string; unidade: string; grupo: "String box (CC)" | "Quadro CA (QDCA)" }[] = [
  { chave: "disjuntorCcVcc", label: "Tensão do disjuntor CC", unidade: "Vcc", grupo: "String box (CC)" },
  { chave: "dpsCcUcpvV", label: "DPS CC — Ucpv", unidade: "V", grupo: "String box (CC)" },
  { chave: "dpsCcInKa", label: "DPS CC — In", unidade: "kA", grupo: "String box (CC)" },
  { chave: "dpsCcImaxKa", label: "DPS CC — Imax", unidade: "kA", grupo: "String box (CC)" },
  { chave: "disjuntorCaKa", label: "Capacidade de interrupção do disjuntor CA", unidade: "kA", grupo: "Quadro CA (QDCA)" },
  { chave: "dpsCaUcV", label: "DPS CA — Uc", unidade: "V", grupo: "Quadro CA (QDCA)" },
  { chave: "dpsCaInKa", label: "DPS CA — In", unidade: "kA", grupo: "Quadro CA (QDCA)" },
  { chave: "dpsCaImaxKa", label: "DPS CA — Imax", unidade: "kA", grupo: "Quadro CA (QDCA)" },
];

export const KIT_VAZIO: KitProtecoes = Object.fromEntries(CAMPOS_KIT.map((c) => [c.chave, null])) as KitProtecoes;

/** Lê o jsonb do banco; chave ausente ou inválida vira null (sem valor no kit). */
export function lerKitProtecoes(bruto: unknown): KitProtecoes {
  const obj = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const kit = { ...KIT_VAZIO };
  for (const { chave } of CAMPOS_KIT) {
    const r = valor.safeParse(obj[chave] ?? null);
    kit[chave] = r.success ? r.data : null;
  }
  return kit;
}

/** Preenche só os campos vazios. Não muda o que o usuário já informou. */
export function aplicarKit(protecoes: ProtecoesInversor, kit: KitProtecoes | null): ProtecoesInversor {
  if (!kit) return protecoes;
  const saida = { ...protecoes };
  for (const { chave } of CAMPOS_KIT) {
    if (saida[chave] == null && kit[chave] != null) saida[chave] = kit[chave];
  }
  return saida;
}

/** O kit só vale para inversores novos. */
export function aplicarKitSeNovo(inv: InversorProjeto, kit: KitProtecoes | null): void {
  if (inv.status === "novo") inv.protecoes = aplicarKit(inv.protecoes, kit);
}
