/**
 * Importar de PDF com IA — conversões e conferências (sem rede: a chamada ao
 * Claude é simulada).
 */
import { describe, expect, it } from "vitest";
import { conexaoDe, montarImportacaoInversor, montarImportacaoModulo } from "../ia/equipamento";
import { extrairComClaude, testarConexaoClaude } from "../ia/claude";
import { MENSAGEM_ARQUIVO_GRANDE, esforcoValido } from "../ia/limites";
import { extracaoModuloSchema, type ExtracaoInversor, type ExtracaoModulo, type ExtracaoProjeto } from "../ia/esquemas";
import { conferirDocumento, localizarEquipamento, montarImportacaoProjeto, type EquipamentoParaImportar } from "../ia/projeto";
import { custoUsd, formatarUsd } from "../ia/precos";
import { inversorVazio, moduloVazio } from "../equipamentos";
import { dadosIniciais } from "../schema";

const vazio = { modulos: [], inversores: [] };

/** Leitura do formulário da Energisa no estilo do caso Rosilene (seção 6.4). */
function rosilene(): ExtracaoProjeto {
  return {
    tipoDocumento: "formularios_energisa",
    uc: {
      numeroUc: "837.043.017-93",
      classe: "RESIDENCIAL",
      titular: "CLIENTE TESTE DA SILVA",
      cpfCnpj: "52998224725",
      logradouro: "Rua Jacaranda Rosa, Quadra 10",
      numero: "7",
      bairro: "Jardim dos Ipes",
      municipio: "Cuiabá",
      uf: "mt",
      cep: "78088570",
      email: null,
      telefone: null,
    },
    localizacao: {
      fuso: "21K",
      coordenadas: [
        { rotulo: "Latitude (X)", valor: 605330 },
        { rotulo: "Longitude (Y)", valor: 8272098 },
      ],
    },
    padrao: {
      tipoConexao: "bifasico",
      tensaoV: "220",
      disjuntorGeralA: 63,
      tipoRamal: "aereo",
      bitolaFaseMm2: 10,
      bitolaNeutroMm2: 10,
      bitolaTerraMm2: 6,
      numeroHastes: 1,
      montagem: null,
      potenciaDisponibilizadaKw: null,
      potenciaInstaladaUcKw: 13.42,
    },
    geracao: {
      potenciaTotalDeclaradaKwp: 21.42,
      existente: {
        modulos: [{ fabricante: "254 - JINKO", modelo: "1930 - JKM470N-60HL4-V", quantidade: 18, potenciaUnitaria: 0.47, unidadePotencia: "kWp", subtotalKw: 8.46, areaM2: 0 }],
        inversores: [{ fabricante: "30 - GROWATT", modelo: "654 - MIN 8000TL-X(E)", quantidade: 1, potenciaUnitaria: 8, unidadePotencia: "kW", subtotal: 8, tensaoNominalV: 220 }],
      },
      nova: {
        modulos: [{ fabricante: "250 - DAH", modelo: "2290 - DHN-66Z16-DG610W", quantidade: 22, potenciaUnitaria: 0.61, unidadePotencia: "kWp", subtotalKw: 13.42, areaM2: 0 }],
        inversores: [{ fabricante: "354 - HYPONTECH", modelo: "1385 - HPS-10500T", quantidade: 1, potenciaUnitaria: 10500, unidadePotencia: "kW", subtotal: 10500, tensaoNominalV: 220 }],
      },
    },
    cargas: {
      itens: [
        { descricao: "Ar condicionado", quantidade: 3, potenciaUnitariaW: 1500, potenciaTotalKw: 4.5, fatorDemanda: 1, demandaKw: 4.5 },
        { descricao: "Chuveiro", quantidade: 2, potenciaUnitariaW: 3075, potenciaTotalKw: 6.15, fatorDemanda: 1, demandaKw: 6.15 },
      ],
      totalInstaladoKw: 10.65,
      demandaTotalKw: 10.65,
    },
    beneficiarias: {
      modalidade: "Geração compartilhada",
      itens: [{ uc: "49.078.017-08", titular: "CLIENTE TESTE DA SILVA", cpfCnpj: "529.982.247-25", percentual: 100 }],
    },
    divergencias: [],
    observacoes: "",
  };
}

