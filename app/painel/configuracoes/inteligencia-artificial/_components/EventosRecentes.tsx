"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { EmptyState } from "@/app/painel/_components/ui/Card";
import { formatarUsd } from "@/lib/projetoFv/ia/precos";

const OPERACAO_LABEL: Record<string, string> = {
  analisar_orcamento: "Análise de orçamento",
  analisar_fatura: "Análise de fatura",
  testar_conexao: "Teste de conexão",
  pv_importar_projeto: "Projeto FV: importar formulário/prancha",
  pv_importar_modulo: "Projeto FV: importar datasheet de módulo",
  pv_importar_inversor: "Projeto FV: importar datasheet de inversor",
};

export interface EventoIA {
  id: string;
  provider: string;
  modelo: string | null;
  operacao: string;
  resultado: "sucesso" | "erro";
  categoria_erro: string | null;
  mensagem: string | null;
  created_at: string;
  /** Migration 0012 — preenchidos nas chamadas do Claude. */
  tokens_entrada?: number | null;
  tokens_saida?: number | null;
  custo_usd?: number | string | null;
  campos_extraidos?: string[] | null;
  ai_provider_configs: { nome: string } | { nome: string }[] | null;
}

function nomeDaConfig(evento: EventoIA): string {
  if (evento.provider === "anthropic") return `Claude${evento.modelo ? ` (${evento.modelo})` : ""}`;
  const rel = evento.ai_provider_configs;
  if (!rel) return "Gemini (variável de ambiente)";
  return Array.isArray(rel) ? rel[0]?.nome ?? "—" : rel.nome;
}

function Horario({ iso }: { iso: string }) {
  const [texto, setTexto] = useState("--:--");
  useEffect(() => {
    setTexto(new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  }, [iso]);
  return <span className="tabular-nums text-slate-500">{texto}</span>;
}

export function EventosRecentes({ eventos }: { eventos: EventoIA[] }) {
  if (eventos.length === 0) {
    return <EmptyState title="Nenhum evento ainda" description="As próximas análises e testes de conexão aparecem aqui." />;
  }

  return (
    <ul className="flex flex-col gap-2">
      {eventos.map((evento) => (
        <li key={evento.id} className="flex flex-wrap items-start gap-x-2 gap-y-0.5 text-sm">
          <Horario iso={evento.created_at} />
          {evento.resultado === "sucesso" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          )}
          <span className="font-medium text-slate-700">{nomeDaConfig(evento)}</span>
          <span className="text-slate-500">{OPERACAO_LABEL[evento.operacao] ?? evento.operacao}</span>
          {evento.resultado === "erro" && evento.categoria_erro && (
            <span className="text-xs text-slate-400">({evento.categoria_erro})</span>
          )}
          <UsoDoEvento evento={evento} />
        </li>
      ))}
    </ul>
  );
}

/** Tokens, custo e campos lidos (só nas chamadas que registram uso). */
function UsoDoEvento({ evento }: { evento: EventoIA }) {
  if (evento.tokens_entrada == null && evento.tokens_saida == null) return null;
  const custo = evento.custo_usd == null ? null : Number(evento.custo_usd);
  const campos = evento.campos_extraidos ?? [];
  return (
    <span className="basis-full pl-[4.25rem] text-xs text-slate-500" data-testid="uso-evento">
      {(evento.tokens_entrada ?? 0).toLocaleString("pt-BR")} tokens de entrada · {(evento.tokens_saida ?? 0).toLocaleString("pt-BR")} de saída · {formatarUsd(custo)}
      {campos.length > 0 && (
        <details className="mt-0.5">
          <summary className="cursor-pointer select-none">{campos.length} campos lidos</summary>
          <span className="block break-words text-slate-400">{campos.join(", ")}</span>
        </details>
      )}
    </span>
  );
}
