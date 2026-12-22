/**
 * Converte o que a IA leu nos formulários da Energisa (ou numa prancha
 * antiga) em SUGESTÕES de preenchimento do projeto, e confere o documento.
 *
 * Nada aqui grava no projeto: a tela de revisão mostra cada campo (valor
 * atual × valor lido), o usuário marca o que quer aplicar e confirma. Campos
 * que a IA não encontrou aparecem vazios e destacados.
 *
 * Todo cálculo (somas, conversão de unidade, qual coordenada é a Este) é
 * feito aqui, em código; a IA só copiou os valores.
 */
import { formatarCEP, formatarCpfCnpj, formatarTelefone, apenasDigitos } from "@/lib/format";
import type { ConexaoCa } from "../equipamentos";
import { aplicarKitSeNovo, type KitProtecoes } from "../kit";
import { formatarNumeroBR } from "../numero";
import {
  LABEL_CLASSE,
  LABEL_LIGACAO,
  LABEL_MODALIDADE,
  novoId,
  novoInversor,
  type DadosProjeto,
  type Fase,
} from "../schema";
import type { ExtracaoProjeto } from "./esquemas";

export interface AlertaImportacao {
  nivel: "erro" | "atencao" | "info";
  texto: string;
}

export interface CampoImportado {
  chave: string;
  grupo: string;
  label: string;
  /** Valor atual no projeto, para exibir ("" = vazio). */
  atual: string;
  /** Valor lido, para exibir; null = não encontrado no documento. */
  novo: string | null;
  /** Marcado por padrão: campo vazio no projeto, ou valor igual. */
  marcadoPorPadrao: boolean;
  aplicar?: (d: DadosProjeto) => void;
}

/** Equipamento do cadastro, só com o que a importação precisa. */
export interface EquipamentoParaImportar {
  id: string;
  tipo: "modulo" | "inversor";
  fabricante: string;
  modelo: string;
  energisaModelo: string | null;
  ativo: boolean;
  mppts?: unknown[];
  conexaoCa?: ConexaoCa | null;
}

export interface ImportacaoProjeto {
  campos: CampoImportado[];
  alertas: AlertaImportacao[];
}

const G = {
  uc: "Cliente e UC",
  local: "Localização",
  padrao: "Padrão de entrada",
  tipo: "Tipo do projeto",
  geracao: "Geração (inversores)",
  cargas: "Relação de cargas",
  benef: "UCs beneficiárias",
} as const;

const temTexto = (s: string | null | undefined): s is string => s != null && s.trim() !== "";
const num = (v: number | null | undefined, casas = 4) => (v == null ? "" : formatarNumeroBR(v, casas));
const normalizar = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
/** Tira o código da Energisa do começo: "2290 - DHN-66Z16" → "DHN-66Z16". */
export const semCodigoEnergisa = (s: string | null | undefined) => (s ?? "").replace(/^\s*\d+\s*-\s*/, "").trim();
const quase = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.005);

function campo(
  lista: CampoImportado[],
  chave: string,
  grupo: string,
  label: string,
  atual: string,
  novo: string | null,
  aplicar: ((d: DadosProjeto) => void) | undefined
) {
  const vazio = atual.trim() === "";
  lista.push({ chave, grupo, label, atual, novo, marcadoPorPadrao: novo != null && (vazio || atual === novo), aplicar: novo != null ? aplicar : undefined });
}

// ---------------------------------------------------------------------------
// Equipamentos: procura no cadastro pelo nome escrito no formulário
// ---------------------------------------------------------------------------

export function localizarEquipamento(
  tipo: "modulo" | "inversor",
  fabricante: string | null,
  modelo: string | null,
  lista: EquipamentoParaImportar[]
): EquipamentoParaImportar | null {
  const candidatos = lista.filter((e) => e.tipo === tipo);
  if (!temTexto(modelo)) return null;
  // 1º: o código da Energisa do cadastro é o mesmo do formulário ("2290 - DHN-66Z16-DG610W").
  const porEnergisa = candidatos.filter((e) => temTexto(e.energisaModelo) && normalizar(e.energisaModelo) === normalizar(modelo));
  if (porEnergisa.length === 1) return porEnergisa[0];
  // 2º: o modelo do cadastro, sem pontuação, é o modelo escrito.
  const escrito = normalizar(semCodigoEnergisa(modelo));
  const igual = candidatos.filter((e) => normalizar(e.modelo) === escrito);
  if (igual.length === 1) return igual[0];
  // 3º: um contém o outro (ex.: "MIN 8000TL-X(E)" × "MIN 8000TL-X"), com o mesmo fabricante.
  const fab = normalizar(semCodigoEnergisa(fabricante));
  const parecidos = candidatos
    .filter((e) => normalizar(e.modelo).length >= 5 && escrito.length >= 5)
    .filter((e) => escrito.includes(normalizar(e.modelo)) || normalizar(e.modelo).includes(escrito))
    .filter((e) => !fab || normalizar(e.fabricante).includes(fab) || fab.includes(normalizar(e.fabricante)));
  return parecidos.length === 1 ? parecidos[0] : null;
}

