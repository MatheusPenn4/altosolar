import { describe, expect, it } from "vitest";
import {
  CROQUI_ALTURA_MM,
  CROQUI_LARGURA_MM,
  MAPA_ALTURA_PX,
  MAPA_LARGURA_PX,
  consultaOverpass,
  larguraViaMm,
  lerRespostaOverpass,
  mPorMm,
  mercator,
  mercatorInverso,
  raioConsultaM,
  raioNecessarioM,
  recortarPolilinha,
  rotuloVia,
  simplificar,
  viasParaPrancha,
} from "../croqui";
import { croquiPranchaSchema } from "../prancha";
import { lerDadosProjeto } from "../schema";

const LAT = -14.89368;
const LON = -57.67117;

describe("croqui: geometria", () => {
  it("mapa da tela com 4 px por mm da área da prancha", () => {
    expect([MAPA_LARGURA_PX, MAPA_ALTURA_PX]).toEqual([532, 464]);
    expect([CROQUI_LARGURA_MM, CROQUI_ALTURA_MM]).toEqual([133, 116]);
  });

  it("Mercator ida e volta", () => {
    const [x, y] = mercator(LAT, LON);
    const [la, lo] = mercatorInverso(x, y);
    expect(la).toBeCloseTo(LAT, 9);
    expect(lo).toBeCloseTo(LON, 9);
  });

  it("escala igual à do gerador Python (m de Mercator por mm)", () => {
    // mesmo valor de prancha/secoes/croqui.py: m_por_mm(16)
    expect(mPorMm(16)).toBeCloseTo(9.554628535647032, 9);
    expect(mPorMm(15)).toBeCloseTo(2 * mPorMm(16), 9);
  });

  it("raio da consulta: igual nos zooms 16 a 18 (uma busca serve aos três), maior quando o zoom pede", () => {
    expect(raioConsultaM(16, LAT)).toBe(900);
    // de norte a sul de MT
    for (const lat of [-7.5, LAT, -15.55, -18]) for (const z of [17, 18]) expect(raioConsultaM(z, lat)).toBe(raioConsultaM(16, lat));
    expect(raioNecessarioM(15, LAT)).toBe(1800);
    expect(raioConsultaM(14, LAT)).toBe(3600);
  });

  it("largura das vias segue a classe e o zoom", () => {
    expect(larguraViaMm("primary", 15, LAT)).toBeCloseTo(2.3, 5); // mínimo da classe
    expect(larguraViaMm("primary", 18, LAT)).toBeGreaterThan(5);
    expect(larguraViaMm("corrego", 18, LAT)).toBe(0.45);
  });
});

describe("croqui: Overpass", () => {
  it("consulta com raio, ponto, vias e cursos d'água", () => {
    const q = consultaOverpass(LAT, LON, 1500);
    expect(q).toContain("[bbox:-14.907246,-57.685113,-14.880114,-57.657227]");
    expect(q).toContain('["waterway"~"^(river|stream|canal)$"]');
    expect(q).toContain("out tags geom;");
  });

  it("nome: sigla da rodovia ou nome da via", () => {
    expect(rotuloVia({ highway: "primary", ref: "MT 339", name: "Rodovia Pedro Paulo" })).toBe("MT-339");
    expect(rotuloVia({ highway: "trunk", ref: "BR-070;BR-364" })).toBe("BR-070");
    expect(rotuloVia({ highway: "residential", name: " Rua Jacarandá Rosa " })).toBe("Rua Jacarandá Rosa");
    expect(rotuloVia({ highway: "track" })).toBeNull();
  });

  it("lê a resposta e descarta o que não é via", () => {
    const vias = lerRespostaOverpass({
      elements: [
        { type: "way", tags: { highway: "primary", ref: "MT-339" }, geometry: [{ lat: -14.9, lon: -57.7 }, { lat: -14.8912345678, lon: -57.6 }] },
        { type: "way", tags: { waterway: "stream", name: "Córrego Fundo" }, geometry: [{ lat: -14.9, lon: -57.7 }, null, { lat: -14.8, lon: -57.6 }] },
        { type: "way", tags: { building: "yes" }, geometry: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }] },
        { type: "way", tags: { highway: "track" }, geometry: [{ lat: 0, lon: 0 }] },
        { type: "node", tags: { highway: "stop" } },
      ],
    });
    expect(vias).toEqual([
      { classe: "primary", nome: "MT-339", pontos: [[-14.9, -57.7], [-14.891235, -57.6]] },
      { classe: "corrego", nome: "Córrego Fundo", pontos: [[-14.9, -57.7], [-14.8, -57.6]] },
    ]);
    expect(() => lerRespostaOverpass("<html>erro</html>")).toThrow();
  });
});

