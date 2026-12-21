/**
 * Contrato com o motor de cálculo em Python (api/_projeto_fv).
 *
 * O pytest confere o mesmo `contrato_assinatura.json` do lado do pydantic e
 * grava as saídas de referência que este arquivo valida com o schema Zod.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalogoEntrada from "../__fixtures__/catalogo-entrada.json";
import catalogoSeed from "../__fixtures__/catalogo-seed.json";
import caso1 from "../__fixtures__/caso1-ampliacao-growatt-hypontech.json";
import caso2 from "../__fixtures__/caso2-ampliacao-tres-solis.json";
import { assinaturaEntradaCalculo, entradaCalculoSchema, resultadoCalculoSchema } from "../calculo";
import { inversorDaLinha, moduloDaLinha } from "../equipamentos";

const PY = join(__dirname, "..", "..", "..", "api", "_projeto_fv");
const lerJson = (...partes: string[]) => JSON.parse(readFileSync(join(PY, ...partes), "utf8"));

describe("contrato com o motor Python", () => {
  it("assinatura do Zod igual à commitada (o pytest confere o pydantic contra o mesmo arquivo)", () => {
    expect(assinaturaEntradaCalculo()).toEqual(lerJson("contrato_assinatura.json"));
  });

  it("catalogo-entrada.json é a conversão do pré-cadastro que o servidor envia ao motor", () => {
    expect({
      modulos: catalogoSeed.modulos.map((l) => moduloDaLinha(l)),
      inversores: catalogoSeed.inversores.map((l) => inversorDaLinha(l)),
    }).toEqual(catalogoEntrada);
  });

  it.each([
    ["caso1", caso1],
    ["caso2", caso2],
  ])("entrada do %s é válida no Zod", (_nome, dados) => {
    expect(entradaCalculoSchema.safeParse({ dados, equipamentos: catalogoEntrada }).success).toBe(true);
  });

  it.each(["caso1", "caso2"])("saída de referência do %s segue resultadoCalculoSchema", (caso) => {
    const saida = lerJson("tests", "saidas", `${caso}.json`);
    const r = resultadoCalculoSchema.strict().safeParse(saida);
    expect(r.error?.issues ?? []).toEqual([]);
    // Sem campos a mais em nenhum nível relevante (o Zod descarta chaves extras em silêncio).
    expect(Object.keys(saida.inversores[0]).sort()).toEqual(
      Object.keys(resultadoCalculoSchema.shape.inversores.element.shape).sort(),
    );
    expect(Object.keys(saida.inversores[0].mppts[0].strings[0]).sort()).toEqual(
      Object.keys(resultadoCalculoSchema.shape.inversores.element.shape.mppts.element.shape.strings.element.shape).sort(),
    );
  });
});
