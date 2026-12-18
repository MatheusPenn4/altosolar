import Link from "next/link";
import { Cpu, Plus, SunMedium } from "lucide-react";
import { Badge, Card, EmptyState } from "@/app/painel/_components/ui/Card";
import { Button } from "@/app/painel/_components/ui/Button";
import { cn } from "@/lib/utils";
import {
  LABEL_CONEXAO_CA,
  inversorDaLinha,
  moduloDaLinha,
  pendenciasInversor,
  pendenciasModulo,
  podeSerUsado,
  type PendenciaEquipamento,
} from "@/lib/projetoFv/equipamentos";
import { formatarNumeroBR } from "@/lib/projetoFv/numero";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export const metadata = { title: "Equipamentos" };

function SeloPendencias({ pendencias, ativo }: { pendencias: PendenciaEquipamento[]; ativo: boolean }) {
  if (!ativo) return <Badge tone="slate">Desativado</Badge>;
  if (!podeSerUsado(pendencias)) return <Badge tone="red">Incompleto — não pode ser usado</Badge>;
  if (pendencias.length) return <Badge tone="amber">{pendencias.length} pendência(s)</Badge>;
  return <Badge tone="green">Completo</Badge>;
}

export default async function EquipamentosPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { tipo } = await searchParams;
  const aba = tipo === "inversores" ? "inversores" : "modulos";
  const { supabase, admin } = await usuarioAtual();

  const [{ data: linhasModulos }, { data: linhasInversores }] = await Promise.all([
    supabase.from("pv_modulos").select("*").order("fabricante").order("modelo"),
    supabase.from("pv_inversores").select("*").order("fabricante").order("modelo"),
  ]);
  const modulos = (linhasModulos ?? []).map(moduloDaLinha);
  const inversores = (linhasInversores ?? []).map(inversorDaLinha);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Equipamentos</h1>
          <p className="text-sm text-slate-500">Cadastro técnico de módulos e inversores usado nos projetos fotovoltaicos.</p>
        </div>
        {admin && (
          <Link href={aba === "modulos" ? "/painel/equipamentos/modulos/novo" : "/painel/equipamentos/inversores/novo"}>
            <Button>
              <Plus className="h-4 w-4" />
              {aba === "modulos" ? "Novo módulo" : "Novo inversor"}
            </Button>
          </Link>
        )}
      </div>

      <div className="flex gap-2 border-b border-slate-200">
        {[
          { chave: "modulos", label: `Módulos (${modulos.length})`, href: "/painel/equipamentos?tipo=modulos" },
          { chave: "inversores", label: `Inversores (${inversores.length})`, href: "/painel/equipamentos?tipo=inversores" },
        ].map((t) => (
          <Link
            key={t.chave}
            href={t.href}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm font-medium",
              aba === t.chave ? "border-brand-blue text-brand-blue" : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <Card>
        {aba === "modulos" ? (
          modulos.length === 0 ? (
            <EmptyState icon={<SunMedium className="h-8 w-8" />} title="Nenhum módulo cadastrado" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-4">Módulo</th>
                    <th className="py-2 pr-4">Pmáx</th>
                    <th className="py-2 pr-4">Voc / Vmp</th>
                    <th className="py-2 pr-4">Isc / Imp</th>
                    <th className="py-2 pr-4">Dimensões</th>
                    <th className="py-2 pr-4">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {modulos.map((m) => (
                    <tr key={m.id} className={cn("border-b border-slate-100 last:border-0 hover:bg-slate-50", !m.ativo && "opacity-60")}>
                      <td className="py-3 pr-4">
                        <Link href={`/painel/equipamentos/modulos/${m.id}`} className="font-medium text-brand-blue hover:underline">
                          {m.fabricante} {m.modelo}
                        </Link>
                      </td>
                      <td className="py-3 pr-4 text-slate-700">{m.pmaxW != null ? `${formatarNumeroBR(m.pmaxW)} W` : "—"}</td>
                      <td className="py-3 pr-4 text-slate-700">
                        {formatarNumeroBR(m.vocV) || "—"} / {formatarNumeroBR(m.vmpV) || "—"} V
                      </td>
                      <td className="py-3 pr-4 text-slate-700">
                        {formatarNumeroBR(m.iscA) || "—"} / {formatarNumeroBR(m.impA) || "—"} A
                      </td>
                      <td className="py-3 pr-4 text-slate-700">
                        {m.comprimentoMm && m.larguraMm ? `${formatarNumeroBR(m.comprimentoMm)} × ${formatarNumeroBR(m.larguraMm)} mm` : "—"}
                      </td>
                      <td className="py-3 pr-4">
                        <SeloPendencias pendencias={pendenciasModulo(m)} ativo={m.ativo} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : inversores.length === 0 ? (
          <EmptyState icon={<Cpu className="h-8 w-8" />} title="Nenhum inversor cadastrado" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Inversor</th>
                  <th className="py-2 pr-4">Potência CA</th>
                  <th className="py-2 pr-4">MPPTs</th>
                  <th className="py-2 pr-4">Faixa MPPT / Vcc máx.</th>
                  <th className="py-2 pr-4">Saída CA</th>
                  <th className="py-2 pr-4">Situação</th>
                </tr>
              </thead>
              <tbody>
                {inversores.map((i) => (
                  <tr key={i.id} className={cn("border-b border-slate-100 last:border-0 hover:bg-slate-50", !i.ativo && "opacity-60")}>
                    <td className="py-3 pr-4">
                      <Link href={`/painel/equipamentos/inversores/${i.id}`} className="font-medium text-brand-blue hover:underline">
                        {i.fabricante} {i.modelo}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-slate-700">{i.potenciaCaW != null ? `${formatarNumeroBR(i.potenciaCaW / 1000)} kW` : "—"}</td>
                    <td className="py-3 pr-4 text-slate-700">{i.mppts.length}</td>
                    <td className="py-3 pr-4 text-slate-700">
                      {formatarNumeroBR(i.mpptMinV) || "—"}–{formatarNumeroBR(i.mpptMaxV) || "—"} V / {formatarNumeroBR(i.tensaoCcMaxV) || "—"} V
                    </td>
                    <td className="py-3 pr-4 text-slate-700">
                      {i.conexaoCa ? LABEL_CONEXAO_CA[i.conexaoCa] : "—"}
                      {i.correnteCaMaxA != null && ` · ${formatarNumeroBR(i.correnteCaMaxA)} A`}
                    </td>
                    <td className="py-3 pr-4">
                      <SeloPendencias pendencias={pendenciasInversor(i)} ativo={i.ativo} />
                    </td>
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