const CATALOGO: EquipamentoParaImportar[] = [
  { id: "m-jinko", tipo: "modulo", fabricante: "Jinko", modelo: "JKM470N-60HL4-V", energisaModelo: null, ativo: true },
  { id: "m-dah", tipo: "modulo", fabricante: "DAH Solar", modelo: "DHN-66Z16/DG-610W", energisaModelo: "2290 - DHN-66Z16-DG610W", ativo: true },
  { id: "i-growatt", tipo: "inversor", fabricante: "Growatt", modelo: "MIN 8000TL-X", energisaModelo: null, ativo: true, mppts: [{}, {}], conexaoCa: "mono_ff" },
];

describe("conferências do formulário (seção 6.4)", () => {
  const textos = conferirDocumento(rosilene()).map((a) => a.texto);
  const tem = (trecho: string) => expect(textos.some((t) => t.includes(trecho)), `faltou: ${trecho}\n${textos.join("\n")}`).toBe(true);

  it("geração declarada diferente da soma dos módulos", () => tem("Potência de geração declarada: 21,42 kWp. A soma dos módulos dá 21,88 kWp (8,46 existentes + 13,42 novos)"));
  it("inversor em kW com valor de W", () => tem('"10.500 kW" deve ser 10.500 W (10,5 kW)'));
  it("área 0 m²", () => tem("área do arranjo está como 0 m²"));
  it("terra menor que a fase", () => tem("Terra de 6 mm² com fase de 10 mm²"));
  it("potência instalada da UC × relação de cargas", () => tem("Potência instalada da UC: 13,42 kW no formulário de orçamento, 10,65 kW na relação de cargas"));
  it("compartilhada com o mesmo CPF", () => tem("o caso seria autoconsumo remoto"));
  it("rótulos de coordenada trocados", () => {
    tem("605.330 está rotulada “Latitude (X)”, mas pelo valor é a Este");
    tem("8.272.098 está rotulada “Longitude (Y)”, mas pelo valor é a Norte");
  });

  it("documento coerente não gera erro", () => {
    const ok = rosilene();
    ok.geracao.potenciaTotalDeclaradaKwp = 21.88;
    ok.geracao.nova.inversores[0] = { ...ok.geracao.nova.inversores[0], potenciaUnitaria: 10.5, subtotal: 10.5 };
    ok.geracao.existente.modulos[0].areaM2 = 40;
    ok.geracao.nova.modulos[0].areaM2 = 60;
    ok.padrao.bitolaTerraMm2 = 10;
    ok.padrao.potenciaInstaladaUcKw = 10.65;
    ok.beneficiarias.modalidade = "Autoconsumo remoto";
    ok.localizacao.coordenadas = [
      { rotulo: "X", valor: 605330 },
      { rotulo: "Y", valor: 8272098 },
    ];
    expect(conferirDocumento(ok)).toEqual([]);
  });

  it("soma de linha e total de cargas errados", () => {
    const e = rosilene();
    e.cargas.itens[0].potenciaTotalKw = 45;
    e.cargas.totalInstaladoKw = 11;
    const t = conferirDocumento(e).map((a) => a.texto);
    expect(t.some((x) => x.includes("3 × 1.500 W = 4,5 kW, mas o documento diz 45 kW"))).toBe(true);
    expect(t.some((x) => x.includes("o total instalado diz 11 kW, mas a soma das linhas dá 10,65 kW"))).toBe(true);
  });
});

