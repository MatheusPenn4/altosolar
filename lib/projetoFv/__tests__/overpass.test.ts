import { afterEach, describe, expect, it, vi } from "vitest";
import { cantosDoMapa, consultaOverpass, mPorMm, mercator, raioConsultaM } from "../croqui";
import { viasDoNavegadorSchema } from "../croquiNavegador";
import { buscarMapaEstatico, obterVias, viasEmCache } from "../croquiServidor";
import { ErroOverpass, SERVIDORES_OVERPASS, consultarOverpass, interpretarOverpass, type TentativaOverpass } from "../overpass";

const LAT = -15.548775;
const LON = -56.051688;
const VIA = { type: "way", tags: { highway: "residential", name: "Rua A" }, geometry: [{ lat: LAT, lon: LON - 0.001 }, { lat: LAT, lon: LON + 0.001 }] };
const ok = () => new Response(JSON.stringify({ elements: [VIA] }));
const rapido = { esperaMs: 0 };

function simular(...respostas: (() => Response | Promise<Response>)[]) {
  const chamadas: string[] = [];
  let i = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    chamadas.push(new URL(url).host);
    return respostas[Math.min(i++, respostas.length - 1)]();
  });
  return chamadas;
}

/** pv_mapa_cache em memória, compartilhado entre "usuários" (só os métodos usados). */
function tabela() {
  const linhas: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const cliente = () => ({
    from: () => {
      const filtros: ((l: Record<string, any>) => boolean)[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      const lidas = () => linhas.filter((l) => filtros.every((f) => f(l)));
      const q = {
        select: () => q,
        gte: (c: string, v: number) => (filtros.push((l) => l[c] >= v), q),
        lte: (c: string, v: number) => (filtros.push((l) => l[c] <= v), q),
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), q),
        order: () => q,
        limit: async () => ({ data: lidas(), error: null }),
        maybeSingle: async () => ({ data: lidas()[0] ?? null, error: null }),
        upsert: async (l: Record<string, unknown>) => {
          const i = linhas.findIndex((x) => x.chave === l.chave);
          // como o Supabase: float8 volta com 15 algarismos
          const nova = { ...l, lat: Number(Number(l.lat).toPrecision(15)), lon: Number(Number(l.lon).toPrecision(15)) };
          if (i >= 0) linhas[i] = { ...linhas[i], ...nova };
          else linhas.push({ id: String(linhas.length), ...nova });
          return { error: null };
        },
      };
      return q;
    },
  });
  return { linhas, cliente: () => cliente() as unknown as Parameters<typeof obterVias>[0] };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Overpass: servidores e novas tentativas", () => {
  it("tenta na ordem, duas vezes cada, e registra cada tentativa", async () => {
    const chamadas = simular(() => new Response("<html>busy</html>", { status: 504 }));
    const registro: TentativaOverpass[] = [];
    await expect(consultarOverpass(LAT, LON, 900, { ...rapido, registrar: (t) => registro.push(t) })).rejects.toBeInstanceOf(ErroOverpass);
    const [a, b, c] = ["overpass-api.de", "overpass.kumi.systems", "overpass.private.coffee"];
    expect(chamadas).toEqual([a, a, b, b, c, c]);
    expect(registro).toHaveLength(6);
    expect(registro[1]).toMatchObject({ servidor: a, tentativa: 2, status: 504, erro: "busy" });
  });

  it("a segunda tentativa resolve; o próximo servidor também", async () => {
    let chamadas = simular(() => new Response("", { status: 504 }), ok);
    expect((await consultarOverpass(LAT, LON, 900, rapido)).servidor).toBe("overpass-api.de");
    expect(chamadas).toHaveLength(2);
    chamadas = simular(() => Promise.reject(new TypeError("fetch failed")), () => Promise.reject(new TypeError("fetch failed")), ok);
    expect((await consultarOverpass(LAT, LON, 900, rapido)).servidor).toBe("overpass.kumi.systems");
  });

  it("limite de uso ou bloqueio (429, 406) não insiste no mesmo servidor", async () => {
    const chamadas = simular(() => new Response("", { status: 429 }), () => new Response("", { status: 406 }), ok);
    expect((await consultarOverpass(LAT, LON, 900, rapido)).servidor).toBe("overpass.private.coffee");
    expect(chamadas).toHaveLength(3);
  });

  it("respeita o tempo total", async () => {
    const chamadas = simular(ok);
    await expect(consultarOverpass(LAT, LON, 900, { orcamentoMs: 500 })).rejects.toBeInstanceOf(ErroOverpass);
    expect(chamadas).toHaveLength(0);
  });

  it("HTTP 200 com erro dentro é falha, não área sem vias", () => {
    // resposta real de kumi/private.coffee em 22/12/2026
    const html = `<?xml version="1.0"?><html><body><p>The data included</p><p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base </p></body></html>`;
    expect(interpretarOverpass(html)).toEqual({ erro: expect.stringContaining("runtime error: open64") });
    expect(interpretarOverpass(JSON.stringify({ elements: [], remark: "runtime error: Query timed out" }))).toEqual({ erro: expect.stringContaining("timed out") });
    expect(interpretarOverpass(JSON.stringify({ elements: [] }))).toEqual({ vias: [] });
  });

  it("a consulta pede só vias e cursos d'água", () => {
    expect(consultaOverpass(LAT, LON, 900).match(/way\["(\w+)"/g)).toEqual(['way["highway"', 'way["waterway"']);
  });
});