const FASES_PADRAO: Record<ConexaoCa, Fase[]> = { mono_ff: ["F1", "F2"], mono_fn: ["F1", "N"], trifasico: ["F1", "F2", "F3"] };

// ---------------------------------------------------------------------------
// Conferências do documento (somas e coerência — seção 6.4 do pedido)
// ---------------------------------------------------------------------------

/** Potência de um módulo em kW, convertida pela unidade escrita. */
function kwModulo(l: ExtracaoProjeto["geracao"]["nova"]["modulos"][number]): number | null {
  if (l.potenciaUnitaria == null) return null;
  return l.unidadePotencia === "W" ? l.potenciaUnitaria / 1000 : l.potenciaUnitaria;
}

export function conferirDocumento(ext: ExtracaoProjeto): AlertaImportacao[] {
  const a: AlertaImportacao[] = [];
  const kw = (v: number) => `${formatarNumeroBR(v, 2)} kW`;

  // Geração: linha a linha, depois o total declarado.
  let somaModulos = 0;
  let somaConhecida = true;
  const partes: string[] = [];
  for (const [nome, g] of [
    ["existente", ext.geracao.existente],
    ["nova", ext.geracao.nova],
  ] as const) {
    let somaGrupo = 0;
    g.modulos.forEach((l, i) => {
      const unit = kwModulo(l);
      const rot = `Módulos (${nome}), linha ${i + 1}`;
      if (unit == null || l.quantidade == null) {
        somaConhecida = false;
        return;
      }
      const calc = l.quantidade * unit;
      somaGrupo += calc;
      if (l.subtotalKw != null && !quase(l.subtotalKw, calc))
        a.push({ nivel: "erro", texto: `${rot}: ${num(l.quantidade)} × ${num(unit)} kW = ${kw(calc)}, mas o documento diz ${kw(l.subtotalKw)}.` });
      if (l.areaM2 === 0) a.push({ nivel: "atencao", texto: `${rot}: a área do arranjo está como 0 m².` });
      if (unit > 1) a.push({ nivel: "atencao", texto: `${rot}: potência de ${num(l.potenciaUnitaria)} ${l.unidadePotencia ?? ""} por módulo parece estar na unidade errada.` });
    });
    g.inversores.forEach((l, i) => {
      const rot = `Inversores (${nome}), linha ${i + 1}`;
      if (l.unidadePotencia === "kW" && l.potenciaUnitaria != null && l.potenciaUnitaria >= 1000)
        a.push({
          nivel: "erro",
          texto: `${rot}: "${num(l.potenciaUnitaria)} kW" deve ser ${num(l.potenciaUnitaria)} W (${num(l.potenciaUnitaria / 1000, 2)} kW).`,
        });
      if (l.quantidade != null && l.potenciaUnitaria != null && l.subtotal != null && !quase(l.subtotal, l.quantidade * l.potenciaUnitaria))
        a.push({ nivel: "erro", texto: `${rot}: ${num(l.quantidade)} × ${num(l.potenciaUnitaria)} = ${num(l.quantidade * l.potenciaUnitaria)}, mas o subtotal diz ${num(l.subtotal)}.` });
    });
    somaModulos += somaGrupo;
    if (g.modulos.length) partes.push(`${formatarNumeroBR(somaGrupo, 2)} ${nome === "existente" ? "existentes" : "novos"}`);
  }
  const declarada = ext.geracao.potenciaTotalDeclaradaKwp;
  if (declarada != null && somaConhecida && somaModulos > 0 && !quase(declarada, somaModulos))
    a.push({
      nivel: "erro",
      texto: `Potência de geração declarada: ${formatarNumeroBR(declarada, 2)} kWp. A soma dos módulos dá ${formatarNumeroBR(somaModulos, 2)} kWp${partes.length > 1 ? ` (${partes.join(" + ")})` : ""}.`,
    });

  // Padrão: condutor de proteção menor que a fase (NBR 5410: até 16 mm², PE = fase).
  const p = ext.padrao;
  if (p.bitolaTerraMm2 != null && p.bitolaFaseMm2 != null && p.bitolaFaseMm2 <= 16 && p.bitolaTerraMm2 < p.bitolaFaseMm2)
    a.push({
      nivel: "atencao",
      texto: `Terra de ${num(p.bitolaTerraMm2)} mm² com fase de ${num(p.bitolaFaseMm2)} mm²: pela NBR 5410, até 16 mm² o condutor de proteção tem a mesma seção da fase.`,
    });

  // Cargas: linhas, totais e potência instalada declarada.
  const c = ext.cargas;
  let somaInstalada = 0;
  let somaDemanda = 0;
  let cargasCompletas = c.itens.length > 0;
  c.itens.forEach((it, i) => {
    const rot = `Carga "${it.descricao ?? `linha ${i + 1}`}"`;
    if (it.quantidade != null && it.potenciaUnitariaW != null) {
      const total = (it.quantidade * it.potenciaUnitariaW) / 1000;
      somaInstalada += total;
      if (it.potenciaTotalKw != null && !quase(it.potenciaTotalKw, total))
        a.push({ nivel: "erro", texto: `${rot}: ${num(it.quantidade)} × ${num(it.potenciaUnitariaW)} W = ${kw(total)}, mas o documento diz ${kw(it.potenciaTotalKw)}.` });
      if (it.fatorDemanda != null && it.demandaKw != null && !quase(it.demandaKw, total * it.fatorDemanda))
        a.push({ nivel: "atencao", texto: `${rot}: ${kw(total)} × ${num(it.fatorDemanda)} = ${kw(total * it.fatorDemanda)} de demanda, mas o documento diz ${kw(it.demandaKw)}.` });
    } else cargasCompletas = false;
    if (it.demandaKw != null) somaDemanda += it.demandaKw;
    else cargasCompletas = false;
  });
  if (cargasCompletas && c.totalInstaladoKw != null && !quase(c.totalInstaladoKw, somaInstalada))
    a.push({ nivel: "erro", texto: `Relação de cargas: o total instalado diz ${kw(c.totalInstaladoKw)}, mas a soma das linhas dá ${kw(somaInstalada)}.` });
  if (cargasCompletas && c.demandaTotalKw != null && !quase(c.demandaTotalKw, somaDemanda))
    a.push({ nivel: "atencao", texto: `Relação de cargas: a demanda total diz ${kw(c.demandaTotalKw)}, mas a soma das demandas dá ${kw(somaDemanda)}.` });
  const cargaUc = c.totalInstaladoKw ?? (cargasCompletas ? somaInstalada : null);
  if (p.potenciaInstaladaUcKw != null && cargaUc != null && !quase(p.potenciaInstaladaUcKw, cargaUc))
    a.push({
      nivel: "atencao",
      texto: `Potência instalada da UC: ${kw(p.potenciaInstaladaUcKw)} no formulário de orçamento, ${kw(cargaUc)} na relação de cargas.`,
    });

  // Beneficiárias.
  const ben = ext.beneficiarias;
  const somaPct = ben.itens.reduce((s, x) => s + (x.percentual ?? 0), 0);
  if (somaPct > 100.001) a.push({ nivel: "erro", texto: `UCs beneficiárias: os percentuais somam ${num(somaPct, 2)}% (máximo 100%).` });
  const cpfTitular = apenasDigitos(ext.uc.cpfCnpj ?? "");
  if (/compartilh/i.test(ben.modalidade ?? "") && cpfTitular && ben.itens.some((x) => apenasDigitos(x.cpfCnpj ?? "") === cpfTitular))
    a.push({
      nivel: "atencao",
      texto: "Modalidade “geração compartilhada” com beneficiária do mesmo CPF/CNPJ do titular: o caso seria autoconsumo remoto.",
    });

  // Coordenadas com rótulo trocado (Este chamado de latitude, etc.).
  // O rótulo diz Norte/Y/latitude ou Este/X/longitude; o valor (UTM) mostra qual é de fato.
  for (const cd of ext.localizacao.coordenadas) {
    if (cd.valor == null || !cd.rotulo) continue;
    const r = cd.rotulo;
    const dizNorte = /lat|norte|\by\b/i.test(r);
    const dizEste = /long|leste|\beste\b|\bx\b/i.test(r);
    const ehEste = cd.valor >= 100_000 && cd.valor < 1_000_000;
    const ehNorte = cd.valor >= 1_000_000 && cd.valor < 10_000_000;
    if (ehEste && dizNorte) a.push({ nivel: "atencao", texto: `Coordenada ${num(cd.valor)} está rotulada “${r}”, mas pelo valor é a Este (X).` });
    if (ehNorte && dizEste) a.push({ nivel: "atencao", texto: `Coordenada ${num(cd.valor)} está rotulada “${r}”, mas pelo valor é a Norte (Y).` });
  }

  const tensao = ext.padrao.tensaoV ?? "";
  if (/380|440|13[.,]?8/.test(tensao)) a.push({ nivel: "atencao", texto: `Tensão de atendimento “${tensao}”: o módulo só desenha padrões 127/220 V.` });

  for (const d of ext.divergencias)
    a.push({ nivel: "atencao", texto: `Valores diferentes no documento para ${d.campo}: ${d.valores.join(" × ")}${d.onde ? ` (${d.onde})` : ""}.` });
  if (ext.observacoes.trim()) a.push({ nivel: "info", texto: `Observação da leitura: ${ext.observacoes.trim()}` });
  return a;
}

