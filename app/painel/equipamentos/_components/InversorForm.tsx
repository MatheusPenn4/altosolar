"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Card, CardHeader } from "@/app/painel/_components/ui/Card";
import { FieldWrapper, Input, Select, TextArea } from "@/app/painel/_components/ui/Field";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { useToast } from "@/app/painel/_components/ui/Toast";
import {
  CAMPOS_INVERSOR,
  CONEXOES_CA,
  LABEL_CONEXAO_CA,
  LABEL_PROTECAO,
  PROTECOES_INVERSOR,
  inversorSchema,
  pendenciasInversor,
  type ConexaoCa,
  type InversorFormValues,
  type MpptEquipamento,
} from "@/lib/projetoFv/equipamentos";
import { ImportarPdfEquipamento } from "./ImportarPdfEquipamento";
import { salvarInversorAction } from "../actions";
import { AvisoSomenteLeitura, CampoNumero, CartaoConfirmacoes, CartaoFonte, PainelPendencias, errosDoZod, type Erros } from "./Comuns";

function SimNao({ valor, onValor, disabled }: { valor: boolean | null; onValor: (v: boolean | null) => void; disabled?: boolean }) {
  return (
    <Select
      value={valor == null ? "" : valor ? "sim" : "nao"}
      disabled={disabled}
      className={valor == null && !disabled ? "border-amber-400 bg-amber-50/60" : undefined}
      onChange={(e) => onValor(e.target.value === "" ? null : e.target.value === "sim")}
    >
      <option value="">Não informado</option>
      <option value="sim">Sim</option>
      <option value="nao">Não</option>
    </Select>
  );
}