describe("sugestões para o projeto", () => {
  it("preenche um projeto vazio e marca os campos por padrão", () => {
    const dados = dadosIniciais();
    const imp = montarImportacaoProjeto(rosilene(), dados, CATALOGO, null);
    const c = Object.fromEntries(imp.campos.map((x) => [x.chave, x]));
    expect(c["uc.cpfCnpj"].novo).toBe("529.982.247-25");
    expect(c["uc.cep"].novo).toBe("78088-570");
    expect(c["uc.uf"].novo).toBe("MT");
    expect(c["localizacao.fuso"].novo).toBe("21");
    expect(c["localizacao.este"].novo).toBe("605.330");
    expect(c["localizacao.norte"].novo).toBe("8.272.098");
    expect(c["padrao.disjuntorGeralA"].novo).toBe("63 A");
    expect(c["padrao.montagem"].novo).toBeNull();
    expect(c["padrao.montagem"].aplicar).toBeUndefined();
    expect(c["uc.email"].novo).toBeNull();
    expect(c["tipo"].novo).toBe("Ampliação");
    expect(imp.campos.filter((x) => x.novo != null).every((x) => x.marcadoPorPadrao)).toBe(true);

    for (const x of imp.campos) if (x.marcadoPorPadrao) x.aplicar?.(dados);
    expect(dados.uc.classe).toBe("residencial");
    expect(dados.localizacao).toEqual({ fuso: 21, este: 605330, norte: 8272098 });
    expect(dados.padrao.ligacao).toBe("bifasica");
    expect(dados.padrao.aterramento).toEqual({ hastes: 1, bitolaMm2: 6 });
    expect(dados.tipo).toBe("ampliacao");
    // A Modalidade é copiada como está escrita; o alerta avisa que o caso seria autoconsumo remoto.
    expect(dados.beneficiarias.modalidade).toBe("geracao_compartilhada");
    expect(dados.cargas.itens).toHaveLength(2);
    // Só o Growatt existe no cadastro: entra como existente, com 2 MPPTs vazios e ligação F-F.
    expect(dados.inversores).toHaveLength(1);
    expect(dados.inversores[0]).toMatchObject({ status: "existente", equipamentoId: "i-growatt", fases: ["F1", "F2"] });
    expect(dados.inversores[0].mppts).toEqual([{ strings: [] }, { strings: [] }]);
    const textos = imp.alertas.map((a) => a.texto);
    expect(textos.some((t) => t.includes("HYPONTECH HPS-10500T” não está no cadastro"))).toBe(true);
    expect(textos.some((t) => t.includes("DAH DHN-66Z16-DG610W” → no cadastro: DAH Solar DHN-66Z16/DG-610W"))).toBe(true);
  });

  it("não marca por padrão o que sobrescreve valor já preenchido", () => {
    const dados = dadosIniciais();
    dados.padrao.disjuntorGeralA = 80;
    dados.uc.titular = "CLIENTE TESTE DA SILVA";
    const c = Object.fromEntries(montarImportacaoProjeto(rosilene(), dados, CATALOGO, null).campos.map((x) => [x.chave, x]));
    expect(c["padrao.disjuntorGeralA"]).toMatchObject({ atual: "80 A", novo: "63 A", marcadoPorPadrao: false });
    expect(c["uc.titular"].marcadoPorPadrao).toBe(true);
  });

  it("localiza equipamento pelo código Energisa, pelo modelo ou por modelo parecido", () => {
    expect(localizarEquipamento("modulo", "250 - DAH", "2290 - DHN-66Z16-DG610W", CATALOGO)?.id).toBe("m-dah");
    expect(localizarEquipamento("modulo", "JINKO", "1930 - JKM470N-60HL4-V", CATALOGO)?.id).toBe("m-jinko");
    expect(localizarEquipamento("inversor", "30 - GROWATT", "654 - MIN 8000TL-X(E)", CATALOGO)?.id).toBe("i-growatt");
    expect(localizarEquipamento("inversor", "SOLIS", "S6-GR1P8K", CATALOGO)).toBeNull();
  });

  it("projeto novo quando só há geração nova", () => {
    const e = rosilene();
    e.geracao.existente = vazio;
    const c = montarImportacaoProjeto(e, dadosIniciais(), CATALOGO, null).campos.find((x) => x.chave === "tipo");
    expect(c?.novo).toBe("Projeto novo");
  });
});

