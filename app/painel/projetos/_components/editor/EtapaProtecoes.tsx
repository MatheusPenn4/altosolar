"use client";

import type { InversorCalculado, ResultadoCalculo, ValorAdotado } from "@/lib/projetoFv/calculo";
import { formatarNumeroBR } from "@/lib/projetoFv/numero";
import type { Catalogo } from "@/lib/projetoFv/pendencias";
import {
  ISOLACOES_CA,
  LABEL_ISOLACAO_CA,
  type CabosInversor,
  type DadosProjeto,
  type InversorProjeto,
  type IsolacaoCa,
  type ProtecoesInversor,
} from "@/lib/projetoFv/schema";
import { CampoGrupo, CampoNum, Opcoes, Secao, type Alterar } from "./comuns";

type CampoProtecao = { chave: keyof ProtecoesInversor; label: string; unidade: string };
type CampoCabo = { chave: keyof CabosInversor; label: string; dica?: string };

const STRING_BOX: CampoProtecao[] = [
  { chave: "disjuntorCcA", label: "Disjuntor CC", unidade: "A" },
  { chave: "disjuntorCcVcc", label: "Tensão do disjuntor CC", unidade: "Vcc" },
  { chave: "dpsCcUcpvV", label: "DPS CC — Ucpv", unidade: "V" },
  { chave: "dpsCcInKa", label: "DPS CC — In", unidade: "kA" },
  { chave: "dpsCcImaxKa", label: "DPS CC — Imax", unidade: "kA" },
];

const QDCA: CampoProtecao[] = [
  { chave: "disjuntorCaA", label: "Disjuntor CA", unidade: "A" },
  { chave: "disjuntorCaKa", label: "Capacidade de interrupção", unidade: "kA" },
  { chave: "dpsCaUcV", label: "DPS CA — Uc", unidade: "V" },
  { chave: "dpsCaInKa", label: "DPS CA — In", unidade: "kA" },
  { chave: "dpsCaImaxKa", label: "DPS CA — Imax", unidade: "kA" },
];

const CABOS: CampoCabo[] = [
  { chave: "ccMm2", label: "Cabo CC (módulos → inversor)" },
  { chave: "caInversorQdcaMm2", label: "Cabo CA (inversor → QDCA)" },
  { chave: "caQdcaQdgMm2", label: "Cabo CA (QDCA → QDG)", dica: "Em branco = mesma bitola do trecho inversor → QDCA." },
  { chave: "peMm2", label: "Condutor de proteção (PE)" },
];

const SUGERIDO = "sugerido pelo cálculo";

/** Texto do campo vazio: o valor que o cálculo adota quando o usuário não informa. */
function dicaVazio(v: ValorAdotado | undefined): string {
  if (!v) return SUGERIDO;
  if (v.sugerido != null) return `sugerido: ${formatarNumeroBR(v.sugerido)}`;
  return "informe (dado do componente)";
}

/** Strings em paralelo: a proteção por string só é obrigatória se a corrente reversa passar do fusível do módulo. */
function dicaProtecaoString(calc: InversorCalculado | undefined): string {
  const v = calc?.protecoes.protecaoStringA;
  if (v?.sugerido != null) return `sugerido: ${formatarNumeroBR(v.sugerido)}`;
  const ps = calc?.mppts.map((m) => m.protecaoString).filter((x) => x != null) ?? [];
  if (ps.length && ps.every((x) => !x.obrigatoria)) return "não obrigatória";
  return SUGERIDO;
}

function textoProtecaoString(calc: InversorCalculado | undefined): string {
  const ps = calc?.mppts.flatMap((m) => (m.protecaoString ? [{ ...m.protecaoString, mppt: m.indice }] : [])) ?? [];
  if (!ps.length) return "Obrigatória só se a corrente reversa, (nº de strings − 1) × Isc, passar do fusível máximo do módulo (NBR 16690; regra em Configurações → Projeto FV).";
  return ps
    .map(
      (x) =>
        `MPPT${x.mppt}: (${x.strings} − 1) × ${(x.fatorIsc ?? 1) > 1 ? `${formatarNumeroBR(x.fatorIsc ?? 1, 2)} × ` : ""}${formatarNumeroBR(x.iscA, 2)} A = ${formatarNumeroBR(x.correnteReversaA, 2)} A ${x.obrigatoria ? ">" : "≤"} fusível ${formatarNumeroBR(x.fusivelMaxA)} A` +
        (x.obrigatoria
          ? ` → obrigatória, ${formatarNumeroBR(x.minA, 2)} A < In < ${formatarNumeroBR(x.maxA, 2)} A e In ≤ ${formatarNumeroBR(x.fusivelMaxA)} A, ${x.polos === "positivo" ? "no polo +" : "nos polos + e −"}.`
          : " → não obrigatória."),
    )
    .join(" ");
}

