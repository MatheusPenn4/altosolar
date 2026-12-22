"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleX, RefreshCw } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { cn } from "@/lib/utils";
import type { InversorCalculado, ResultadoCalculo, UltimaVerificacao, Verificacao } from "@/lib/projetoFv/calculo";
import { formatarFixoBR } from "@/lib/projetoFv/numero";
import { ETAPAS, type ChaveEtapa } from "@/lib/projetoFv/pendencias";
import { Secao } from "./comuns";

export type EstadoVerificacao = {
  verificacao: UltimaVerificacao | null;
  /** Os dados mudaram depois da última verificação. */
  desatualizada: boolean;
  verificando: boolean;
  erro: string | null;
};

const ESTILO = {
  erro: { icone: CircleX, cor: "text-red-600", caixa: "border-red-200 bg-red-50 text-red-900", rotulo: "Erro" },
  atencao: { icone: AlertTriangle, cor: "text-amber-600", caixa: "border-amber-200 bg-amber-50 text-amber-900", rotulo: "Atenção" },
  ok: { icone: CheckCircle2, cor: "text-emerald-600", caixa: "border-emerald-200 bg-emerald-50 text-emerald-900", rotulo: "OK" },
} as const;

const ORDEM = { erro: 0, atencao: 1, ok: 2 } as const;
const tituloEtapa = (e: string) => ETAPAS.find((x) => x.chave === e)?.titulo ?? e;
const horario = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Cuiaba", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );
const n = (v: number | null | undefined, casas = 1) => (v == null ? "—" : formatarFixoBR(v, casas));
const kw = (w: number) => formatarFixoBR(w / 1000, 2);

/** Etapa "Verificações": resultado completo do cálculo. */
export function EtapaVerificacoes({
  estado,
  onVerificar,
  irPara,
}: {
  estado: EstadoVerificacao;
  onVerificar: () => void;
  irPara: (etapa: ChaveEtapa) => void;
}) {
  const r = estado.verificacao?.resultado;
  return (
    <div className="flex flex-col gap-4">
      <Secao
        titulo="Verificações do cálculo"
        descricao={
          estado.verificacao
            ? `Calculado em ${horario(estado.verificacao.verificadoEm)} com os dados salvos e o cadastro de equipamentos daquele momento.`
            : "Confere tensões, correntes, proteções e cabos com as regras do projeto."
        }
        acao={
          <Button size="sm" variant={estado.desatualizada || !r ? "primary" : "outline"} onClick={onVerificar} loading={estado.verificando}>
            <RefreshCw className="h-4 w-4" /> {r ? "Verificar de novo" : "Verificar"}
          </Button>
        }
      >
        <AvisoEstado estado={estado} />
        {r ? <Resumo r={r} /> : !estado.verificando && <p className="text-sm text-slate-500">Ainda não verificado.</p>}
      </Secao>

      {r && <ListaVerificacoes verificacoes={r.verificacoes} irPara={irPara} />}
      {r && r.inversores.map((inv) => <TabelaInversor key={inv.id} inv={inv} />)}
    </div>
  );
}

function AvisoEstado({ estado }: { estado: EstadoVerificacao }) {
  if (estado.erro)
    return (
      <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
        Não foi possível verificar: {estado.erro}
      </p>
    );
  if (estado.verificacao && estado.desatualizada && !estado.verificando)
    return (
      <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Os dados mudaram depois desta verificação. Clique em <strong>Verificar de novo</strong> para atualizar.
      </p>
    );
  return null;
}

function Resumo({ r }: { r: ResultadoCalculo }) {
  const t = r.totais;
  const fases = Object.entries(t.correntePorFaseA);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" data-testid="contagem">
        {(["erro", "atencao", "ok"] as const).map((s) => {
          const E = ESTILO[s];
          return (
            <span key={s} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium", E.caixa)}>
              <E.icone className={cn("h-4 w-4", E.cor)} /> {r.contagem[s]} {s === "erro" ? "erro(s)" : s === "atencao" ? "atenção" : "ok"}
            </span>
          );
        })}
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Dado rotulo="Potência CC" valor={`${kw(t.potenciaCcW)} kWp`} detalhe={`${t.modulos} módulos · ${n(t.areaM2, 2)} m²`} />
        <Dado
          rotulo="Potência CA"
          valor={`${kw(t.potenciaCaW)} kW`}
          detalhe={t.existente.potenciaCaW > 0 ? `existente ${kw(t.existente.potenciaCaW)} + novo ${kw(t.novo.potenciaCaW)} kW` : `${t.inversores} inversor(es)`}
        />
        <Dado rotulo="Corrente CA por fase" valor={fases.map(([f, a]) => `${f} ${n(a)} A`).join(" · ") || "—"} />
        <Dado rotulo="Classificação" valor={t.classificacao === "microgeracao" ? "Microgeração" : "Minigeração"} detalhe="até 75 kW = microgeração" />
      </dl>
    </div>
  );
}

function Dado({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <dt className="text-xs text-slate-500">{rotulo}</dt>
      <dd className="font-semibold text-slate-900">{valor}</dd>
      {detalhe && <dd className="text-xs text-slate-600">{detalhe}</dd>}
    </div>
  );
}