describe("croqui: recorte e simplificação", () => {
  it("recorta a polilinha em pedaços dentro do retângulo", () => {
    const pedacos = recortarPolilinha(
      [
        [-20, 0],
        [0, 0],
        [0, 20],
        [5, 20],
        [5, 5],
      ],
      -10,
      -10,
      10,
      10,
    );
    expect(pedacos).toEqual([
      [
        [-10, 0],
        [0, 0],
        [0, 10],
      ],
      [
        [5, 10],
        [5, 5],
      ],
    ]);
  });

  it("Douglas–Peucker tira pontos quase alinhados", () => {
    expect(
      simplificar(
        [
          [0, 0],
          [5, 0.05],
          [10, 0],
          [10, 10],
        ],
        0.1,
      ),
    ).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
  });

  it("vias para a prancha: só o que aparece na moldura, sem vias de serviço em zoom baixo", () => {
    const longe = { classe: "residential", nome: "Longe", pontos: [[LAT + 0.2, LON], [LAT + 0.21, LON]] };
    const cruza = { classe: "primary", nome: "MT-339", pontos: [[LAT - 0.05, LON - 0.05], [LAT + 0.05, LON + 0.05]] };
    const servico = { classe: "service", nome: null, pontos: [[LAT, LON], [LAT + 0.001, LON]] };
    const v15 = viasParaPrancha([longe, cruza, servico], LAT, LON, 15);
    expect(v15.map((v) => v.nome)).toEqual(["MT-339"]);
    // recortada: os pontos ficam perto do centro (moldura + 6 mm de folga)
    const [x0, y0] = mercator(LAT, LON);
    for (const [la, lo] of v15[0].pontos) {
      const [x, y] = mercator(la, lo);
      expect(Math.abs(x - x0) / mPorMm(15)).toBeLessThanOrEqual(CROQUI_LARGURA_MM / 2 + 6 + 0.01);
      expect(Math.abs(y - y0) / mPorMm(15)).toBeLessThanOrEqual(CROQUI_ALTURA_MM / 2 + 6 + 0.01);
    }
    expect(viasParaPrancha([servico], LAT, LON, 17)).toHaveLength(1);
  });

  it("o croqui montado passa no schema do documento", () => {
    const vias = viasParaPrancha([{ classe: "primary", nome: "MT-339", pontos: [[LAT - 0.01, LON], [LAT + 0.01, LON]] }], LAT, LON, 16);
    const croqui = { modo: "desenho", zoom: 16, vias, imagemBase64: null, imagemTipo: null, imagemRotacao: null, credito: "© colaboradores do OpenStreetMap" };
    expect(croquiPranchaSchema.parse(croqui)).toEqual(croqui);
  });
});

describe("croqui nos dados do projeto", () => {
  it("projetos salvos antes da Fase 4 ganham o padrão (desenho, zoom 16)", () => {
    const { dados } = lerDadosProjeto({ versao: 1 });
    expect(dados.croqui).toEqual({ modo: "desenho", zoom: 16, imagemPath: null, imagemRotacao: null });
  });
});
