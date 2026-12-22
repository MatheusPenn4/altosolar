"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Archive, ArchiveRestore, Check, CircleAlert, CloudOff, FileText, Loader2, ShieldCheck } from "lucide-react";
import { Badge } from "@/app/painel/_components/ui/Card";
import { Button } from "@/app/painel/_components/ui/Button";
import { ConfirmDialog } from "@/app/painel/_components/ui/ConfirmDialog";
import { cn } from "@/lib/utils";
import { montarCatalogo, type CatalogoCompleto } from "@/lib/projetoFv/catalogo";
import { rotuloRevisao } from "@/lib/projetoFv/codigo";
import { carregarContornosMunicipios, type ContornosMunicipios } from "@/lib/projetoFv/geo";
import { ETAPAS, pendenciasDoProjeto, pendenciasPorEtapa, type ChaveEtapa } from "@/lib/projetoFv/pendencias";
import { dadosProjetoSchema, type DadosProjeto } from "@/lib/projetoFv/schema";
import { ultimaVerificacaoSchema, type UltimaVerificacao } from "@/lib/projetoFv/calculo";
import type { KitProtecoes } from "@/lib/projetoFv/kit";
import { arquivarProjetoAction, salvarDadosProjetoAction } from "../actions";
import { ListaPendencias } from "./editor/comuns";
import { EtapaCliente, EtapaLocalizacao, EtapaPadrao, EtapaTipo } from "./editor/EtapasDados";
import { EtapaGeracao } from "./editor/EtapaGeracao";
import { EtapaProtecoes } from "./editor/EtapaProtecoes";
import { EtapaDemais } from "./editor/EtapaDemais";
import { AlertasCalculo, EtapaVerificacoes, type EstadoVerificacao } from "./editor/Verificacoes";
import { EtapaPrancha, type RevisaoEmitida } from "./editor/EtapaPrancha";
import { ImportarPdfProjeto } from "./ImportarPdfProjeto";

export interface ProjetoCabecalho {
  id: string;
  codigo: string;
  clienteId: string;
  clienteNome: string;
  status: "rascunho" | "emitido" | "arquivado";
  atualizadoEm: string;
  ultimaRevisao: number | null;
}

type EstadoSalvamento = { tipo: "salvo"; em: string } | { tipo: "pendente" } | { tipo: "salvando" } | { tipo: "erro"; mensagem: string };

const ESPERA_AUTOSALVAR_MS = 1200;
type Aba = ChaveEtapa | "verificacoes" | "prancha";
const ABAS: Aba[] = [...ETAPAS.map((e) => e.chave), "verificacoes", "prancha"];
type RespostaSalvar = { sucesso: true; salvoEm: string } | { sucesso: false; erro: string };
const horario = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Cuiaba", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const STATUS = {
  rascunho: { label: "Rascunho", tone: "amber" },
  emitido: { label: "Emitido", tone: "green" },
  arquivado: { label: "Arquivado", tone: "slate" },
} as const;

