/**
 * GET /api/projetos-fv/[id]/croqui/vias?lat=&lon=&zoom=[&buscar=1][&forcar=1]
 *
 * Vias do OpenStreetMap recortadas para a área do croqui, as mesmas que vão
 * para a prancha. Sem `buscar`, só lê o cache (não consulta a Overpass).
 * Com `buscar=1`, consulta a Overpass se o cache não cobrir a área; com
 * `forcar=1`, consulta de novo mesmo com cache.
 *
 * POST ?lat=&lon=&zoom=   body: { servidor, vias }
 *
 * Reserva: grava no cache a consulta feita pelo navegador, depois de validada.
 */
import { NextResponse, type NextRequest } from "next/server";
import { raioConsultaM, viasParaPrancha } from "@/lib/projetoFv/croqui";
import { guardarVias, obterVias, viasEmCache, type ViasCarregadas } from "@/lib/projetoFv/croquiServidor";
import { TAMANHO_MAX_VIAS, viasDoNavegadorSchema } from "@/lib/projetoFv/croquiNavegador";
import { ErroOverpass } from "@/lib/projetoFv/overpass";
import { abrirProjeto, lerPonto } from "../comum";

export const runtime = "nodejs";
// 3 servidores × 2 tentativas × 25 s, mais as esperas (orçamento de 160 s em overpass.ts).
export const maxDuration = 180;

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
      ? await obterVias(aberto.supabase, ponto.lat, ponto.lon, ponto.zoom, { forcar })
      : await viasEmCache(aberto.supabase, ponto.lat, ponto.lon, ponto.zoom);
    if (!carregadas) return NextResponse.json({ vias: null }, { headers: { "Cache-Control": "no-store" } });
    return responder(carregadas, ponto);
  } catch (e) {
    if (e instanceof ErroOverpass) return NextResponse.json({ erro: e.message, tentativas: e.tentativas }, { status: 502 });
    throw e;
  }
}

/** Vias que o navegador do usuário buscou na Overpass, quando o servidor não conseguiu. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const aberto = await abrirProjeto(id);
  if ("erro" in aberto) return aberto.erro;
  const ponto = lerPonto(new URL(request.url));
  if (!ponto) return NextResponse.json({ erro: "Coordenadas ou zoom inválidos." }, { status: 400 });

  if (Number(request.headers.get("content-length") ?? 0) > TAMANHO_MAX_VIAS) {
    return NextResponse.json({ erro: "Resposta do mapa grande demais." }, { status: 413 });
  }
  const texto = await request.text();
  if (texto.length > TAMANHO_MAX_VIAS) return NextResponse.json({ erro: "Resposta do mapa grande demais." }, { status: 413 });
  let bruto: unknown = null;
  try {
    bruto = JSON.parse(texto);
  } catch {
    // cai na validação abaixo
  }
  // O raio é sempre o do servidor; os pontos precisam estar dentro dele.
  const raioM = raioConsultaM(ponto.zoom, ponto.lat);
  const lido = viasDoNavegadorSchema(ponto.lat, ponto.lon, raioM).safeParse(bruto);
  if (!lido.success) {
    console.error(`[croqui-vias] navegador: dados recusados (${lido.error.issues[0]?.path.join(".")}: ${lido.error.issues[0]?.message}).`);
    return NextResponse.json({ erro: "O mapa recebido do navegador não está no formato esperado." }, { status: 422 });
  }
  const { servidor, vias } = lido.data;
  console.info(`[croqui-vias] navegador servidor=${servidor} vias=${vias.length} resultado=ok`);
  const gravado = await guardarVias(aberto.supabase, ponto.lat, ponto.lon, raioM, vias, `navegador:${servidor}`);
  return responder({ vias, origem: "navegador", raioM, ...gravado }, ponto);
}

function responder(c: ViasCarregadas, ponto: { lat: number; lon: number; zoom: number }) {
  return NextResponse.json(
    {
      vias: viasParaPrancha(c.vias, ponto.lat, ponto.lon, ponto.zoom),
      consultadoEm: c.consultadoEm,
      origem: c.origem,
      guardado: c.guardado,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
