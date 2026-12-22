/**
 * Importar de PDF (projeto): lê os formulários da Energisa ou uma prancha
 * antiga com o Claude e devolve os dados lidos. NÃO grava nada no projeto —
 * a tela de revisão mostra cada campo e o usuário confirma o que aplicar.
 *
 * POST multipart, campo "arquivo" (PDF ou imagem, até 4 MB).
 */
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { extrairComClaude } from "@/lib/projetoFv/ia/claude";
import { INSTRUCOES_PROJETO, extracaoProjetoSchema } from "@/lib/projetoFv/ia/esquemas";
import { camposPreenchidosProjeto } from "@/lib/projetoFv/ia/projeto";
import { MENSAGEM_ARQUIVO_GRANDE, PRAZO_IA_MS, TAMANHO_MAXIMO_IMPORTACAO, lerConfigImportacaoIa, registrarUsoIa, tipoDoArquivo } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export const runtime = "nodejs";
// Fluid compute: até 300 s por função. 120 s cobre leituras com esforço alto;
// a chamada à Anthropic tem prazo de 110 s (PRAZO_IA_MS) para sobrar tempo à resposta.
export const maxDuration = 120;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Sessão expirada. Entre de novo." }, { status: 401 });

  const config = await lerConfigImportacaoIa(supabase);
  if (!config.disponivel) return NextResponse.json({ erro: "A importação com IA está desligada." }, { status: 409 });

  const { data: projeto } = await supabase.from("pv_projetos").select("id, status").eq("id", id).maybeSingle();
  if (!projeto) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });
  if (projeto.status === "arquivado") return NextResponse.json({ erro: "Projeto arquivado: desarquive para editar." }, { status: 409 });

  const form = await request.formData().catch(() => null);
  const arquivo = form?.get("arquivo");
  if (!(arquivo instanceof File)) return NextResponse.json({ erro: "Nenhum arquivo enviado." }, { status: 400 });
  if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO) return NextResponse.json({ erro: MENSAGEM_ARQUIVO_GRANDE }, { status: 400 });
  const bytes = Buffer.from(await arquivo.arrayBuffer());
  const tipo = tipoDoArquivo(bytes);
  if (!tipo) return NextResponse.json({ erro: "Envie um PDF ou uma imagem (PNG, JPG ou WEBP)." }, { status: 400 });
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  const r = await extrairComClaude({
    modelo: config.modelo,
    arquivo: { bytes, mime: tipo.mime },
    instrucoes: INSTRUCOES_PROJETO,
    esquema: extracaoProjetoSchema,
    prazoMs: PRAZO_IA_MS,
    esforco: config.esforco,
  });

  const campos = r.ok ? camposPreenchidosProjeto(r.dados) : null;
  await registrarUsoIa(supabase, {
    operacao: "pv_importar_projeto",
    modelo: r.modelo,
    resultado: r.ok ? "sucesso" : "erro",
    categoriaErro: r.ok ? null : r.categoria,
    codigoHttp: r.ok ? null : r.codigoHttp,
    mensagem: r.ok ? null : r.mensagemLog,
    duracaoMs: r.duracaoMs,
    uso: r.uso,
    camposExtraidos: campos,
    arquivoSha256: sha256,
    userId: user.id,
  });

  const uso = { modelo: r.modelo, tokensEntrada: r.uso.tokensEntrada, tokensSaida: r.uso.tokensSaida, custoUsd: r.uso.custoUsd, duracaoMs: r.duracaoMs };
  if (!r.ok) return NextResponse.json({ erro: r.erro, uso }, { status: 502 });
  return NextResponse.json({ sucesso: true, extracao: r.dados, uso, camposExtraidos: campos });
}
