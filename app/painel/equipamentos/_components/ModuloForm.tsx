"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Card, CardHeader } from "@/app/painel/_components/ui/Card";
import { FieldWrapper, Input, TextArea } from "@/app/painel/_components/ui/Field";
import { useToast } from "@/app/painel/_components/ui/Toast";
import { CAMPOS_MODULO, moduloSchema, pendenciasModulo, type ModuloFormValues } from "@/lib/projetoFv/equipamentos";
import { ImportarPdfEquipamento } from "./ImportarPdfEquipamento";
import { salvarModuloAction } from "../actions";
import { AvisoSomenteLeitura, CampoNumero, CartaoConfirmacoes, CartaoFonte, PainelPendencias, errosDoZod, type Erros } from "./Comuns";

export function ModuloForm({ inicial, podeEditar, importacaoIa = false }: { inicial: ModuloFormValues; podeEditar: boolean; importacaoIa?: boolean }) {
  const router = useRouter();
  const { notificar } = useToast();
  const [v, setV] = useState<ModuloFormValues>(inicial);
  const [erros, setErros] = useState<Erros>({});
  const [salvando, setSalvando] = useState(false);
  const pendencias = useMemo(() => pendenciasModulo(v), [v]);

  const set = <K extends keyof ModuloFormValues>(campo: K, valor: ModuloFormValues[K]) => setV((a) => ({ ...a, [campo]: valor }));
  const num = (campo: keyof ModuloFormValues, label: string, unidade?: string, obrigatorio = true, dica?: string) => (
    <CampoNumero
      label={label}
      unidade={unidade}
      valor={v[campo] as number | null}
      onValor={(x) => set(campo, x as never)}
      erro={erros[campo]}
      obrigatorio={obrigatorio}
      dica={dica}
      disabled={!podeEditar}
    />
  );

  async function salvar() {
    const validado = moduloSchema.safeParse(v);
    if (!validado.success) {
      setErros(errosDoZod(validado.error.issues));
      notificar("erro", validado.error.issues[0]?.message ?? "Confira os campos destacados.");
      return;
    }
    setErros({});
    setSalvando(true);
    const r = await salvarModuloAction(validado.data);
    setSalvando(false);
    if (!r.sucesso) {
      notificar("erro", r.erro ?? "Não foi possível salvar.");
      return;
    }
    notificar("sucesso", pendencias.length ? `Módulo salvo com ${pendencias.length} pendência(s).` : "Módulo salvo.");
    router.push("/painel/equipamentos?tipo=modulos");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {!podeEditar && <AvisoSomenteLeitura />}
      {podeEditar && importacaoIa && <ImportarPdfEquipamento tipo="modulo" valores={v} onAplicar={setV} />}
      <PainelPendencias pendencias={pendencias} />

      <Card>
        <CardHeader title="Identificação" />
        <div className="grid gap-4 md:grid-cols-2">
          <FieldWrapper label="Fabricante" required error={erros.fabricante}>
            <Input value={v.fabricante} disabled={!podeEditar} onChange={(e) => set("fabricante", e.target.value)} />
          </FieldWrapper>
          <FieldWrapper label="Modelo" required error={erros.modelo}>
            <Input value={v.modelo} disabled={!podeEditar} onChange={(e) => set("modelo", e.target.value)} />
          </FieldWrapper>
          <FieldWrapper label="Fabricante no código da Energisa" hint='Ex.: "250 - DAH" (opcional)'>
            <Input value={v.energisaFabricante ?? ""} disabled={!podeEditar} onChange={(e) => set("energisaFabricante", e.target.value || null)} />
          </FieldWrapper>
          <FieldWrapper label="Modelo no código da Energisa" hint='Ex.: "2290 - DHN-66Z16-DG610W" (opcional)'>
            <Input value={v.energisaModelo ?? ""} disabled={!podeEditar} onChange={(e) => set("energisaModelo", e.target.value || null)} />
          </FieldWrapper>
          <FieldWrapper label="Código INMETRO" hint="Opcional">
            <Input value={v.inmetroCodigo ?? ""} disabled={!podeEditar} onChange={(e) => set("inmetroCodigo", e.target.value || null)} />
          </FieldWrapper>
        </div>
      </Card>

      <Card>
        <CardHeader title="Dados elétricos (STC)" description="Copie exatamente do datasheet. Campos vazios ficam como pendência — nunca use valores típicos." />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {num("pmaxW", "Pmáx", "W")}
          {num("vocV", "Voc", "V")}
          {num("vmpV", "Vmp", "V")}
          {num("iscA", "Isc", "A")}
          {num("impA", "Imp", "A")}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {num("coefVocPctC", "Coef. de Voc", "%/°C", true, "Ex.: −0,25")}
          {num("coefIscPctC", "Coef. de Isc", "%/°C", true, "Ex.: 0,046")}
          {num("coefPmaxPctC", "Coef. de Pmáx", "%/°C", true, "Ex.: −0,30")}
          {num("tensaoMaxSistemaV", "Tensão máx. do sistema", "V")}
          {num("fusivelMaxA", "Fusível máx. em série", "A")}
        </div>
      </Card>

      <Card>
        <CardHeader title="Dimensões e peso" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {num("comprimentoMm", "Comprimento", "mm")}
          {num("larguraMm", "Largura", "mm")}
          {num("espessuraMm", "Espessura", "mm")}
          {num("pesoKg", "Peso", "kg")}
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
        campos={CAMPOS_MODULO.map((c) => ({ campo: String(c.campo), label: c.label }))}
        podeEditar={podeEditar}
        onAlterar={(p) => set("pendencias", p)}
      />

      <Card>
        <CardHeader title="Observações" />
        <TextArea value={v.observacoes ?? ""} disabled={!podeEditar} onChange={(e) => set("observacoes", e.target.value || null)} />
      </Card>

      {podeEditar && (
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={() => router.push("/painel/equipamentos?tipo=modulos")}>
            Cancelar
          </Button>
          <Button onClick={salvar} loading={salvando}>
            <Save className="h-4 w-4" />
            Salvar módulo
          </Button>
        </div>
      )}
    </div>
  );
}
