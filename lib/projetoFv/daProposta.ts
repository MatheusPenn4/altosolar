/**
 * Criação de projeto FV a partir de uma proposta comercial aceita.
 *
 * A proposta guarda o cliente (estruturado) e os equipamentos como TEXTO
 * LIVRE. Daqui sai: (1) a UC pré-preenchida a partir do cadastro do cliente e
 * (2) uma sugestão de qual equipamento do cadastro técnico corresponde a cada
 * item de módulo/inversor. A sugestão nunca é aplicada sozinha — o usuário
 * escolhe o equipamento e monta as strings.
 */
import { contaComoModuloFotovoltaico } from "@/lib/domain/potencia";
import { formatarCEP, formatarCpfCnpj, formatarTelefone } from "@/lib/format";
import type { DadosProjeto } from "./schema";

export interface ItemProposta {
  descricao: string;
  fabricante?: string | null;
  quantidade: number;
  potenciaUnitariaW?: number | null;
}

export interface EquipamentoCatalogo {
  id: string;
  tipo: "modulo" | "inversor";
  fabricante: string;
  modelo: string;
  pmaxW?: number | null;
  potenciaCaW?: number | null;
}

const normalizar = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const PADRAO_INVERSOR = /invers/i;

/** Classifica o item da proposta; itens que não são módulo nem inversor são ignorados. */
export function tipoDoItem(item: ItemProposta): "modulo" | "inversor" | null {
  if (PADRAO_INVERSOR.test(item.descricao)) return "inversor";
  if (contaComoModuloFotovoltaico(item.descricao, item.potenciaUnitariaW)) return "modulo";
  if (/m[oó]dulo|painel|placa\s+solar/i.test(item.descricao)) return "modulo";
  return null;
}

/**
 * Procura no cadastro o equipamento que corresponde ao item:
 *   1º o modelo do cadastro aparece no texto do item (ignorando pontuação);
 *   2º (só módulos) mesmo fabricante e mesma potência de placa.
 */
export function sugerirEquipamento(item: ItemProposta, catalogo: EquipamentoCatalogo[]): EquipamentoCatalogo | null {
  const tipo = tipoDoItem(item);
  if (!tipo) return null;
  const candidatos = catalogo.filter((e) => e.tipo === tipo);
  const texto = normalizar(`${item.fabricante ?? ""} ${item.descricao}`);

  const porModelo = candidatos
    .filter((e) => normalizar(e.modelo).length >= 4 && texto.includes(normalizar(e.modelo)))
    .sort((a, b) => normalizar(b.modelo).length - normalizar(a.modelo).length);
  if (porModelo.length > 0) return porModelo[0];

  if (tipo === "modulo" && item.potenciaUnitariaW) {
    const porPotencia = candidatos.filter(
      (e) => e.pmaxW === item.potenciaUnitariaW && texto.includes(normalizar(e.fabricante))
    );
    if (porPotencia.length === 1) return porPotencia[0];
  }
  return null;
}

export function itensDaProposta(
  itens: ItemProposta[],
  catalogo: EquipamentoCatalogo[]
): NonNullable<DadosProjeto["origemProposta"]>["itens"] {
  return itens
    .filter((item) => tipoDoItem(item) !== null)
    .map((item) => {
      const sugestao = sugerirEquipamento(item, catalogo);
      return {
        descricao: item.descricao,
        fabricante: item.fabricante ?? null,
        quantidade: item.quantidade,
        potenciaUnitariaW: item.potenciaUnitariaW ?? null,
        sugestao: sugestao
          ? { tipo: sugestao.tipo, equipamentoId: sugestao.id, nome: `${sugestao.fabricante} ${sugestao.modelo}` }
          : null,
      };
    });
}

export interface ClienteParaUc {
  nome_razao_social: string;
  cpf_cnpj: string | null;
  email: string | null;
  telefone: string | null;
  whatsapp?: string | null;
  cep: string | null;
  endereco: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  unidade_consumidora: string | null;
  tipo_instalacao?: string | null;
  tipo_ligacao?: string | null;
}

const CLASSE_POR_TIPO_INSTALACAO: Record<string, DadosProjeto["uc"]["classe"]> = {
  residencial: "residencial",
  comercial: "comercial",
  industrial: "industrial",
  rural: "rural",
};

/** Preenche a parte de cliente/UC do projeto a partir do cadastro de clientes. */
export function ucDoCliente(c: ClienteParaUc): DadosProjeto["uc"] {
  const tipo = normalizar(c.tipo_instalacao);
  return {
    titular: c.nome_razao_social ?? "",
    cpfCnpj: c.cpf_cnpj ? formatarCpfCnpj(c.cpf_cnpj) : "",
    numeroUc: c.unidade_consumidora ?? "",
    classe: CLASSE_POR_TIPO_INSTALACAO[tipo] ?? null,
    logradouro: c.endereco ?? "",
    numero: c.numero ?? "",
    complemento: c.complemento ?? "",
    bairro: c.bairro ?? "",
    municipio: c.cidade ?? "",
    uf: c.estado || "MT",
    cep: c.cep ? formatarCEP(c.cep) : "",
    email: c.email ?? "",
    telefone: c.telefone ? formatarTelefone(c.telefone) : c.whatsapp ? formatarTelefone(c.whatsapp) : "",
  };
}

/** Tipo de ligação do cadastro do cliente (texto livre da fatura) → ligação do padrão. */
export function ligacaoDoCliente(tipoLigacao: string | null | undefined): DadosProjeto["padrao"]["ligacao"] {
  const t = normalizar(tipoLigacao);
  if (t.startsWith("mono")) return "monofasica";
  if (t.startsWith("bi")) return "bifasica";
  if (t.startsWith("tri")) return "trifasica";
  return null;
}