describe("datasheets e plaquetas", () => {
  const modulo: ExtracaoModulo = {
    fabricante: "Jinko Solar",
    variantes: [
      { modelo: "JKM465N-60HL4-V", pmaxW: 465, vocV: 41.5, vmpV: 34.6, iscA: 14.1, impA: 13.44 },
      { modelo: "JKM470N-60HL4-V", pmaxW: 470, vocV: 41.7, vmpV: 34.8, iscA: 14.17, impA: 13.51 },
    ],
    coeficientes: { voc: -0.25, isc: 0.046, pmax: -0.29, unidade: "%/°C" },
    tensaoMaxSistemaV: 1500,
    fusivelMaxA: 30,
    dimensoesMm: { comprimento: 1903, largura: 1134, espessura: 30 },
    pesoKg: 22,
    divergencias: [],
    observacoes: "",
  };

  it("módulo: aplica a variante escolhida e não gera alerta quando coerente", () => {
    const r = montarImportacaoModulo(modulo, 1, moduloVazio());
    expect(r.alertas).toEqual([]);
    let f = moduloVazio();
    for (const c of r.campos) if (c.marcadoPorPadrao && c.aplicar) f = c.aplicar(f);
    expect(f).toMatchObject({ fabricante: "Jinko Solar", modelo: "JKM470N-60HL4-V", pmaxW: 470, vocV: 41.7, coefVocPctC: -0.25, tensaoMaxSistemaV: 1500, pesoKg: 22 });
  });

  it("módulo: coeficiente em mV/°C não é convertido; Vmp ≥ Voc é alertado", () => {
    const m = structuredClone(modulo);
    m.coeficientes.unidade = "mV/°C";
    m.variantes[0].vmpV = 45;
    const r = montarImportacaoModulo(m, 0, moduloVazio());
    expect(r.campos.find((c) => c.campo === "coefVocPctC")?.novo).toBeNull();
    expect(r.alertas.map((a) => a.texto).join("\n")).toMatch(/mV\/°C[\s\S]*Vmp maior ou igual ao Voc/);
  });

  const inversor: ExtracaoInversor = {
    fabricante: "Solis",
    variantes: [
      {
        modelo: "S6-GR1P8K",
        potenciaCaNominal: 8,
        potenciaCaMaxima: 8.8,
        potenciaCcMaxima: 12,
        unidadePotencia: "kW",
        tensaoCcMaxV: 600,
        mpptMinV: 90,
        mpptMaxV: 520,
        tensaoPartidaV: 120,
        mppts: [
          { strings: 1, correnteEntradaMaxA: 16, iscMaxA: 22 },
          { strings: 1, correnteEntradaMaxA: 16, iscMaxA: 22 },
        ],
        saidaCa: "monofasica",
        tensaoCaV: "220/230",
        correnteCaMaxA: 40,
      },
    ],
    protecoes: { dpsCc: true, dpsCa: true, seccionadoraCc: true, afci: null, antiIlhamento: true },
    divergencias: [],
    observacoes: "",
  };

  it("inversor: kW vira W no código, monofásico 220 V vira F-F", () => {
    const r = montarImportacaoInversor(inversor, 0, inversorVazio());
    let f = inversorVazio();
    for (const c of r.campos) if (c.marcadoPorPadrao && c.aplicar) f = c.aplicar(f);
    expect(f).toMatchObject({ potenciaCaW: 8000, potenciaCcMaxW: 12000, mpptMinV: 90, conexaoCa: "mono_ff", tensaoCaV: 220, correnteCaMaxA: 40 });
    expect(f.mppts).toEqual([
      { strings: 1, imaxA: 16, iscMaxA: 22 },
      { strings: 1, imaxA: 16, iscMaxA: 22 },
    ]);
    expect(f.protecoes).toMatchObject({ dpsCc: true, afci: null });
    expect(r.alertas.map((a) => a.texto).join("\n")).toContain("“220/230”: foi usado 220 V");
  });

  it("conexão CA", () => {
    expect(conexaoDe("trifasica", "380")).toBe("trifasico");
    expect(conexaoDe("monofasica", "127")).toBe("mono_fn");
    expect(conexaoDe("monofasica", "230")).toBe("mono_ff");
    expect(conexaoDe("monofasica", null)).toBeNull();
  });
});

