"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, Paperclip, Plus, Trash2, XCircle } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Card, CardHeader } from "@/app/painel/_components/ui/Card";
import { FieldWrapper, Input, Select, TextArea } from "@/app/painel/_components/ui/Field";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { useToast } from "@/app/painel/_components/ui/Toast";
import {
  FONTES_EQUIPAMENTO,
  LABEL_FONTE,
  type FonteEquipamento,
  type PendenciaEquipamento,
  type PendenciaManual,
} from "@/lib/projetoFv/equipamentos";

export type Erros = Record<string, string>;

export function CampoNumero({
  label,
  unidade,
  valor,
  onValor,
  erro,
  dica,
  obrigatorio = true,
  disabled,
}: {
  label: string;
  unidade?: string;
  valor: number | null;
  onValor: (v: number | null) => void;
  erro?: string;
  dica?: React.ReactNode;
  obrigatorio?: boolean;
  disabled?: boolean;
}) {
  return (
    <FieldWrapper label={label} error={erro} hint={dica} required={obrigatorio && !disabled}>
      <NumeroInput valor={valor} onValor={onValor} unidade={unidade} destacarVazio={obrigatorio} disabled={disabled} />
    </FieldWrapper>
  );
}

export function PainelPendencias({ pendencias }: { pendencias: PendenciaEquipamento[] }) {
  const criticas = pendencias.filter((p) => p.critica);
  if (pendencias.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        Cadastro completo.
      </div>
    );
  }
  return (
    <div
      className={
        criticas.length
          ? "rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          : "rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
      }
    >
      <p className="flex items-center gap-2 font-medium">
        {criticas.length ? <XCircle className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
        {criticas.length
          ? `${criticas.length} dado(s) usado(s) no cálculo faltando — o equipamento não pode ser escolhido em projetos até ser completado.`
          : `${pendencias.length} pendência(s). O equipamento pode ser usado, mas complete o cadastro assim que tiver a fonte.`}
      </p>
      <ul className="mt-2 list-disc space-y-0.5 pl-6">
        {pendencias.map((p) => (
          <li key={p.campo}>
            <span className={p.critica ? "font-semibold" : undefined}>{p.label}</span>
            {p.critica && " (usado no cálculo)"}
            {p.motivo && <span className="block text-xs opacity-80">{p.motivo}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CartaoFonte({
  fonteTipo,
  fonteDescricao,
  fonteArquivoPath,
  podeEditar,
  onAlterar,
}: {
  fonteTipo: FonteEquipamento;
  fonteDescricao: string | null;
  fonteArquivoPath: string | null;
  podeEditar: boolean;
  onAlterar: (v: { fonteTipo?: FonteEquipamento; fonteDescricao?: string | null; fonteArquivoPath?: string | null; fonteSha256?: string | null }) => void;
}) {
  const { notificar } = useToast();
  const [enviando, setEnviando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function enviar(arquivo: File) {
    setEnviando(true);
    try {
      const form = new FormData();
      form.append("arquivo", arquivo);
      const resp = await fetch("/api/equipamentos/fonte", { method: "POST", body: form });
      const corpo = await resp.json().catch(() => null);
      if (!resp.ok || !corpo?.sucesso) {
        notificar("erro", corpo?.erro ?? "Não foi possível enviar o arquivo.");
        return;
      }
      onAlterar({
        fonteArquivoPath: corpo.caminho,
        fonteSha256: corpo.sha256,
        ...(!fonteDescricao && { fonteDescricao: corpo.nomeOriginal }),
      });
      notificar("sucesso", "Arquivo anexado. Salve o cadastro para confirmar.");
    } finally {
      setEnviando(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <Card>
      <CardHeader title="Fonte dos dados" description="De onde vieram os valores técnicos. Anexe o datasheet ou a foto da plaqueta." />
      <div className="grid gap-4 md:grid-cols-2">
        <FieldWrapper label="Tipo de fonte" required>
          <Select
            value={fonteTipo}
            disabled={!podeEditar}
            onChange={(e) => onAlterar({ fonteTipo: e.target.value as FonteEquipamento })}
          >
            {FONTES_EQUIPAMENTO.map((f) => (
              <option key={f} value={f}>
                {LABEL_FONTE[f]}
              </option>
            ))}
          </Select>
        </FieldWrapper>
        <FieldWrapper label="Descrição da fonte" hint="Ex.: datasheet rev. 2024, foto da plaqueta da obra X.">
          <Input
            value={fonteDescricao ?? ""}
            disabled={!podeEditar}
            onChange={(e) => onAlterar({ fonteDescricao: e.target.value || null })}
          />
        </FieldWrapper>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {fonteArquivoPath ? (
          <a
            href={`/api/equipamentos/fonte?path=${encodeURIComponent(fonteArquivoPath)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-blue hover:underline"
          >
            <ExternalLink className="h-4 w-4" />
            Ver arquivo anexado
          </a>
        ) : (
          <span className="text-sm text-slate-500">Nenhum arquivo anexado.</span>
        )}
        {podeEditar && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void enviar(f);
              }}
            />
            <Button type="button" variant="outline" size="sm" loading={enviando} onClick={() => inputRef.current?.click()}>
              <Paperclip className="h-4 w-4" />
              {fonteArquivoPath ? "Trocar arquivo" : "Anexar datasheet ou foto"}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

export function CartaoConfirmacoes({
  pendencias,
  campos,
  podeEditar,
  onAlterar,
}: {
  pendencias: PendenciaManual[];
  campos: { campo: string; label: string }[];
  podeEditar: boolean;
  onAlterar: (p: PendenciaManual[]) => void;
}) {
  return (
    <Card>
      <CardHeader
        title="Valores a confirmar"
        description="Anote aqui dados que estão preenchidos mas precisam ser confirmados (ex.: pela plaqueta)."
        action={
          podeEditar && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onAlterar([...pendencias, { campo: campos[0]?.campo ?? "", motivo: "" }])}
            >
              <Plus className="h-4 w-4" />
              Adicionar
            </Button>
          )
        }
      />
      {pendencias.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma observação.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {pendencias.map((p, idx) => (
            <div key={idx} className="grid gap-2 md:grid-cols-[220px_1fr_auto]">
              <Select
                value={p.campo}
                disabled={!podeEditar}
                onChange={(e) => onAlterar(pendencias.map((x, i) => (i === idx ? { ...x, campo: e.target.value } : x)))}
              >
                {campos.map((c) => (
                  <option key={c.campo} value={c.campo}>
                    {c.label}
                  </option>
                ))}
              </Select>
              <TextArea
                className="min-h-[40px]"
                rows={1}
                value={p.motivo}
                disabled={!podeEditar}
                placeholder="O que precisa ser confirmado e onde"
                onChange={(e) => onAlterar(pendencias.map((x, i) => (i === idx ? { ...x, motivo: e.target.value } : x)))}
              />
              {podeEditar && (
                <Button type="button" variant="ghost" size="sm" onClick={() => onAlterar(pendencias.filter((_, i) => i !== idx))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Converte issues do Zod em mapa campo → mensagem (primeira por campo). */
export function errosDoZod(issues: { path: PropertyKey[]; message: string }[]): Erros {
  const erros: Erros = {};
  for (const i of issues) {
    const chave = i.path.map(String).join(".");
    if (!erros[chave]) erros[chave] = i.message;
  }
  return erros;
}

export function AvisoSomenteLeitura() {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
      Somente administradores podem criar, editar ou desativar equipamentos. Você pode consultar os dados.
    </div>
  );
}
