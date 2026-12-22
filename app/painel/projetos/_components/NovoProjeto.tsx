"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { FileCheck2, Search, UserPlus } from "lucide-react";
import { Card, CardHeader, EmptyState } from "@/app/painel/_components/ui/Card";
import { Button } from "@/app/painel/_components/ui/Button";
import { Input } from "@/app/painel/_components/ui/Field";
import { cn } from "@/lib/utils";
import { buscarClientesAction } from "@/app/painel/clientes/actions";
import { criarProjetoAction, criarProjetoDePropostaAction } from "../actions";
import type { TipoProjeto } from "@/lib/projetoFv/schema";

export interface PropostaAceita {
  id: string;
  codigo: string;
  cliente: string;
  cidade: string;
  projetoExistente: string | null;
}

type ClienteBusca = Awaited<ReturnType<typeof buscarClientesAction>>[number];

function EscolhaTipo({ tipo, onTipo }: { tipo: TipoProjeto; onTipo: (t: TipoProjeto) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-slate-700">Tipo de projeto</span>
      <div className="flex gap-2">
        {(
          [
            { v: "novo", l: "Novo (primeira geração na UC)" },
            { v: "ampliacao", l: "Ampliação (já existe geração)" },
          ] as const
        ).map((o) => (
          <button
            key={o.v}
            type="button"
            onClick={() => onTipo(o.v)}
            className={cn(
              "rounded-lg border px-3 py-2 text-sm",
              tipo === o.v ? "border-brand-blue bg-brand-blue/5 font-medium text-brand-blue" : "border-slate-300 text-slate-600 hover:bg-slate-50"
            )}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

export function NovoProjeto({ propostas }: { propostas: PropostaAceita[] }) {
  const router = useRouter();
  const [origem, setOrigem] = useState<"branco" | "proposta">(propostas.length ? "proposta" : "branco");
  const [tipo, setTipo] = useState<TipoProjeto>("novo");
  const [termo, setTermo] = useState("");
  const [clientes, setClientes] = useState<ClienteBusca[]>([]);
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [propostaId, setPropostaId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  useEffect(() => {
    if (origem !== "branco") return;
    const t = setTimeout(() => {
      buscarClientesAction(termo).then(setClientes);
    }, 250);
    return () => clearTimeout(t);
  }, [termo, origem]);

  function criar() {
    setErro(null);
    iniciar(async () => {
      const r =
        origem === "branco"
          ? clienteId
            ? await criarProjetoAction({ clienteId, tipo })
            : { sucesso: false as const, erro: "Escolha o cliente." }
          : propostaId
            ? await criarProjetoDePropostaAction({ propostaId, tipo })
            : { sucesso: false as const, erro: "Escolha a proposta." };
      if (r.sucesso) router.push(`/painel/projetos/${r.id}`);
      else setErro(r.erro);
    });
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex gap-2 border-b border-slate-200">
        {(
          [
            { v: "proposta", l: "A partir de proposta aceita" },
            { v: "branco", l: "Em branco" },
          ] as const
        ).map((o) => (
          <button
            key={o.v}
            type="button"
            onClick={() => setOrigem(o.v)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              origem === o.v ? "border-brand-blue text-brand-blue" : "border-transparent text-slate-500 hover:text-slate-800"
            )}
          >
            {o.l}
          </button>
        ))}
      </div>

      {origem === "proposta" ? (
        <Card>
          <CardHeader
            title="Proposta aceita"
            description="Os dados do cliente e da UC vêm do cadastro do cliente. Os equipamentos da proposta aparecem como sugestão na etapa Geração."
          />
          {propostas.length === 0 ? (
            <EmptyState icon={<FileCheck2 className="h-8 w-8" />} title="Nenhuma proposta aceita" description="Use a opção “Em branco”." />
          ) : (
            <div className="flex max-h-80 flex-col divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {propostas.map((p) => (
                <label
                  key={p.id}
                  className={cn("flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-slate-50", propostaId === p.id && "bg-brand-blue/5")}
                >
                  <input type="radio" name="proposta" checked={propostaId === p.id} onChange={() => setPropostaId(p.id)} />
                  <span className="font-medium text-slate-800">{p.codigo}</span>
                  <span className="text-slate-600">{p.cliente}</span>
                  {p.cidade && <span className="text-slate-400">· {p.cidade}</span>}
                  {p.projetoExistente && (
                    <span className="ml-auto text-xs text-amber-700">já tem o projeto {p.projetoExistente}</span>
                  )}
                </label>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Cliente"
            description="O projeto fica vinculado a um cliente do cadastro."
            action={
              <Link href="/painel/clientes/novo" target="_blank">
                <Button variant="outline" size="sm">
                  <UserPlus className="h-4 w-4" />
                  Cadastrar cliente
                </Button>
              </Link>
            }
          />
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por nome ou CPF/CNPJ..." className="pl-9" />
          </div>
          <div className="flex max-h-72 flex-col divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {clientes.length === 0 && <p className="px-3 py-4 text-sm text-slate-500">Nenhum cliente encontrado.</p>}
            {clientes.map((c) => (
              <label
                key={c.id}
                className={cn("flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-slate-50", clienteId === c.id && "bg-brand-blue/5")}
              >
                <input type="radio" name="cliente" checked={clienteId === c.id} onChange={() => setClienteId(c.id)} />
                <span className="font-medium text-slate-800">{c.nome_razao_social}</span>
                {c.cidade && <span className="text-slate-400">· {c.cidade}</span>}
              </label>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <EscolhaTipo tipo={tipo} onTipo={setTipo} />
      </Card>

      {erro && <p className="text-sm font-medium text-red-600">{erro}</p>}
      <div>
        <Button onClick={criar} loading={pendente}>
          Criar projeto
        </Button>
      </div>
    </div>
  );
}
