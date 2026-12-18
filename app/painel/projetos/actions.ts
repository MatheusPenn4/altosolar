"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { TechnicalDataProposta } from "@/lib/supabase/types";
import { gerarCodigoProjetoFv, sequencialDoCodigoProjetoFv } from "@/lib/projetoFv/codigo";
import { itensDaProposta, ligacaoDoCliente, ucDoCliente, type ClienteParaUc, type EquipamentoCatalogo } from "@/lib/projetoFv/daProposta";
import { dadosIniciais, dadosProjetoSchema, TIPOS_PROJETO, type DadosProjeto } from "@/lib/projetoFv/schema";
import { carregarCatalogo, usuarioAtual } from "@/lib/projetoFv/servidor";

type Resultado<T = object> = ({ sucesso: true } & T) | { sucesso: false; erro: string };

const CAMPOS_CLIENTE =
  "id, nome_razao_social, cpf_cnpj, email, telefone, whatsapp, cep, endereco, numero, complemento, bairro, cidade, estado, unidade_consumidora, tipo_instalacao, tipo_ligacao";

type Supabase = Awaited<ReturnType<typeof usuarioAtual>>["supabase"];

/** Insere o projeto com o próximo código do ano; tenta de novo se outro usuário pegou o mesmo número. */
async function inserirProjeto(
  supabase: Supabase,
  linha: { client_id: string; proposal_id: string | null; tipo: DadosProjeto["tipo"]; dados: DadosProjeto }
): Promise<Resultado<{ id: string }>> {
  const ano = new Date().getFullYear();
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data: ultimos } = await supabase
      .from("pv_projetos")
      .select("codigo")
      .like("codigo", `PFV-${ano}-%`)
      .order("codigo", { ascending: false })
      .limit(1);
    const ultimo = ultimos?.[0] ? sequencialDoCodigoProjetoFv(ultimos[0].codigo)?.sequencial ?? 0 : 0;
    const codigo = gerarCodigoProjetoFv(ano, ultimo + tentativa);

    const { data, error } = await supabase
      .from("pv_projetos")
      .insert({ ...linha, codigo, status: "rascunho" })
      .select("id")
      .single();
    if (!error && data) {
      revalidatePath("/painel/projetos");
      return { sucesso: true, id: data.id };
    }
    if (error?.code !== "23505") {
      return { sucesso: false, erro: "Não foi possível criar o projeto. Tente novamente." };
    }
  }
  return { sucesso: false, erro: "Não foi possível gerar o código do projeto. Tente novamente." };
}

const criarSchema = z.object({
  clienteId: z.string().uuid(),
  tipo: z.enum(TIPOS_PROJETO),
});

export async function criarProjetoAction(entrada: { clienteId: string; tipo: DadosProjeto["tipo"] }): Promise<Resultado<{ id: string }>> {
  const v = criarSchema.safeParse(entrada);
  if (!v.success) return { sucesso: false, erro: "Escolha o cliente e o tipo de projeto." };

  const { supabase, user } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre novamente." };

  const { data: cliente } = await supabase.from("clients").select(CAMPOS_CLIENTE).eq("id", v.data.clienteId).single();
  if (!cliente) return { sucesso: false, erro: "Cliente não encontrado." };

  const dados = dadosIniciais();
  dados.tipo = v.data.tipo;
  dados.uc = ucDoCliente(cliente as ClienteParaUc);
  dados.padrao.ligacao = ligacaoDoCliente((cliente as ClienteParaUc).tipo_ligacao);

  return inserirProjeto(supabase, { client_id: v.data.clienteId, proposal_id: null, tipo: dados.tipo, dados });
}

