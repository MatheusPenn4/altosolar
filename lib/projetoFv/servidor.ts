/**
 * Utilidades server-side do módulo Projeto FV. Só importar de Server
 * Components, Server Actions e Route Handlers.
 */
import { createClient } from "@/lib/supabase/server";
import { inversorDaLinha, moduloDaLinha } from "./equipamentos";
import type { CatalogoCompleto } from "./catalogo";
import { lerKitProtecoes, type KitProtecoes } from "./kit";
import { montarEntradaCalculo } from "./chamarMotor";
import { REGRAS_PADRAO, regrasCalculoSchema, type RegrasCalculo } from "./calculo";
import { lerDadosProjeto } from "./schema";

export async function usuarioAtual() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, user: null, admin: false };
  const { data: perfil } = await supabase.from("profiles").select("is_admin, ativo").eq("id", user.id).maybeSingle();
  return { supabase, user, admin: perfil?.is_admin === true && perfil?.ativo !== false };
}

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

/** Todo o cadastro de equipamentos (ativos e desativados — projetos antigos podem usar os desativados). */
export async function carregarCatalogo(supabase: ClienteSupabase): Promise<CatalogoCompleto> {
  const [{ data: m }, { data: i }] = await Promise.all([
    supabase.from("pv_modulos").select("*").order("fabricante").order("modelo"),
    supabase.from("pv_inversores").select("*").order("fabricante").order("modelo"),
  ]);
  return { modulos: (m ?? []).map(moduloDaLinha), inversores: (i ?? []).map(inversorDaLinha) };
}

/** Kit padrão de proteções (null se a migration 0010 ainda não foi aplicada). */
export async function carregarKitProtecoes(supabase: ClienteSupabase): Promise<KitProtecoes | null> {
  const { data, error } = await supabase.from("pv_configuracoes").select("kit_protecoes").maybeSingle();
  if (error || !data) return null;
  return lerKitProtecoes(data.kit_protecoes);
}

/**
 * Regras ajustáveis do cálculo (Configurações → Projeto FV, migration 0013).
 * Sem a migration, ou com valor inesperado, vale o padrão conservador.
 */
export async function carregarRegrasCalculo(supabase: ClienteSupabase): Promise<{ regras: RegrasCalculo; migrationAplicada: boolean }> {
  const { data, error } = await supabase
    .from("pv_configuracoes")
    .select("protecao_string_criterio, protecao_string_polos")
    .maybeSingle();
  if (error || !data) return { regras: { ...REGRAS_PADRAO }, migrationAplicada: false };
  const lido = regrasCalculoSchema.safeParse({
    protecaoStringCriterio: data.protecao_string_criterio ?? undefined,
    protecaoStringPolos: data.protecao_string_polos ?? undefined,
  });
  return { regras: lido.success ? lido.data : { ...REGRAS_PADRAO }, migrationAplicada: true };
}

/**
 * Projeto + entrada do cálculo montada a partir do que está SALVO.
 * `problemas` não vazio = dados salvos com formato inesperado (não calcular).
 */
export async function carregarProjetoParaCalculo(supabase: ClienteSupabase, id: string) {
  const { data: projeto, error } = await supabase.from("pv_projetos").select("id, codigo, status, dados").eq("id", id).maybeSingle();
  if (error || !projeto) return null;
  const { dados, problemas } = lerDadosProjeto(projeto.dados);
  const [catalogo, { regras }] = await Promise.all([carregarCatalogo(supabase), carregarRegrasCalculo(supabase)]);
  return { projeto, dados, problemas, catalogo, entrada: montarEntradaCalculo(dados, catalogo, regras) };
}
