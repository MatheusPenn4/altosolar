import { redirect } from "next/navigation";
import { moduloVazio } from "@/lib/projetoFv/equipamentos";
import { lerConfigImportacaoIa } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";
import { ModuloForm } from "../../_components/ModuloForm";

export const metadata = { title: "Novo módulo" };

export default async function NovoModuloPage() {
  const { supabase, admin } = await usuarioAtual();
  if (!admin) redirect("/painel/equipamentos?tipo=modulos");
  const { disponivel: importacaoIa } = await lerConfigImportacaoIa(supabase);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Novo módulo</h1>
        <p className="text-sm text-slate-500">Preencha com os dados do datasheet. O que não estiver no documento fica em branco.</p>
      </div>
      <ModuloForm inicial={moduloVazio()} podeEditar importacaoIa={importacaoIa} />
    </div>
  );
}
