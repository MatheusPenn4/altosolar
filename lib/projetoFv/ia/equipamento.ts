/**
 * Converte a leitura de um datasheet/plaqueta em SUGESTÕES para o formulário
 * do cadastro de equipamento. Nada é salvo aqui: o usuário revisa, aplica no
 * formulário e salva como sempre. Conversões de unidade e conferências são
 * código (a IA só copiou os valores).
 */
import { formatarNumeroBR } from "../numero";
import { LABEL_CONEXAO_CA, LABEL_PROTECAO, PROTECOES_INVERSOR, type ConexaoCa, type InversorFormValues, type ModuloFormValues } from "../equipamentos";
import type { ExtracaoInversor, ExtracaoModulo } from "./esquemas";
import type { AlertaImportacao } from "./projeto";

export interface CampoEquipamento<F> {
  campo: string;
  label: string;
  atual: string;
  novo: string | null;
  marcadoPorPadrao: boolean;
  aplicar?: (v: F) => F;
}

const num = (v: number | null | undefined, casas = 4) => (v == null ? "" : formatarNumeroBR(v, casas));
const temTexto = (s: string | null | undefined): s is string => s != null && s.trim() !== "";

function novoCampo<F>(lista: CampoEquipamento<F>[], campo: string, label: string, atual: string, novo: string | null, aplicar: (v: F) => F) {
  lista.push({ campo, label, atual, novo, marcadoPorPadrao: novo != null && (atual.trim() === "" || atual === novo), aplicar: novo != null ? aplicar : undefined });
}

function divergencias(d: { campo: string; valores: string[]; onde: string }[], obs: string): AlertaImportacao[] {
  const a: AlertaImportacao[] = d.map((x) => ({ nivel: "atencao", texto: `Valores diferentes no documento para ${x.campo}: ${x.valores.join(" × ")}${x.onde ? ` (${x.onde})` : ""}.` }));
  if (obs.trim()) a.push({ nivel: "info", texto: `Observação da leitura: ${obs.trim()}` });
  return a;
}

// ---------------------------------------------------------------------------
// Módulo
// ---------------------------------------------------------------------------

export function montarImportacaoModulo(ext: ExtracaoModulo, indiceVariante: number, atual: ModuloFormValues) {
  const v = ext.variantes[indiceVariante];
  const campos: CampoEquipamento<ModuloFormValues>[] = [];
  const alertas: AlertaImportacao[] = divergencias(ext.divergencias, ext.observacoes);

  const texto = (campo: "fabricante" | "modelo", label: string, novo: string | null) =>
    novoCampo(campos, campo, label, atual[campo] ?? "", temTexto(novo) ? novo.trim() : null, (f) => ({ ...f, [campo]: novo!.trim() }));
  const numero = (campo: keyof ModuloFormValues, label: string, unidade: string, novo: number | null, positivo = true) => {
    const valido = novo != null && Number.isFinite(novo) && (!positivo || novo > 0) ? novo : null;
    const a = atual[campo] as number | null;
    novoCampo(campos, String(campo), label, a != null ? `${num(a)} ${unidade}` : "", valido != null ? `${num(valido)} ${unidade}` : null, (f) => ({ ...f, [campo]: valido }));
  };

  texto("fabricante", "Fabricante", ext.fabricante);
  texto("modelo", "Modelo", v?.modelo ?? null);
  numero("pmaxW", "Pmáx", "W", v?.pmaxW ?? null);
  numero("vocV", "Voc", "V", v?.vocV ?? null);
  numero("vmpV", "Vmp", "V", v?.vmpV ?? null);
  numero("iscA", "Isc", "A", v?.iscA ?? null);
  numero("impA", "Imp", "A", v?.impA ?? null);

  // Coeficientes: só %/°C (ou %/K, que é o mesmo número). Outra unidade fica vazia.
  const unidade = ext.coeficientes.unidade;
  const coefOk = unidade === "%/°C" || unidade === "%/K";
  if (!coefOk && (ext.coeficientes.voc != null || ext.coeficientes.isc != null || ext.coeficientes.pmax != null))
    alertas.push({ nivel: "atencao", texto: `Coeficientes de temperatura em “${unidade ?? "unidade não lida"}”: o cadastro usa %/°C. Informe-os à mão.` });
  numero("coefVocPctC", "Coef. de Voc", "%/°C", coefOk ? ext.coeficientes.voc : null, false);
  numero("coefIscPctC", "Coef. de Isc", "%/°C", coefOk ? ext.coeficientes.isc : null, false);
  numero("coefPmaxPctC", "Coef. de Pmáx", "%/°C", coefOk ? ext.coeficientes.pmax : null, false);
  numero("tensaoMaxSistemaV", "Tensão máx. do sistema", "V", ext.tensaoMaxSistemaV);
  numero("fusivelMaxA", "Fusível máx. em série", "A", ext.fusivelMaxA);
  numero("comprimentoMm", "Comprimento", "mm", ext.dimensoesMm.comprimento);
  numero("larguraMm", "Largura", "mm", ext.dimensoesMm.largura);
  numero("espessuraMm", "Espessura", "mm", ext.dimensoesMm.espessura);
  numero("pesoKg", "Peso", "kg", ext.pesoKg);

  // Conferências.
  if (v) {
    if (v.vocV != null && v.vmpV != null && v.vmpV >= v.vocV) alertas.push({ nivel: "erro", texto: "Vmp maior ou igual ao Voc: a leitura provavelmente trocou as colunas." });
    if (v.iscA != null && v.impA != null && v.impA >= v.iscA) alertas.push({ nivel: "erro", texto: "Imp maior ou igual ao Isc: a leitura provavelmente trocou as colunas." });
    if (v.pmaxW != null && v.vmpV != null && v.impA != null && Math.abs(v.vmpV * v.impA - v.pmaxW) > v.pmaxW * 0.03)
      alertas.push({
        nivel: "atencao",
        texto: `Vmp × Imp = ${num(v.vmpV * v.impA, 1)} W, diferente da Pmáx de ${num(v.pmaxW)} W (mais de 3%). Confira se é a coluna STC.`,
      });
  }
  if (coefOk && ext.coeficientes.voc != null && ext.coeficientes.voc >= 0)
    alertas.push({ nivel: "erro", texto: "O coeficiente de Voc lido não é negativo. Confira o sinal no datasheet." });
  return { campos, alertas };
}

