"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Power } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { ConfirmDialog } from "@/app/painel/_components/ui/ConfirmDialog";
import { useToast } from "@/app/painel/_components/ui/Toast";
import { alterarAtivoEquipamentoAction } from "../actions";

export function BotaoAtivo({ tipo, id, ativo }: { tipo: "modulo" | "inversor"; id: string; ativo: boolean }) {
  const router = useRouter();
  const { notificar } = useToast();
  const [confirmando, setConfirmando] = useState(false);
  const [salvando, setSalvando] = useState(false);

  async function alternar() {
    setConfirmando(false);
    setSalvando(true);
    const r = await alterarAtivoEquipamentoAction(tipo, id, !ativo);
    setSalvando(false);
    if (!r.sucesso) {
      notificar("erro", r.erro ?? "Não foi possível alterar.");
      return;
    }
    notificar("sucesso", ativo ? "Equipamento desativado." : "Equipamento reativado.");
    router.refresh();
  }

  return (
    <>
      <Button variant={ativo ? "outline" : "primary"} size="sm" loading={salvando} onClick={() => (ativo ? setConfirmando(true) : alternar())}>
        <Power className="h-4 w-4" />
        {ativo ? "Desativar" : "Reativar"}
      </Button>
      <ConfirmDialog
        aberto={confirmando}
        titulo="Desativar equipamento?"
        descricao="Ele deixa de aparecer para novos projetos. Projetos que já usam este equipamento continuam funcionando."
        textoConfirmar="Desativar"
        tom="danger"
        onConfirmar={alternar}
        onCancelar={() => setConfirmando(false)}
      />
    </>
  );
}
