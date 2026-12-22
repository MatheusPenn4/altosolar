"use client";

/**
 * "Importar de PDF" com IA: botão de envio e tela de revisão.
 *
 * A IA só sugere. Cada campo aparece com o valor atual e o lido; o usuário
 * marca o que quer aplicar e confirma. Campos não encontrados ficam listados
 * e destacados. Nada é calculado aqui.
 */
import { useRef, useState } from "react";
import { AlertTriangle, CircleAlert, FileUp, Info, Sparkles, X } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { cn } from "@/lib/utils";
import { formatarUsd } from "@/lib/projetoFv/ia/precos";
import type { AlertaImportacao } from "@/lib/projetoFv/ia/projeto";

/** Limite do servidor (a Vercel recusa acima de 4,5 MB). */
const TAMANHO_MAXIMO = 4 * 1024 * 1024;

export interface UsoImportacao {
  modelo: string;
  tokensEntrada: number;
  tokensSaida: number;
  custoUsd: number | null;
  duracaoMs: number;
}

export interface CampoRevisao {
  chave: string;
  grupo?: string;
  label: string;
  atual: string;
  novo: string | null;
  marcadoPorPadrao: boolean;
}

/** Envia o arquivo à rota e devolve o JSON (ou o erro em português). */
export function BotaoImportarPdf<T>({
  url,
  camposExtras,
  aceitarImagem = true,
  rotulo = "Importar de PDF",
  onResultado,
  onErro,
  desabilitado,
}: {
  url: string;
  camposExtras?: Record<string, string>;
  aceitarImagem?: boolean;
  rotulo?: string;
  onResultado: (r: T) => void;
  onErro: (mensagem: string, uso?: UsoImportacao) => void;
  desabilitado?: boolean;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);

  async function enviar(arquivo: File) {
    if (arquivo.size > TAMANHO_MAXIMO) {
      onErro("Arquivo maior que 4 MB. Reduza o PDF (ou envie só as páginas necessárias) e tente de novo.");
      return;
    }
    const form = new FormData();
    form.append("arquivo", arquivo);
    for (const [k, v] of Object.entries(camposExtras ?? {})) form.append(k, v);
    setLendo(true);
    try {
      const resp = await fetch(url, { method: "POST", body: form });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.sucesso) {
        onErro(json?.erro ?? (resp.status === 413 ? "Arquivo grande demais para o servidor." : "Não foi possível ler o documento agora."), json?.uso);
        return;
      }
      onResultado(json as T);
    } catch {
      onErro("Falha de conexão. Confira a internet e tente de novo.");
    } finally {
      setLendo(false);
      if (entrada.current) entrada.current.value = "";
    }
  }

  return (
    <>
      <input
        ref={entrada}
        type="file"
        accept={aceitarImagem ? "application/pdf,image/png,image/jpeg,image/webp" : "application/pdf"}
        className="hidden"
        aria-label={rotulo}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void enviar(f);
        }}
      />
      <Button variant="outline" size="sm" type="button" onClick={() => entrada.current?.click()} loading={lendo} disabled={desabilitado}>
        {!lendo && <Sparkles className="h-4 w-4" />}
        {lendo ? "Lendo o documento… (até 1 min)" : rotulo}
      </Button>
    </>
  );
}

export function LinhaUso({ uso, deCache }: { uso: UsoImportacao; deCache?: boolean }) {
  if (deCache)
    return (
      <p className="text-xs text-slate-500">
        Leitura guardada deste mesmo arquivo ({uso.modelo}) — <strong>do cache, sem custo</strong>.
      </p>
    );
  return (
    <p className="text-xs text-slate-500" data-testid="uso-ia">
      Modelo <strong>{uso.modelo}</strong> · {uso.tokensEntrada.toLocaleString("pt-BR")} tokens de entrada · {uso.tokensSaida.toLocaleString("pt-BR")} de saída ·
      custo <strong>{formatarUsd(uso.custoUsd)}</strong> · {Math.round(uso.duracaoMs / 1000)} s
    </p>
  );
}

const ICONE = { erro: CircleAlert, atencao: AlertTriangle, info: Info } as const;
const COR = {
  erro: "border-red-200 bg-red-50 text-red-800",
  atencao: "border-amber-200 bg-amber-50 text-amber-900",
  info: "border-slate-200 bg-slate-50 text-slate-700",
} as const;

