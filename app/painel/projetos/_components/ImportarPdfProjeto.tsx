"use client";

import { useMemo, useState } from "react";
import { BotaoImportarPdf, RevisaoImportacao, type UsoImportacao } from "@/app/painel/_components/importacaoIa/ImportacaoIa";
import { useToast } from "@/app/painel/_components/ui/Toast";
import type { CatalogoCompleto } from "@/lib/projetoFv/catalogo";
import type { ExtracaoProjeto } from "@/lib/projetoFv/ia/esquemas";
import { montarImportacaoProjeto, type EquipamentoParaImportar, type ImportacaoProjeto } from "@/lib/projetoFv/ia/projeto";
import type { KitProtecoes } from "@/lib/projetoFv/kit";
import type { DadosProjeto } from "@/lib/projetoFv/schema";
import type { Alterar } from "./editor/comuns";

interface RespostaImportacao {
  sucesso: true;
  extracao: ExtracaoProjeto;
  uso: UsoImportacao;
}

/** Formulários da Energisa ou prancha antiga → sugestões para o projeto. */
export function ImportarPdfProjeto({
  projetoId,
  dados,
  alterar,
  catalogo,
  kit,
}: {
  projetoId: string;
  dados: DadosProjeto;
  alterar: Alterar;
  catalogo: CatalogoCompleto;
  kit: KitProtecoes | null;
}) {
  const { notificar } = useToast();
  const [revisao, setRevisao] = useState<{ importacao: ImportacaoProjeto; uso: UsoImportacao } | null>(null);

  const equipamentos = useMemo<EquipamentoParaImportar[]>(
    () => [
      ...catalogo.modulos
        .filter((m) => m.id)
        .map((m) => ({ id: m.id!, tipo: "modulo" as const, fabricante: m.fabricante, modelo: m.modelo, energisaModelo: m.energisaModelo, ativo: m.ativo })),
      ...catalogo.inversores
        .filter((i) => i.id)
        .map((i) => ({
          id: i.id!,
          tipo: "inversor" as const,
          fabricante: i.fabricante,
          modelo: i.modelo,
          energisaModelo: i.energisaModelo,
          ativo: i.ativo,
          mppts: i.mppts,
          conexaoCa: i.conexaoCa,
        })),
    ],
    [catalogo]
  );

  return (
    <>
      <BotaoImportarPdf<RespostaImportacao>
        url={`/api/projetos-fv/${projetoId}/importar`}
        onResultado={(r) => setRevisao({ importacao: montarImportacaoProjeto(r.extracao, dados, equipamentos, kit), uso: r.uso })}
        onErro={(m) => notificar("erro", m)}
      />
      {revisao && (
        <RevisaoImportacao
          titulo="Importar de PDF — revisar os dados lidos"
          uso={revisao.uso}
          alertas={revisao.importacao.alertas}
          campos={revisao.importacao.campos}
          onCancelar={() => setRevisao(null)}
          onAplicar={(chaves) => {
            const aplicar = revisao.importacao.campos.filter((c) => chaves.has(c.chave) && c.aplicar);
            alterar((d) => {
              for (const c of aplicar) c.aplicar!(d);
            });
            setRevisao(null);
            notificar("sucesso", `${aplicar.length} campo(s) preenchido(s). Confira as etapas e depois clique em Verificar.`);
          }}
        />
      )}
    </>
  );
}
