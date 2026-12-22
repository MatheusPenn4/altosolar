/**
 * POST /api/projetos-fv/[id]/prancha/emitir   body: { confirmarErros?: boolean }
 *
 * Emite a próxima revisão (R00, R01…) a partir do que está SALVO:
 *   1. pendências que bloqueiam → 422 (nada é gerado);
 *   2. gera a prancha; se o cálculo tem ERRO e o usuário ainda não confirmou,
 *      responde 409 com os erros (a tela pergunta "emitir mesmo assim");
 *   3. grava o PDF no Storage (bucket privado `projetos-fv`) e a revisão em
 *      `pv_projeto_revisoes`, com a cópia completa da entrada, o resultado, os
 *      alertas e quem emitiu (e, se for o caso, confirmou com erros).
 */
import { NextResponse, type NextRequest } from "next/server";
import type { UltimaVerificacao } from "@/lib/projetoFv/calculo";
import { montarCatalogo } from "@/lib/projetoFv/catalogo";
import { chamarGeradorPrancha, hashEntrada, urlGeradorPrancha } from "@/lib/projetoFv/chamarMotor";
import { rotuloRevisao } from "@/lib/projetoFv/codigo";
import { pendenciasDoProjeto } from "@/lib/projetoFv/pendencias";
import { montarDocumentoComCroqui } from "@/lib/projetoFv/croquiServidor";
import { ErroPrancha, STATUS_ERRO_PRANCHA, alertasDoResultado } from "@/lib/projetoFv/prancha";
import { carregarProjetoParaCalculo, usuarioAtual } from "@/lib/projetoFv/servidor";

export const runtime = "nodejs";
export const maxDuration = 60;

const BUCKET = "projetos-fv";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });
  const corpo = await request.json().catch(() => ({}));
  const confirmarErros = corpo?.confirmarErros === true;

  const carregado = await carregarProjetoParaCalculo(supabase, id);
  if (!carregado) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });
  const { projeto, dados, problemas, catalogo, entrada } = carregado;
  if (projeto.status === "arquivado") return NextResponse.json({ erro: "Projeto arquivado: desarquive para emitir." }, { status: 409 });
  if (problemas.length > 0) {
    return NextResponse.json({ erro: "Há campos inválidos no projeto. Corrija-os antes de emitir.", problemas }, { status: 422 });
  }
  const bloqueios = pendenciasDoProjeto(dados, montarCatalogo(catalogo)).filter((p) => p.bloqueia);
  if (bloqueios.length > 0) {
    return NextResponse.json(
      { erro: `Há ${bloqueios.length} pendência(s) que impedem a emissão.`, pendencias: bloqueios.map((p) => p.mensagem) },
      { status: 422 },
    );
  }

  const { data: ultima } = await supabase
    .from("pv_projeto_revisoes")
    .select("revisao")
    .eq("projeto_id", id)
    .order("revisao", { ascending: false })
    .limit(1)
    .maybeSingle();
  const numero = ultima ? ultima.revisao + 1 : 0;
  const rotulo = rotuloRevisao(numero);

  let prancha;
  try {
    const documento = await montarDocumentoComCroqui(supabase, id, projeto.codigo, rotulo, dados);
    prancha = await chamarGeradorPrancha(entrada, documento, urlGeradorPrancha(request.headers));
  } catch (erro) {
    if (erro instanceof ErroPrancha) {
      console.error(`Projeto FV ${id}: emissão não gerada (${erro.tipo}).`);
      return NextResponse.json({ erro: erro.message, tipo: erro.tipo }, { status: STATUS_ERRO_PRANCHA[erro.tipo] ?? 500 });
    }
    throw erro;
  }

  const verificacao: UltimaVerificacao = { verificadoEm: new Date().toISOString(), entradaSha256: hashEntrada(entrada), resultado: prancha.resultado };
  // Revisão emitida não sai com "—": antes de qualquer confirmação, pede o que falta.
  if (prancha.faltasEmissao.length > 0) {
    await supabase.from("pv_projetos").update({ ultima_verificacao: verificacao }).eq("id", id);
    return NextResponse.json(
      {
        erro:
          prancha.faltasEmissao.length === 1
            ? 'Preencha o item abaixo antes de emitir: ele sairia como "—" na prancha.'
            : `Preencha os ${prancha.faltasEmissao.length} itens abaixo antes de emitir: eles sairiam como "—" na prancha.`,
        faltas: prancha.faltasEmissao,
      },
      { status: 422 },
    );
  }
  const erros = prancha.resultado.verificacoes.filter((v) => v.status === "erro");
  if (erros.length > 0 && !confirmarErros) {
    await supabase.from("pv_projetos").update({ ultima_verificacao: verificacao }).eq("id", id);
    return NextResponse.json(
      {
        erro: `O cálculo tem ${erros.length} erro(s) em aberto.`,
        precisaConfirmar: true,
        revisao: rotulo,
        erros: erros.map((v) => ({ alvo: v.alvo, titulo: v.titulo, mensagem: v.mensagem })),
      },
      { status: 409 },
    );
  }

  const caminho = `${id}/${rotulo}.pdf`;
  const { error: erroUpload } = await supabase.storage.from(BUCKET).upload(caminho, prancha.pdf, { contentType: "application/pdf", upsert: false });
  if (erroUpload) {
    console.error(`Projeto FV ${id}: falha ao gravar o PDF da ${rotulo}.`);
    return NextResponse.json({ erro: "Não foi possível gravar o PDF. Outra emissão pode estar em andamento; recarregue a página." }, { status: 409 });
  }

  const { data: revisao, error: erroRevisao } = await supabase
    .from("pv_projeto_revisoes")
    .insert({
      projeto_id: id,
      revisao: numero,
      entrada,
      resultado_calculo: prancha.resultado,
      alertas: alertasDoResultado(prancha.resultado),
      confirmado_com_erros: erros.length > 0,
      pdf_path: caminho,
      pdf_sha256: prancha.sha256,
      pdf_tamanho_bytes: prancha.tamanhoBytes,
      folhas: prancha.folhas,
      nome_arquivo: prancha.nomeArquivo,
      gerador_versao: prancha.versaoGerador,
      gerado_por: user.id,
    })
    .select("id, revisao, gerado_em, confirmado_com_erros, nome_arquivo")
    .single();
  if (erroRevisao || !revisao) {
    await supabase.storage.from(BUCKET).remove([caminho]);
    console.error(`Projeto FV ${id}: falha ao registrar a ${rotulo}.`);
    return NextResponse.json({ erro: "Não foi possível registrar a revisão. Tente de novo." }, { status: 500 });
  }

  const { error: erroStatus } = await supabase.from("pv_projetos").update({ status: "emitido", ultima_verificacao: verificacao }).eq("id", id);
  if (erroStatus) console.error(`Projeto FV ${id}: revisão ${rotulo} emitida, mas o status do projeto não foi atualizado.`);

  return NextResponse.json({
    revisao: revisao.revisao,
    rotulo,
    geradoEm: revisao.gerado_em,
    confirmadoComErros: revisao.confirmado_com_erros,
    nomeArquivo: revisao.nome_arquivo,
    verificacao,
  });
}
