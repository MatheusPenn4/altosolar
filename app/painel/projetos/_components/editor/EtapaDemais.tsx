"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Input, Select, TextArea } from "@/app/painel/_components/ui/Field";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { cn } from "@/lib/utils";
import { formatarNumeroBR } from "@/lib/projetoFv/numero";
import { LABEL_MODALIDADE, MODALIDADES, PREMISSAS_PADRAO, novoId, type DadosProjeto } from "@/lib/projetoFv/schema";
import { Campo, Secao, type Alterar } from "./comuns";

const PREMISSAS: { chave: keyof DadosProjeto["premissas"]; label: string; unidade: string }[] = [
  { chave: "tMinC", label: "Temperatura mínima ambiente", unidade: "°C" },
  { chave: "tCelMaxC", label: "Temperatura máxima da célula", unidade: "°C" },
  { chave: "rhoCu", label: "Resistividade do cobre", unidade: "Ω·mm²/m" },
  { chave: "quedaMaxCcPct", label: "Queda de tensão máxima CC", unidade: "%" },
  { chave: "quedaAlertaCcPct", label: "Queda CC — acima disto é erro", unidade: "%" },
  { chave: "quedaMaxCaPct", label: "Queda de tensão máxima CA", unidade: "%" },
  { chave: "quedaAlertaCaPct", label: "Queda CA — acima disto é erro", unidade: "%" },
];

