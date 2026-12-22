"use client";

import { Copy, Lightbulb, Plus, Trash2 } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Select } from "@/app/painel/_components/ui/Field";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { cn } from "@/lib/utils";
import { LABEL_CONEXAO_CA, type ConexaoCa } from "@/lib/projetoFv/equipamentos";
import { formatarNumeroBR } from "@/lib/projetoFv/numero";
import { fasesPermitidas, resumoGeracao, type Catalogo, type EquipamentoResumo } from "@/lib/projetoFv/pendencias";
import { novaString, novoInversor, novoId, type DadosProjeto, type Fase, type InversorProjeto } from "@/lib/projetoFv/schema";
import { aplicarKitSeNovo, type KitProtecoes } from "@/lib/projetoFv/kit";
import { Campo, CampoGrupo, Opcoes, Secao, type Alterar } from "./comuns";

const FASES_PADRAO: Record<ConexaoCa, Fase[]> = {
  mono_ff: ["F1", "F2"],
  mono_fn: ["F1", "N"],
  trifasico: ["F1", "F2", "F3"],
};

function OpcoesEquipamento({ lista, atual }: { lista: EquipamentoResumo[]; atual: string | null }) {
  return (
    <>
      <option value="">Selecione…</option>
      {lista
        .filter((e) => e.ativo || e.id === atual)
        .map((e) => (
          <option key={e.id} value={e.id} disabled={e.bloqueado && e.id !== atual}>
            {e.nome}
            {e.bloqueado ? " — cadastro incompleto" : ""}
            {!e.ativo ? " — desativado" : ""}
          </option>
        ))}
    </>
  );
}

/**
 * Troca o modelo do inversor: ajusta a quantidade de MPPTs ao modelo (sem
 * descartar MPPT que já tenha string) e, se as fases marcadas não servem para
 * o tipo de conexão do modelo, sugere as fases padrão.
 */
function aplicarEquipamento(inv: InversorProjeto, equipamentoId: string | null, catalogo: Catalogo) {
  inv.equipamentoId = equipamentoId;
  const eq = equipamentoId ? catalogo.get(equipamentoId) : undefined;
  if (!eq) return;
  const n = eq.mppts?.length ?? 0;
  const ultimoUsado = inv.mppts.reduce((u, m, i) => (m.strings.length ? i : u), -1);
  const total = Math.max(n, ultimoUsado + 1);
  inv.mppts = Array.from({ length: total }, (_, i) => inv.mppts[i] ?? { strings: [] });
  if (eq.conexaoCa && !fasesCompativeis(inv.fases, eq.conexaoCa)) inv.fases = [...FASES_PADRAO[eq.conexaoCa]];
}

function fasesCompativeis(fases: Fase[], conexao: ConexaoCa) {
  const vivas = fases.filter((f) => f !== "N").length;
  const neutro = fases.includes("N");
  if (conexao === "mono_ff") return vivas === 2 && !neutro;
  if (conexao === "mono_fn") return vivas === 1 && neutro;
  return vivas === 3;
}

function kw(w: number) {
  return formatarNumeroBR(w / 1000, 2);
}