export function ListaAlertas({ alertas }: { alertas: AlertaImportacao[] }) {
  if (!alertas.length) return null;
  const ordem = { erro: 0, atencao: 1, info: 2 };
  return (
    <ul className="flex flex-col gap-1.5" data-testid="alertas-ia">
      {[...alertas]
        .sort((a, b) => ordem[a.nivel] - ordem[b.nivel])
        .map((a, i) => {
          const Icone = ICONE[a.nivel];
          return (
            <li key={i} className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", COR[a.nivel])}>
              <Icone className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{a.texto}</span>
            </li>
          );
        })}
    </ul>
  );
}

/** Janela de revisão: o usuário escolhe campo a campo o que aplicar. */
export function RevisaoImportacao({
  titulo,
  uso,
  deCache,
  alertas,
  campos,
  topo,
  onAplicar,
  onCancelar,
  textoAplicar = "Aplicar os campos marcados",
  introducao = "Confira cada valor com o documento. Só os campos marcados serão preenchidos; nada é calculado até você clicar em Verificar no projeto.",
}: {
  titulo: string;
  uso: UsoImportacao;
  deCache?: boolean;
  alertas: AlertaImportacao[];
  campos: CampoRevisao[];
  /** Conteúdo acima da lista (ex.: escolha da variante do datasheet). */
  topo?: React.ReactNode;
  onAplicar: (chaves: Set<string>) => void;
  onCancelar: () => void;
  textoAplicar?: string;
  introducao?: string;
}) {
  const encontrados = campos.filter((c) => c.novo != null);
  const naoEncontrados = campos.filter((c) => c.novo == null);
  const [marcados, setMarcados] = useState(() => new Set(encontrados.filter((c) => c.marcadoPorPadrao).map((c) => c.chave)));
  const chaveCampos = encontrados.map((c) => c.chave + c.novo).join("|");
  const [chaveAnterior, setChaveAnterior] = useState(chaveCampos);
  // Outra variante escolhida: volta para a marcação padrão.
  if (chaveAnterior !== chaveCampos) {
    setChaveAnterior(chaveCampos);
    setMarcados(new Set(encontrados.filter((c) => c.marcadoPorPadrao).map((c) => c.chave)));
  }
  const grupos = [...new Set(encontrados.map((c) => c.grupo ?? ""))];

  function alternar(chave: string) {
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="my-6 w-full max-w-3xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="flex flex-col gap-1">
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <FileUp className="h-4 w-4 text-brand-blue" /> {titulo}
            </h3>
            <LinhaUso uso={uso} deCache={deCache} />
          </div>
          <button type="button" onClick={onCancelar} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-5 px-6 py-5">
          <p className="text-sm text-slate-600">{introducao}</p>
          {topo}
          <ListaAlertas alertas={alertas} />

          {grupos.map((g) => (
            <div key={g}>
              {g && <h4 className="mb-2 text-sm font-semibold text-slate-700">{g}</h4>}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="w-10 px-3 py-2" />
                      <th className="px-3 py-2 font-medium">Campo</th>
                      <th className="px-3 py-2 font-medium">Atual</th>
                      <th className="px-3 py-2 font-medium">Lido no documento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {encontrados
                      .filter((c) => (c.grupo ?? "") === g)
                      .map((c) => {
                        const muda = c.atual.trim() !== "" && c.atual !== c.novo;
                        return (
                          <tr key={c.chave} className="border-t border-slate-100 align-top">
                            <td className="px-3 py-2">
                              <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={marcados.has(c.chave)}
                                onChange={() => alternar(c.chave)}
                                aria-label={`Aplicar ${c.label}`}
                              />
                            </td>
                            <td className="px-3 py-2 text-slate-700">{c.label}</td>
                            <td className={cn("px-3 py-2", c.atual ? "text-slate-600" : "italic text-slate-400")}>{c.atual || "vazio"}</td>
                            <td className={cn("px-3 py-2 font-medium", muda ? "text-amber-800" : "text-slate-900")}>
                              {c.novo}
                              {muda && <span className="ml-1 text-xs font-normal text-amber-700">(substitui o atual)</span>}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {naoEncontrados.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3" data-testid="nao-encontrados">
              <p className="text-sm font-medium text-amber-900">Não encontrados no documento — preencha à mão:</p>
              <p className="mt-1 text-sm text-amber-800">{naoEncontrados.map((c) => c.label).join(" · ")}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 px-6 py-4">
          <span className="mr-auto text-xs text-slate-500">
            {marcados.size} de {encontrados.length} campos marcados
          </span>
          <Button variant="outline" onClick={onCancelar}>
            Cancelar
          </Button>
          <Button onClick={() => onAplicar(marcados)} disabled={marcados.size === 0}>
            {textoAplicar}
          </Button>
        </div>
      </div>
    </div>
  );
}
