import { redirect } from "next/navigation";
import { inversorVazio } from "@/lib/projetoFv/equipamentos";
import { lerConfigImportacaoIa } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";
import { InversorForm } from "../../_components/InversorForm";

export const metadata = { title: "Novo inversor" };

export default async function NovoModuloPage() {
  const { supabase, admin } = await usuarioAtual();
  if (!admin) redirect("/painel/equipamentos?tipo=inversores");
  const { disponivel: importacaoIa } = await lerConfigImportacaoIa(supabase);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Novo inversor</h1>
        <p className="text-sm text-slate-500">Preencha com os dados do datasheet ou da plaqueta. O que não estiver no documento fica em branco.</p>
      </div>
      <InversorForm inicial={inversorVazio()} podeEditar importacaoIa={importacaoIa} />
    </div>
  );
}
