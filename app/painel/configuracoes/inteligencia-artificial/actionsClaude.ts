"use server";

import { revalidatePath } from "next/cache";
import { testarConexaoClaude } from "@/lib/projetoFv/ia/claude";
import { ESFORCOS_IA, ESFORCO_PADRAO } from "@/lib/projetoFv/ia/limites";
import { registrarUsoIa } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

/** IDs da Anthropic: "claude-" + letras minúsculas, números e hífens. */
const ID_MODELO = /^claude-[a-z0-9][a-z0-9-]{1,60}$/;

type Resultado = { sucesso: true; mensagem?: string } | { sucesso: false; erro: string };

/** Modelo e esforço do Claude usados no "Importar de PDF" do Projeto FV. */
export async function salvarModeloClaudeAction(modelo: string, esforco: string = ESFORCO_PADRAO): Promise<Resultado> {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre de novo." };
  if (!admin) return { sucesso: false, erro: "Somente administradores podem alterar o modelo." };
  const id = modelo.trim();
  if (!ID_MODELO.test(id)) return { sucesso: false, erro: 'ID de modelo inválido. Use o ID exato da Anthropic, ex.: "claude-sonnet-5-6".' };

  if (!(ESFORCOS_IA as readonly string[]).includes(esforco)) return { sucesso: false, erro: "Esforço inválido." };

  const { data, error } = await supabase.from("pv_configuracoes").update({ ia_modelo: id, ia_esforco: esforco }).eq("unica", true).select("id");
  if (error || !data?.length) return { sucesso: false, erro: "Não foi possível salvar. A migration 0012 já foi aplicada?" };
  revalidatePath("/painel/configuracoes/inteligencia-artificial");
  return { sucesso: true };
}

/** Confere a chave e o ID do modelo na Anthropic, sem gastar tokens. */
export async function testarConexaoClaudeAction(modelo: string): Promise<Resultado> {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return { sucesso: false, erro: "Sessão expirada. Entre de novo." };
  if (!admin) return { sucesso: false, erro: "Somente administradores podem testar a conexão." };
  const id = modelo.trim();
  if (!ID_MODELO.test(id)) return { sucesso: false, erro: "ID de modelo inválido." };

  const inicio = Date.now();
  const r = await testarConexaoClaude(id);
  await registrarUsoIa(supabase, {
    operacao: "testar_conexao",
    modelo: id,
    resultado: r.ok ? "sucesso" : "erro",
    categoriaErro: r.categoria,
    codigoHttp: r.codigoHttp,
    mensagem: r.ok ? null : r.mensagem,
    duracaoMs: Date.now() - inicio,
    userId: user.id,
  });
  revalidatePath("/painel/configuracoes/inteligencia-artificial");
  return r.ok ? { sucesso: true, mensagem: r.mensagem } : { sucesso: false, erro: r.mensagem };
}