export function EtapaDemais({ dados, alterar }: { dados: DadosProjeto; alterar: Alterar }) {
  const cargas = dados.cargas;
  const ben = dados.beneficiarias;
  const somaBen = ben.itens.reduce((s, b) => s + (b.percentual ?? 0), 0);
  const premissasAlteradas = PREMISSAS.some((p) => dados.premissas[p.chave] !== PREMISSAS_PADRAO[p.chave]);

  return (
    <div className="flex flex-col gap-4">
      <Secao titulo="Data e observações">
        <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
          <Campo label="Data do projeto" dica="Sai no carimbo da prancha.">
            <Input
              type="date"
              value={dados.dataProjeto ?? ""}
              onChange={(e) => alterar((d) => void (d.dataProjeto = e.target.value || null))}
              className={cn(!dados.dataProjeto && "border-amber-400 bg-amber-50/60")}
            />
          </Campo>
          <Campo label="Observações">
            <TextArea value={dados.observacoes} onChange={(e) => alterar((d) => void (d.observacoes = e.target.value))} rows={3} />
          </Campo>
        </div>
      </Secao>

      <Secao
        titulo="Cargas instaladas"
        descricao="Quadro de cargas do formulário (opcional)."
        acao={
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              alterar((d) => void d.cargas.itens.push({ id: novoId(), descricao: "", quantidade: null, potenciaW: null, fatorDemanda: null }))
            }
          >
            <Plus className="h-4 w-4" /> Carga
          </Button>
        }
      >
        {cargas.itens.length > 0 && (
          <div className="mb-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-2">Descrição</th>
                  <th className="w-24 pb-2 pr-2">Qtd.</th>
                  <th className="w-36 pb-2 pr-2">Potência</th>
                  <th className="w-28 pb-2 pr-2">FD</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {cargas.itens.map((c, i) => (
                  <tr key={c.id}>
                    <td className="py-1 pr-2">
                      <Input value={c.descricao} onChange={(e) => alterar((d) => void (d.cargas.itens[i].descricao = e.target.value))} />
                    </td>
                    <td className="py-1 pr-2">
                      <NumeroInput valor={c.quantidade} onValor={(v) => alterar((d) => void (d.cargas.itens[i].quantidade = v))} inteiro positivo />
                    </td>
                    <td className="py-1 pr-2">
                      <NumeroInput valor={c.potenciaW} onValor={(v) => alterar((d) => void (d.cargas.itens[i].potenciaW = v))} unidade="W" positivo />
                    </td>
                    <td className="py-1 pr-2">
                      <NumeroInput valor={c.fatorDemanda} onValor={(v) => alterar((d) => void (d.cargas.itens[i].fatorDemanda = v))} positivo />
                    </td>
                    <td className="py-1">
                      <Button variant="ghost" size="sm" onClick={() => alterar((d) => void d.cargas.itens.splice(i, 1))}>
                        <Trash2 className="h-4 w-4 text-slate-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Campo label="Demanda" className="max-w-xs">
          <NumeroInput valor={cargas.demandaKw} onValor={(v) => alterar((d) => void (d.cargas.demandaKw = v))} unidade="kW" positivo />
        </Campo>
      </Secao>

      <Secao
        titulo="Compensação de créditos"
        descricao="Deixe sem beneficiárias se toda a energia fica na própria UC."
        acao={
          <Button
            variant="outline"
            size="sm"
            onClick={() => alterar((d) => void d.beneficiarias.itens.push({ id: novoId(), uc: "", titular: "", cpfCnpj: "", percentual: null }))}
          >
            <Plus className="h-4 w-4" /> UC beneficiária
          </Button>
        }
      >
        <Campo label="Modalidade" className="mb-3 max-w-sm">
          <Select
            value={ben.modalidade ?? ""}
            onChange={(e) => alterar((d) => void (d.beneficiarias.modalidade = (e.target.value || null) as DadosProjeto["beneficiarias"]["modalidade"]))}
          >
            <option value="">Não se aplica</option>
            {MODALIDADES.map((m) => (
              <option key={m} value={m}>
                {LABEL_MODALIDADE[m]}
              </option>
            ))}
          </Select>
        </Campo>
        {ben.itens.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-2">UC</th>
                  <th className="pb-2 pr-2">Titular</th>
                  <th className="pb-2 pr-2">CPF/CNPJ</th>
                  <th className="w-28 pb-2 pr-2">%</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {ben.itens.map((b, i) => (
                  <tr key={b.id}>
                    <td className="py-1 pr-2">
                      <Input value={b.uc} onChange={(e) => alterar((d) => void (d.beneficiarias.itens[i].uc = e.target.value))} />
                    </td>
                    <td className="py-1 pr-2">
                      <Input value={b.titular} onChange={(e) => alterar((d) => void (d.beneficiarias.itens[i].titular = e.target.value))} />
                    </td>
                    <td className="py-1 pr-2">
                      <Input value={b.cpfCnpj} onChange={(e) => alterar((d) => void (d.beneficiarias.itens[i].cpfCnpj = e.target.value))} />
                    </td>
                    <td className="py-1 pr-2">
                      <NumeroInput valor={b.percentual} onValor={(v) => alterar((d) => void (d.beneficiarias.itens[i].percentual = v))} unidade="%" positivo />
                    </td>
                    <td className="py-1">
                      <Button variant="ghost" size="sm" onClick={() => alterar((d) => void d.beneficiarias.itens.splice(i, 1))}>
                        <Trash2 className="h-4 w-4 text-slate-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={cn("mt-2 text-sm", Math.abs(somaBen - 100) > 0.01 ? "text-amber-700" : "text-slate-500")}>
              Soma: {formatarNumeroBR(somaBen, 2)} %
            </p>
          </div>
        )}
      </Secao>

      <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" open={premissasAlteradas}>
        <summary className="cursor-pointer text-base font-semibold text-slate-900">
          Premissas de cálculo {premissasAlteradas && <span className="ml-2 text-sm font-normal text-amber-700">(alteradas)</span>}
        </summary>
        <p className="mt-2 text-sm text-slate-500">Valores padrão da empresa. Só altere com motivo técnico.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PREMISSAS.map((p) => (
            <Campo key={p.chave} label={p.label} dica={`Padrão: ${formatarNumeroBR(PREMISSAS_PADRAO[p.chave], 4)} ${p.unidade}`}>
              <NumeroInput
                valor={dados.premissas[p.chave]}
                onValor={(v) => {
                  if (v == null) return;
                  alterar((d) => void (d.premissas[p.chave] = v));
                }}
                unidade={p.unidade}
                positivo={p.chave !== "tMinC"}
              />
            </Campo>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-3"
          onClick={() => alterar((d) => void (d.premissas = { ...PREMISSAS_PADRAO }))}
          disabled={!premissasAlteradas}
        >
          Voltar ao padrão
        </Button>
      </details>
    </div>
  );
}
