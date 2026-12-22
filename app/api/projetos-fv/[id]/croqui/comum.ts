/** Validação comum das rotas do croqui. */
import { NextResponse } from "next/server";
import { zoomValido } from "@/lib/projetoFv/croqui";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

/** Usuário autenticado e projeto existente (RLS); devolve a resposta de erro quando falha. */
export async function abrirProjeto(id: string) {
  const { supabase, user } = await usuarioAtual();
  if (!user) return { erro: NextResponse.json({ erro: "Não autenticado." }, { status: 401 }) } as const;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { erro: NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 }) } as const;
  const { data: projeto } = await supabase.from("pv_projetos").select("id, status").eq("id", id).maybeSingle();
  if (!projeto) return { erro: NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 }) } as const;
  return { supabase, projeto } as const;
}

/** lat/lon/zoom da URL (o ponto pode ser o da tela, ainda não salvo). */
export function lerPonto(url: URL): { lat: number; lon: number; zoom: number } | null {
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  const zoom = zoomValido(url.searchParams.get("zoom"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180 || zoom == null) return null;
  if (url.searchParams.get("lat") === null || url.searchParams.get("lon") === null) return null;
  return { lat, lon, zoom };
}
