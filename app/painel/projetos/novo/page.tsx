import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { usuarioAtual } from "@/lib/projetoFv/servidor";
import { NovoProjeto, type PropostaAceita } from "../_components/NovoProjeto";

export const metadata = { title: "Novo projeto FV" };

export default async function NovoProjetoPage() {
  const { supabase } = await usuarioAtual();
  const [{ data: propostas }, { data: jaUsadas }] = await Promise.all([
    supabase
      .from("proposals")
      .select("id, codigo, created_at, clients(nome_razao_social, cidade)")
      .eq("status", "accepted")
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("pv_projetos").select("proposal_id, codigo").not("proposal_id", "is", null),
  ]);

  const projetoDaProposta = new Map((jaUsadas ?? []).map((p) => [p.proposal_id as string, p.codigo as string]));
  const aceitas: PropostaAceita[] = (propostas ?? []).map((p) => {
    const c = (Array.isArray(p.clients) ? p.clients[0] : p.clients) as { nome_razao_social: string; cidade: string | null } | null;
    return {
      id: p.id,
      codigo: p.codigo,
      cliente: c?.nome_razao_social ?? "—",
      cidade: c?.cidade ?? "",
      projetoExistente: projetoDaProposta.get(p.id) ?? null,
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/painel/projetos" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-4 w-4" /> Projetos FV
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Novo projeto FV</h1>
        <p className="text-sm text-slate-500">Comece em branco (escolhendo o cliente) ou a partir de uma proposta aceita.</p>
      </div>
      <NovoProjeto propostas={aceitas} />
    </div>
  );
}
