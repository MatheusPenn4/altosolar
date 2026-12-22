import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lerNumeroBR, formatarNumeroBR } from "../numero";
import { avaliarLocalizacao, carregarContornosMunicipios, latLonParaUtm, municipioDoPonto, pontoDentroDeMT, utmParaLatLon } from "../geo";
import {
  inversorDaLinha,
  inversorParaLinha,
  inversorSchema,
  moduloDaLinha,
  moduloParaLinha,
  moduloSchema,
  pendenciasInversor,
  pendenciasModulo,
  podeSerUsado,
} from "../equipamentos";
import { dadosIniciais, dadosProjetoSchema, lerDadosProjeto } from "../schema";
import { pendenciasDoProjeto, resumoGeracao, type Catalogo } from "../pendencias";
import { itensDaProposta, ligacaoDoCliente, sugerirEquipamento, ucDoCliente, type EquipamentoCatalogo } from "../daProposta";
import { gerarCodigoProjetoFv, rotuloRevisao, sequencialDoCodigoProjetoFv } from "../codigo";
import catalogoSeed from "../__fixtures__/catalogo-seed.json";
import caso1 from "../__fixtures__/caso1-ampliacao-growatt-hypontech.json";
import caso2 from "../__fixtures__/caso2-ampliacao-tres-solis.json";

const modulos = catalogoSeed.modulos.map((l) => moduloDaLinha(l));
const inversores = catalogoSeed.inversores.map((l) => inversorDaLinha(l));

function montarCatalogo(): Catalogo {
  const c: Catalogo = new Map();
  for (const m of modulos)
    c.set(m.id!, { id: m.id!, tipo: "modulo", nome: `${m.fabricante} ${m.modelo}`, ativo: m.ativo, bloqueado: !podeSerUsado(pendenciasModulo(m)), pmaxW: m.pmaxW });
  for (const i of inversores)
    c.set(i.id!, {
      id: i.id!,
      tipo: "inversor",
      nome: `${i.fabricante} ${i.modelo}`,
      ativo: i.ativo,
      bloqueado: !podeSerUsado(pendenciasInversor(i)),
      mppts: i.mppts,
      conexaoCa: i.conexaoCa,
      potenciaCaW: i.potenciaCaW,
    });
  return c;
}

describe("lerNumeroBR", () => {
  it.each([
    ["427.807,56", 427807.56],
    ["8.353.324,79", 8353324.79],
    ["605.330", 605330],
    ["8.272.098", 8272098],
    ["1.500", 1500],
    ["42.38", 42.38],
    ["42,38", 42.38],
    ["13.5", 13.5],
    ["0,0216", 0.0216],
    ["0.0216", 0.0216],
    ["-0,25", -0.25],
    ["−0,25", -0.25],
    ["470", 470],
  ])("lê %s como %d", (texto, esperado) => {
    expect(lerNumeroBR(texto)).toBeCloseTo(esperado, 6);
  });

  it.each(["", "abc", "1,2,3", "-"])("rejeita %j", (texto) => {
    expect(lerNumeroBR(texto)).toBeNull();
  });

  it("formata de volta em pt-BR", () => {
    expect(formatarNumeroBR(427807.56)).toBe("427.807,56");
    expect(formatarNumeroBR(-0.25)).toBe("-0,25");
  });
});

