import { createClient } from "@/lib/supabase/server";
import { Card, CardHeader } from "@/app/painel/_components/ui/Card";

const ROTULO_ACAO: Record<string, string> = { insert: "Cadastrado", update: "Alterado", delete: "Excluído" };

/** Ignora campos de controle ao listar o que mudou numa alteração. */
const CAMPOS_IGNORADOS = new Set(["updated_at", "updated_by", "created_at", "created_by"]);

function camposAlterados(antes: Record<string, unknown> | null, depois: Record<string, unknown> | null): string[] {
  if (!antes || !depois) return [];
  return Object.keys(depois).filter((k) => !CAMPOS_IGNORADOS.has(k) && JSON.stringify(antes[k]) !== JSON.stringify(depois[k]));
}

export async function Historico({ tabela, id }: { tabela: "pv_modulos" | "pv_inversores"; id: string }) {
  const supabase = await createClient();
  const { data: eventos } = await supabase
    .from("audit_logs")
    .select("id, action, old_data, new_data, user_id, created_at")
    .eq("entity_type", tabela)
    .eq("entity_id", id)
    .order("created_at", { ascending: false })
    .limit(50);

  const ids = [...new Set((eventos ?? []).map((e) => e.user_id).filter(Boolean))] as string[];
  const { data: perfis } = ids.length ? await supabase.from("profiles").select("id, nome").in("id", ids) : { data: [] };
  const nomes = new Map((perfis ?? []).map((p) => [p.id as string, p.nome as string]));

  return (
    <Card>
      <CardHeader title="Histórico de alterações" description="Quem alterou o cadastro e quando." />
      {!eventos?.length ? (
        <p className="text-sm text-slate-500">Sem registros.</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {eventos.map((e) => {
            const mudou = camposAlterados(e.old_data as Record<string, unknown> | null, e.new_data as Record<string, unknown> | null);
            return (
              <li key={e.id} className="border-b border-slate-100 pb-2 last:border-0">
                <span className="font-medium text-slate-800">{ROTULO_ACAO[e.action] ?? e.action}</span>
                <span className="text-slate-500">
                  {" "}
                  por {e.user_id ? nomes.get(e.user_id) ?? "usuário removido" : "sistema (pré-cadastro)"} em{" "}
                  {new Date(e.created_at).toLocaleString("pt-BR", { timeZone: "America/Cuiaba" })}
                </span>
                {mudou.length > 0 && <span className="block text-xs text-slate-500">Campos: {mudou.join(", ")}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
