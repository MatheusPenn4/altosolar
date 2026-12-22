import { notFound } from "next/navigation";
import { inversorDaLinha } from "@/lib/projetoFv/equipamentos";
import { lerConfigImportacaoIa } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";
import { InversorForm } from "../../_components/InversorForm";
import { BotaoAtivo } from "../../_components/BotaoAtivo";
import { Historico } from "../../_components/Historico";

export const metadata = { title: "Inversor" };

export default async function InversorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, admin } = await usuarioAtual();
  const { data } = await supabase.from("pv_inversores").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const { disponivel: importacaoIa } = await lerConfigImportacaoIa(supabase);
  const inversor = inversorDaLinha(data);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {inversor.fabricante} {inversor.modelo}
          </h1>
          <p className="text-sm text-slate-500">Inversor{!inversor.ativo && " — desativado"}</p>
        </div>
        {admin && <BotaoAtivo tipo="inversor" id={id} ativo={inversor.ativo} />}
      </div>
      <InversorForm inicial={inversor} podeEditar={admin} importacaoIa={importacaoIa} />
      <Historico tabela="pv_inversores" id={id} />
    </div>
  );
}
