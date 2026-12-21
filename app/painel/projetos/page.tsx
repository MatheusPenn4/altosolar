import Link from "next/link";
import { Plus, SunMedium } from "lucide-react";
import { Badge, Card, EmptyState } from "@/app/painel/_components/ui/Card";
import { Button } from "@/app/painel/_components/ui/Button";
import { cn } from "@/lib/utils";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export const metadata = { title: "Projetos FV" };

const STATUS = {
  rascunho: { label: "Rascunho", tone: "amber" },
  emitido: { label: "Emitido", tone: "green" },
  arquivado: { label: "Arquivado", tone: "slate" },
} as const;

interface Linha {
  id: string;
  codigo: string;
  tipo: "novo" | "ampliacao";
  status: keyof typeof STATUS;
  updated_at: string;
  dados: { uc?: { titular?: string; municipio?: string } } | null;
  clients: { nome_razao_social: string } | null;
  /** Contagem da última verificação do cálculo (só o resumo, não o resultado inteiro). */
  contagem: { ok?: number; atencao?: number; erro?: number } | null;
}

const fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Cuiaba", dateStyle: "short", timeStyle: "short" });

export default async function ProjetosPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const filtro = status && status in STATUS ? (status as keyof typeof STATUS) : null;
  const { supabase } = await usuarioAtual();

  let query = supabase
    .from("pv_projetos")
    .select("id, codigo, tipo, status, updated_at, dados, clients(nome_razao_social), contagem:ultima_verificacao->resultado->contagem")
    .order("updated_at", { ascending: false });
  query = filtro ? query.eq("status", filtro) : query.neq("status", "arquivado");
  const { data } = await query.returns<Linha[]>();
  const lista = data ?? [];

  const filtros = [
    { valor: null, label: "Em andamento" },
    { valor: "rascunho", label: "Rascunhos" },
    { valor: "emitido", label: "Emitidos" },
    { valor: "arquivado", label: "Arquivados" },
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Projetos FV</h1>
          <p className="text-sm text-slate-500">Projetos elétricos para homologação de microgeração na Energisa MT.</p>
        </div>
        <Link href="/painel/projetos/novo">
          <Button>
            <Plus className="h-4 w-4" />
            Novo projeto
          </Button>
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        {filtros.map((f) => (
          <Link
            key={f.label}
            href={f.valor ? `/painel/projetos?status=${f.valor}` : "/painel/projetos"}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              filtro === f.valor ? "border-brand-blue bg-brand-blue text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            )}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <Card>
        {lista.length === 0 ? (
          <EmptyState
            icon={<SunMedium className="h-8 w-8" />}
            title="Nenhum projeto aqui"
            description="Crie um projeto em branco ou a partir de uma proposta aceita."
            action={
              <Link href="/painel/projetos/novo">
                <Button>
                  <Plus className="h-4 w-4" />
                  Novo projeto
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Código</th>
                  <th className="py-2 pr-4">Titular da UC</th>
                  <th className="py-2 pr-4">Município</th>
                  <th className="py-2 pr-4">Tipo</th>
                  <th className="py-2 pr-4">Situação</th>
                  <th className="py-2 pr-4">Última verificação</th>
                  <th className="py-2">Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium">
                      <Link href={`/painel/projetos/${p.id}`} className="text-brand-blue hover:underline">
                        {p.codigo}
                      </Link>
                    </td>
                    <td className="py-2.5 pr-4">
                      {p.dados?.uc?.titular || "—"}
                      {p.clients && p.clients.nome_razao_social !== p.dados?.uc?.titular && (
                        <span className="block text-xs text-slate-500">Cliente: {p.clients.nome_razao_social}</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">{p.dados?.uc?.municipio || "—"}</td>
                    <td className="py-2.5 pr-4">{p.tipo === "ampliacao" ? "Ampliação" : "Novo"}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                    </td>
                    <td className="py-2.5 pr-4">
                      <ResumoVerificacao contagem={p.contagem} />
                    </td>
                    <td className="py-2.5 text-slate-500">{fmtData.format(new Date(p.updated_at))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function ResumoVerificacao({ contagem }: { contagem: Linha["contagem"] }) {
  if (!contagem) return <span className="text-slate-400">Não verificado</span>;
  const erros = contagem.erro ?? 0;
  const atencao = contagem.atencao ?? 0;
  if (erros === 0 && atencao === 0) return <Badge tone="green">Sem alertas</Badge>;
  return (
    <span className="flex flex-wrap gap-1">
      {erros > 0 && <Badge tone="red">{erros} erro(s)</Badge>}
      {atencao > 0 && <Badge tone="amber">{atencao} atenção</Badge>}
    </span>
  );
}