describe("custo", () => {
  it("soma as tentativas pelo preço de cada modelo", () => {
    expect(custoUsd([{ modelo: "claude-sonnet-5-6", entrada: 10_000, saida: 2_000 }])).toBeCloseTo(0.04, 6);
    expect(
      custoUsd([
        { modelo: "claude-sonnet-5-6", entrada: 10_000, saida: 100 },
        { modelo: "claude-sonnet-5-5", entrada: 10_000, saida: 2_000 },
      ])
    ).toBeCloseTo(0.061, 6);
    expect(custoUsd([{ modelo: "modelo-desconhecido", entrada: 1, saida: 1 }])).toBeNull();
    expect(formatarUsd(0.0312)).toBe("US$ 0,0312");
  });
});

describe("chamada ao Claude (cliente simulado)", () => {
  const ok: ExtracaoModulo = {
    fabricante: "Jinko",
    variantes: [],
    coeficientes: { voc: null, isc: null, pmax: null, unidade: null },
    tensaoMaxSistemaV: null,
    fusivelMaxA: null,
    dimensoesMm: { comprimento: null, largura: null, espessura: null },
    pesoKg: null,
    divergencias: [],
    observacoes: "",
  };
  const resposta = (stop: string, texto: string, iteracoes?: unknown[]) => ({
    model: "claude-sonnet-5-6",
    stop_reason: stop,
    stop_details: null,
    content: [{ type: "text", text: texto }],
    usage: { input_tokens: 5000, output_tokens: 800, iterations: iteracoes },
  });
  function cliente(respostas: unknown[]) {
    const pedidos: Record<string, unknown>[] = [];
    return {
      pedidos,
      beta: {
        messages: {
          create: async (p: Record<string, unknown>) => {
            pedidos.push(p);
            const r = respostas.shift();
            if (r instanceof Error) throw r;
            return r;
          },
        },
      },
    };
  }
  const base = { modelo: "claude-sonnet-5-6", arquivo: { bytes: Buffer.from("%PDF-1.4"), mime: "application/pdf" as const }, instrucoes: "x", esquema: extracaoModuloSchema, prazoMs: 50_000 };

  it("envia o PDF como documento, com formato estruturado, esforço baixo e fallback", async () => {
    const c = cliente([resposta("end_turn", JSON.stringify(ok))]);
    const r = await extrairComClaude({ ...base, cliente: c as never });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.uso).toMatchObject({ tokensEntrada: 5000, tokensSaida: 800, custoUsd: 0.018 });
    const p = c.pedidos[0] as { messages: { content: { type: string }[] }[]; output_config: { effort: string; format: { type: string } }; fallbacks: unknown; betas: string[] };
    expect(p.messages[0].content[0].type).toBe("document");
    expect(p.output_config.effort).toBe("low");
    expect(p.output_config.format.type).toBe("json_schema");
    expect(p.fallbacks).toEqual([{ model: "claude-sonnet-5-5" }]);
    expect(p.betas).toEqual(["server-side-fallback-2026-07-01"]);
  });

  it("esforço configurável: médio e alto vão no pedido, com mais espaço de tokens", async () => {
    for (const [esforco, maxTokens] of [["medium", 24_000], ["high", 32_000]] as const) {
      const c = cliente([resposta("end_turn", JSON.stringify(ok))]);
      await extrairComClaude({ ...base, esforco, cliente: c as never });
      const p = c.pedidos[0] as { output_config: { effort: string }; max_tokens: number };
      expect([p.output_config.effort, p.max_tokens]).toEqual([esforco, maxTokens]);
    }
    expect([esforcoValido("high"), esforcoValido("max"), esforcoValido(null)]).toEqual(["high", "low", "low"]);
  });

  it("repete uma vez quando o formato não foi cumprido, somando os tokens", async () => {
    const c = cliente([resposta("schema_enforcement_failed", "{"), resposta("end_turn", JSON.stringify(ok))]);
    const r = await extrairComClaude({ ...base, cliente: c as never });
    expect(r.ok).toBe(true);
    expect(r.uso.tokensEntrada).toBe(10_000);
    expect(c.pedidos).toHaveLength(2);
  });

  it("custo com fallback soma as duas tentativas", async () => {
    const it = [
      { type: "fallback_message", model: "claude-sonnet-5-6", input_tokens: 5000, output_tokens: 10 },
      { type: "message", model: "claude-sonnet-5-5", input_tokens: 5000, output_tokens: 800 },
    ];
    const r = await extrairComClaude({ ...base, cliente: cliente([resposta("end_turn", JSON.stringify(ok), it)]) as never });
    expect(r.uso.tokensEntrada).toBe(10_000);
    expect(r.uso.custoUsd).toBeCloseTo(0.0281, 6);
  });

  it("recusa e resposta fora do esquema viram erro, sem dados", async () => {
    const recusa = await extrairComClaude({ ...base, cliente: cliente([resposta("refusal", "")]) as never });
    expect(recusa).toMatchObject({ ok: false, categoria: "recusa" });
    const invalido = await extrairComClaude({ ...base, cliente: cliente([resposta("end_turn", '{"fabricante": 3}')]) as never });
    expect(invalido).toMatchObject({ ok: false, categoria: "parsing" });
  });

  it("sem chave no servidor não chama a API", async () => {
    const antes = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const r = await extrairComClaude(base);
    expect(r).toMatchObject({ ok: false, categoria: "sem_chave" });
    if (antes !== undefined) process.env.ANTHROPIC_API_KEY = antes;
  });
});

