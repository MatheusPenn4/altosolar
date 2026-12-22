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
import { REGRAS_PADRAO, assinaturaEntradaCalculo, entradaCalculoSchema, resultadoCalculoSchema } from "../calculo";
import { hashEntrada, montarEntradaCalculo } from "../chamarMotor";
import { inversorDaLinha, moduloDaLinha } from "../equipamentos";
import { assinaturaDocumentoPrancha, codificarFaltas, decodificarFaltas, documentoPranchaSchema, montarDocumento, nomeArquivoRevisao } from "../prancha";
import { dadosProjetoSchema } from "../schema";

const PY = join(__dirname, "..", "..", "..", "api", "_projeto_fv");
const lerJson = (...partes: string[]) => JSON.parse(readFileSync(join(PY, ...partes), "utf8"));

describe("contrato com o motor Python", () => {
  it("assinatura do Zod igual à commitada (o pytest confere o pydantic contra o mesmo arquivo)", () => {
    expect(assinaturaEntradaCalculo()).toEqual(lerJson("contrato_assinatura.json"));
  });

  it("assinatura do documento da prancha igual à do pydantic", () => {
    expect(assinaturaDocumentoPrancha()).toEqual(lerJson("contrato_assinatura_documento.json"));
  });

  it("documento da prancha: lat/long a partir do UTM, data de Cuiabá e revisão", () => {
    const doc = montarDocumento("PFV-2026-0002", "R00", dadosProjetoSchema.parse(caso2), new Date("2026-12-22T02:30:00Z"));
    expect(documentoPranchaSchema.parse(doc)).toEqual(doc);
    expect(doc.dataEmissao).toBe("2026-12-21"); // 22h30 em Cuiabá
    expect(doc.latitude).toBeCloseTo(-14.89368, 4);
    expect(doc.longitude).toBeCloseTo(-57.67117, 4);
    const semCoordenadas = montarDocumento("X", null, { ...dadosProjetoSchema.parse(caso2), localizacao: { fuso: null, este: null, norte: null } });
    expect([semCoordenadas.latitude, semCoordenadas.longitude, semCoordenadas.revisao]).toEqual([null, null, null]);
    expect(documentoPranchaSchema.safeParse({ ...doc, revisao: "R1" }).success).toBe(false);
    expect(nomeArquivoRevisao("PROJETO_UFV_A_UC1.pdf", "R02")).toBe("PROJETO_UFV_A_UC1_R02.pdf");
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

  it("regras da proteção por string: padrão conservador quando faltam, e entram no hash", () => {
    const dados = dadosProjetoSchema.parse(caso2);
    const semRegras = entradaCalculoSchema.parse({ dados, equipamentos: catalogoEntrada });
    expect(semRegras.regras).toEqual({ protecaoStringCriterio: "isc_max", protecaoStringPolos: "ambos" });
    expect(dados.inversores[0].cabos.ccJuncaoMm2).toBeNull();
    const catalogo = { modulos: catalogoEntrada.modulos, inversores: catalogoEntrada.inversores } as Parameters<typeof montarEntradaCalculo>[1];
    const padrao = montarEntradaCalculo(dados, catalogo, REGRAS_PADRAO);
    const stc = montarEntradaCalculo(dados, catalogo, { ...REGRAS_PADRAO, protecaoStringCriterio: "isc_stc" });
    expect(hashEntrada(padrao)).not.toBe(hashEntrada(stc));
    expect(entradaCalculoSchema.safeParse({ ...padrao, regras: { protecaoStringPolos: "negativo" } }).success).toBe(false);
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


describe("faltas para emissão no cabeçalho da prévia", () => {
  it("ida e volta com acentos e travessão, só ASCII no cabeçalho", () => {
    const faltas = ["INV-1 – Proteções: DPS CA — Imax", "Padrão de entrada: nº de hastes de aterramento"];
    const cab = codificarFaltas(faltas);
    expect(/^[\x20-\x7e]*$/.test(cab)).toBe(true);
    expect(decodificarFaltas(cab)).toEqual(faltas);
  });
  it("valor ausente ou inválido vira lista vazia", () => {
    expect(decodificarFaltas(null)).toEqual([]);
    expect(decodificarFaltas("%E0%A4%A")).toEqual([]);
    expect(decodificarFaltas(encodeURIComponent('{"a":1}'))).toEqual([]);
  });
});