export function EtapaProtecoes({
  dados,
  alterar,
  catalogo,
  resultado,
}: {
  dados: DadosProjeto;
  alterar: Alterar;
  catalogo: Catalogo;
  resultado: ResultadoCalculo | null;
}) {
  if (dados.inversores.length === 0) {
    return (
      <Secao titulo="Proteções e cabos">
        <p className="text-sm text-slate-500">Inclua os inversores na etapa Geração primeiro.</p>
      </Secao>
    );
  }

  const set =
    (idx: number) =>
    <G extends "protecoes" | "cabos" | "distancias">(grupo: G, chave: keyof InversorProjeto[G]) =>
    (v: number | null) =>
      alterar((d) => {
        (d.inversores[idx][grupo] as Record<string, number | null>)[chave as string] = v;
      });

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
        Deixe um campo em branco para usar o valor <strong>{SUGERIDO}</strong>. Preencha só o que for diferente (por exemplo, o que já está
        instalado numa ampliação). {resultado
          ? "Os valores sugeridos vêm da última verificação; verifique de novo depois de mudar a geração."
          : "Os valores sugeridos aparecem depois da primeira verificação (etapa Verificações)."}
      </p>
      {dados.inversores.map((inv, idx) => {
        const eq = inv.equipamentoId ? catalogo.get(inv.equipamentoId) : undefined;
        const s = set(idx);
        const calc: InversorCalculado | undefined = resultado?.inversores.find((x) => x.id === inv.id);
        const lmaxCc = calc?.mppts.flatMap((m) => m.strings).reduce<number | null>((min, x) => (x.lmaxCcM == null ? min : min == null ? x.lmaxCcM : Math.min(min, x.lmaxCcM)), null);
        return (
          <Secao
            key={inv.id}
            titulo={`INV-${idx + 1}${eq ? ` · ${eq.nome}` : ""}`}
            descricao={inv.status === "existente" ? "Existente: informe o que está instalado." : "Novo"}
          >
            <Grupo titulo="String box (CC)">
              {STRING_BOX.map((c) => (
                <CampoNum key={c.chave} label={c.label} unidade={c.unidade} valor={inv.protecoes[c.chave]} onValor={s("protecoes", c.chave)} placeholder={dicaVazio(calc?.protecoes[c.chave])} />
              ))}
              {inv.mppts.some((m) => m.strings.length > 1) && (
                <CampoNum
                  label="Proteção por string (fusível gPV)"
                  unidade="A"
                  valor={inv.protecoes.protecaoStringA}
                  onValor={s("protecoes", "protecaoStringA")}
                  placeholder={dicaProtecaoString(calc)}
                  dica={textoProtecaoString(calc)}
                />
              )}
            </Grupo>
            <Grupo titulo="Quadro CA (QDCA)">
              {QDCA.map((c) => (
                <CampoNum key={c.chave} label={c.label} unidade={c.unidade} valor={inv.protecoes[c.chave]} onValor={s("protecoes", c.chave)} placeholder={dicaVazio(calc?.protecoes[c.chave])} />
              ))}
            </Grupo>
            <Grupo titulo="Cabos">
              <CampoGrupo label="Isolação dos cabos CA (fases e neutro)" className="sm:col-span-2 lg:col-span-3">
                <div data-testid={`isolacao-ca-${idx}`}>
                  <Opcoes<IsolacaoCa>
                    valor={inv.isolacaoCa ?? "pvc_70"}
                    onValor={(v) =>
                      alterar((d) => {
                        d.inversores[idx].isolacaoCa = v;
                      })
                    }
                    opcoes={ISOLACOES_CA.map((v) => ({ valor: v, label: LABEL_ISOLACAO_CA[v] }))}
                  />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Use EPR/HEPR só se o cabo instalado for EPR/HEPR 0,6/1 kV. Define a capacidade de condução (Iz) usada no cálculo, pela NBR 5410 (método B1).
                </p>
              </CampoGrupo>
              {CABOS.map((c) => (
                <CampoNum key={c.chave} label={c.label} unidade="mm²" dica={c.dica} valor={inv.cabos[c.chave]} onValor={s("cabos", c.chave)} placeholder={dicaVazio(calc?.cabos[c.chave])} />
              ))}
              {inv.mppts.some((m) => m.strings.length > 1) && (
                <CampoNum
                  label="Cabo CC depois da junção das strings"
                  unidade="mm²"
                  dica="Da junção das strings em paralelo até o inversor. Iz ≥ In do disjuntor CC do MPPT (NBR 5410, B1, 90 °C)."
                  valor={inv.cabos.ccJuncaoMm2}
                  onValor={s("cabos", "ccJuncaoMm2")}
                  placeholder={dicaVazio(calc?.cabos.ccJuncaoMm2)}
                />
              )}
            </Grupo>
            <Grupo titulo="Distâncias (para a queda de tensão)">
              <CampoNum
                label="Módulos → inversor"
                unidade="m"
                valor={inv.distancias.moduloInversorM}
                onValor={s("distancias", "moduloInversorM")}
                placeholder="não informada"
                dica={lmaxCc != null ? `Máximo ${formatarNumeroBR(lmaxCc)} m para ${formatarNumeroBR(dados.premissas.quedaMaxCcPct)} % de queda.` : undefined}
              />
              <CampoNum
                label="Inversor → QDG"
                unidade="m"
                valor={inv.distancias.inversorQdgM}
                onValor={s("distancias", "inversorQdgM")}
                placeholder="não informada"
                dica={calc?.ca.lmaxM != null ? `Máximo ${formatarNumeroBR(calc.ca.lmaxM)} m para ${formatarNumeroBR(dados.premissas.quedaMaxCaPct)} % de queda.` : undefined}
              />
            </Grupo>
          </Secao>
        );
      })}
    </div>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="mb-5 last:mb-0">
      <h4 className="mb-2 text-sm font-semibold text-slate-700">{titulo}</h4>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </div>
  );
}
