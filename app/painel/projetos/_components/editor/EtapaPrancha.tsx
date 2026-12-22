"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Download, FileText, Send } from "lucide-react";
import { Badge } from "@/app/painel/_components/ui/Card";
import { Button } from "@/app/painel/_components/ui/Button";
import { ConfirmDialog } from "@/app/painel/_components/ui/ConfirmDialog";
import { rotuloRevisao } from "@/lib/projetoFv/codigo";
import { CABECALHO_FALTAS, decodificarFaltas } from "@/lib/projetoFv/prancha";
import { Secao } from "./comuns";

export interface RevisaoEmitida {
  revisao: number;
  geradoEm: string;
  geradoPor: string | null;
  confirmadoComErros: boolean;
  nomeArquivo: string | null;
}

interface ErroCalculo {
  alvo: string;
  titulo: string;
  mensagem: string;
}

const dataHora = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Cuiaba", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

export function EtapaPrancha({
  projetoId,
  codigo,
  revisoes,
  bloqueios,
  somenteLeitura,
  salvarPendentes,
  aoEmitir,
}: {
  projetoId: string;
  codigo: string;
  revisoes: RevisaoEmitida[];
  /** Pendências que impedem a emissão (a prévia pode ser gerada mesmo assim). */
  bloqueios: number;
  somenteLeitura: boolean;
  /** Grava o que ainda espera o salvamento automático; devolve uma mensagem se não conseguir. */
  salvarPendentes: () => Promise<string | null>;
  aoEmitir: () => void;
}) {
  const [previaUrl, setPreviaUrl] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  // O que sairia como "—" na última prévia: a emissão fica travada até preencher.
  const [faltas, setFaltas] = useState<string[] | null>(null);
  const [emitindo, setEmitindo] = useState(false);
  const [erroEmissao, setErroEmissao] = useState<string[] | null>(null);
  const [confirmar, setConfirmar] = useState<{ revisao: string; erros: ErroCalculo[] } | null>(null);
  const [emitida, setEmitida] = useState<string | null>(null);

  const proxima = rotuloRevisao(revisoes.length ? Math.max(...revisoes.map((r) => r.revisao)) + 1 : 0);

  // Libera o PDF da memória ao trocar de prévia ou sair da tela.
  useEffect(() => () => {
    if (previaUrl) URL.revokeObjectURL(previaUrl);
  }, [previaUrl]);

  async function gerarPrevia() {
    setGerando(true);
    setErroPrevia(null);
    try {
      const falha = await salvarPendentes();
      if (falha) {
        setErroPrevia(falha);
        return;
      }
      const r = await fetch(`/api/projetos-fv/${projetoId}/prancha/previa`, { method: "POST" }).catch(() => null);
      if (!r?.ok) {
        const corpo = await r?.json().catch(() => null);
        setErroPrevia(corpo?.erro ?? "Sem resposta do servidor.");
        return;
      }
      setFaltas(decodificarFaltas(r.headers.get(CABECALHO_FALTAS)));
      const blob = await r.blob();
      setPreviaUrl(URL.createObjectURL(blob));
    } finally {
      setGerando(false);
    }
  }

  async function emitir(confirmarErros: boolean) {
    setEmitindo(true);
    setErroEmissao(null);
    setEmitida(null);
    try {
      const falha = await salvarPendentes();
      if (falha) {
        setErroEmissao([falha]);
        return;
      }
      const r = await fetch(`/api/projetos-fv/${projetoId}/prancha/emitir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmarErros }),
      }).catch(() => null);
      const corpo = await r?.json().catch(() => null);
      if (r?.status === 409 && corpo?.precisaConfirmar) {
        setConfirmar({ revisao: corpo.revisao, erros: corpo.erros ?? [] });
        return;
      }
      if (r?.status === 422 && Array.isArray(corpo?.faltas)) {
        setFaltas(corpo.faltas);
        return;
      }
      if (!r?.ok) {
        setErroEmissao([corpo?.erro ?? "Sem resposta do servidor.", ...(corpo?.pendencias ?? []).slice(0, 8)]);
        return;
      }
      setFaltas([]);
      setConfirmar(null);
      setEmitida(corpo.rotulo);
      aoEmitir();
    } finally {
      setEmitindo(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="etapa-prancha">
      <Secao
        titulo="Prévia da prancha"
        descricao="Gera a prancha A1 com os dados salvos, sem número de revisão, com a marca PRÉVIA e a data de hoje. Os alertas do cálculo ficam no painel; a prancha mostra os valores, com ✓ nos itens que atendem o limite."
        acao={
          <Button onClick={() => void gerarPrevia()} loading={gerando} variant="outline">
            <FileText className="h-4 w-4" /> {previaUrl ? "Gerar de novo" : "Gerar prévia"}
          </Button>
        }
      >
        {erroPrevia && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="erro-previa">
            {erroPrevia}
          </p>
        )}
        {previaUrl ? (
          <div className="flex flex-col gap-2">
            <iframe src={previaUrl} title="Prévia da prancha" className="h-[70vh] w-full rounded-lg border border-slate-200" />
            <a href={previaUrl} download={`PREVIA_${codigo}.pdf`} className="inline-flex items-center gap-1 self-start text-sm text-brand-blue hover:underline">
              <Download className="h-4 w-4" /> Baixar a prévia
            </a>
          </div>
        ) : (
          !erroPrevia && <p className="text-sm text-slate-500">Nenhuma prévia gerada nesta visita.</p>
        )}
      </Secao>

      <Secao
        titulo="Emitir revisão"
        descricao="A emissão grava o PDF e uma cópia completa dos dados e do cálculo. Revisões emitidas não mudam: uma alteração depois gera a próxima revisão."
        acao={
          <Button onClick={() => void emitir(false)} loading={emitindo && !confirmar} disabled={bloqueios > 0 || somenteLeitura} data-testid="emitir">
            <Send className="h-4 w-4" /> Emitir {proxima}
          </Button>
        }
      >
        {bloqueios > 0 && (
          <p className="text-sm text-amber-800">Resolva {bloqueios} pendência(s) nas etapas do projeto para poder emitir. A prévia já pode ser gerada.</p>
        )}
        {faltas && faltas.length > 0 && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="faltas-emissao">
            <p className="font-medium">
              {faltas.length === 1
                ? "Para emitir, preencha o item abaixo: ele sairia como “—” na prancha."
                : `Para emitir, preencha os ${faltas.length} itens abaixo: eles sairiam como “—” na prancha.`}
            </p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {faltas.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        )}
        {erroEmissao && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="erro-emissao">
            <p className="font-medium">{erroEmissao[0]}</p>
            {erroEmissao.length > 1 && (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {erroEmissao.slice(1).map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {emitida && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800" data-testid="emitida">
            Revisão {emitida} emitida.
          </p>
        )}

        <div className="mt-4">
          <h4 className="text-sm font-semibold text-slate-800">Revisões emitidas</h4>
          {revisoes.length === 0 ? (
            <p className="mt-1 text-sm text-slate-500">Nenhuma revisão emitida ainda.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm text-slate-800" data-testid="revisoes">
              {revisoes.map((r) => (
                <li key={r.revisao} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="font-semibold">{rotuloRevisao(r.revisao)}</span>
                  <span className="text-slate-500">
                    {dataHora(r.geradoEm)}
                    {r.geradoPor && ` · ${r.geradoPor}`}
                  </span>
                  {r.confirmadoComErros && <Badge tone="red">Emitida com erros confirmados</Badge>}
                  <a
                    href={`/api/projetos-fv/${projetoId}/revisoes/${r.revisao}`}
                    className="ml-auto inline-flex items-center gap-1 text-brand-blue hover:underline"
                  >
                    <Download className="h-4 w-4" /> PDF
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Secao>

      <ConfirmDialog
        aberto={confirmar != null}
        titulo={`Emitir ${confirmar?.revisao ?? proxima} com erros em aberto?`}
        descricao="O cálculo encontrou os erros abaixo. A prancha não os mostra. Se emitir mesmo assim, fica registrado que você confirmou."
        textoConfirmar="Emitir mesmo assim"
        tom="danger"
        carregando={emitindo}
        onConfirmar={() => void emitir(true)}
        onCancelar={() => setConfirmar(null)}
      >
        <ul className="mt-3 max-h-60 list-none space-y-2 overflow-y-auto text-sm text-slate-700" data-testid="erros-confirmar">
          {confirmar?.erros.map((e, i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{e.mensagem}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </div>
  );
}
