/**
 * GET /api/projetos-fv/[id]/croqui/satelite?lat=&lon=&zoom=
 *
 * Imagem de satélite (Google Static Maps) da área do croqui. A chave fica no
 * servidor: o navegador só recebe a imagem. 404 se a chave não estiver configurada.
 */
import { NextResponse, type NextRequest } from "next/server";
import { ErroCroqui, buscarSatelite, sateliteDisponivel } from "@/lib/projetoFv/croquiServidor";
import { abrirProjeto, lerPonto } from "../comum";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const aberto = await abrirProjeto(id);
  if ("erro" in aberto) return aberto.erro;
  if (!sateliteDisponivel()) return NextResponse.json({ erro: "Imagem de satélite não configurada." }, { status: 404 });
  const ponto = lerPonto(new URL(request.url));
  if (!ponto) return NextResponse.json({ erro: "Coordenadas ou zoom inválidos." }, { status: 400 });
  try {
    const img = await buscarSatelite(ponto.lat, ponto.lon, ponto.zoom);
    return new NextResponse(Buffer.from(img.bytes), { headers: { "Content-Type": img.tipo, "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    if (e instanceof ErroCroqui) return NextResponse.json({ erro: e.message }, { status: 502 });
    throw e;
  }
}
