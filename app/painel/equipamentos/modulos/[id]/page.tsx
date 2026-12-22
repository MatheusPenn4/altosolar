import { notFound } from "next/navigation";
import { moduloDaLinha } from "@/lib/projetoFv/equipamentos";
import { lerConfigImportacaoIa } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";
import { ModuloForm } from "../../_components/ModuloForm";
import { BotaoAtivo } from "../../_components/BotaoAtivo";
import { Historico } from "../../_components/Historico";

export const metadata = { title: "Módulo" };

export default async function ModuloPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, admin } = await usuarioAtual();
  const { data } = await supabase.from("pv_modulos").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const { disponivel: importacaoIa } = await lerConfigImportacaoIa(supabase);
  const modulo = moduloDaLinha(data);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {modulo.fabricante} {modulo.modelo}
          </h1>
          <p className="text-sm text-slate-500">Módulo fotovoltaico{!modulo.ativo && " — desativado"}</p>
        </div>
        {admin && <BotaoAtivo tipo="modulo" id={id} ativo={modulo.ativo} />}
      </div>
      <ModuloForm inicial={modulo} podeEditar={admin} importacaoIa={importacaoIa} />
      <Historico tabela="pv_modulos" id={id} />
    </div>
  );
}
