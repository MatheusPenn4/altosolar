"use server";

import { revalidatePath } from "next/cache";
import { kitProtecoesSchema, type KitProtecoes } from "@/lib/projetoFv/kit";
import { usuarioAtual } from "@/lib/projetoFv/servidor";
import { regrasCalculoSchema, type RegrasCalculo } from "@/lib/projetoFv/calculo";

export async function salvarKitProtecoesAction(kit: KitProtecoes): Promise<{ sucesso: true } | { sucesso: false; erro: string }> {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre de novo." };
  if (!admin) return { sucesso: false, erro: "Somente administradores podem alterar o kit padrão." };

  const validacao = kitProtecoesSchema.safeParse(kit);
  if (!validacao.success) return { sucesso: false, erro: "Há um valor inválido. Use números maiores que zero." };

  const { data, error } = await supabase
    .from("pv_configuracoes")
    .update({ kit_protecoes: validacao.data })
    .eq("unica", true)
    .select("id");
  if (error || !data?.length) return { sucesso: false, erro: "Não foi possível salvar. A migration 0010 já foi aplicada?" };

  revalidatePath("/painel/configuracoes/projeto-fv");
  return { sucesso: true };
}

/** Liga/desliga o "Importar de PDF" com IA (começa desligado). */
export async function salvarImportacaoIaAction(ativa: boolean): Promise<{ sucesso: true } | { sucesso: false; erro: string }> {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre de novo." };
  if (!admin) return { sucesso: false, erro: "Somente administradores podem ligar ou desligar a importação com IA." };

  const { data, error } = await supabase
    .from("pv_configuracoes")
    .update({ ia_importacao_ativa: ativa === true })
    .eq("unica", true)
    .select("id");
  if (error || !data?.length) return { sucesso: false, erro: "Não foi possível salvar. A migration 0012 já foi aplicada?" };

  revalidatePath("/painel/configuracoes/projeto-fv");
  return { sucesso: true };
}

/** Regras ajustáveis da proteção por string (migration 0013). Só administradores. */
export async function salvarRegrasCalculoAction(regras: RegrasCalculo): Promise<{ sucesso: true } | { sucesso: false; erro: string }> {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre de novo." };
  if (!admin) return { sucesso: false, erro: "Somente administradores podem alterar as regras de cálculo." };

  const validacao = regrasCalculoSchema.safeParse(regras);
  if (!validacao.success) return { sucesso: false, erro: "Opção inválida." };

  const { data, error } = await supabase
    .from("pv_configuracoes")
    .update({
      protecao_string_criterio: validacao.data.protecaoStringCriterio,
      protecao_string_polos: validacao.data.protecaoStringPolos,
    })
    .eq("unica", true)
    .select("id");
  if (error || !data?.length) return { sucesso: false, erro: "Não foi possível salvar. A migration 0013 já foi aplicada?" };

  revalidatePath("/painel/configuracoes/projeto-fv");
  return { sucesso: true };
}
