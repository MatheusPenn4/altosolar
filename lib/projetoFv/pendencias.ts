/**
 * O que ainda falta (ou está incoerente) num projeto FV, agrupado pela etapa
 * do editor onde se corrige. Não é o motor de cálculo (Fase 2): aqui só se
 * confere preenchimento e coerência estrutural dos dados de entrada.
 */
import { avaliarLocalizacao, type ContornosMunicipios } from "./geo";
import type { ConexaoCa, MpptEquipamento } from "./equipamentos";
import type { DadosProjeto, Fase, InversorProjeto } from "./schema";

export const ETAPAS = [
  { chave: "cliente", titulo: "Cliente e UC" },
  { chave: "localizacao", titulo: "Localização" },
  { chave: "padrao", titulo: "Padrão de entrada" },
  { chave: "tipo", titulo: "Tipo de projeto" },
  { chave: "geracao", titulo: "Geração" },
  { chave: "protecoes", titulo: "Proteções e cabos" },
  { chave: "demais", titulo: "Demais dados" },
] as const;

export type ChaveEtapa = (typeof ETAPAS)[number]["chave"];

export interface PendenciaProjeto {
  etapa: ChaveEtapa;
  mensagem: string;
  /** true = impede emitir a prancha; false = só um aviso. */
  bloqueia: boolean;
}

/** O mínimo do cadastro de equipamentos que as conferências precisam. */
export interface EquipamentoResumo {
  id: string;
  tipo: "modulo" | "inversor";
  nome: string;
  ativo: boolean;
  /** Há pendência em campo usado pelo cálculo. */
  bloqueado: boolean;
  /** Inversor */
  mppts?: MpptEquipamento[];
  conexaoCa?: ConexaoCa | null;
  potenciaCaW?: number | null;
  /** Módulo */
  pmaxW?: number | null;
}

export type Catalogo = Map<string, EquipamentoResumo>;

const vazio = (s: string | null | undefined) => !s || s.trim() === "";

function rotuloInversor(idx: number) {
  return `INV-${idx + 1}`;
}

/** Fases permitidas para um inversor, dada a ligação do padrão. */
export function fasesPermitidas(ligacao: DadosProjeto["padrao"]["ligacao"]): Fase[] {
  if (ligacao === "monofasica") return ["F1", "N"];
  if (ligacao === "bifasica") return ["F1", "F2", "N"];
  return ["F1", "F2", "F3", "N"];
}

function conferirFases(inv: InversorProjeto, idx: number, dados: DadosProjeto, conexao: ConexaoCa | null | undefined, saida: PendenciaProjeto[]) {
  const r = rotuloInversor(idx);
  const permitidas = fasesPermitidas(dados.padrao.ligacao);
  const fora = inv.fases.filter((f) => !permitidas.includes(f));
  if (fora.length) {
    saida.push({ etapa: "geracao", bloqueia: true, mensagem: `${r}: a fase ${fora.join(", ")} não existe numa ligação ${dados.padrao.ligacao ?? "não informada"}.` });
  }
  const vivas = inv.fases.filter((f) => f !== "N");
  const temNeutro = inv.fases.includes("N");
  if (conexao === "trifasico" && (vivas.length !== 3 || dados.padrao.ligacao !== "trifasica")) {
    saida.push({ etapa: "geracao", bloqueia: true, mensagem: `${r}: inversor trifásico exige ligação trifásica e as fases F1, F2 e F3.` });
  }
  if (conexao === "mono_ff" && !(vivas.length === 2 && !temNeutro)) {
    saida.push({ etapa: "geracao", bloqueia: true, mensagem: `${r}: inversor monofásico 220 V (F-F) deve ser ligado entre duas fases (ex.: F1-F2).` });
  }
  if (conexao === "mono_fn" && !(vivas.length === 1 && temNeutro)) {
    saida.push({ etapa: "geracao", bloqueia: true, mensagem: `${r}: inversor monofásico F-N deve ser ligado entre uma fase e o neutro.` });
  }
}