describe("cache das vias", () => {
  it("o arredondamento do banco não impede o reaproveitamento, em nenhum zoom", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const [lat, lon] = [-15.626835274023248, -56.01737446545536];
    const via = { ...VIA, geometry: [{ lat, lon }, { lat: lat + 0.001, lon }] };
    for (const zoom of [14, 15, 16, 17, 18]) {
      const t = tabela();
      simular(() => new Response(JSON.stringify({ elements: [via] })));
      await obterVias(t.cliente(), lat, lon, zoom);
      expect(t.linhas[0].lat).not.toBe(lat);
      expect(await viasEmCache(t.cliente(), lat, lon, zoom)).not.toBeNull();
    }
  });

  it("uma busca serve a outro usuário, nos zooms 16, 17 e 18, sem nova consulta", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const t = tabela();
    const chamadas = simular(ok);
    expect((await obterVias(t.cliente(), LAT, LON, 17)).origem).toBe("overpass");
    expect(chamadas).toHaveLength(1);
    for (const zoom of [16, 17, 18]) {
      const r = await obterVias(t.cliente(), LAT, LON, zoom); // outro cliente = outro usuário
      expect(r.origem).toBe("cache");
      expect(r.vias).toHaveLength(1);
    }
    expect(chamadas).toHaveLength(1);
    // zoom 15 mostra uma área maior que a buscada
    expect(await viasEmCache(t.cliente(), LAT, LON, 15)).toBeNull();
  });

  it("busca feita no zoom 15 serve a todos os zooms mais próximos e a um ponto vizinho", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const t = tabela();
    simular(ok);
    await obterVias(t.cliente(), LAT, LON, 15);
    for (const zoom of [15, 16, 17, 18]) expect(await viasEmCache(t.cliente(), LAT, LON, zoom)).not.toBeNull();
    expect(await viasEmCache(t.cliente(), LAT + 0.004, LON, 16)).not.toBeNull();
  });

  it("falha não é gravada, e cache vazio não impede nova busca", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const t = tabela();
    simular(() => new Response("", { status: 504 }));
    await expect(obterVias(t.cliente(), LAT, LON, 16, rapido)).rejects.toBeInstanceOf(ErroOverpass);
    expect(t.linhas).toHaveLength(0);
    t.linhas.push({ id: "v", chave: "v", lat: LAT, lon: LON, raio_m: 1500, vias: [], consultado_em: "2026-12-01" });
    simular(ok);
    expect((await obterVias(t.cliente(), LAT, LON, 16, rapido)).vias).toHaveLength(1);
  });

  it("log de cada tentativa: servidor, status, tempo e erro", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    simular(() => new Response("cheio", { status: 504 }));
    await obterVias(tabela().cliente(), LAT, LON, 16, rapido).catch(() => {});
    expect(erro).toHaveBeenCalledTimes(6);
    expect(erro.mock.calls[0][0]).toMatch(/^\[croqui-vias\] servidor=overpass-api\.de tentativa=1 status=504 tempo=\d+ms erro="cheio"$/);
  });
});

describe("vias enviadas pelo navegador", () => {
  const raio = raioConsultaM(16, LAT);
  const via = { classe: "residential", nome: "Rua A", pontos: [[LAT, LON], [LAT + 0.001, LON]] };
  const valido = (v: unknown) => viasDoNavegadorSchema(LAT, LON, raio).safeParse(v).success;

  it("aceita o resultado da mesma consulta", async () => {
    // rodovia longa: sai da área e é cortada antes do envio
    const longa = { type: "way", tags: { highway: "primary", ref: "MT-339" }, geometry: [{ lat: LAT, lon: LON - 2 }, { lat: LAT, lon: LON + 2 }] };
    simular(() => new Response(JSON.stringify({ elements: [VIA, longa] })));
    const { vias, servidor } = await consultarOverpass(LAT, LON, raio);
    expect(vias).toHaveLength(2);
    expect(valido({ servidor, vias })).toBe(true);
  });

  it("recusa servidor, classe, formato e pontos fora da área", () => {
    const servidor = new URL(SERVIDORES_OVERPASS[0]).host;
    expect(valido({ servidor, vias: [via] })).toBe(true);
    expect(valido({ servidor: "exemplo.com", vias: [via] })).toBe(false);
    expect(valido({ servidor, vias: [{ ...via, classe: "<script>" }] })).toBe(false);
    expect(valido({ servidor, vias: [{ ...via, nome: "x".repeat(201) }] })).toBe(false);
    expect(valido({ servidor, vias: [{ ...via, pontos: [[LAT, LON], [LAT + 1, LON]] }] })).toBe(false);
    expect(valido({ servidor, vias: [{ ...via, extra: 1 }] })).toBe(false);
    expect(valido(null)).toBe(false);
  });
});

describe("mapa estático", () => {
  it("cantos da área: mesma proporção da moldura, ponto no centro", () => {
    const c = cantosDoMapa(LAT, LON, 16);
    const [x0, y0] = mercator(c.sul, c.oeste);
    const [x1, y1] = mercator(c.norte, c.leste);
    expect((x1 - x0) / mPorMm(16)).toBeCloseTo(133, 6);
    expect((y1 - y0) / mPorMm(16)).toBeCloseTo(116, 6);
    expect((c.oeste + c.leste) / 2).toBeCloseTo(LON, 9);
  });

  it("a chave não aparece no log nem no erro", async () => {
    vi.stubEnv("GEOAPIFY_API_KEY", "segredo-123");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    simular(() => new Response("{}", { status: 401, headers: { "content-type": "application/json" } }));
    const e = await buscarMapaEstatico(LAT, LON, 16).catch((x) => x);
    expect(String(e) + JSON.stringify(log.mock.calls)).not.toContain("segredo-123");
  });
});