// ---------------------------------------------------------------------------
// Inversor
// ---------------------------------------------------------------------------

/** Rede de Mato Grosso é 127/220 V: monofásico de 220 V liga entre duas fases. */
export function conexaoDe(saida: "monofasica" | "trifasica" | null, tensao: string | null): ConexaoCa | null {
  if (saida === "trifasica") return "trifasico";
  if (saida !== "monofasica") return null;
  const primeira = Number((tensao ?? "").match(/\d{3}/)?.[0] ?? NaN);
  if (primeira >= 200 && primeira <= 240) return "mono_ff";
  if (primeira >= 110 && primeira <= 135) return "mono_fn";
  return null;
}

export function montarImportacaoInversor(ext: ExtracaoInversor, indiceVariante: number, atual: InversorFormValues) {
  const v = ext.variantes[indiceVariante];
  const campos: CampoEquipamento<InversorFormValues>[] = [];
  const alertas: AlertaImportacao[] = divergencias(ext.divergencias, ext.observacoes);

  const texto = (campo: "fabricante" | "modelo", label: string, novo: string | null) =>
    novoCampo(campos, campo, label, atual[campo] ?? "", temTexto(novo) ? novo.trim() : null, (f) => ({ ...f, [campo]: novo!.trim() }));
  const numero = (campo: keyof InversorFormValues, label: string, unidade: string, novo: number | null) => {
    const valido = novo != null && Number.isFinite(novo) && novo > 0 ? novo : null;
    const a = atual[campo] as number | null;
    novoCampo(campos, String(campo), label, a != null ? `${num(a)} ${unidade}` : "", valido != null ? `${num(valido)} ${unidade}` : null, (f) => ({ ...f, [campo]: valido }));
  };

  // Potências: o cadastro usa W. kW/kVA → × 1000 (conversão feita aqui, não pela IA).
  const fator = v?.unidadePotencia === "kW" || v?.unidadePotencia === "kVA" ? 1000 : 1;
  if (v?.unidadePotencia === "VA" || v?.unidadePotencia === "kVA")
    alertas.push({ nivel: "atencao", texto: "As potências estão em VA no documento; o cadastro usa W. Confira a potência ativa nominal." });
  if (v && v.unidadePotencia == null && (v.potenciaCaNominal != null || v.potenciaCcMaxima != null))
    alertas.push({ nivel: "atencao", texto: "A unidade das potências não foi lida; elas foram tratadas como W. Confira." });
  const w = (x: number | null | undefined) => (x == null ? null : x * fator);

  texto("fabricante", "Fabricante", ext.fabricante);
  texto("modelo", "Modelo", v?.modelo ?? null);
  numero("potenciaCaW", "Potência nominal CA", "W", w(v?.potenciaCaNominal));
  numero("potenciaCcMaxW", "Potência CC máxima", "W", w(v?.potenciaCcMaxima));
  numero("tensaoCcMaxV", "Tensão CC máxima", "V", v?.tensaoCcMaxV ?? null);
  numero("mpptMinV", "Tensão mínima do MPPT", "V", v?.mpptMinV ?? null);
  numero("mpptMaxV", "Tensão máxima do MPPT", "V", v?.mpptMaxV ?? null);
  numero("tensaoPartidaV", "Tensão de partida", "V", v?.tensaoPartidaV ?? null);

  const mppts = (v?.mppts ?? []).map((m) => ({
    strings: m.strings != null && Number.isInteger(m.strings) && m.strings > 0 ? m.strings : null,
    imaxA: m.correnteEntradaMaxA != null && m.correnteEntradaMaxA > 0 ? m.correnteEntradaMaxA : null,
    iscMaxA: m.iscMaxA != null && m.iscMaxA > 0 ? m.iscMaxA : null,
  }));
  const descreverMppts = (l: { strings: number | null; imaxA: number | null; iscMaxA: number | null }[]) =>
    l.map((m, i) => `MPPT${i + 1}: ${num(m.strings) || "?"} string(s), ${num(m.imaxA) || "?"} A / Isc ${num(m.iscMaxA) || "?"} A`).join("; ");
  novoCampo(
    campos,
    "mppts",
    "MPPTs (strings e correntes)",
    atual.mppts.some((m) => m.strings != null || m.imaxA != null || m.iscMaxA != null) ? descreverMppts(atual.mppts) : "",
    mppts.length && mppts.length <= 12 ? descreverMppts(mppts) : null,
    (f) => ({ ...f, mppts })
  );

  const conexao = conexaoDe(v?.saidaCa ?? null, v?.tensaoCaV ?? null);
  novoCampo(campos, "conexaoCa", "Tipo de conexão CA", atual.conexaoCa ? LABEL_CONEXAO_CA[atual.conexaoCa] : "", conexao ? LABEL_CONEXAO_CA[conexao] : null, (f) => ({ ...f, conexaoCa: conexao }));
  if (conexao === "mono_ff")
    alertas.push({ nivel: "info", texto: "Saída monofásica de 220 V: na rede 127/220 V de Mato Grosso o inversor liga entre duas fases (F-F)." });
  const tensoes = (v?.tensaoCaV ?? "").match(/\d{3}/g) ?? [];
  const tensaoCa = tensoes.length ? Number(tensoes[0]) : null;
  if (tensoes.length > 1) alertas.push({ nivel: "atencao", texto: `Tensão CA escrita como “${v?.tensaoCaV}”: foi usado ${tensoes[0]} V. Confira.` });
  numero("tensaoCaV", "Tensão nominal CA", "V", tensaoCa);
  numero("correnteCaMaxA", "Corrente máxima de saída CA", "A", v?.correnteCaMaxA ?? null);

  for (const p of PROTECOES_INVERSOR) {
    const novo = ext.protecoes[p];
    const a = atual.protecoes[p];
    const rot = (x: boolean | null) => (x == null ? "" : x ? "Sim" : "Não");
    novoCampo(campos, `protecoes.${p}`, LABEL_PROTECAO[p], rot(a), novo == null ? null : rot(novo), (f) => ({ ...f, protecoes: { ...f.protecoes, [p]: novo } }));
  }

  if (v?.mpptMinV != null && v.mpptMaxV != null && v.mpptMinV >= v.mpptMaxV) alertas.push({ nivel: "erro", texto: "Faixa de MPPT invertida (mínima maior que a máxima)." });
  if (v?.mpptMaxV != null && v.tensaoCcMaxV != null && v.mpptMaxV > v.tensaoCcMaxV)
    alertas.push({ nivel: "erro", texto: "A tensão máxima do MPPT passa da tensão CC máxima: confira a leitura." });
  if (v && (v.mppts ?? []).length === 0) alertas.push({ nivel: "atencao", texto: "O número de MPPTs não foi lido: informe os MPPTs à mão." });
  return { campos, alertas };
}

/** Nomes dos campos preenchidos na leitura (para o log de uso; nunca os valores). */
export function camposPreenchidosEquipamento(ext: ExtracaoModulo | ExtracaoInversor): string[] {
  const nomes: string[] = [];
  const percorrer = (obj: unknown, prefixo: string) => {
    if (obj == null) return;
    if (Array.isArray(obj)) {
      if (obj.length) nomes.push(`${prefixo} (${obj.length})`);
      obj.slice(0, 1).forEach((x) => percorrer(x, `${prefixo}[0]`));
      return;
    }
    if (typeof obj === "object") {
      for (const [k, x] of Object.entries(obj)) if (k !== "divergencias" && k !== "observacoes") percorrer(x, prefixo ? `${prefixo}.${k}` : k);
      return;
    }
    if (typeof obj === "string" && obj.trim() === "") return;
    nomes.push(prefixo);
  };
  percorrer(ext, "");
  return nomes;
}
