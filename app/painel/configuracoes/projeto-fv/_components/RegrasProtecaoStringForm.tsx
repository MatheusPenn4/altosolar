"use client";

import { useState, useTransition } from "react";
import { Button } from "@/app/painel/_components/ui/Button";
import { useToast } from "@/app/painel/_components/ui/Toast";
import { REGRAS_PADRAO, type RegrasCalculo } from "@/lib/projetoFv/calculo";
import { salvarRegrasCalculoAction } from "../actions";

const CRITERIOS: { valor: RegrasCalculo["protecaoStringCriterio"]; titulo: string; texto: string }[] = [
  {
    valor: "isc_max",
    titulo: "Isc máximo: (Sp − 1) × 1,25 × Isc (padrão, conservador)",
    texto: "Obrigatória quando a corrente reversa com o Isc máximo do módulo (1,25 × Isc STC) passa do fusível máximo do módulo.",
  },
  {
    valor: "isc_stc",
    titulo: "Isc STC: (Sp − 1) × Isc",
    texto: "Obrigatória quando a corrente reversa com o Isc de placa (STC) passa do fusível máximo do módulo.",
  },
];

const POLOS: { valor: RegrasCalculo["protecaoStringPolos"]; titulo: string; texto: string }[] = [
  {
    valor: "ambos",
    titulo: "Nos dois polos, + e − (padrão)",
    texto: "Para arranjo não aterrado (inversor sem transformador). A prancha desenha FS1+ e FS1−, FS2+ e FS2−…",
  },
  { valor: "positivo", titulo: "Só no polo +", texto: "Um fusível por string, no positivo (FS1, FS2…)." },
];

function Opcoes<T extends string>({
  nome,
  legenda,
  opcoes,
  valor,
  onChange,
  desabilitado,
}: {
  nome: string;
  legenda: string;
  opcoes: { valor: T; titulo: string; texto: string }[];
  valor: T;
  onChange: (v: T) => void;
  desabilitado: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-slate-800">{legenda}</legend>
      {opcoes.map((o) => (
        <label key={o.valor} className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
          <input
            type="radio"
            name={nome}
            value={o.valor}
            checked={valor === o.valor}
            disabled={desabilitado}
            onChange={() => onChange(o.valor)}
            className="mt-1"
          />
          <span>
            <span className="font-medium text-slate-800">{o.titulo}</span>
            <span className="block text-slate-500">{o.texto}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function RegrasProtecaoStringForm({ inicial, podeEditar }: { inicial: RegrasCalculo; podeEditar: boolean }) {
  const [regras, setRegras] = useState(inicial);
  const [salvo, setSalvo] = useState(inicial);
  const [salvando, iniciar] = useTransition();
  const { notificar } = useToast();
  const mudou = regras.protecaoStringCriterio !== salvo.protecaoStringCriterio || regras.protecaoStringPolos !== salvo.protecaoStringPolos;
  const padrao =
    regras.protecaoStringCriterio === REGRAS_PADRAO.protecaoStringCriterio && regras.protecaoStringPolos === REGRAS_PADRAO.protecaoStringPolos;

  function salvar() {
    iniciar(async () => {
      const r = await salvarRegrasCalculoAction(regras);
      if (!r.sucesso) {
        notificar("erro", r.erro);
        return;
      }
      setSalvo(regras);
      notificar("sucesso", "Regras salvas. Verifique de novo os projetos com strings em paralelo.");
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <Opcoes
        nome="criterio"
        legenda="Quando a proteção por string é obrigatória"
        opcoes={CRITERIOS}
        valor={regras.protecaoStringCriterio}
        onChange={(v) => setRegras({ ...regras, protecaoStringCriterio: v })}
        desabilitado={!podeEditar || salvando}
      />
      <Opcoes
        nome="polos"
        legenda="Onde fica o fusível de string"
        opcoes={POLOS}
        valor={regras.protecaoStringPolos}
        onChange={(v) => setRegras({ ...regras, protecaoStringPolos: v })}
        desabilitado={!podeEditar || salvando}
      />
      <p className="text-sm text-slate-500">
        A faixa do fusível não muda: 1,5 × Isc &lt; In &lt; 2,4 × Isc (Isc STC) e In ≤ fusível máximo do módulo. Ao trocar uma regra, a
        verificação dos projetos fica desatualizada até clicar em Verificar de novo; revisões já emitidas não mudam.
      </p>
      {podeEditar ? (
        <div className="flex items-center gap-3">
          <Button onClick={salvar} loading={salvando} disabled={!mudou}>
            Salvar regras
          </Button>
          {!padrao && (
            <Button variant="outline" onClick={() => setRegras({ ...REGRAS_PADRAO })} disabled={salvando}>
              Voltar ao padrão
            </Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-500">Somente administradores podem alterar as regras.</p>
      )}
    </div>
  );
}
