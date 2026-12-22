"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { BotaoImportarPdf, RevisaoImportacao, type UsoImportacao } from "@/app/painel/_components/importacaoIa/ImportacaoIa";
import { Select } from "@/app/painel/_components/ui/Field";
import { useToast } from "@/app/painel/_components/ui/Toast";
import type { InversorFormValues, ModuloFormValues } from "@/lib/projetoFv/equipamentos";
import type { ExtracaoInversor, ExtracaoModulo } from "@/lib/projetoFv/ia/esquemas";
import { montarImportacaoInversor, montarImportacaoModulo } from "@/lib/projetoFv/ia/equipamento";

interface Resposta<E> {
  sucesso: true;
  deCache: boolean;
  extracao: E;
  uso: UsoImportacao;
  anexo: { caminho: string; sha256: string; nomeOriginal: string; ehImagem: boolean };
  jaCadastrados: { id: string; nome: string }[];
}

type Props =
  | { tipo: "modulo"; valores: ModuloFormValues; onAplicar: (v: ModuloFormValues) => void }
  | { tipo: "inversor"; valores: InversorFormValues; onAplicar: (v: InversorFormValues) => void };

/**
 * Datasheet ou foto da plaqueta → sugestões para o formulário. O usuário
 * revisa, aplica e depois salva o cadastro como sempre.
 */
export function ImportarPdfEquipamento(props: Props) {
  const { notificar } = useToast();
  const [resp, setResp] = useState<Resposta<ExtracaoModulo | ExtracaoInversor> | null>(null);
  const [variante, setVariante] = useState(0);

  const montar = () => {
    if (!resp) return null;
    return props.tipo === "modulo"
      ? montarImportacaoModulo(resp.extracao as ExtracaoModulo, variante, props.valores)
      : montarImportacaoInversor(resp.extracao as ExtracaoInversor, variante, props.valores);
  };
  const imp = montar();
  const variantes = resp?.extracao.variantes ?? [];

  function aplicar(chaves: Set<string>) {
    if (!resp || !imp) return;
    const fonte = {
      fonteArquivoPath: resp.anexo.caminho,
      fonteSha256: resp.anexo.sha256,
      fonteTipo: resp.anexo.ehImagem ? ("plaqueta" as const) : ("datasheet" as const),
      fonteDescricao: props.valores.fonteDescricao || resp.anexo.nomeOriginal,
    };
    let n = 0;
    if (props.tipo === "modulo") {
      let v: ModuloFormValues = { ...props.valores, ...fonte };
      for (const c of (imp.campos as ReturnType<typeof montarImportacaoModulo>["campos"]).filter((c) => chaves.has(c.campo) && c.aplicar)) {
        v = c.aplicar!(v);
        n++;
      }
      props.onAplicar(v);
    } else {
      let v: InversorFormValues = { ...props.valores, ...fonte };
      for (const c of (imp.campos as ReturnType<typeof montarImportacaoInversor>["campos"]).filter((c) => chaves.has(c.campo) && c.aplicar)) {
        v = c.aplicar!(v);
        n++;
      }
      props.onAplicar(v);
    }
    setResp(null);
    notificar("sucesso", `${n} campo(s) preenchido(s) e o arquivo anexado como fonte. Confira e clique em Salvar.`);
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-brand-blue/40 bg-sky-50/50 px-4 py-3">
      <Sparkles className="h-4 w-4 text-brand-blue" />
      <p className="mr-auto text-sm text-slate-600">
        Preencher a partir do {props.tipo === "modulo" ? "datasheet do módulo" : "datasheet do inversor"} ou de uma foto da plaqueta (PDF, PNG, JPG ou WEBP, até 4 MB).
      </p>
      <BotaoImportarPdf<Resposta<ExtracaoModulo | ExtracaoInversor>>
        url="/api/equipamentos/importar"
        camposExtras={{ tipo: props.tipo }}
        onResultado={(r) => {
          setVariante(0);
          setResp(r);
        }}
        onErro={(m) => notificar("erro", m)}
      />
      {resp && imp && (
        <RevisaoImportacao
          titulo={props.tipo === "modulo" ? "Importar datasheet do módulo" : "Importar datasheet do inversor"}
          uso={resp.uso}
          deCache={resp.deCache}
          alertas={[
            ...resp.jaCadastrados.map((e) => ({ nivel: "atencao" as const, texto: `Este mesmo arquivo já é a fonte de “${e.nome}” no cadastro.` })),
            ...(variantes.length === 0 ? [{ nivel: "atencao" as const, texto: "Nenhum modelo foi identificado no documento." }] : []),
            ...imp.alertas,
          ]}
          campos={imp.campos.map((c) => ({ chave: c.campo, label: c.label, atual: c.atual, novo: c.novo, marcadoPorPadrao: c.marcadoPorPadrao }))}
          topo={
            variantes.length > 1 ? (
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-slate-700">O datasheet traz {variantes.length} modelos. Qual você está cadastrando?</span>
                <Select value={String(variante)} onChange={(e) => setVariante(Number(e.target.value))} aria-label="Modelo do datasheet">
                  {variantes.map((x, i) => (
                    <option key={i} value={i}>
                      {x.modelo ?? `Modelo ${i + 1}`}
                    </option>
                  ))}
                </Select>
              </label>
            ) : undefined
          }
          textoAplicar="Aplicar no formulário"
          introducao="Confira cada valor com o documento. Só os campos marcados vão para o formulário, e o cadastro só muda quando você clicar em Salvar."
          onCancelar={() => setResp(null)}
          onAplicar={aplicar}
        />
      )}
    </div>
  );
}