describe("conversão UTM SIRGAS 2000 → lat/long", () => {
  it("caso 1 (Cuiabá, fuso 21S) bate com a referência", () => {
    const p = utmParaLatLon(21, 605330, 8272098);
    expect(p.lat).toBeCloseTo(-15.62684, 4);
    expect(p.lon).toBeCloseTo(-56.01737, 4);
  });

  it("caso 2 (Barra do Bugres, zona rural, fuso 21S) bate com a referência", () => {
    const p = utmParaLatLon(21, 427807.56, 8353324.79);
    expect(p.lat).toBeCloseTo(-14.89368, 4);
    expect(p.lon).toBeCloseTo(-57.67117, 4);
  });

  it("ida e volta preserva a coordenada (arrastar o marcador)", () => {
    const p = utmParaLatLon(21, 427807.56, 8353324.79);
    const volta = latLonParaUtm(21, p);
    expect(volta.este).toBeCloseTo(427807.56, 2);
    expect(volta.norte).toBeCloseTo(8353324.79, 2);
  });

  it("reconhece pontos dentro e fora de MT", () => {
    expect(pontoDentroDeMT({ lat: -15.6, lon: -56.1 })).toBe(true); // Cuiabá
    expect(pontoDentroDeMT({ lat: -20.46, lon: -54.62 })).toBe(false); // Campo Grande/MS
  });
});

describe("contorno dos municípios (IBGE)", () => {
  it("carrega os 141 municípios da malha e acha o município do ponto", async () => {
    const c = await carregarContornosMunicipios();
    expect(c.size).toBe(141);
    expect(municipioDoPonto({ lat: -15.62684, lon: -56.01737 }, c)?.nome).toBe("Cuiabá");
    expect(municipioDoPonto({ lat: -20.46, lon: -54.62 }, c)).toBeNull(); // MS
  });

  it("ponto fora do município informado gera ATENÇÃO; sem o contorno vale a distância até a sede", async () => {
    const c = await carregarContornosMunicipios();
    expect(avaliarLocalizacao(21, 605330, 8272098, "Cuiabá", c).alertas).toEqual([]);
    // Coordenada de Cuiabá num projeto de Várzea Grande (sedes a ~8 km): só o contorno pega.
    const vg = avaliarLocalizacao(21, 605330, 8272098, "Várzea Grande", c);
    expect(vg.alertas).toHaveLength(1);
    expect(vg.alertas[0].status).toBe("atencao");
    expect(vg.alertas[0].mensagem).toMatch(/fora do município de Várzea Grande .* em Cuiabá/);
    expect(avaliarLocalizacao(21, 605330, 8272098, "Várzea Grande").alertas).toEqual([]);
  });

  it("caso 7.3: pela malha, o ponto cai em Nova Olímpia, a 2,3 km da divisa com Barra do Bugres", async () => {
    const c = await carregarContornosMunicipios();
    const r = avaliarLocalizacao(21, 427807.56, 8353324.79, "Barra do Bugres", c);
    expect(r.alertas.map((a) => a.mensagem)).toEqual([
      "Pelo contorno do IBGE, o ponto fica fora do município de Barra do Bugres (a 2,3 km da divisa), em Nova Olímpia. Confira as coordenadas e o município da UC.",
    ]);
  });

  it("município fora da malha (Boa Esperança do Norte) usa a distância até a sede", async () => {
    const c = await carregarContornosMunicipios();
    expect(avaliarLocalizacao(21, 605330, 8272098, "Boa Esperança do Norte", c).alertas[0].mensagem).toMatch(/km da sede de Boa Esperança do Norte/);
  });
});

describe("avaliarLocalizacao", () => {
  it("os dois casos de referência não geram alerta", () => {
    expect(avaliarLocalizacao(21, 605330, 8272098, "Cuiabá").alertas).toEqual([]);
    const r = avaliarLocalizacao(21, 427807.56, 8353324.79, "Barra do Bugres");
    expect(r.alertas).toEqual([]);
    expect(r.distanciaSedeKm).toBeGreaterThan(40); // zona rural, longe da sede
  });

  it("alerta coordenada de outro projeto (município errado)", () => {
    const r = avaliarLocalizacao(21, 427807.56, 8353324.79, "Cuiabá");
    expect(r.alertas).toHaveLength(1);
    expect(r.alertas[0].status).toBe("atencao");
    expect(r.alertas[0].mensagem).toMatch(/km da sede de Cuiabá/);
  });

  it("alerta fuso errado (ponto sai de MT)", () => {
    const r = avaliarLocalizacao(22, 605330, 8272098, "Cuiabá");
    expect(r.alertas.some((a) => /fora de Mato Grosso|fuso/.test(a.mensagem))).toBe(true);
  });

  it("aponta E e N trocados como erro", () => {
    const r = avaliarLocalizacao(21, 8272098, 605330, "Cuiabá");
    expect(r.alertas[0].status).toBe("erro");
    expect(r.latLon).toBeNull();
  });
});

