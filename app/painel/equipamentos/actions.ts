"use server";

import { revalidatePath } from "next/cache";
import {
  inversorParaLinha,
  inversorSchema,
  moduloParaLinha,
  moduloSchema,
  type InversorFormValues,
  type ModuloFormValues,
} from "@/lib/projetoFv/equipamentos";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export interface ResultadoAcaoEquipamento {
  sucesso: boolean;
  erro?: string;
  id?: string;
}

const MSG_ADMIN = "Apenas administradores podem alterar o cadastro de equipamentos.";

function mensagemErroBanco(mensagem: string): string {
  if (/duplicate key|unique/i.test(mensagem)) return "Já existe um equipamento com este fabricante e modelo.";
  if (/row-level security/i.test(mensagem)) return MSG_ADMIN;
  return mensagem;
}

async function salvar(
  tabela: "pv_modulos" | "pv_inversores",
  id: string | undefined,
  linha: Record<string, unknown>
): Promise<ResultadoAcaoEquipamento> {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Faça login novamente." };
  if (!admin) return { sucesso: false, erro: MSG_ADMIN };

  if (id) {
    const { data, error } = await supabase.from(tabela).update(linha).eq("id", id).select("id").maybeSingle();
    if (error) return { sucesso: false, erro: mensagemErroBanco(error.message) };
    if (!data) return { sucesso: false, erro: "Equipamento não encontrado." };
  } else {
    const { data, error } = await supabase.from(tabela).insert(linha).select("id").single();
    if (error) return { sucesso: false, erro: mensagemErroBanco(error.message) };
    id = data.id as string;
  }
  revalidatePath("/painel/equipamentos");
  return { sucesso: true, id };
}

export async function salvarModuloAction(valores: ModuloFormValues): Promise<ResultadoAcaoEquipamento> {
  const v = moduloSchema.safeParse(valores);
  if (!v.success) return { sucesso: false, erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  return salvar("pv_modulos", v.data.id, moduloParaLinha(v.data));
}

export async function salvarInversorAction(valores: InversorFormValues): Promise<ResultadoAcaoEquipamento> {
  const v = inversorSchema.safeParse(valores);
  if (!v.success) return { sucesso: false, erro: v.error.issues[0]?.message ?? "Dados inválidos." };
  return salvar("pv_inversores", v.data.id, inversorParaLinha(v.data));
}

export async function alterarAtivoEquipamentoAction(
  tipo: "modulo" | "inversor",
  id: string,
  ativo: boolean
): Promise<ResultadoAcaoEquipamento> {
  return salvar(tipo === "modulo" ? "pv_modulos" : "pv_inversores", id, { ativo });
}
