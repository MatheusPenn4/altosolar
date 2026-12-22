"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Card, CardHeader } from "@/app/painel/_components/ui/Card";
import { Input, Select } from "@/app/painel/_components/ui/Field";
import { useToast } from "@/app/painel/_components/ui/Toast";
import { ESFORCOS_IA, LABEL_ESFORCO, type EsforcoIa } from "@/lib/projetoFv/ia/limites";
import { MODELOS_CLAUDE, precoDoModelo } from "@/lib/projetoFv/ia/precos";
import { salvarModeloClaudeAction, testarConexaoClaudeAction } from "../actionsClaude";

const OUTRO = "__outro__";
const usd = (v: number) => `US$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`;

/** Claude (Anthropic) usado só no "Importar de PDF" do Projeto FV. */
export function ClaudeProjetoFvCard({
  modeloInicial,
  esforcoInicial,
  ativa,
  chaveConfigurada,
  migrationAplicada,
}: {
  modeloInicial: string;
  esforcoInicial: EsforcoIa;
  ativa: boolean;
  chaveConfigurada: boolean;
  migrationAplicada: boolean;
}) {
  const conhecido = precoDoModelo(modeloInicial) != null;
  const [escolha, setEscolha] = useState(conhecido ? modeloInicial : OUTRO);
  const [outro, setOutro] = useState(conhecido ? "" : modeloInicial);
  const [esforco, setEsforco] = useState<EsforcoIa>(esforcoInicial);
  const [salvo, setSalvo] = useState({ modelo: modeloInicial, esforco: esforcoInicial });
  const [teste, setTeste] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvando, iniciarSalvar] = useTransition();
  const [testando, iniciarTeste] = useTransition();
  const { notificar } = useToast();
  const modelo = escolha === OUTRO ? outro.trim() : escolha;
  const preco = precoDoModelo(modelo);

  function salvar() {
    iniciarSalvar(async () => {
      const r = await salvarModeloClaudeAction(modelo, esforco);
      if (r.sucesso) {
        setSalvo({ modelo, esforco });
        notificar("sucesso", "Modelo e esforço salvos.");
      } else notificar("erro", r.erro);
    });
  }
  function testar() {
    setTeste(null);
    iniciarTeste(async () => {
      const r = await testarConexaoClaudeAction(modelo);
      setTeste(r.sucesso ? { ok: true, texto: r.mensagem ?? "Conexão funcionando." } : { ok: false, texto: r.erro });
    });
  }

  return (
    <Card>
      <CardHeader
        title="Claude (Anthropic) — Importar de PDF do Projeto FV"
        description="Lê os formulários da Energisa, pranchas antigas, datasheets e plaquetas. A chave fica só no servidor (variável ANTHROPIC_API_KEY na Vercel); não é cadastrada aqui. Os provedores acima (Gemini) continuam cuidando de orçamentos e faturas."
      />
      {!migrationAplicada ? (
        <p className="text-sm text-amber-800">
          Aplique a migration <code>0012_projeto_fv_ia.sql</code> no Supabase para configurar.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-1 text-sm text-slate-700">
            <li className="flex items-center gap-2">
              {chaveConfigurada ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}
              {chaveConfigurada ? "Chave configurada no servidor." : "ANTHROPIC_API_KEY não encontrada no servidor."}
            </li>
            <li className="text-slate-600">
              Importar de PDF: <strong>{ativa ? "ligado" : "desligado"}</strong> (
              <Link href="/painel/configuracoes/projeto-fv" className="text-brand-blue hover:underline">
                Configurações → Projeto FV
              </Link>
              ).
            </li>
          </ul>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-700">Modelo</span>
              <Select value={escolha} onChange={(e) => setEscolha(e.target.value)} aria-label="Modelo do Claude">
                {MODELOS_CLAUDE.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nome} ({m.id})
                  </option>
                ))}
                <option value={OUTRO}>Outro (digitar o ID)</option>
              </Select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-slate-700">Esforço de leitura</span>
              <Select value={esforco} onChange={(e) => setEsforco(e.target.value as EsforcoIa)} aria-label="Esforço do Claude">
                {ESFORCOS_IA.map((v) => (
                  <option key={v} value={v}>
                    {LABEL_ESFORCO[v]}
                  </option>
                ))}
              </Select>
            </label>
            {escolha === OUTRO && (
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium text-slate-700">ID exato do modelo na Anthropic</span>
                <Input value={outro} onChange={(e) => setOutro(e.target.value)} placeholder="claude-…" />
              </label>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {preco
              ? `${preco.descricao} Preço: ${usd(preco.entrada)} por milhão de tokens de entrada e ${usd(preco.saida)} por milhão de saída. Um formulário da Energisa costuma custar alguns centavos de dólar.`
              : "Modelo sem preço cadastrado: a leitura funciona, mas o custo aparece como “preço não cadastrado”."}
            {modelo === "claude-sonnet-5-6" && " Se o filtro de segurança recusar um documento, a Anthropic repete automaticamente no Claude Sonnet 5.5 (mesmo preço)."}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={salvar} loading={salvando} disabled={(modelo === salvo.modelo && esforco === salvo.esforco) || !modelo}>
              Salvar modelo e esforço
            </Button>
            <Button variant="outline" onClick={testar} loading={testando} disabled={!modelo}>
              Testar conexão
            </Button>
            {teste && (
              <span className={teste.ok ? "text-sm text-emerald-700" : "text-sm text-red-700"} data-testid="teste-claude">
                {teste.texto}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Esforço: comece no baixo. Se a leitura vier incompleta, suba para médio ou alto e importe de novo — leva mais tempo (até 2 min) e
            gasta mais tokens. Um datasheet já lido é lido de novo quando o modelo ou o esforço muda.
          </p>
          <p className="text-xs text-slate-500">O teste consulta a lista de modelos da Anthropic: confere a chave e o ID sem gastar tokens.</p>
        </div>
      )}
    </Card>
  );
}