describe("testar conexão (lista de modelos simulada)", () => {
  const lista = (ids: string[]) => ({
    models: {
      list: () =>
        (async function* () {
          for (const id of ids) yield { id, display_name: `Nome ${id}` };
        })(),
    },
  });

  it("confirma que o modelo e o reserva aparecem na lista da Anthropic", async () => {
    const r = await testarConexaoClaude("claude-sonnet-5-6", lista(["claude-opus-5-6", "claude-sonnet-5-6", "claude-sonnet-5-5"]) as never);
    expect(r.ok).toBe(true);
    expect(r.mensagem).toContain("claude-sonnet-5-6 (Nome claude-sonnet-5-6) aparece na lista de modelos da Anthropic (3 modelos");
    expect(r.mensagem).toContain("O modelo reserva claude-sonnet-5-5 também aparece.");
  });

  it("modelo fora da lista não passa no teste", async () => {
    const r = await testarConexaoClaude("claude-sonnet-5-6", lista(["claude-opus-5-6"]) as never);
    expect(r).toMatchObject({ ok: false, categoria: "modelo" });
    expect(r.mensagem).toContain("não aparece na lista de modelos");
  });

  it("mensagem de arquivo grande sugere reduzir o PDF ou enviar só as páginas de especificação", () => {
    expect(MENSAGEM_ARQUIVO_GRANDE).toMatch(/Reduza o PDF/);
    expect(MENSAGEM_ARQUIVO_GRANDE).toMatch(/só as páginas de especificação/);
  });
});
