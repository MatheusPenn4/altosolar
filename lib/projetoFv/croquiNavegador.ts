/** Formato das vias que o navegador envia para o cache (busca de reserva na Overpass). */
import { z } from "zod";
import { caixaDoRaio, classeValida } from "./croqui";
import { HOSTS_OVERPASS } from "./overpass";

/** Abaixo do limite de 4,5 MB da Vercel. */
export const TAMANHO_MAX_VIAS = 3_000_000;
const MAX_VIAS = 10_000;
const MAX_PONTOS_POR_VIA = 5_000;

export function viasDoNavegadorSchema(lat: number, lon: number, raioM: number) {
  const c = caixaDoRaio(lat, lon, raioM);
  const f = 1e-5; // arredondamento
  return z
    .object({
      servidor: z.enum(HOSTS_OVERPASS as [string, ...string[]]),
      vias: z
        .array(
          z
            .object({
              classe: z.string().refine(classeValida, "classe desconhecida"),
              nome: z.string().max(200).nullable(),
              pontos: z
                .array(z.tuple([z.number().min(c.sul - f).max(c.norte + f), z.number().min(c.oeste - f).max(c.leste + f)]))
                .min(2)
                .max(MAX_PONTOS_POR_VIA),
            })
            .strict(),
        )
        .max(MAX_VIAS),
    })
    .strict();
}