export function EditorProjeto({
  projeto,
  dadosIniciais,
  problemasLeitura,
  catalogo: catalogoCompleto,
  verificacaoInicial,
  verificacaoEmDia,
  kitProtecoes,
  sateliteDisponivel,
  mapaEstaticoDisponivel,
  revisoes,
  importacaoIaDisponivel = false,
}: {
  projeto: ProjetoCabecalho;
  dadosIniciais: DadosProjeto;
  problemasLeitura: string[];
  catalogo: CatalogoCompleto;
  verificacaoInicial: UltimaVerificacao | null;
  /** A verificação guardada foi feita com os dados e equipamentos atuais. */
  verificacaoEmDia: boolean;
  /** Preenche DPS e capacidade de interrupção dos inversores novos (null = sem kit). */
  kitProtecoes: KitProtecoes | null;
  /** Há chave do Google Maps no servidor (a chave nunca vem para o navegador). */
  sateliteDisponivel: boolean;
  mapaEstaticoDisponivel: boolean;
  revisoes: RevisaoEmitida[];
  /** "Importar de PDF" ligado em Configurações → Projeto FV e chave da Anthropic no servidor. */
  importacaoIaDisponivel?: boolean;
}) {
  const router = useRouter();
  const catalogo = useMemo(() => montarCatalogo(catalogoCompleto), [catalogoCompleto]);
  const [dados, setDados] = useState(dadosIniciais);
  const [etapa, setEtapa] = useState<Aba>("cliente");
  const [salvamento, setSalvamento] = useState<EstadoSalvamento>({ tipo: "salvo", em: projeto.atualizadoEm });
  const [confirmarArquivo, setConfirmarArquivo] = useState(false);
  const [arquivando, iniciarArquivo] = useTransition();
  // Última versão gravada no banco: só salva quando os dados realmente mudaram.
  const ultimoSalvo = useRef(JSON.stringify(dadosIniciais));
  const ultimoSalvoEm = useRef(projeto.atualizadoEm);
  const versao = useRef(0);
  // Os salvamentos rodam um de cada vez, na ordem: um pedido antigo nunca sobrescreve um mais novo.
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [verificacao, setVerificacao] = useState(verificacaoInicial);
  // JSON dos dados usados na verificação mostrada (null = não se sabe / outros dados).
  const [dadosVerificados, setDadosVerificados] = useState<string | null>(verificacaoEmDia ? JSON.stringify(dadosIniciais) : null);
  const [verificando, setVerificando] = useState(false);
  const [erroVerificacao, setErroVerificacao] = useState<string | null>(null);

  const somenteLeitura = projeto.status === "arquivado";
  const bloqueadoPorLeitura = problemasLeitura.length > 0;

  const alterar = useCallback((fn: (d: DadosProjeto) => void) => {
    setDados((atual) => {
      const copia = structuredClone(atual);
      fn(copia);
      return copia;
    });
  }, []);

  // Salvamento automático: espera o usuário parar de digitar e grava o projeto inteiro.
  useEffect(() => {
    if (somenteLeitura || bloqueadoPorLeitura) return;
    const serializado = JSON.stringify(dados);
    if (serializado === ultimoSalvo.current) {
      // Ex.: o usuário desfez a alteração antes de salvar.
      setSalvamento((s) => (s.tipo === "salvando" ? s : { tipo: "salvo", em: ultimoSalvoEm.current }));
      return;
    }
    const validacao = dadosProjetoSchema.safeParse(dados);
    if (!validacao.success) {
      setSalvamento({ tipo: "erro", mensagem: "Há um valor inválido; corrija para salvar." });
      return;
    }
    setSalvamento({ tipo: "pendente" });
    const minhaVersao = ++versao.current;
    temporizador.current = setTimeout(() => {
      temporizador.current = null;
      enfileirarSalvamento(validacao.data, serializado, minhaVersao);
    }, ESPERA_AUTOSALVAR_MS);
    return () => {
      if (temporizador.current) clearTimeout(temporizador.current);
      temporizador.current = null;
    };
    // enfileirarSalvamento só usa refs e o id do projeto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, projeto.id, somenteLeitura, bloqueadoPorLeitura]);

  function enfileirarSalvamento(valido: DadosProjeto, serializado: string, minhaVersao: number) {
    setSalvamento({ tipo: "salvando" });
    fila.current = fila.current.then(async () => {
      const r: RespostaSalvar = await salvarDadosProjetoAction(projeto.id, valido).catch(() => ({
        sucesso: false as const,
        erro: "Sem conexão com o servidor.",
      }));
      if (r.sucesso) {
        ultimoSalvo.current = serializado;
        ultimoSalvoEm.current = r.salvoEm;
      }
      if (minhaVersao !== versao.current) return; // houve outra alteração; o próximo salvamento cuida
      setSalvamento(r.sucesso ? { tipo: "salvo", em: r.salvoEm } : { tipo: "erro", mensagem: r.erro });
    });
    return fila.current;
  }

  /** O cálculo e a prancha usam o que está salvo: grava agora o que ainda espera o salvamento automático. */
  async function salvarPendentes(): Promise<string | null> {
    const serializado = JSON.stringify(dados);
    if (!somenteLeitura && !bloqueadoPorLeitura && serializado !== ultimoSalvo.current) {
      const validacao = dadosProjetoSchema.safeParse(dados);
      if (!validacao.success) return "Há um valor inválido no projeto; corrija-o primeiro.";
      if (temporizador.current) clearTimeout(temporizador.current);
      temporizador.current = null;
      enfileirarSalvamento(validacao.data, serializado, versao.current);
    }
    await fila.current;
    if (!somenteLeitura && serializado !== ultimoSalvo.current) return "As alterações não foram salvas. Tente de novo.";
    return null;
  }

  async function verificar() {
    if (verificando) return;
    setVerificando(true);
    setErroVerificacao(null);
    try {
      const serializado = JSON.stringify(dados);
      const falha = await salvarPendentes();
      if (falha) {
        setErroVerificacao(falha.charAt(0).toLowerCase() + falha.slice(1));
        return;
      }
      const resposta = await fetch(`/api/projetos-fv/${projeto.id}/verificar`, { method: "POST" }).catch(() => null);
      const corpo = await resposta?.json().catch(() => null);
      const lido = ultimaVerificacaoSchema.safeParse(corpo);
      if (!resposta?.ok || !lido.success) {
        const detalhe = Array.isArray(corpo?.problemas) && corpo.problemas.length ? ` (${corpo.problemas.slice(0, 3).join("; ")})` : "";
        setErroVerificacao((corpo?.erro ?? "sem resposta do servidor.") + detalhe);
        return;
      }
      setVerificacao(lido.data);
      setDadosVerificados(serializado);
    } finally {
      setVerificando(false);
    }
  }

  // Avisa antes de sair com alteração não salva.
  useEffect(() => {
    const naoSalvo = salvamento.tipo !== "salvo";
    if (!naoSalvo) return;
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [salvamento.tipo]);

  // Contorno dos municípios: arquivo à parte, carregado depois da tela abrir.
  const [contornos, setContornos] = useState<ContornosMunicipios | null>(null);
  useEffect(() => {
    let vivo = true;
    carregarContornosMunicipios()
      .then((c) => vivo && setContornos(c))
      .catch(() => undefined); // sem o contorno, vale a distância até a sede
    return () => {
      vivo = false;
    };
  }, []);
  const pendencias = useMemo(() => pendenciasDoProjeto(dados, catalogo, contornos), [dados, catalogo, contornos]);
  const porEtapa = useMemo(() => pendenciasPorEtapa(pendencias), [pendencias]);
  const totalBloqueios = pendencias.filter((p) => p.bloqueia).length;
  const desatualizada = verificacao != null && JSON.stringify(dados) !== dadosVerificados;
  const estadoVerificacao: EstadoVerificacao = { verificacao, desatualizada, verificando, erro: erroVerificacao };
  const errosCalculo = verificacao?.resultado.contagem.erro ?? 0;

  // Ao abrir a etapa Verificações, calcula se ainda não há resultado para os dados atuais.
  const precisaVerificar = etapa === "verificacoes" && (verificacao == null || desatualizada) && !verificando && !erroVerificacao;
  useEffect(() => {
    if (precisaVerificar) void verificar();
    // verificar lê o estado atual; só deve disparar quando a condição mudar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [precisaVerificar]);

  function arquivar() {
    setConfirmarArquivo(false);
    iniciarArquivo(async () => {
      const r = await arquivarProjetoAction(projeto.id, !somenteLeitura);
      if (r.sucesso) router.refresh();
    });
  }

  const props = { dados, alterar };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-slate-900">{projeto.codigo}</h1>
            <Badge tone={STATUS[projeto.status].tone}>{STATUS[projeto.status].label}</Badge>
            {projeto.ultimaRevisao != null && <Badge tone="cyan">Última emissão {rotuloRevisao(projeto.ultimaRevisao)}</Badge>}
          </div>
          <p className="text-sm text-slate-500">
            {dados.uc.titular || projeto.clienteNome}
            {dados.uc.municipio && ` · ${dados.uc.municipio}`} · {dados.tipo === "ampliacao" ? "Ampliação" : "Projeto novo"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <IndicadorSalvamento estado={salvamento} />
          {importacaoIaDisponivel && !somenteLeitura && !bloqueadoPorLeitura && (
            <ImportarPdfProjeto projetoId={projeto.id} dados={dados} alterar={alterar} catalogo={catalogoCompleto} kit={kitProtecoes} />
          )}
          <Button variant="outline" size="sm" onClick={() => setConfirmarArquivo(true)} loading={arquivando}>
            {somenteLeitura ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            {somenteLeitura ? "Desarquivar" : "Arquivar"}
          </Button>
        </div>
      </div>

      {bloqueadoPorLeitura && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <p className="font-medium">Os dados salvos deste projeto têm um formato inesperado. O salvamento automático está desligado para não perder nada.</p>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {problemasLeitura.slice(0, 5).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {somenteLeitura && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Projeto arquivado: só leitura. Desarquive para editar.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[15rem_1fr]">
        <nav className="flex flex-col gap-1 lg:sticky lg:top-4 lg:self-start">
          {ETAPAS.map((e, i) => {
            const lista = porEtapa[e.chave];
            const bloqueios = lista.filter((p) => p.bloqueia).length;
            return (
              <button
                key={e.chave}
                type="button"
                onClick={() => setEtapa(e.chave)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm",
                  etapa === e.chave ? "bg-brand-blue text-white" : "text-slate-700 hover:bg-slate-100"
                )}
              >
                <span className={cn("w-4 text-xs", etapa === e.chave ? "text-white/70" : "text-slate-400")}>{i + 1}</span>
                <span className="flex-1">{e.titulo}</span>
                {bloqueios > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs font-medium",
                      etapa === e.chave ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"
                    )}
                    title={`${bloqueios} pendência(s)`}
                  >
                    {bloqueios}
                  </span>
                ) : lista.length > 0 ? (
                  <CircleAlert className={cn("h-4 w-4", etapa === e.chave ? "text-white" : "text-sky-600")} />
                ) : (
                  <Check className={cn("h-4 w-4", etapa === e.chave ? "text-white" : "text-emerald-600")} />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setEtapa("verificacoes")}
            className={cn(
              "mt-1 flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm",
              etapa === "verificacoes" ? "border-brand-blue bg-brand-blue text-white" : "border-slate-200 text-slate-700 hover:bg-slate-100"
            )}
          >
            <ShieldCheck className={cn("h-4 w-4", etapa === "verificacoes" ? "text-white" : "text-slate-500")} />
            <span className="flex-1">Verificações</span>
            {verificando ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : !verificacao ? null : errosCalculo > 0 ? (
              <span
                className={cn("rounded-full px-1.5 text-xs font-medium", etapa === "verificacoes" ? "bg-white/20 text-white" : "bg-red-100 text-red-700")}
                title={`${errosCalculo} erro(s) no cálculo${desatualizada ? " (verificação desatualizada)" : ""}`}
              >
                {errosCalculo}
              </span>
            ) : (
              <Check className={cn("h-4 w-4", etapa === "verificacoes" ? "text-white" : "text-emerald-600")} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setEtapa("prancha")}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm",
              etapa === "prancha" ? "border-brand-blue bg-brand-blue text-white" : "border-slate-200 text-slate-700 hover:bg-slate-100"
            )}
          >
            <FileText className={cn("h-4 w-4", etapa === "prancha" ? "text-white" : "text-slate-500")} />
            <span className="flex-1">Prancha</span>
            {totalBloqueios > 0 && (
              <span
                className={cn("rounded-full px-1.5 text-xs font-medium", etapa === "prancha" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800")}
                title={`${totalBloqueios} pendência(s) para emitir`}
              >
                {totalBloqueios}
              </span>
            )}
          </button>
        </nav>

        <fieldset disabled={somenteLeitura} className="flex min-w-0 flex-col gap-4">
          {etapa !== "verificacoes" && etapa !== "prancha" && <ListaPendencias pendencias={porEtapa[etapa]} />}
          {etapa !== "verificacoes" && etapa !== "prancha" && <AlertasCalculo estado={estadoVerificacao} etapa={etapa} />}
          {etapa === "cliente" && <EtapaCliente {...props} clienteId={projeto.clienteId} clienteNome={projeto.clienteNome} />}
          {etapa === "localizacao" && (
            <EtapaLocalizacao
              {...props}
              projetoId={projeto.id}
              sateliteDisponivel={sateliteDisponivel}
              mapaEstaticoDisponivel={mapaEstaticoDisponivel}
              somenteLeitura={somenteLeitura || bloqueadoPorLeitura}
              contornos={contornos}
            />
          )}
          {etapa === "padrao" && <EtapaPadrao {...props} />}
          {etapa === "tipo" && <EtapaTipo {...props} />}
          {etapa === "geracao" && <EtapaGeracao {...props} catalogo={catalogo} kit={kitProtecoes} />}
          {etapa === "protecoes" && <EtapaProtecoes {...props} catalogo={catalogo} resultado={verificacao?.resultado ?? null} />}
          {etapa === "demais" && <EtapaDemais {...props} />}
          {etapa === "verificacoes" && <EtapaVerificacoes estado={estadoVerificacao} onVerificar={() => void verificar()} irPara={setEtapa} />}
          {etapa === "prancha" && (
            <EtapaPrancha
              projetoId={projeto.id}
              codigo={projeto.codigo}
              revisoes={revisoes}
              bloqueios={totalBloqueios}
              somenteLeitura={somenteLeitura}
              salvarPendentes={salvarPendentes}
              aoEmitir={() => router.refresh()}
            />
          )}
          <div className="flex justify-between">
            <Button variant="ghost" disabled={etapa === ABAS[0]} onClick={() => setEtapa(ABAS[Math.max(0, ABAS.indexOf(etapa) - 1)])}>
              ← Anterior
            </Button>
            <Button
              variant="outline"
              disabled={etapa === ABAS[ABAS.length - 1]}
              onClick={() => setEtapa(ABAS[Math.min(ABAS.length - 1, ABAS.indexOf(etapa) + 1)])}
            >
              Próxima →
            </Button>
          </div>
        </fieldset>
      </div>

      <ConfirmDialog
        aberto={confirmarArquivo}
        titulo={somenteLeitura ? "Desarquivar o projeto?" : "Arquivar o projeto?"}
        descricao={somenteLeitura ? "O projeto volta para a lista e pode ser editado." : "O projeto sai da lista principal e fica só para consulta. Dá para desarquivar depois."}
        textoConfirmar={somenteLeitura ? "Desarquivar" : "Arquivar"}
        onConfirmar={arquivar}
        onCancelar={() => setConfirmarArquivo(false)}
      />
    </div>
  );
}

function IndicadorSalvamento({ estado }: { estado: EstadoSalvamento }) {
  if (estado.tipo === "salvo")
    return (
      <span className="flex items-center gap-1 text-xs text-slate-500" data-testid="salvamento">
        <Check className="h-3.5 w-3.5 text-emerald-600" /> Salvo às {horario(estado.em)}
      </span>
    );
  if (estado.tipo === "erro")
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-red-600" data-testid="salvamento">
        <CloudOff className="h-3.5 w-3.5" /> {estado.mensagem}
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-xs text-slate-500" data-testid="salvamento">
      <Loader2 className="h-3.5 w-3.5 animate-spin" /> {estado.tipo === "salvando" ? "Salvando…" : "Alterações não salvas"}
    </span>
  );
}
