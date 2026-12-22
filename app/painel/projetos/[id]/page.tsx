import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { lerUltimaVerificacao } from "@/lib/projetoFv/calculo";
import { hashEntrada, montarEntradaCalculo } from "@/lib/projetoFv/chamarMotor";
import { lerDadosProjeto } from "@/lib/projetoFv/schema";
import { mapaEstaticoDisponivel, sateliteDisponivel } from "@/lib/projetoFv/croquiServidor";
import { lerConfigImportacaoIa } from "@/lib/projetoFv/ia/servidor";
import { carregarCatalogo, carregarKitProtecoes, carregarRegrasCalculo, usuarioAtual } from "@/lib/projetoFv/servidor";
import { EditorProjeto } from "../_components/EditorProjeto";

export const metadata = { title: "Projeto FV" };

export default async function ProjetoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await usuarioAtual();

  const [{ data: projeto }, catalogo, { data: revisoes }, kitProtecoes, configIa, regrasCalculo] = await Promise.all([
    supabase
      .from("pv_projetos")
      .select("id, codigo, client_id, proposal_id, status, dados, ultima_verificacao, updated_at, clients(nome_razao_social)")
      .eq("id", id)
      .single(),
    carregarCatalogo(supabase),
    supabase
      .from("pv_projeto_revisoes")
      .select("revisao, gerado_em, confirmado_com_erros, nome_arquivo, profiles(nome)")
      .eq("projeto_id", id)
      .order("revisao", { ascending: false }),
    carregarKitProtecoes(supabase),
    lerConfigImportacaoIa(supabase),
    carregarRegrasCalculo(supabase),
  ]);
  if (!projeto) notFound();

  const { dados, problemas } = lerDadosProjeto(projeto.dados);
  const verificacao = lerUltimaVerificacao(projeto.ultima_verificacao);
  // Em dia = feita com estes mesmos dados e a ficha atual dos equipamentos usados.
  const verificacaoEmDia =
    verificacao != null && problemas.length === 0 && verificacao.entradaSha256 === hashEntrada(montarEntradaCalculo(dados, catalogo, regrasCalculo.regras));
  const cliente = (Array.isArray(projeto.clients) ? projeto.clients[0] : projeto.clients) as { nome_razao_social: string } | null;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/painel/projetos" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Projetos FV
      </Link>
      <EditorProjeto
        projeto={{
          id: projeto.id,
          codigo: projeto.codigo,
          clienteId: projeto.client_id,
          clienteNome: cliente?.nome_razao_social ?? "",
          status: projeto.status,
          atualizadoEm: projeto.updated_at,
          ultimaRevisao: revisoes?.[0]?.revisao ?? null,
        }}
        dadosIniciais={dados}
        problemasLeitura={problemas}
        catalogo={catalogo}
        verificacaoInicial={verificacao}
        verificacaoEmDia={verificacaoEmDia}
        kitProtecoes={kitProtecoes}
        sateliteDisponivel={sateliteDisponivel()}
        mapaEstaticoDisponivel={mapaEstaticoDisponivel()}
        importacaoIaDisponivel={configIa.disponivel}
        revisoes={(revisoes ?? []).map((r) => {
          const perfil = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { nome: string } | null;
          return {
            revisao: r.revisao,
            geradoEm: r.gerado_em,
            geradoPor: perfil?.nome || null,
            confirmadoComErros: r.confirmado_com_erros,
            nomeArquivo: r.nome_arquivo,
          };
        })}
      />
    </div>
  );
}