export async function criarProjetoDePropostaAction(entrada: {
  propostaId: string;
  tipo: DadosProjeto["tipo"];
}): Promise<Resultado<{ id: string }>> {
  const v = z.object({ propostaId: z.string().uuid(), tipo: z.enum(TIPOS_PROJETO) }).safeParse(entrada);
  if (!v.success) return { sucesso: false, erro: "Escolha a proposta e o tipo de projeto." };

  const { supabase, user } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre novamente." };

  const { data: proposta } = await supabase
    .from("proposals")
    .select(`id, codigo, status, client_id, technical_data, clients(${CAMPOS_CLIENTE})`)
    .eq("id", v.data.propostaId)
    .single();
  if (!proposta) return { sucesso: false, erro: "Proposta não encontrada." };
  if (proposta.status !== "accepted") return { sucesso: false, erro: "Só propostas aceitas podem virar projeto." };
  const cliente = (Array.isArray(proposta.clients) ? proposta.clients[0] : proposta.clients) as ClienteParaUc | null;
  if (!proposta.client_id || !cliente) return { sucesso: false, erro: "A proposta não tem cliente vinculado." };

  const catalogo = await carregarCatalogo(supabase);
  const equipamentos: EquipamentoCatalogo[] = [
    ...catalogo.modulos
      .filter((m) => m.id && m.ativo)
      .map((m) => ({ id: m.id!, tipo: "modulo" as const, fabricante: m.fabricante, modelo: m.modelo, pmaxW: m.pmaxW })),
    ...catalogo.inversores
      .filter((i) => i.id && i.ativo)
      .map((i) => ({ id: i.id!, tipo: "inversor" as const, fabricante: i.fabricante, modelo: i.modelo, potenciaCaW: i.potenciaCaW })),
  ];

  const tecnico = (proposta.technical_data ?? {}) as Partial<TechnicalDataProposta>;
  const dados = dadosIniciais();
  dados.tipo = v.data.tipo;
  dados.uc = ucDoCliente(cliente);
  dados.padrao.ligacao = ligacaoDoCliente(tecnico.tipoLigacao || cliente.tipo_ligacao);
  dados.origemProposta = {
    proposalId: proposta.id,
    codigo: proposta.codigo,
    itens: itensDaProposta(tecnico.equipamentos ?? [], equipamentos),
  };

  return inserirProjeto(supabase, { client_id: proposta.client_id, proposal_id: proposta.id, tipo: dados.tipo, dados });
}

export async function salvarDadosProjetoAction(id: string, dados: DadosProjeto): Promise<Resultado<{ salvoEm: string }>> {
  if (!z.string().uuid().safeParse(id).success) return { sucesso: false, erro: "Projeto inválido." };
  const v = dadosProjetoSchema.safeParse(dados);
  if (!v.success) {
    return { sucesso: false, erro: "Algum campo tem um valor inválido; o projeto não foi salvo." };
  }

  const { supabase, user } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre novamente." };

  const { data, error } = await supabase
    .from("pv_projetos")
    .update({ dados: v.data, tipo: v.data.tipo })
    .eq("id", id)
    .select("updated_at")
    .single();
  if (error || !data) return { sucesso: false, erro: "Não foi possível salvar. Verifique a conexão e tente de novo." };
  return { sucesso: true, salvoEm: data.updated_at };
}

export async function arquivarProjetoAction(id: string, arquivar: boolean): Promise<Resultado> {
  if (!z.string().uuid().safeParse(id).success) return { sucesso: false, erro: "Projeto inválido." };
  const { supabase, user } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre novamente." };

  const { data: atual } = await supabase.from("pv_projetos").select("status").eq("id", id).single();
  if (!atual) return { sucesso: false, erro: "Projeto não encontrado." };
  const { count } = await supabase.from("pv_projeto_revisoes").select("id", { count: "exact", head: true }).eq("projeto_id", id);
  const status = arquivar ? "arquivado" : (count ?? 0) > 0 ? "emitido" : "rascunho";

  const { error } = await supabase.from("pv_projetos").update({ status }).eq("id", id);
  if (error) return { sucesso: false, erro: "Não foi possível alterar o projeto." };
  revalidatePath("/painel/projetos");
  revalidatePath(`/painel/projetos/${id}`);
  return { sucesso: true };
}

/** Dados do cadastro do cliente, para recopiar na etapa "Cliente e UC". */
export async function ucDoClienteAction(clienteId: string): Promise<Resultado<{ uc: DadosProjeto["uc"] }>> {
  if (!z.string().uuid().safeParse(clienteId).success) return { sucesso: false, erro: "Cliente inválido." };
  const { supabase } = await usuarioAtual();
  const { data: cliente } = await supabase.from("clients").select(CAMPOS_CLIENTE).eq("id", clienteId).single();
  if (!cliente) return { sucesso: false, erro: "Cliente não encontrado." };
  return { sucesso: true, uc: ucDoCliente(cliente as ClienteParaUc) };
}
