/**
 * POST /api/projetos-fv/[id]/verificar
 *
 * Lê os dados salvos do projeto e os equipamentos usados, chama o motor de
 * cálculo (Python), guarda o resultado em `pv_projetos.ultima_verificacao` e o
 * devolve para a tela. O cálculo é sempre feito sobre o que está SALVO: a tela
 * espera o salvamento automático terminar antes de chamar esta rota.
 */
import { NextResponse, type NextRequest } from "next/server";
import { ErroMotorCalculo, chamarMotorCalculo, hashEntrada, montarEntradaCalculo, urlMotor } from "@/lib/projetoFv/chamarMotor";
import { lerDadosProjeto } from "@/lib/projetoFv/schema";
import { carregarCatalogo, carregarRegrasCalculo, usuarioAtual } from "@/lib/projetoFv/servidor";
import type { UltimaVerificacao } from "@/lib/projetoFv/calculo";

export const runtime = "nodejs";
export const maxDuration = 30;

const STATUS_HTTP: Record<string, number> = { validacao: 422, rede: 502 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Não autenticado." }, { status: 401 });

  const { data: projeto, error } = await supabase.from("pv_projetos").select("id, status, dados").eq("id", id).maybeSingle();
  if (error || !projeto) return NextResponse.json({ erro: "Projeto não encontrado." }, { status: 404 });

  const { dados, problemas } = lerDadosProjeto(projeto.dados);
  if (problemas.length > 0) {
    return NextResponse.json(
      { erro: "Há campos inválidos no projeto. Corrija-os antes de verificar.", problemas },
      { status: 422 },
    );
  }

  const [catalogo, { regras }] = await Promise.all([carregarCatalogo(supabase), carregarRegrasCalculo(supabase)]);
  const entrada = montarEntradaCalculo(dados, catalogo, regras);
  let verificacao: UltimaVerificacao;
  try {
    const resultado = await chamarMotorCalculo(entrada, urlMotor(request.headers));
    verificacao = { verificadoEm: new Date().toISOString(), entradaSha256: hashEntrada(entrada), resultado };
  } catch (erro) {
    if (erro instanceof ErroMotorCalculo) {
      console.error(`Projeto FV ${id}: falha no motor de cálculo (${erro.tipo}).`);
      return NextResponse.json({ erro: erro.message, tipo: erro.tipo }, { status: STATUS_HTTP[erro.tipo] ?? 500 });
    }
    throw erro;
  }

  // Projeto arquivado fica como está: a verificação só é mostrada.
  if (projeto.status !== "arquivado") {
    const { error: erroGravar } = await supabase.from("pv_projetos").update({ ultima_verificacao: verificacao }).eq("id", id);
    if (erroGravar) console.error(`Projeto FV ${id}: não foi possível guardar a verificação.`);
  }
  return NextResponse.json(verificacao);
}
