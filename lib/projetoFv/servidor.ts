/**
 * Utilidades server-side do módulo Projeto FV. Só importar de Server
 * Components, Server Actions e Route Handlers.
 */
import { createClient } from "@/lib/supabase/server";
import { inversorDaLinha, moduloDaLinha } from "./equipamentos";
import type { CatalogoCompleto } from "./catalogo";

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