describe("cadastro de equipamentos", () => {
  it("o pré-cadastro valida e faz ida e volta banco ↔ formulário", () => {
    for (const m of modulos) {
      expect(moduloSchema.safeParse(m).success).toBe(true);
      expect(moduloDaLinha({ ...moduloParaLinha(m), id: m.id })).toEqual(m);
    }
    for (const i of inversores) {
      expect(inversorSchema.safeParse(i).success).toBe(true);
      expect(inversorDaLinha({ ...inversorParaLinha(i), id: i.id })).toEqual(i);
    }
  });

  it("módulos DAH ficam com pendências não críticas e podem ser usados", () => {
    const dah = modulos.find((m) => m.modelo === "DHN-72X16/DG-585W")!;
    const p = pendenciasModulo(dah);
    expect(p.map((x) => x.campo).sort()).toEqual(["coefIscPctC", "coefPmaxPctC", "espessuraMm", "pesoKg"]);
    expect(podeSerUsado(p)).toBe(true);
  });

  it("Jinko (datasheet completo) não tem pendência", () => {
    expect(pendenciasModulo(modulos.find((m) => m.fabricante === "Jinko")!)).toEqual([]);
  });

  it("Solis 10 kW: falta potência CC máx. e partida, mas pode ser usado", () => {
    const solis = inversores.find((i) => i.modelo === "S6-GR1P10K03-NV-ND")!;
    const campos = pendenciasInversor(solis).map((x) => x.campo);
    expect(campos).toContain("potenciaCcMaxW");
    expect(campos).toContain("tensaoPartidaV");
    expect(podeSerUsado(pendenciasInversor(solis))).toBe(true);
  });

  it("pendência manual (confirmar pela plaqueta) aparece com o motivo", () => {
    const solis7 = inversores.find((i) => i.modelo === "S6-GR1P7K2")!;
    const p = pendenciasInversor(solis7).find((x) => x.campo === "tensaoCcMaxV");
    expect(p?.motivo).toMatch(/plaqueta/);
  });

  it("falta de dado usado no cálculo bloqueia o uso", () => {
    const sem = { ...modulos[0], vocV: null };
    expect(podeSerUsado(pendenciasModulo(sem))).toBe(false);
  });

  it("recusa valores incoerentes (Vmp ≥ Voc, coeficiente de Voc positivo)", () => {
    const r = moduloSchema.safeParse({ ...modulos[0], vmpV: 50, coefVocPctC: 0.25 });
    expect(r.success).toBe(false);
    if (!r.success) {
      const caminhos = r.error.issues.map((i) => i.path.join("."));
      expect(caminhos).toEqual(expect.arrayContaining(["vmpV", "coefVocPctC"]));
    }
  });
});

describe("dados do projeto", () => {
  it("as fixtures dos casos 7.2 e 7.3 validam no schema", () => {
    expect(dadosProjetoSchema.safeParse(caso1).success).toBe(true);
    expect(dadosProjetoSchema.safeParse(caso2).success).toBe(true);
  });

  it("fixtures não contêm nome nem CPF reais", () => {
    const texto = JSON.stringify([caso1, caso2]);
    expect(texto).not.toMatch(/Rosilene|Naitzel|034\.953\.011|054\.642\.388/i);
  });

  it("lerDadosProjeto completa chaves ausentes sem perder o que existe", () => {
    const { dados, problemas } = lerDadosProjeto({ tipo: "ampliacao", uc: { titular: "X" } });
    expect(problemas).toEqual([]);
    expect(dados.tipo).toBe("ampliacao");
    expect(dados.uc.titular).toBe("X");
    expect(dados.uc.uf).toBe("MT");
    expect(dados.premissas.rhoCu).toBe(0.0216);
  });

  it("lerDadosProjeto não descarta dados inválidos (evita apagar no salvamento automático)", () => {
    const { dados, problemas } = lerDadosProjeto({ ...caso1, padrao: { ...caso1.padrao, disjuntorGeralA: "63" } });
    expect(problemas.length).toBeGreaterThan(0);
    expect(dados.uc.titular).toBe("Cliente Teste 1");
  });
});