export function pendenciasDoProjeto(dados: DadosProjeto, catalogo: Catalogo, contornos?: ContornosMunicipios | null): PendenciaProjeto[] {
  const p: PendenciaProjeto[] = [];
  const falta = (etapa: ChaveEtapa, mensagem: string, bloqueia = true) => p.push({ etapa, mensagem, bloqueia });

  // 1. Cliente e UC
  const uc = dados.uc;
  if (vazio(uc.titular)) falta("cliente", "Informe o titular da UC.");
  if (vazio(uc.cpfCnpj)) falta("cliente", "Informe o CPF/CNPJ do titular.");
  if (vazio(uc.numeroUc)) falta("cliente", "Informe o número da UC.");
  if (!uc.classe) falta("cliente", "Informe a classe da UC.");
  if (vazio(uc.logradouro)) falta("cliente", "Informe o endereço da instalação.");
  if (vazio(uc.municipio)) falta("cliente", "Informe o município.");
  if (vazio(uc.cep)) falta("cliente", "Informe o CEP.", false);
  if (vazio(uc.email) && vazio(uc.telefone)) falta("cliente", "Informe um e-mail ou telefone de contato.", false);

  // 2. Localização
  const loc = dados.localizacao;
  if (loc.fuso == null || loc.este == null || loc.norte == null) {
    falta("localizacao", "Informe as coordenadas UTM (E, N) e o fuso do padrão de entrada.");
  } else {
    for (const a of avaliarLocalizacao(loc.fuso, loc.este, loc.norte, uc.municipio, contornos).alertas) {
      falta("localizacao", a.mensagem, a.status === "erro");
    }
  }

  // 3. Padrão de entrada
  const pd = dados.padrao;
  if (!pd.ligacao) falta("padrao", "Informe o tipo de ligação (mono, bi ou trifásica).");
  if (pd.disjuntorGeralA == null) falta("padrao", "Informe o disjuntor geral (A).");
  if (!pd.ramal.tipo) falta("padrao", "Informe se o ramal é aéreo ou subterrâneo.");
  if (pd.ramal.bitolaFaseMm2 == null || pd.ramal.bitolaNeutroMm2 == null) falta("padrao", "Informe as bitolas de fase e neutro do ramal.");
  if (!pd.montagem) falta("padrao", "Informe se o padrão é em poste ou mureta.");
  if (pd.aterramento.hastes == null || pd.aterramento.bitolaMm2 == null) falta("padrao", "Informe o nº de hastes e a bitola do aterramento.");
  if (pd.ligacao === "monofasica" && pd.ramal.bitolaFaseMm2 != null && pd.ramal.bitolaNeutroMm2 != null && pd.ramal.bitolaNeutroMm2 < pd.ramal.bitolaFaseMm2) {
    falta("padrao", "Em ligação monofásica o neutro deve ter a mesma bitola da fase.", false);
  }

  // 4. Tipo de projeto
  if (dados.tipo === "ampliacao") {
    if (vazio(dados.ampliacao.projetoAnteriorNumero)) falta("tipo", "Informe o nº do projeto aprovado anteriormente.");
    if (!dados.inversores.some((i) => i.status === "existente")) falta("tipo", "Numa ampliação, marque ao menos um inversor como existente.");
    if (!dados.inversores.some((i) => i.status === "novo")) falta("tipo", "Numa ampliação, inclua ao menos um inversor novo.");
  } else if (dados.inversores.some((i) => i.status === "existente")) {
    falta("tipo", "Há inversor marcado como existente num projeto novo. Mude o tipo para ampliação ou o status do inversor.");
  }

  // 5. Geração
  if (dados.inversores.length === 0) falta("geracao", "Inclua ao menos um inversor.");
  dados.inversores.forEach((inv, idx) => {
    const r = rotuloInversor(idx);
    const eq = inv.equipamentoId ? catalogo.get(inv.equipamentoId) : undefined;
    if (!inv.equipamentoId) {
      falta("geracao", `${r}: escolha o modelo do inversor.`);
    } else if (!eq) {
      falta("geracao", `${r}: o inversor escolhido não existe mais no cadastro.`);
    } else {
      if (eq.bloqueado) falta("geracao", `${r}: o cadastro do ${eq.nome} tem dados técnicos pendentes. Complete o cadastro do equipamento.`);
      if (!eq.ativo) falta("geracao", `${r}: o ${eq.nome} está desativado no cadastro.`, false);
      const nMppt = eq.mppts?.length ?? 0;
      if (inv.mppts.length !== nMppt) falta("geracao", `${r}: o ${eq.nome} tem ${nMppt} MPPT(s), mas o projeto descreve ${inv.mppts.length}.`);
      inv.mppts.forEach((m, mi) => {
        const limite = eq.mppts?.[mi]?.strings;
        if (limite != null && m.strings.length > limite) {
          falta("geracao", `${r} MPPT${mi + 1}: ${m.strings.length} strings, mas o MPPT tem ${limite} entrada(s).`);
        }
      });
      conferirFases(inv, idx, dados, eq.conexaoCa, p);
    }

    if (inv.fases.length === 0) falta("geracao", `${r}: informe as fases em que o inversor se conecta.`);
    const totalStrings = inv.mppts.reduce((s, m) => s + m.strings.length, 0);
    if (inv.mppts.length > 0 && totalStrings === 0) falta("geracao", `${r}: inclua ao menos uma string.`);

    inv.mppts.forEach((m, mi) => {
      m.strings.forEach((s, si) => {
        const rs = `${r} MPPT${mi + 1} string ${si + 1}`;
        if (!s.moduloId) falta("geracao", `${rs}: escolha o módulo.`);
        else {
          const mod = catalogo.get(s.moduloId);
          if (!mod) falta("geracao", `${rs}: o módulo escolhido não existe mais no cadastro.`);
          else if (mod.bloqueado) falta("geracao", `${rs}: o cadastro do ${mod.nome} tem dados técnicos pendentes.`);
        }
        if (s.modulosEmSerie == null) falta("geracao", `${rs}: informe o nº de módulos em série.`);
      });
      // Strings em paralelo no mesmo MPPT precisam ser iguais (mesmo módulo e mesmo nº em série).
      const assinaturas = new Set(m.strings.map((s) => `${s.moduloId}|${s.modulosEmSerie}`));
      if (m.strings.length > 1 && assinaturas.size > 1) {
        falta("geracao", `${r} MPPT${mi + 1}: strings em paralelo no mesmo MPPT devem ter o mesmo módulo e o mesmo nº de módulos em série.`);
      }
    });
  });

  // 7. Demais dados (a data do carimbo é a da emissão da revisão: não é pedida aqui)
  const ben = dados.beneficiarias.itens;
  if (ben.length > 0) {
    const soma = ben.reduce((s, b) => s + (b.percentual ?? 0), 0);
    if (Math.abs(soma - 100) > 0.01) falta("demais", `Os percentuais das UCs beneficiárias somam ${soma.toLocaleString("pt-BR")} % (devem somar 100 %).`, false);
    if (!dados.beneficiarias.modalidade) falta("demais", "Informe a modalidade de compensação.", false);
  }
  const docTitular = dados.uc.cpfCnpj.replace(/\D/g, "");
  if (
    dados.beneficiarias.modalidade === "geracao_compartilhada" &&
    docTitular &&
    ben.some((b) => b.cpfCnpj.replace(/\D/g, "") === docTitular)
  ) {
    falta(
      "demais",
      "Geração compartilhada com beneficiária de mesmo CPF/CNPJ do titular: o enquadramento correto costuma ser autoconsumo remoto.",
      false
    );
  }

  return p;
}