// ---------------------------------------------------------------------------
// Sugestões de preenchimento
// ---------------------------------------------------------------------------

function classeDe(texto: string | null): DadosProjeto["uc"]["classe"] {
  const t = normalizar(texto);
  if (!t) return null;
  if (t.includes("resid")) return "residencial";
  if (t.includes("comerc")) return "comercial";
  if (t.includes("indust")) return "industrial";
  if (t.includes("rural")) return "rural";
  if (t.includes("poderpubl") || t.includes("publico")) return "poder_publico";
  return "outra";
}

function modalidadeDe(texto: string | null): DadosProjeto["beneficiarias"]["modalidade"] {
  const t = normalizar(texto);
  if (!t) return null;
  if (t.includes("compartilh")) return "geracao_compartilhada";
  if (t.includes("remot")) return "autoconsumo_remoto";
  if (t.includes("multipl")) return "multiplas_ucs";
  if (t.includes("local") || t.includes("junto")) return "autoconsumo_local";
  return null;
}

export function montarImportacaoProjeto(
  ext: ExtracaoProjeto,
  dados: DadosProjeto,
  equipamentos: EquipamentoParaImportar[],
  kit: KitProtecoes | null
): ImportacaoProjeto {
  const campos: CampoImportado[] = [];
  const alertas = conferirDocumento(ext);
  const u = ext.uc;

  // --- UC -------------------------------------------------------------------
  const texto = (chave: keyof DadosProjeto["uc"], label: string, valor: string | null, formatar = (s: string) => s.trim()) => {
    const novo = temTexto(valor) ? formatar(valor) : null;
    campo(campos, `uc.${chave}`, G.uc, label, String(dados.uc[chave] ?? ""), novo, (d) => {
      (d.uc as Record<string, unknown>)[chave] = novo;
    });
  };
  texto("titular", "Titular", u.titular);
  texto("cpfCnpj", "CPF/CNPJ", u.cpfCnpj, formatarCpfCnpj);
  texto("numeroUc", "N.º da UC", u.numeroUc);
  const classe = classeDe(u.classe);
  campo(campos, "uc.classe", G.uc, "Classe", dados.uc.classe ? LABEL_CLASSE[dados.uc.classe] : "", classe ? LABEL_CLASSE[classe] : null, (d) => {
    d.uc.classe = classe;
  });
  texto("logradouro", "Logradouro", u.logradouro);
  texto("numero", "Número", u.numero);
  texto("bairro", "Bairro", u.bairro);
  texto("municipio", "Município", u.municipio);
  texto("uf", "UF", u.uf, (s) => s.trim().toUpperCase().slice(0, 2));
  texto("cep", "CEP", u.cep, formatarCEP);
  texto("email", "E-mail", u.email, (s) => s.trim().toLowerCase());
  texto("telefone", "Telefone", u.telefone, formatarTelefone);

  // --- Localização ----------------------------------------------------------
  const fusoNum = Number((ext.localizacao.fuso ?? "").match(/\d{2}/)?.[0] ?? NaN);
  const fuso = fusoNum === 20 || fusoNum === 21 || fusoNum === 22 ? fusoNum : null;
  if (ext.localizacao.fuso && fuso == null) alertas.push({ nivel: "atencao", texto: `Fuso “${ext.localizacao.fuso}” não é de Mato Grosso (20, 21 ou 22).` });
  campo(campos, "localizacao.fuso", G.local, "Fuso UTM", dados.localizacao.fuso ? String(dados.localizacao.fuso) : "", fuso ? String(fuso) : null, (d) => {
    d.localizacao.fuso = fuso;
  });
  const valores = ext.localizacao.coordenadas.map((c) => c.valor).filter((v): v is number => v != null);
  const estes = [...new Set(valores.filter((v) => v >= 100_000 && v < 1_000_000))];
  const nortes = [...new Set(valores.filter((v) => v >= 1_000_000 && v < 10_000_000))];
  if (estes.length > 1 || nortes.length > 1) alertas.push({ nivel: "atencao", texto: "O documento traz mais de um par de coordenadas; confira qual é o do padrão de entrada." });
  const este = estes.length === 1 ? estes[0] : null;
  const norte = nortes.length === 1 ? nortes[0] : null;
  campo(campos, "localizacao.este", G.local, "Coordenada Este (X)", num(dados.localizacao.este), este != null ? num(este) : null, (d) => {
    d.localizacao.este = este;
  });
  campo(campos, "localizacao.norte", G.local, "Coordenada Norte (Y)", num(dados.localizacao.norte), norte != null ? num(norte) : null, (d) => {
    d.localizacao.norte = norte;
  });

  // --- Padrão ---------------------------------------------------------------
  const p = ext.padrao;
  const ligacao = p.tipoConexao ? ({ monofasico: "monofasica", bifasico: "bifasica", trifasico: "trifasica" } as const)[p.tipoConexao] : null;
  campo(campos, "padrao.ligacao", G.padrao, "Ligação", dados.padrao.ligacao ? LABEL_LIGACAO[dados.padrao.ligacao] : "", ligacao ? LABEL_LIGACAO[ligacao] : null, (d) => {
    d.padrao.ligacao = ligacao;
  });
  const numero = (chave: string, label: string, unidade: string, atual: number | null, novo: number | null, set: (d: DadosProjeto, v: number) => void, inteiro = false) => {
    const valido = novo != null && novo > 0 && (!inteiro || Number.isInteger(novo)) ? novo : null;
    campo(campos, chave, G.padrao, label, atual != null ? `${num(atual)} ${unidade}` : "", valido != null ? `${num(valido)} ${unidade}` : null, (d) => set(d, valido!));
  };
  numero("padrao.disjuntorGeralA", "Disjuntor geral", "A", dados.padrao.disjuntorGeralA, p.disjuntorGeralA, (d, v) => (d.padrao.disjuntorGeralA = v));
  const ramal = p.tipoRamal;
  campo(campos, "padrao.ramal.tipo", G.padrao, "Ramal", dados.padrao.ramal.tipo ? (dados.padrao.ramal.tipo === "aereo" ? "Aéreo" : "Subterrâneo") : "", ramal ? (ramal === "aereo" ? "Aéreo" : "Subterrâneo") : null, (d) => {
    d.padrao.ramal.tipo = ramal;
  });
  numero("padrao.ramal.bitolaFaseMm2", "Bitola da fase do ramal", "mm²", dados.padrao.ramal.bitolaFaseMm2, p.bitolaFaseMm2, (d, v) => (d.padrao.ramal.bitolaFaseMm2 = v));
  numero("padrao.ramal.bitolaNeutroMm2", "Bitola do neutro do ramal", "mm²", dados.padrao.ramal.bitolaNeutroMm2, p.bitolaNeutroMm2, (d, v) => (d.padrao.ramal.bitolaNeutroMm2 = v));
  numero("padrao.aterramento.bitolaMm2", "Condutor de aterramento", "mm²", dados.padrao.aterramento.bitolaMm2, p.bitolaTerraMm2, (d, v) => (d.padrao.aterramento.bitolaMm2 = v));
  numero("padrao.aterramento.hastes", "Hastes de aterramento", "", dados.padrao.aterramento.hastes, p.numeroHastes, (d, v) => (d.padrao.aterramento.hastes = v), true);
  const montagem = p.montagem;
  campo(campos, "padrao.montagem", G.padrao, "Montagem do padrão", dados.padrao.montagem ? (dados.padrao.montagem === "poste" ? "Poste" : "Mureta") : "", montagem ? (montagem === "poste" ? "Poste" : "Mureta") : null, (d) => {
    d.padrao.montagem = montagem;
  });
  numero("padrao.potenciaDisponibilizadaKw", "Potência disponibilizada", "kW", dados.padrao.potenciaDisponibilizadaKw, p.potenciaDisponibilizadaKw, (d, v) => (d.padrao.potenciaDisponibilizadaKw = v));

  // --- Tipo e inversores ----------------------------------------------------
  const temExistente = ext.geracao.existente.modulos.length > 0 || ext.geracao.existente.inversores.length > 0;
  const temNova = ext.geracao.nova.modulos.length > 0 || ext.geracao.nova.inversores.length > 0;
  const tipo = temExistente ? "ampliacao" : temNova ? "novo" : null;
  const rotTipo = (x: string) => (x === "ampliacao" ? "Ampliação" : "Projeto novo");
  campo(campos, "tipo", G.tipo, "Tipo do projeto", rotTipo(dados.tipo), tipo ? rotTipo(tipo) : null, (d) => {
    d.tipo = tipo!;
  });
  // O tipo sempre tem valor ("novo" por padrão): sem inversores no projeto, vale o que o documento diz.
  const campoTipo = campos[campos.length - 1];
  if (tipo && dados.inversores.length === 0) campoTipo.marcadoPorPadrao = true;

  const novosInversores: { equipamento: EquipamentoParaImportar; status: "existente" | "novo" }[] = [];
  for (const [status, g] of [
    ["existente", ext.geracao.existente],
    ["novo", ext.geracao.nova],
  ] as const) {
    const quando = status === "existente" ? "existente" : "novo";
    for (const l of g.inversores) {
      const nome = [semCodigoEnergisa(l.fabricante), semCodigoEnergisa(l.modelo)].filter(Boolean).join(" ") || "inversor sem modelo";
      const eq = localizarEquipamento("inversor", l.fabricante, l.modelo, equipamentos);
      if (!eq) {
        alertas.push({ nivel: "atencao", texto: `Inversor ${quando} “${nome}” não está no cadastro de equipamentos: cadastre-o e escolha-o na etapa Geração.` });
        continue;
      }
      if (l.quantidade == null || !Number.isInteger(l.quantidade) || l.quantidade < 1) {
        alertas.push({ nivel: "atencao", texto: `Inversor ${quando} “${nome}”: quantidade não lida; inclua na etapa Geração.` });
        continue;
      }
      for (let k = 0; k < l.quantidade; k++) novosInversores.push({ equipamento: eq, status });
    }
    for (const l of g.modulos) {
      const nome = [semCodigoEnergisa(l.fabricante), semCodigoEnergisa(l.modelo)].filter(Boolean).join(" ") || "módulo sem modelo";
      const eq = localizarEquipamento("modulo", l.fabricante, l.modelo, equipamentos);
      alertas.push(
        eq
          ? { nivel: "info", texto: `${num(l.quantidade)} módulos ${status === "existente" ? "existentes" : "novos"} “${nome}” → no cadastro: ${eq.fabricante} ${eq.modelo}. Distribua-os nas strings na etapa Geração.` }
          : { nivel: "atencao", texto: `Módulo ${quando} “${nome}” não está no cadastro de equipamentos: cadastre-o antes de montar as strings.` }
      );
    }
  }
  if (novosInversores.length) {
    const resumo = novosInversores.map((x) => `${x.equipamento.fabricante} ${x.equipamento.modelo} (${x.status})`).join("; ");
    const atual = dados.inversores.length ? `${dados.inversores.length} inversor(es) no projeto` : "";
    campos.push({
      chave: "inversores",
      grupo: G.geracao,
      label: dados.inversores.length ? "Acrescentar inversores (o projeto já tem inversores)" : "Inversores",
      atual,
      novo: resumo,
      // Com inversores já no projeto, acrescentar fica desmarcado: evita duplicar.
      marcadoPorPadrao: dados.inversores.length === 0,
      aplicar: (d) => {
        for (const x of novosInversores) {
          const inv = novoInversor(x.status);
          inv.equipamentoId = x.equipamento.id;
          inv.mppts = Array.from({ length: x.equipamento.mppts?.length ?? 0 }, () => ({ strings: [] }));
          if (x.equipamento.conexaoCa) inv.fases = [...FASES_PADRAO[x.equipamento.conexaoCa]];
          aplicarKitSeNovo(inv, kit);
          d.inversores.push(inv);
        }
      },
    });
  }

  // --- Cargas ---------------------------------------------------------------
  const itensCarga = ext.cargas.itens
    .filter((it) => temTexto(it.descricao))
    .map((it) => ({
      id: novoId(),
      descricao: it.descricao!.trim(),
      quantidade: it.quantidade != null && Number.isInteger(it.quantidade) && it.quantidade > 0 ? it.quantidade : null,
      potenciaW: it.potenciaUnitariaW != null && it.potenciaUnitariaW > 0 ? it.potenciaUnitariaW : null,
      fatorDemanda: it.fatorDemanda != null && it.fatorDemanda > 0 ? it.fatorDemanda : null,
    }));
  campo(
    campos,
    "cargas.itens",
    G.cargas,
    "Itens da relação de cargas",
    dados.cargas.itens.length ? `${dados.cargas.itens.length} item(ns)` : "",
    itensCarga.length ? itensCarga.map((x) => `${num(x.quantidade)} × ${x.descricao} (${num(x.potenciaW)} W)`).join("; ") : null,
    (d) => {
      d.cargas.itens = itensCarga.map((x) => ({ ...x, id: novoId() }));
    }
  );
  const demanda = ext.cargas.demandaTotalKw != null && ext.cargas.demandaTotalKw > 0 ? ext.cargas.demandaTotalKw : null;
  campo(campos, "cargas.demandaKw", G.cargas, "Demanda total", dados.cargas.demandaKw != null ? `${num(dados.cargas.demandaKw)} kW` : "", demanda != null ? `${num(demanda)} kW` : null, (d) => {
    d.cargas.demandaKw = demanda;
  });

  // --- Beneficiárias --------------------------------------------------------
  const modalidade = modalidadeDe(ext.beneficiarias.modalidade);
  campo(
    campos,
    "beneficiarias.modalidade",
    G.benef,
    "Modalidade",
    dados.beneficiarias.modalidade ? LABEL_MODALIDADE[dados.beneficiarias.modalidade] : "",
    modalidade ? LABEL_MODALIDADE[modalidade] : null,
    (d) => {
      d.beneficiarias.modalidade = modalidade;
    }
  );
  const benef = ext.beneficiarias.itens
    .filter((x) => temTexto(x.uc) || temTexto(x.titular))
    .map((x) => ({
      id: novoId(),
      uc: (x.uc ?? "").trim(),
      titular: (x.titular ?? "").trim(),
      cpfCnpj: temTexto(x.cpfCnpj) ? formatarCpfCnpj(x.cpfCnpj) : "",
      percentual: x.percentual != null && x.percentual > 0 ? x.percentual : null,
    }));
  campo(
    campos,
    "beneficiarias.itens",
    G.benef,
    "UCs beneficiárias",
    dados.beneficiarias.itens.length ? `${dados.beneficiarias.itens.length} UC(s)` : "",
    benef.length ? benef.map((x) => `UC ${x.uc} – ${x.titular}${x.percentual != null ? ` (${num(x.percentual)}%)` : ""}`).join("; ") : null,
    (d) => {
      d.beneficiarias.itens = benef.map((x) => ({ ...x, id: novoId() }));
    }
  );

  return { campos, alertas };
}

/** Nomes dos campos que vieram preenchidos (para o log de uso; nunca os valores). */
export function camposPreenchidosProjeto(ext: ExtracaoProjeto): string[] {
  const nomes: string[] = [];
  const percorrer = (obj: unknown, prefixo: string) => {
    if (obj == null) return;
    if (Array.isArray(obj)) {
      if (obj.length) nomes.push(`${prefixo} (${obj.length})`);
      return;
    }
    if (typeof obj === "object") {
      for (const [k, v] of Object.entries(obj)) percorrer(v, prefixo ? `${prefixo}.${k}` : k);
      return;
    }
    if (typeof obj === "string" && obj.trim() === "") return;
    nomes.push(prefixo);
  };
  percorrer({ uc: ext.uc, localizacao: ext.localizacao, padrao: ext.padrao, geracao: ext.geracao, cargas: ext.cargas, beneficiarias: ext.beneficiarias }, "");
  return nomes;
}
