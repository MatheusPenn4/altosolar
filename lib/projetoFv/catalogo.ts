/**
 * Catálogo de equipamentos no formato que o editor de projeto e as
 * conferências de pendência usam.
 */
import {
  pendenciasInversor,
  pendenciasModulo,
  podeSerUsado,
  type InversorFormValues,
  type ModuloFormValues,
} from "./equipamentos";
import type { Catalogo } from "./pendencias";

export interface CatalogoCompleto {
  modulos: ModuloFormValues[];
  inversores: InversorFormValues[];
}

export function montarCatalogo({ modulos, inversores }: CatalogoCompleto): Catalogo {
  const c: Catalogo = new Map();
  for (const m of modulos) {
    if (!m.id) continue;
    c.set(m.id, {
      id: m.id,
      tipo: "modulo",
      nome: `${m.fabricante} ${m.modelo}`,
      ativo: m.ativo,
      bloqueado: !podeSerUsado(pendenciasModulo(m)),
      pmaxW: m.pmaxW,
    });
  }
  for (const i of inversores) {
    if (!i.id) continue;
    c.set(i.id, {
      id: i.id,
      tipo: "inversor",
      nome: `${i.fabricante} ${i.modelo}`,
      ativo: i.ativo,
      bloqueado: !podeSerUsado(pendenciasInversor(i)),
      mppts: i.mppts,
      conexaoCa: i.conexaoCa,
      potenciaCaW: i.potenciaCaW,
    });
  }
  return c;
}