describe("pendências do projeto", () => {
  const catalogo = montarCatalogo();

  it("caso 1 está completo (nada bloqueia)", () => {
    const p = pendenciasDoProjeto(dadosProjetoSchema.parse(caso1), catalogo);
    expect(p.filter((x) => x.bloqueia)).toEqual([]);
  });

  it("caso 2 aponta só o que a referência não informa", () => {
    const p = pendenciasDoProjeto(dadosProjetoSchema.parse(caso2), catalogo).filter((x) => x.bloqueia);
    expect(p.map((x) => x.etapa).sort()).toEqual(["cliente", "padrao", "padrao", "tipo"]);
  });

  it("projeto vazio aponta pendências em todas as etapas obrigatórias", () => {
    const etapas = new Set(pendenciasDoProjeto(dadosIniciais(), catalogo).map((x) => x.etapa));
    expect([...etapas].sort()).toEqual(["cliente", "geracao", "localizacao", "padrao"]);
  });

  it("detecta inversor 220 V F-F ligado entre fase e neutro e fase inexistente", () => {
    const d = dadosProjetoSchema.parse(structuredClone(caso1));
    d.inversores[0].fases = ["F1", "N"];
    d.inversores[1].fases = ["F2", "F3"];
    const msgs = pendenciasDoProjeto(d, catalogo).map((x) => x.mensagem).join("\n");
    expect(msgs).toMatch(/INV-1: inversor monofásico 220 V \(F-F\)/);
    expect(msgs).toMatch(/INV-2: a fase F3 não existe/);
  });

  it("detecta strings diferentes em paralelo no mesmo MPPT e nº de MPPTs divergente", () => {
    const d = dadosProjetoSchema.parse(structuredClone(caso1));
    d.inversores[1].mppts[0].strings.push({ id: "x", moduloId: d.inversores[1].mppts[0].strings[0].moduloId, modulosEmSerie: 10 });
    d.inversores[0].mppts.pop();
    const msgs = pendenciasDoProjeto(d, catalogo).map((x) => x.mensagem).join("\n");
    expect(msgs).toMatch(/INV-2 MPPT1: strings em paralelo/);
    expect(msgs).toMatch(/INV-1: o Growatt MIN 8000TL-X\(E\) tem 2 MPPT\(s\), mas o projeto descreve 1/);
  });

  it("alerta geração compartilhada com beneficiária do mesmo CPF (erro real do formulário)", () => {
    const d = dadosProjetoSchema.parse(structuredClone(caso1));
    d.beneficiarias = {
      modalidade: "geracao_compartilhada",
      itens: [{ id: "b1", uc: "123", titular: "Cliente Teste 1", cpfCnpj: d.uc.cpfCnpj, percentual: 100 }],
    };
    expect(pendenciasDoProjeto(d, catalogo).some((x) => /autoconsumo remoto/.test(x.mensagem))).toBe(true);
  });

  it("resumo de placa: caso 1 = 21,88 kWp; caso 2 = 35,10 kWp e 24 kW", () => {
    expect(resumoGeracao(dadosProjetoSchema.parse(caso1), catalogo).potenciaCcW).toBeCloseTo(21880, 6);
    const r2 = resumoGeracao(dadosProjetoSchema.parse(caso2), catalogo);
    expect(r2.potenciaCcW).toBeCloseTo(35100, 6);
    expect(r2.potenciaCaW).toBe(24000);
    expect(r2.modulos).toBe(60);
  });
});

