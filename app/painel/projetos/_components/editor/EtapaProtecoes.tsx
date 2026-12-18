"use client";

import type { Catalogo } from "@/lib/projetoFv/pendencias";
import type { CabosInversor, DadosProjeto, InversorProjeto, ProtecoesInversor } from "@/lib/projetoFv/schema";
import { CampoNum, Secao, type Alterar } from "./comuns";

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

export function EtapaProtecoes({ dados, alterar, catalogo }: { dados: DadosProjeto; alterar: Alterar; catalogo: Catalogo }) {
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
        instalado numa ampliação). O valor sugerido e a conferência de cada item aparecem quando o cálculo estiver pronto.
      </p>
      {dados.inversores.map((inv, idx) => {
        const eq = inv.equipamentoId ? catalogo.get(inv.equipamentoId) : undefined;
        const s = set(idx);
        return (
          <Secao
            key={inv.id}
            titulo={`INV-${idx + 1}${eq ? ` · ${eq.nome}` : ""}`}
            descricao={inv.status === "existente" ? "Existente: informe o que está instalado." : "Novo"}
          >
            <Grupo titulo="String box (CC)">
              {STRING_BOX.map((c) => (
                <CampoNum key={c.chave} label={c.label} unidade={c.unidade} valor={inv.protecoes[c.chave]} onValor={s("protecoes", c.chave)} placeholder={SUGERIDO} />
              ))}
            </Grupo>
            <Grupo titulo="Quadro CA (QDCA)">
              {QDCA.map((c) => (
                <CampoNum key={c.chave} label={c.label} unidade={c.unidade} valor={inv.protecoes[c.chave]} onValor={s("protecoes", c.chave)} placeholder={SUGERIDO} />
              ))}
            </Grupo>
            <Grupo titulo="Cabos">
              {CABOS.map((c) => (
                <CampoNum key={c.chave} label={c.label} unidade="mm²" dica={c.dica} valor={inv.cabos[c.chave]} onValor={s("cabos", c.chave)} placeholder={SUGERIDO} />
              ))}
            </Grupo>
            <Grupo titulo="Distâncias (para a queda de tensão)">
              <CampoNum
                label="Módulos → inversor"
                unidade="m"
                valor={inv.distancias.moduloInversorM}
                onValor={s("distancias", "moduloInversorM")}
                placeholder="não informada"
              />
              <CampoNum
                label="Inversor → QDG"
                unidade="m"
                valor={inv.distancias.inversorQdgM}
                onValor={s("distancias", "inversorQdgM")}
                placeholder="não informada"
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
