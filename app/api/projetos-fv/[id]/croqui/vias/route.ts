/**
 * GET /api/projetos-fv/[id]/croqui/vias?lat=&lon=&zoom=[&buscar=1][&forcar=1]
 *
 * Vias do OpenStreetMap recortadas para a área do croqui, as mesmas que vão
 * para a prancha. Sem `buscar`, só lê o cache (não consulta a Overpass).
 * Com `buscar=1`, consulta a Overpass se o cache não cobrir a área; com
 * `forcar=1`, consulta de novo mesmo com cache.
 */
import { NextResponse, type NextRequest } from "next/server";
import { viasParaPrancha } from "@/lib/projetoFv/croqui";
import { ErroCroqui, obterVias, viasEmCache } from "@/lib/projetoFv/croquiServidor";
import { abrirProjeto, lerPonto } from "../comum";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const aberto = await abrirProjeto(id);
  if ("erro" in aberto) return aberto.erro;
  const url = new URL(request.url);
  const ponto = lerPonto(url);
  if (!ponto) return NextResponse.json({ erro: "Coordenadas ou zoom inválidos." }, { status: 400 });

  const buscar = url.searchParams.get("buscar") === "1";
  const forcar = url.searchParams.get("forcar") === "1";
  try {
    const carregadas = buscar || forcar
      ? await obterVias(aberto.supabase, ponto.lat, ponto.lon, ponto.zoom, forcar)
      : await viasEmCache(aberto.supabase, ponto.lat, ponto.lon, ponto.zoom);
    if (!carregadas) return NextResponse.json({ vias: null }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(
      {
        vias: viasParaPrancha(carregadas.vias, ponto.lat, ponto.lon, ponto.zoom),
        consultadoEm: carregadas.consultadoEm,
        origem: carregadas.origem,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof ErroCroqui) return NextResponse.json({ erro: e.message }, { status: 502 });
    throw e;
  }
}