export function EtapaGeracao({
  dados,
  alterar,
  catalogo,
  kit,
}: {
  dados: DadosProjeto;
  alterar: Alterar;
  catalogo: Catalogo;
  kit: KitProtecoes | null;
}) {
  /** Inversor novo já com o kit padrão de proteções nos campos vazios. */
  const inversorNovo = () => {
    const inv = novoInversor("novo");
    aplicarKitSeNovo(inv, kit);
    return inv;
  };

  const todos = [...catalogo.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const inversores = todos.filter((e) => e.tipo === "inversor");
  const modulos = todos.filter((e) => e.tipo === "modulo");
  const resumo = resumoGeracao(dados, catalogo);
  const permitidas = fasesPermitidas(dados.padrao.ligacao);
  const ampliacao = dados.tipo === "ampliacao";

  function escolherInversor(idx: number, equipamentoId: string | null) {
    alterar((d) => aplicarEquipamento(d.inversores[idx], equipamentoId, catalogo));
  }

  return (
    <div className="flex flex-col gap-4">
      {dados.origemProposta && dados.origemProposta.itens.length > 0 && (
        <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 text-sm">
          <p className="mb-2 flex items-center gap-1.5 font-medium text-violet-900">
            <Lightbulb className="h-4 w-4" /> Equipamentos da proposta {dados.origemProposta.codigo}
          </p>
          <ul className="flex flex-col gap-1.5 text-violet-900">
            {dados.origemProposta.itens.map((it, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <span>
                  {formatarNumeroBR(it.quantidade)} × {it.descricao}
                </span>
                {it.sugestao ? (
                  <span className="text-violet-700">→ no cadastro: {it.sugestao.nome}</span>
                ) : (
                  <span className="text-amber-700">→ não encontrado no cadastro de equipamentos</span>
                )}
                {it.sugestao?.tipo === "inversor" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => {
                      const id = it.sugestao!.equipamentoId;
                      alterar((d) => {
                        const inv = inversorNovo();
                        aplicarEquipamento(inv, id, catalogo);
                        d.inversores.push(inv);
                      });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Adicionar este inversor
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-violet-700">A proposta não descreve as strings: monte-as abaixo.</p>
        </div>
      )}

      {dados.inversores.map((inv, idx) => {
        const eq = inv.equipamentoId ? catalogo.get(inv.equipamentoId) : undefined;
        return (
          <Secao
            key={inv.id}
            titulo={`INV-${idx + 1}${eq ? ` · ${eq.nome}` : ""}`}
            descricao={eq?.conexaoCa ? `${LABEL_CONEXAO_CA[eq.conexaoCa]} · ${formatarNumeroBR((eq.potenciaCaW ?? 0) / 1000, 2)} kW` : undefined}
            acao={
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  title="Duplicar inversor"
                  onClick={() =>
                    alterar((d) => {
                      const copia = structuredClone(d.inversores[idx]);
                      copia.id = novoId();
                      copia.mppts.forEach((m) => m.strings.forEach((s) => (s.id = novoId())));
                      d.inversores.splice(idx + 1, 0, copia);
                    })
                  }
                >
                  <Copy className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Remover inversor"
                  onClick={() => {
                    if (window.confirm(`Remover o INV-${idx + 1} e as strings dele?`)) alterar((d) => void d.inversores.splice(idx, 1));
                  }}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            }
          >
            <div className="grid gap-4 lg:grid-cols-[2fr_1fr_1fr]">
              <Campo label="Modelo">
                <Select
                  value={inv.equipamentoId ?? ""}
                  onChange={(e) => escolherInversor(idx, e.target.value || null)}
                  className={cn(!inv.equipamentoId && "border-amber-400 bg-amber-50/60")}
                >
                  <OpcoesEquipamento lista={inversores} atual={inv.equipamentoId} />
                </Select>
              </Campo>
              <CampoGrupo label="Situação">
                <Opcoes
                  valor={inv.status}
                  onValor={(v) =>
                    alterar((d) => {
                      d.inversores[idx].status = v;
                      aplicarKitSeNovo(d.inversores[idx], kit);
                    })
                  }
                  opcoes={[
                    { valor: "novo", label: "Novo" },
                    { valor: "existente", label: "Existente", desabilitado: !ampliacao && inv.status !== "existente" },
                  ]}
                />
              </CampoGrupo>
              <CampoGrupo label="Conectado em">
                <div className="flex flex-wrap gap-1.5">
                  {(["F1", "F2", "F3", "N"] as Fase[]).map((f) => {
                    const ativo = inv.fases.includes(f);
                    const pode = permitidas.includes(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        disabled={!pode && !ativo}
                        onClick={() =>
                          alterar((d) => {
                            const fs = d.inversores[idx].fases;
                            d.inversores[idx].fases = ativo ? fs.filter((x) => x !== f) : (["F1", "F2", "F3", "N"] as Fase[]).filter((x) => x === f || fs.includes(x));
                          })
                        }
                        className={cn(
                          "h-10 w-11 rounded-lg border text-sm font-medium disabled:cursor-not-allowed disabled:opacity-30",
                          ativo ? "border-brand-blue bg-brand-blue text-white" : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50",
                          ativo && !pode && "border-red-500 bg-red-500"
                        )}
                      >
                        {f}
                      </button>
                    );
                  })}
                </div>
              </CampoGrupo>
            </div>

            <div className="mt-5 flex flex-col gap-3">
              {inv.mppts.length === 0 && (
                <p className="text-sm text-slate-500">Escolha o modelo do inversor para montar as strings.</p>
              )}
              {inv.mppts.map((m, mi) => {
                const limite = eq?.mppts?.[mi]?.strings ?? null;
                const excedente = eq != null && mi >= (eq.mppts?.length ?? 0);
                return (
                  <div key={mi} className={cn("rounded-xl border border-slate-200 p-3", excedente && "border-red-300 bg-red-50/40")}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-800">
                        MPPT{mi + 1}
                        {m.strings.length === 0 && <span className="ml-2 font-normal text-slate-500">– sem uso</span>}
                        {limite != null && <span className="ml-2 text-xs font-normal text-slate-500">até {limite} string(s)</span>}
                        {excedente && <span className="ml-2 text-xs font-normal text-red-700">o modelo não tem este MPPT</span>}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={limite != null && m.strings.length >= limite}
                        onClick={() =>
                          alterar((d) => {
                            const ss = d.inversores[idx].mppts[mi].strings;
                            const anterior = ss[ss.length - 1];
                            const nova = novaString(anterior?.moduloId ?? null);
                            nova.modulosEmSerie = anterior?.modulosEmSerie ?? null;
                            ss.push(nova);
                          })
                        }
                      >
                        <Plus className="h-4 w-4" /> String
                      </Button>
                    </div>
                    {m.strings.map((s, si) => (
                      <div key={s.id} className="grid grid-cols-[auto_1fr_10rem_auto] items-center gap-2 py-1">
                        <span className="w-16 text-xs text-slate-500">String {si + 1}</span>
                        <Select
                          aria-label={`MPPT${mi + 1} string ${si + 1} módulo`}
                          value={s.moduloId ?? ""}
                          onChange={(e) => alterar((d) => void (d.inversores[idx].mppts[mi].strings[si].moduloId = e.target.value || null))}
                          className={cn(!s.moduloId && "border-amber-400 bg-amber-50/60")}
                        >
                          <OpcoesEquipamento lista={modulos} atual={s.moduloId} />
                        </Select>
                        <NumeroInput
                          aria-label={`MPPT${mi + 1} string ${si + 1} módulos em série`}
                          valor={s.modulosEmSerie}
                          onValor={(v) => alterar((d) => void (d.inversores[idx].mppts[mi].strings[si].modulosEmSerie = v))}
                          unidade="em série"
                          inteiro
                          positivo
                          destacarVazio
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Remover string"
                          onClick={() => alterar((d) => void d.inversores[idx].mppts[mi].strings.splice(si, 1))}
                        >
                          <Trash2 className="h-4 w-4 text-slate-500" />
                        </Button>
                      </div>
                    ))}
                    {excedente && m.strings.length === 0 && (
                      <Button variant="ghost" size="sm" onClick={() => alterar((d) => void d.inversores[idx].mppts.splice(mi, 1))}>
                        Remover MPPT
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </Secao>
        );
      })}

      <div>
        <Button variant="outline" onClick={() => alterar((d) => void d.inversores.push(inversorNovo()))}>
          <Plus className="h-4 w-4" /> Adicionar inversor
        </Button>
      </div>

      <Secao titulo="Resumo" descricao="Somas de placa, só para conferência. Os valores oficiais saem do cálculo.">
        <div className="grid gap-3 text-sm sm:grid-cols-4">
          <Numero label="Inversores" valor={String(resumo.inversores)} />
          <Numero label="Módulos" valor={String(resumo.modulos)} />
          <Numero label="Potência CC" valor={`${kw(resumo.potenciaCcW)} kWp`} />
          <Numero label="Potência CA" valor={`${kw(resumo.potenciaCaW)} kW`} />
        </div>
        {ampliacao && (
          <div className="mt-3 grid gap-3 text-sm text-slate-700 sm:grid-cols-2">
            <p className="rounded-lg bg-slate-50 px-3 py-2">
              Existente: <strong>{kw(resumo.porStatus.existente.cc)} kWp</strong> / {kw(resumo.porStatus.existente.ca)} kW
            </p>
            <p className="rounded-lg bg-slate-50 px-3 py-2">
              Ampliação: <strong>{kw(resumo.porStatus.novo.cc)} kWp</strong> / {kw(resumo.porStatus.novo.ca)} kW
            </p>
          </div>
        )}
      </Secao>
    </div>
  );
}

function Numero({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-semibold text-slate-900">{valor}</p>
    </div>
  );
}
