/**
 * Fonte técnica de um equipamento (datasheet em PDF ou foto da plaqueta).
 *
 * POST (multipart, campo "arquivo") — só administradores. Salva no bucket
 *   privado `equipamentos-fontes`, nomeado pelo SHA-256 do conteúdo (upload
 *   repetido do mesmo arquivo é idempotente; a Fase 6 usa o hash para não
 *   reprocessar um datasheet já lido).
 * GET ?path=… — qualquer usuário ativo; redireciona para uma URL assinada (5 min).
 */
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export const runtime = "nodejs";

const BUCKET = "equipamentos-fontes";
const TAMANHO_MAXIMO_BYTES = 15 * 1024 * 1024;

const TIPOS: { mime: string; ext: string; assinatura: (b: Buffer) => boolean }[] = [
  { mime: "application/pdf", ext: "pdf", assinatura: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mime: "image/png", ext: "png", assinatura: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", ext: "jpg", assinatura: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/webp", ext: "webp", assinatura: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
];

export async function POST(request: NextRequest) {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });
  if (!admin) return NextResponse.json({ erro: "Apenas administradores podem alterar o cadastro de equipamentos." }, { status: 403 });

  const formData = await request.formData();
  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File)) return NextResponse.json({ erro: "Nenhum arquivo enviado." }, { status: 400 });
  if (arquivo.size > TAMANHO_MAXIMO_BYTES) return NextResponse.json({ erro: "Arquivo maior que o limite de 15 MB." }, { status: 400 });

  const bytes = Buffer.from(await arquivo.arrayBuffer());
  const tipo = TIPOS.find((t) => t.assinatura(bytes));
  if (!tipo) return NextResponse.json({ erro: "Envie um PDF ou uma imagem (PNG, JPG ou WEBP)." }, { status: 400 });

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const caminho = `${sha256}.${tipo.ext}`;

  const { error } = await supabase.storage.from(BUCKET).upload(caminho, bytes, { contentType: tipo.mime, upsert: false });
  if (error && !/already exists|duplicate/i.test(error.message)) {
    return NextResponse.json({ erro: "Falha ao salvar o arquivo no armazenamento." }, { status: 500 });
  }

  return NextResponse.json({ sucesso: true, caminho, sha256, nomeOriginal: arquivo.name });
}

export async function GET(request: NextRequest) {
  const { supabase, user } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });

  const caminho = request.nextUrl.searchParams.get("path") ?? "";
  if (!/^[a-f0-9]{64}\.(pdf|png|jpg|webp)$/.test(caminho)) {
    return NextResponse.json({ erro: "Arquivo inválido." }, { status: 400 });
  }

  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho, 60 * 5);
  if (error || !data) return NextResponse.json({ erro: "Arquivo não encontrado." }, { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