describe("projeto a partir de proposta", () => {
  const catalogo: EquipamentoCatalogo[] = [
    ...modulos.map((m) => ({ id: m.id!, tipo: "modulo" as const, fabricante: m.fabricante, modelo: m.modelo, pmaxW: m.pmaxW })),
    ...inversores.map((i) => ({ id: i.id!, tipo: "inversor" as const, fabricante: i.fabricante, modelo: i.modelo, potenciaCaW: i.potenciaCaW })),
  ];

  it("reconhece modelo no texto livre, ignorando pontuação", () => {
    const s = sugerirEquipamento({ descricao: "Módulo DAH DHN-72X16/DG 585W bifacial", quantidade: 20, potenciaUnitariaW: 585 }, catalogo);
    expect(s?.modelo).toBe("DHN-72X16/DG-585W");
    const inv = sugerirEquipamento({ descricao: "Inversor Solis S6-GR1P10K03-NV-ND 10kW", quantidade: 1, potenciaUnitariaW: 10000 }, catalogo);
    expect(inv?.modelo).toBe("S6-GR1P10K03-NV-ND");
  });

  it("cai para fabricante + potência quando o modelo não aparece", () => {
    const s = sugerirEquipamento({ descricao: "Painel solar Jinko 470W", quantidade: 18, potenciaUnitariaW: 470 }, catalogo);
    expect(s?.fabricante).toBe("Jinko");
  });

  it("ignora itens que não são módulo nem inversor e não inventa sugestão", () => {
    const itens = itensDaProposta(
      [
        { descricao: "Estrutura de fixação telhado cerâmico", quantidade: 1, potenciaUnitariaW: null },
        { descricao: "Módulo Marca Desconhecida 600W", quantidade: 10, potenciaUnitariaW: 600 },
      ],
      catalogo
    );
    expect(itens).toHaveLength(1);
    expect(itens[0].sugestao).toBeNull();
  });

  it("monta a UC a partir do cadastro do cliente", () => {
    const uc = ucDoCliente({
      nome_razao_social: "Cliente Teste 1",
      cpf_cnpj: "12345678909",
      email: null,
      telefone: "65900000001",
      cep: "78088570",
      endereco: "Rua Jacarandá Rosa",
      numero: "7",
      complemento: null,
      bairro: "Jardim dos Ipês",
      cidade: "Cuiabá",
      estado: "MT",
      unidade_consumidora: "837.043.017-93",
      tipo_instalacao: "Residencial",
    });
    expect(uc.cpfCnpj).toBe("123.456.789-09");
    expect(uc.cep).toBe("78088-570");
    expect(uc.classe).toBe("residencial");
    expect(ligacaoDoCliente("Bifásico")).toBe("bifasica");
  });
});

describe("código do projeto e revisão", () => {
  it("gera e lê PFV-ano-seq", () => {
    expect(gerarCodigoProjetoFv(2026, 0)).toBe("PFV-2026-0001");
    expect(sequencialDoCodigoProjetoFv("PFV-2026-0042")).toEqual({ ano: 2026, sequencial: 42 });
    expect(rotuloRevisao(0)).toBe("R00");
    expect(rotuloRevisao(12)).toBe("R12");
  });
});

describe("pré-cadastro da migration", () => {
  it("o catálogo de teste corresponde ao seed de 0009_projeto_fv.sql", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0009_projeto_fv.sql"), "utf8");
    for (const m of modulos) {
      expect(sql).toContain(`'${m.id}', '${m.fabricante}', '${m.modelo}', ${m.pmaxW}, ${m.vocV}, ${m.vmpV}`);
    }
    for (const i of inversores) {
      expect(sql).toContain(`'${i.id}', '${i.fabricante}', '${i.modelo}', ${i.potenciaCaW}`);
    }
  });
});