export function InversorForm({ inicial, podeEditar, importacaoIa = false }: { inicial: InversorFormValues; podeEditar: boolean; importacaoIa?: boolean }) {
  const router = useRouter();
  const { notificar } = useToast();
  const [v, setV] = useState<InversorFormValues>(inicial);
  const [erros, setErros] = useState<Erros>({});
  const [salvando, setSalvando] = useState(false);
  const pendencias = useMemo(() => pendenciasInversor(v), [v]);
  const ro = !podeEditar;

  const set = <K extends keyof InversorFormValues>(campo: K, valor: InversorFormValues[K]) => setV((a) => ({ ...a, [campo]: valor }));
  const setMppt = (idx: number, parcial: Partial<MpptEquipamento>) =>
    set("mppts", v.mppts.map((m, i) => (i === idx ? { ...m, ...parcial } : m)));
  const num = (campo: keyof InversorFormValues, label: string, unidade?: string, obrigatorio = true, dica?: string) => (
    <CampoNumero
      label={label}
      unidade={unidade}
      valor={v[campo] as number | null}
      onValor={(x) => set(campo, x as never)}
      erro={erros[campo]}
      obrigatorio={obrigatorio}
      dica={dica}
      disabled={ro}
    />
  );

  async function salvar() {
    const validado = inversorSchema.safeParse(v);
    if (!validado.success) {
      setErros(errosDoZod(validado.error.issues));
      notificar("erro", validado.error.issues[0]?.message ?? "Confira os campos destacados.");
      return;
    }
    setErros({});
    setSalvando(true);
    const r = await salvarInversorAction(validado.data);
    setSalvando(false);
    if (!r.sucesso) {
      notificar("erro", r.erro ?? "Não foi possível salvar.");
      return;
    }
    notificar("sucesso", pendencias.length ? `Inversor salvo com ${pendencias.length} pendência(s).` : "Inversor salvo.");
    router.push("/painel/equipamentos?tipo=inversores");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {ro && <AvisoSomenteLeitura />}
      {podeEditar && importacaoIa && <ImportarPdfEquipamento tipo="inversor" valores={v} onAplicar={setV} />}
      <PainelPendencias pendencias={pendencias} />

      <Card>
        <CardHeader title="Identificação" />
        <div className="grid gap-4 md:grid-cols-2">
          <FieldWrapper label="Fabricante" required error={erros.fabricante}>
            <Input value={v.fabricante} disabled={ro} onChange={(e) => set("fabricante", e.target.value)} />
          </FieldWrapper>
          <FieldWrapper label="Modelo" required error={erros.modelo}>
            <Input value={v.modelo} disabled={ro} onChange={(e) => set("modelo", e.target.value)} />
          </FieldWrapper>
          <FieldWrapper label="Fabricante no código da Energisa" hint='Ex.: "197 - GROWATT" (opcional)'>
            <Input value={v.energisaFabricante ?? ""} disabled={ro} onChange={(e) => set("energisaFabricante", e.target.value || null)} />
          </FieldWrapper>
          <FieldWrapper label="Modelo no código da Energisa" hint='Ex.: "654 - MIN 8000TL-X(E)" (opcional)'>
            <Input value={v.energisaModelo ?? ""} disabled={ro} onChange={(e) => set("energisaModelo", e.target.value || null)} />
          </FieldWrapper>
        </div>
      </Card>

      <Card>
        <CardHeader title="Potência" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {num("potenciaCaW", "Potência nominal CA", "W")}
          {num("potenciaCcMaxW", "Potência CC máxima", "W")}
          {num("potenciaCaTensaoConexaoW", "Potência CA na tensão de conexão", "W", false, "Só se o fabricante declarar redução (ex.: 10,1 kW em 220 V).")}
          {num("relacaoCcCaMax", "Relação CC/CA máx. do fabricante", undefined, false, "Opcional, se o fabricante declarar.")}
        </div>
      </Card>

      <Card>
        <CardHeader title="Entrada CC" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {num("tensaoCcMaxV", "Tensão CC máxima", "V")}
          {num("mpptMinV", "Faixa de MPPT — mínima", "V")}
          {num("mpptMaxV", "Faixa de MPPT — máxima", "V")}
          {num("tensaoPartidaV", "Tensão de partida", "V")}
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3">MPPT</th>
                <th className="py-2 pr-3">Nº de strings (entradas)</th>
                <th className="py-2 pr-3">Corrente máx. de entrada (A)</th>
                <th className="py-2 pr-3">Isc máx. (A)</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {v.mppts.map((m, idx) => (
                <tr key={idx} className="border-b border-slate-100 align-top last:border-0">
                  <td className="py-2 pr-3 pt-4 font-medium text-slate-700">MPPT{idx + 1}</td>
                  <td className="py-2 pr-3">
                    <NumeroInput valor={m.strings} disabled={ro} destacarVazio onValor={(x) => setMppt(idx, { strings: x == null ? null : Math.round(x) })} />
                  </td>
                  <td className="py-2 pr-3">
                    <NumeroInput valor={m.imaxA} disabled={ro} destacarVazio unidade="A" onValor={(x) => setMppt(idx, { imaxA: x })} />
                    {erros[`mppts.${idx}.imaxA`] && <p className="mt-1 text-xs text-red-600">{erros[`mppts.${idx}.imaxA`]}</p>}
                  </td>
                  <td className="py-2 pr-3">
                    <NumeroInput valor={m.iscMaxA} disabled={ro} destacarVazio unidade="A" onValor={(x) => setMppt(idx, { iscMaxA: x })} />
                  </td>
                  <td className="py-2">
                    {!ro && v.mppts.length > 1 && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => set("mppts", v.mppts.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-500">
            Correntes por MPPT podem ser diferentes (ex.: 13,5 A no MPPT1 e 27 A no MPPT2). Se o datasheet informar a corrente por string, multiplique pelo nº de strings do MPPT.
          </p>
          {!ro && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => set("mppts", [...v.mppts, { strings: null, imaxA: null, iscMaxA: null }])}
            >
              <Plus className="h-4 w-4" />
              Adicionar MPPT
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Saída CA" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FieldWrapper label="Tipo de conexão CA" required={!ro}>
            <Select
              value={v.conexaoCa ?? ""}
              disabled={ro}
              className={v.conexaoCa == null && !ro ? "border-amber-400 bg-amber-50/60" : undefined}
              onChange={(e) => set("conexaoCa", (e.target.value || null) as ConexaoCa | null)}
            >
              <option value="">Selecione…</option>
              {CONEXOES_CA.map((c) => (
                <option key={c} value={c}>
                  {LABEL_CONEXAO_CA[c]}
                </option>
              ))}
            </Select>
          </FieldWrapper>
          {num("tensaoCaV", "Tensão nominal CA", "V")}
          {num("correnteCaMaxA", "Corrente máxima de saída CA", "A")}
        </div>
      </Card>

      <Card>
        <CardHeader title="Proteções integradas e certificação" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PROTECOES_INVERSOR.map((p) => (
            <FieldWrapper key={p} label={LABEL_PROTECAO[p]}>
              <SimNao valor={v.protecoes[p]} disabled={ro} onValor={(x) => set("protecoes", { ...v.protecoes, [p]: x })} />
            </FieldWrapper>
          ))}
          <FieldWrapper label="Certificação INMETRO">
            <SimNao valor={v.inmetroCertificado} disabled={ro} onValor={(x) => set("inmetroCertificado", x)} />
          </FieldWrapper>
          <FieldWrapper label="Registro INMETRO" hint="Opcional">
            <Input value={v.inmetroRegistro ?? ""} disabled={ro} onChange={(e) => set("inmetroRegistro", e.target.value || null)} />
          </FieldWrapper>
        </div>
      </Card>

      <CartaoFonte
        fonteTipo={v.fonteTipo}
        fonteDescricao={v.fonteDescricao}
        fonteArquivoPath={v.fonteArquivoPath}
        podeEditar={podeEditar}
        onAlterar={(x) => setV((a) => ({ ...a, ...x }))}
      />

      <CartaoConfirmacoes
        pendencias={v.pendencias}
        campos={[
          ...CAMPOS_INVERSOR.map((c) => ({ campo: String(c.campo), label: c.label })),
          { campo: "mppts", label: "MPPTs (strings e correntes)" },
        ]}
        podeEditar={podeEditar}
        onAlterar={(p) => set("pendencias", p)}
      />

      <Card>
        <CardHeader title="Observações" />
        <TextArea value={v.observacoes ?? ""} disabled={ro} onChange={(e) => set("observacoes", e.target.value || null)} />
      </Card>

      {podeEditar && (
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={() => router.push("/painel/equipamentos?tipo=inversores")}>
            Cancelar
          </Button>
          <Button onClick={salvar} loading={salvando}>
            <Save className="h-4 w-4" />
            Salvar inversor
          </Button>
        </div>
      )}
    </div>
  );
}
