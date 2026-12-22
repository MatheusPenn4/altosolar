"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { useToast } from "@/app/painel/_components/ui/Toast";
import { salvarImportacaoIaAction } from "../actions";

export function ImportacaoIaForm({
  ativaInicial,
  modelo,
  chaveConfigurada,
  podeEditar,
}: {
  ativaInicial: boolean;
  modelo: string;
  chaveConfigurada: boolean;
  podeEditar: boolean;
}) {
  const [ativa, setAtiva] = useState(ativaInicial);
  const [salvando, iniciar] = useTransition();
  const { notificar } = useToast();

  function alternar() {
    const nova = !ativa;
    iniciar(async () => {
      const r = await salvarImportacaoIaAction(nova);
      if (!r.sucesso) {
        notificar("erro", r.erro);
        return;
      }
      setAtiva(nova);
      notificar("sucesso", nova ? "Importar de PDF ligado." : "Importar de PDF desligado.");
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-1.5 text-sm text-slate-700">
        <li className="flex items-center gap-2">
          {chaveConfigurada ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}
          {chaveConfigurada ? (
            <span>Chave da Anthropic configurada no servidor (ANTHROPIC_API_KEY).</span>
          ) : (
            <span>
              Falta a variável <code>ANTHROPIC_API_KEY</code> no servidor. Sem ela o botão não aparece e tudo continua manual.
            </span>
          )}
        </li>
        <li className="flex items-center gap-2 text-slate-600">
          Modelo: <strong className="text-slate-800">{modelo}</strong>
          <Link href="/painel/configuracoes/inteligencia-artificial" className="text-brand-blue underline-offset-2 hover:underline">
            trocar ou testar a conexão
          </Link>
        </li>
        <li className="flex items-center gap-2">
          <span className={ativa ? "font-medium text-emerald-700" : "font-medium text-slate-500"} data-testid="estado-importacao-ia">
            {ativa ? "Ligado" : "Desligado"}
          </span>
          {ativa && !chaveConfigurada && <span className="text-amber-700">(o botão só aparece quando a chave existir)</span>}
        </li>
      </ul>
      {podeEditar ? (
        <div>
          <Button variant={ativa ? "outline" : "primary"} onClick={alternar} loading={salvando}>
            {ativa ? "Desligar Importar de PDF" : "Ligar Importar de PDF"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-slate-500">Somente administradores podem ligar ou desligar.</p>
      )}
    </div>
  );
}
