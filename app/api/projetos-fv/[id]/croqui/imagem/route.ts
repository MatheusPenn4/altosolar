/**
 * POST /api/projetos-fv/[id]/croqui/imagem   (multipart: arquivo, anterior?)
 *   Guarda a imagem própria do croqui (PNG ou JPEG) e devolve o caminho. A tela
 *   grava o caminho em `dados.croqui.imagemPath`. A imagem anterior deste
 *   projeto, se informada, é apagada.
 * GET  /api/projetos-fv/[id]/croqui/imagem?caminho=
 *   Devolve a imagem para a prévia da tela.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { BUCKET_CROQUI, TAMANHO_MAX_IMAGEM, caminhoImagemValido, lerImagemCroqui } from "@/lib/projetoFv/croquiServidor";
import { abrirProjeto } from "../comum";

export const runtime = "nodejs";

function tipoPelaAssinatura(b: Uint8Array): "png" | "jpg" | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  return null;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const aberto = await abrirProjeto(id);
  if ("erro" in aberto) return aberto.erro;
  if (aberto.projeto.status === "arquivado") return NextResponse.json({ erro: "Projeto arquivado." }, { status: 409 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ erro: "Envio inválido." }, { status: 400 });
  }
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof Blob)) return NextResponse.json({ erro: "Escolha uma imagem." }, { status: 400 });
  if (arquivo.size > TAMANHO_MAX_IMAGEM) {
    return NextResponse.json({ erro: "Imagem grande demais (máximo 2,5 MB)." }, { status: 413 });
  }
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const ext = tipoPelaAssinatura(bytes);
  if (!ext) return NextResponse.json({ erro: "Use uma imagem PNG ou JPEG." }, { status: 415 });

  const caminho = `${id}/croqui/${randomUUID()}.${ext}`;
  const { error } = await aberto.supabase.storage
    .from(BUCKET_CROQUI)
    .upload(caminho, bytes, { contentType: ext === "png" ? "image/png" : "image/jpeg", upsert: false });
  if (error) {
    console.error(`Projeto FV ${id}: imagem do croqui não gravada (${error.message}).`);
    return NextResponse.json({ erro: "Não foi possível guardar a imagem." }, { status: 500 });
  }
  const anterior = form.get("anterior");
  if (typeof anterior === "string" && caminhoImagemValido(id, anterior) && anterior !== caminho) {
    await aberto.supabase.storage.from(BUCKET_CROQUI).remove([anterior]);
  }
  return NextResponse.json({ caminho });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const aberto = await abrirProjeto(id);
  if ("erro" in aberto) return aberto.erro;
  const caminho = new URL(request.url).searchParams.get("caminho");
  const img = await lerImagemCroqui(aberto.supabase, id, caminho);
  if (!img) return NextResponse.json({ erro: "Imagem não encontrada." }, { status: 404 });
  return new NextResponse(Buffer.from(img.bytes), { headers: { "Content-Type": img.tipo, "Cache-Control": "private, max-age=600" } });
}