export function pendenciasPorEtapa(pendencias: PendenciaProjeto[]): Record<ChaveEtapa, PendenciaProjeto[]> {
  const mapa = Object.fromEntries(ETAPAS.map((e) => [e.chave, [] as PendenciaProjeto[]])) as Record<ChaveEtapa, PendenciaProjeto[]>;
  for (const p of pendencias) mapa[p.etapa].push(p);
  return mapa;
}

/**
 * Totais simples para o editor (contagens e somas de placa). Os números
 * oficiais — que vão para a prancha — saem do motor de cálculo (Fase 2).
 */
export function resumoGeracao(dados: DadosProjeto, catalogo: Catalogo) {
  let modulos = 0;
  let potenciaCcW = 0;
  let potenciaCaW = 0;
  const porStatus = { existente: { cc: 0, ca: 0 }, novo: { cc: 0, ca: 0 } };
  for (const inv of dados.inversores) {
    const eq = inv.equipamentoId ? catalogo.get(inv.equipamentoId) : undefined;
    const ca = eq?.potenciaCaW ?? 0;
    potenciaCaW += ca;
    porStatus[inv.status].ca += ca;
    for (const m of inv.mppts) {
      for (const s of m.strings) {
        const n = s.modulosEmSerie ?? 0;
        const pmax = s.moduloId ? catalogo.get(s.moduloId)?.pmaxW ?? 0 : 0;
        modulos += n;
        potenciaCcW += n * pmax;
        porStatus[inv.status].cc += n * pmax;
      }
    }
  }
  return { modulos, potenciaCcW, potenciaCaW, porStatus, inversores: dados.inversores.length };
}