function ListaVerificacoes({ verificacoes, irPara }: { verificacoes: Verificacao[]; irPara: (e: ChaveEtapa) => void }) {
  const [verOk, setVerOk] = useState(false);
  const problemas = [...verificacoes].filter((v) => v.status !== "ok").sort((a, b) => ORDEM[a.status] - ORDEM[b.status]);
  const oks = verificacoes.filter((v) => v.status === "ok");
  return (
    <Secao titulo="Resultado das conferências">
      {problemas.length === 0 && <p className="mb-3 text-sm text-emerald-700">Nenhum erro ou ponto de atenção.</p>}
      <ul className="flex flex-col gap-2">
        {problemas.map((v, i) => (
          <ItemVerificacao key={i} v={v} irPara={irPara} />
        ))}
      </ul>
      {oks.length > 0 && (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setVerOk((x) => !x)}
            className="flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900"
            aria-expanded={verOk}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", verOk && "rotate-180")} /> {verOk ? "Ocultar" : "Mostrar"} os {oks.length}{" "}
            itens conferidos sem problema
          </button>
          {verOk && (
            <ul className="mt-2 flex flex-col gap-1">
              {oks.map((v, i) => (
                <li key={i} className="flex gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    <span className="font-medium">{v.titulo}:</span> {v.mensagem}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Secao>
  );
}

function ItemVerificacao({ v, irPara }: { v: Verificacao; irPara?: (e: ChaveEtapa) => void }) {
  const E = ESTILO[v.status];
  return (
    <li className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", E.caixa)}>
      <E.icone className={cn("mt-0.5 h-4 w-4 shrink-0", E.cor)} aria-label={E.rotulo} />
      <div className="flex-1">
        <p className="font-medium">{v.titulo}</p>
        <p>{v.mensagem}</p>
      </div>
      {irPara && (
        <button
          type="button"
          onClick={() => irPara(v.etapa as ChaveEtapa)}
          className="shrink-0 text-xs font-medium underline underline-offset-2 hover:no-underline"
        >
          Ir para {tituloEtapa(v.etapa)}
        </button>
      )}
    </li>
  );
}

function TabelaInversor({ inv }: { inv: InversorCalculado }) {
  const strings = inv.mppts.flatMap((m) => m.strings.map((s) => ({ ...s, mppt: m.indice })));
  return (
    <Secao
      titulo={`${inv.rotulo} · ${inv.nome}`}
      descricao={`${inv.status === "existente" ? "Existente" : "Novo"} · ${kw(inv.potenciaCcW)} kWp / ${kw(inv.potenciaCaW)} kW · relação CC/CA ${n(inv.relacaoCcCa, 2)} · fases ${inv.fases.join("-")}`}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm text-slate-800">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-1.5 pr-3 font-medium">MPPT</th>
              <th className="py-1.5 pr-3 font-medium">Módulos</th>
              <th className="py-1.5 pr-3 text-right font-medium">Voc frio</th>
              <th className="py-1.5 pr-3 text-right font-medium">Vmp quente</th>
              <th className="py-1.5 pr-3 text-right font-medium">Vmp frio</th>
              <th className="py-1.5 pr-3 text-right font-medium">Imp / Isc</th>
              <th className="py-1.5 text-right font-medium">Lmáx CC</th>
            </tr>
          </thead>
          <tbody>
            {strings.map((s) => (
              <tr key={s.id} className="border-b border-slate-100 last:border-0">
                <td className="py-1.5 pr-3">{s.mppt}</td>
                <td className="py-1.5 pr-3">
                  {s.modulosEmSerie} × {s.modulo}
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{n(s.vocFrioV)} V</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{n(s.vmpQuenteV)} V</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{n(s.vmpFrioV)} V</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">
                  {n(s.impA, 2)} / {n(s.iscA, 2)} A
                </td>
                <td className="py-1.5 text-right tabular-nums">{s.lmaxCcM == null ? "—" : `${n(s.lmaxCcM, 0)} m`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-600">
        Saída CA: {n(inv.ca.correnteMaxA)} A em {n(inv.ca.tensaoV, 0)} V
        {inv.ca.lmaxM != null && ` · comprimento máximo do cabo CA ${n(inv.ca.lmaxM, 0)} m`}
        {inv.ca.quedaPct != null && ` · queda ${n(inv.ca.quedaPct, 2)} %`}
      </p>
    </Secao>
  );
}

/** Pontos de erro/atenção da última verificação que se corrigem na etapa aberta. */
export function AlertasCalculo({ estado, etapa }: { estado: EstadoVerificacao; etapa: ChaveEtapa }) {
  const itens = (estado.verificacao?.resultado.verificacoes ?? [])
    .filter((v) => v.etapa === etapa && v.status !== "ok")
    .sort((a, b) => ORDEM[a.status] - ORDEM[b.status]);
  if (itens.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="alertas-calculo">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Última verificação{estado.desatualizada && " (dados mudaram desde então)"}
      </p>
      <ul className="flex flex-col gap-2">
        {itens.map((v, i) => (
          <ItemVerificacao key={i} v={v} />
        ))}
      </ul>
    </div>
  );
}
