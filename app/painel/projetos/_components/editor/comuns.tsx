"use client";

import { AlertTriangle, CircleAlert } from "lucide-react";
import { Input } from "@/app/painel/_components/ui/Field";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { cn } from "@/lib/utils";
import type { DadosProjeto } from "@/lib/projetoFv/schema";
import type { PendenciaProjeto } from "@/lib/projetoFv/pendencias";

/** Aplica uma alteração numa cópia dos dados (o editor guarda tudo num estado só). */
export type Alterar = (fn: (d: DadosProjeto) => void) => void;

export function Campo({
  label,
  dica,
  children,
  className,
}: {
  label: string;
  dica?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {dica && <span className="text-xs text-slate-500">{dica}</span>}
    </label>
  );
}

/** Como `Campo`, para conteúdo que não é um único campo de formulário (botões de escolha, texto). */
export function CampoGrupo({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-col gap-1.5", className)}>
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
    </div>
  );
}

export function CampoTexto({
  label,
  valor,
  onValor,
  dica,
  className,
  obrigatorio,
  placeholder,
}: {
  label: string;
  valor: string;
  onValor: (v: string) => void;
  dica?: React.ReactNode;
  className?: string;
  obrigatorio?: boolean;
  placeholder?: string;
}) {
  return (
    <Campo label={label} dica={dica} className={className}>
      <Input
        value={valor}
        placeholder={placeholder}
        onChange={(e) => onValor(e.target.value)}
        className={cn(obrigatorio && !valor.trim() && "border-amber-400 bg-amber-50/60")}
      />
    </Campo>
  );
}

export function CampoNum({
  label,
  valor,
  onValor,
  unidade,
  dica,
  className,
  obrigatorio,
  inteiro,
  placeholder,
}: {
  label: string;
  valor: number | null;
  onValor: (v: number | null) => void;
  unidade?: string;
  dica?: React.ReactNode;
  className?: string;
  obrigatorio?: boolean;
  inteiro?: boolean;
  placeholder?: string;
}) {
  return (
    <Campo label={label} dica={dica} className={className}>
      <NumeroInput
        valor={valor}
        onValor={onValor}
        unidade={unidade}
        destacarVazio={obrigatorio}
        inteiro={inteiro}
        positivo
        placeholder={placeholder}
      />
    </Campo>
  );
}

/** Botões de escolha única (mais claros que um select para 2–4 opções). */
export function Opcoes<T extends string | number>({
  valor,
  onValor,
  opcoes,
  obrigatorio,
}: {
  valor: T | null;
  onValor: (v: T) => void;
  opcoes: { valor: T; label: string; desabilitado?: boolean }[];
  obrigatorio?: boolean;
}) {
  return (
    <div className={cn("flex flex-wrap gap-2 rounded-lg", obrigatorio && valor == null && "ring-2 ring-amber-300 ring-offset-2")}>
      {opcoes.map((o) => (
        <button
          key={String(o.valor)}
          type="button"
          disabled={o.desabilitado}
          onClick={() => onValor(o.valor)}
          className={cn(
            "rounded-lg border px-3 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40",
            valor === o.valor
              ? "border-brand-blue bg-brand-blue/5 font-medium text-brand-blue"
              : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ListaPendencias({ pendencias }: { pendencias: PendenciaProjeto[] }) {
  if (!pendencias.length) return null;
  const bloqueiam = pendencias.filter((p) => p.bloqueia);
  const avisos = pendencias.filter((p) => !p.bloqueia);
  return (
    <div className="flex flex-col gap-2">
      {bloqueiam.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="mb-1 flex items-center gap-1.5 font-medium">
            <CircleAlert className="h-4 w-4" /> Falta para emitir a prancha
          </p>
          <ul className="list-disc pl-5">
            {bloqueiam.map((p, i) => (
              <li key={i}>{p.mensagem}</li>
            ))}
          </ul>
        </div>
      )}
      {avisos.length > 0 && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <p className="mb-1 flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-4 w-4" /> Atenção
          </p>
          <ul className="list-disc pl-5">
            {avisos.map((p, i) => (
              <li key={i}>{p.mensagem}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Secao({ titulo, descricao, children, acao }: { titulo: string; descricao?: string; children: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{titulo}</h3>
          {descricao && <p className="mt-0.5 text-sm text-slate-500">{descricao}</p>}
        </div>
        {acao && <div className="shrink-0">{acao}</div>}
      </div>
      {children}
    </section>
  );
}
