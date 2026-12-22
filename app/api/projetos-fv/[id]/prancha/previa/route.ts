/**
 * POST /api/projetos-fv/[id]/prancha/previa
 *
 * Gera a prévia da prancha (sem número de revisão, com a marca "PRÉVIA") a
 * partir do que está SALVO e devolve o PDF. Nada é guardado no Storage; o
 * resultado do cálculo usado no desenho atualiza a última verificação.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { UltimaVerificacao } from "@/lib/projetoFv/calculo";
import { chamarGeradorPrancha, hashEntrada, urlGeradorPrancha } from "@/lib/projetoFv/chamarMotor";
import { montarDocumentoComCroqui } from "@/lib/projetoFv/croquiServidor";
import { CABECALHO_FALTAS, ErroPrancha, STATUS_ERRO_PRANCHA, codificarFaltas } from "@/lib/projetoFv/prancha";
import { carregarProjetoParaCalculo, usuarioAtual } from "@/lib/projetoFv/servidor";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });

  const carregado = await carregarProjetoParaCalculo(supabase, id);
  if (!carregado) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });
  const { projeto, dados, problemas, entrada } = carregado;
  if (problemas.length > 0) {
    return NextResponse.json({ erro: "Há campos inválidos no projeto. Corrija-os antes de gerar a prancha.", problemas }, { status: 422 });
  }

  try {
    const documento = await montarDocumentoComCroqui(supabase, id, projeto.codigo, null, dados);
    const prancha = await chamarGeradorPrancha(entrada, documento, urlGeradorPrancha(request.headers));
    if (projeto.status !== "arquivado") {
      const verificacao: UltimaVerificacao = {
        verificadoEm: new Date().toISOString(),
        entradaSha256: hashEntrada(entrada),
        resultado: prancha.resultado,
      };
      await supabase.from("pv_projetos").update({ ultima_verificacao: verificacao }).eq("id", id);
    }
    return new NextResponse(new Uint8Array(prancha.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="PREVIA_${prancha.nomeArquivo}"`,
        "Cache-Control": "no-store",
        "X-Contagem-Erros": String(prancha.resultado.contagem.erro),
        [CABECALHO_FALTAS]: codificarFaltas(prancha.faltasEmissao),
      },
    });
  } catch (erro) {
    if (erro instanceof ErroPrancha) {
      console.error(`Projeto FV ${id}: prévia da prancha não gerada (${erro.tipo}).`);
      return NextResponse.json({ erro: erro.message, tipo: erro.tipo }, { status: STATUS_ERRO_PRANCHA[erro.tipo] ?? 500 });
    }
    throw erro;
  }
}
