/**
 * GET /api/projetos-fv/[id]/revisoes/[revisao]
 *
 * Baixa o PDF de uma revisão emitida: redireciona para uma URL assinada de
 * curta duração do bucket privado `projetos-fv`.
 */
import { NextResponse, type NextRequest } from "next/server";
import { rotuloRevisao } from "@/lib/projetoFv/codigo";
import { nomeArquivoRevisao } from "@/lib/projetoFv/prancha";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export const runtime = "nodejs";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string; revisao: string }> }) {
  const { id, revisao } = await params;
  const numero = Number(revisao);
  if (!Number.isInteger(numero) || numero < 0) return NextResponse.json({ erro: "Revisão inválida." }, { status: 400 });
  const { supabase, user } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });

  const { data: linha } = await supabase
    .from("pv_projeto_revisoes")
    .select("pdf_path, nome_arquivo")
    .eq("projeto_id", id)
    .eq("revisao", numero)
    .maybeSingle();
  if (!linha?.pdf_path) return NextResponse.json({ erro: "Revisão não encontrada." }, { status: 404 });

  const nome = nomeArquivoRevisao(linha.nome_arquivo ?? "prancha.pdf", rotuloRevisao(numero));
  const { data, error } = await supabase.storage.from("projetos-fv").createSignedUrl(linha.pdf_path, 60, { download: nome });
  if (error || !data?.signedUrl) return NextResponse.json({ erro: "Não foi possível gerar o link do PDF." }, { status: 500 });
  return NextResponse.redirect(data.signedUrl, 303);
}
