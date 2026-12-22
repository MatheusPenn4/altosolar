"use client";

import { useState, useTransition } from "react";
import { Button } from "@/app/painel/_components/ui/Button";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { useToast } from "@/app/painel/_components/ui/Toast";
import { CAMPOS_KIT, type KitProtecoes } from "@/lib/projetoFv/kit";
import { salvarKitProtecoesAction } from "../actions";

export function KitProtecoesForm({ inicial, podeEditar }: { inicial: KitProtecoes; podeEditar: boolean }) {
  const [kit, setKit] = useState(inicial);
  const [salvando, iniciar] = useTransition();
  const { notificar } = useToast();
  const grupos = [...new Set(CAMPOS_KIT.map((c) => c.grupo))];

  function salvar() {
    iniciar(async () => {
      const r = await salvarKitProtecoesAction(kit);
      if (r.sucesso) notificar("sucesso", "Kit padrão salvo.");
      else notificar("erro", r.erro);
    });
  }

  return (
    <fieldset disabled={!podeEditar} className="flex flex-col gap-5">
      {grupos.map((g) => (
        <div key={g}>
          <h4 className="mb-2 text-sm font-semibold text-slate-700">{g}</h4>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CAMPOS_KIT.filter((c) => c.grupo === g).map((c) => (
              <label key={c.chave} className="flex flex-col gap-1 text-sm text-slate-700">
                {c.label}
                <NumeroInput
                  valor={kit[c.chave]}
                  onValor={(v) => setKit((k) => ({ ...k, [c.chave]: v }))}
                  unidade={c.unidade}
                  positivo
                  placeholder="sem valor no kit"
                />
              </label>
            ))}
          </div>
        </div>
      ))}
      {podeEditar && (
        <div>
          <Button onClick={salvar} loading={salvando}>
            Salvar kit padrão
          </Button>
        </div>
      )}
    </fieldset>
  );
}
