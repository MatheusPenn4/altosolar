"use client";

import { useState, useTransition } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { Select } from "@/app/painel/_components/ui/Field";
import { NumeroInput } from "@/app/painel/_components/ui/NumeroInput";
import { ConfirmDialog } from "@/app/painel/_components/ui/ConfirmDialog";
import { cn } from "@/lib/utils";
import { avaliarLocalizacao, FUSOS_MT, type ContornosMunicipios } from "@/lib/projetoFv/geo";
import { formatarNumeroBR } from "@/lib/projetoFv/numero";
import { CLASSES_UC, LABEL_CLASSE, LABEL_LIGACAO, LIGACOES, type DadosProjeto } from "@/lib/projetoFv/schema";
import { ucDoClienteAction } from "../../actions";
import { Campo, CampoGrupo, CampoNum, CampoTexto, Opcoes, Secao, type Alterar } from "./comuns";
import { CroquiMapa } from "./CroquiMapa";

interface Props {
  dados: DadosProjeto;
  alterar: Alterar;
}

export function EtapaCliente({ dados, alterar, clienteId, clienteNome }: Props & { clienteId: string; clienteNome: string }) {
  const uc = dados.uc;
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const set = <K extends keyof DadosProjeto["uc"]>(k: K) => (v: DadosProjeto["uc"][K]) => alterar((d) => void (d.uc[k] = v));

  function recopiar() {
    setConfirmar(false);
    iniciar(async () => {
      const r = await ucDoClienteAction(clienteId);
      if (r.sucesso) {
        setErro(null);
        alterar((d) => void (d.uc = r.uc));
      } else setErro(r.erro);
    });
  }

  return (
    <Secao
      titulo="Titular e unidade consumidora"
      descricao={`Dados que saem no carimbo e no formulário. Vieram do cadastro do cliente ${clienteNome}; pode ajustar aqui sem alterar o cadastro.`}
      acao={
        <Button variant="outline" size="sm" onClick={() => setConfirmar(true)} loading={pendente}>
          <RefreshCw className="h-4 w-4" />
          Recopiar do cadastro
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <CampoTexto label="Titular da UC" valor={uc.titular} onValor={set("titular")} obrigatorio className="sm:col-span-2" />
        <CampoTexto label="CPF/CNPJ" valor={uc.cpfCnpj} onValor={set("cpfCnpj")} obrigatorio />
        <CampoTexto label="Nº da UC" valor={uc.numeroUc} onValor={set("numeroUc")} obrigatorio dica="Como aparece na fatura da Energisa." />
        <Campo label="Classe">
          <Select
            value={uc.classe ?? ""}
            onChange={(e) => set("classe")((e.target.value || null) as DadosProjeto["uc"]["classe"])}
            className={cn(!uc.classe && "border-amber-400 bg-amber-50/60")}
          >
            <option value="">Selecione…</option>
            {CLASSES_UC.map((c) => (
              <option key={c} value={c}>
                {LABEL_CLASSE[c]}
              </option>
            ))}
          </Select>
        </Campo>
        <div />
        <CampoTexto label="Logradouro" valor={uc.logradouro} onValor={set("logradouro")} obrigatorio className="sm:col-span-2" />
        <CampoTexto label="Número" valor={uc.numero} onValor={set("numero")} placeholder="S/N" />
        <CampoTexto label="Complemento" valor={uc.complemento} onValor={set("complemento")} />
        <CampoTexto label="Bairro / localidade" valor={uc.bairro} onValor={set("bairro")} />
        <CampoTexto label="Município" valor={uc.municipio} onValor={set("municipio")} obrigatorio />
        <CampoTexto label="UF" valor={uc.uf} onValor={set("uf")} obrigatorio />
        <CampoTexto label="CEP" valor={uc.cep} onValor={set("cep")} />
        <CampoTexto label="E-mail" valor={uc.email} onValor={set("email")} />
        <CampoTexto label="Telefone" valor={uc.telefone} onValor={set("telefone")} />
      </div>
      {erro && <p className="mt-3 text-sm font-medium text-red-600">{erro}</p>}
      <ConfirmDialog
        aberto={confirmar}
        titulo="Recopiar do cadastro do cliente?"
        descricao="Os campos desta etapa serão substituídos pelos dados atuais do cadastro do cliente."
        textoConfirmar="Recopiar"
        onConfirmar={recopiar}
        onCancelar={() => setConfirmar(false)}
      />
    </Secao>
  );
}

const COR_ALERTA = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  atencao: "border-amber-200 bg-amber-50 text-amber-900",
  erro: "border-red-200 bg-red-50 text-red-800",
} as const;

export function EtapaLocalizacao({
  dados,
  alterar,
  projetoId,
  sateliteDisponivel,
  mapaEstaticoDisponivel,
  somenteLeitura,
  contornos,
}: Props & { projetoId: string; sateliteDisponivel: boolean; mapaEstaticoDisponivel: boolean; somenteLeitura: boolean; contornos: ContornosMunicipios | null }) {
  const loc = dados.localizacao;
  const avaliacao = avaliarLocalizacao(loc.fuso, loc.este, loc.norte, dados.uc.municipio, contornos);
  const ll = avaliacao.latLon;

  return (
    <div className="flex flex-col gap-4">
      <Secao
        titulo="Coordenadas da instalação"
        descricao="UTM SIRGAS 2000, como pede o formulário da Energisa. Em MT o fuso é 21 na maior parte do estado (20 no extremo oeste, 22 no leste)."
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo label="Fuso UTM">
            <Select
              value={loc.fuso ?? ""}
              onChange={(e) =>
                alterar((d) => void (d.localizacao.fuso = e.target.value ? (Number(e.target.value) as 20 | 21 | 22) : null))
              }
              className={cn(loc.fuso == null && "border-amber-400 bg-amber-50/60")}
            >
              <option value="">Selecione…</option>
              {FUSOS_MT.map((f) => (
                <option key={f} value={f}>
                  {f} S
                </option>
              ))}
            </Select>
          </Campo>
          <Campo label="Este (E)">
            <NumeroInput valor={loc.este} onValor={(v) => alterar((d) => void (d.localizacao.este = v))} unidade="m" destacarVazio />
          </Campo>
          <Campo label="Norte (N)">
            <NumeroInput valor={loc.norte} onValor={(v) => alterar((d) => void (d.localizacao.norte = v))} unidade="m" destacarVazio />
          </Campo>
        </div>

        {ll && (
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <span>
              Latitude <strong>{formatarNumeroBR(ll.lat, 6)}</strong>
            </span>
            <span>
              Longitude <strong>{formatarNumeroBR(ll.lon, 6)}</strong>
            </span>
            {avaliacao.distanciaSedeKm != null && (
              <span>
                A {formatarNumeroBR(avaliacao.distanciaSedeKm, 1)} km da sede de {dados.uc.municipio}
              </span>
            )}
            <a
              href={`https://www.openstreetmap.org/?mlat=${ll.lat}&mlon=${ll.lon}#map=17/${ll.lat}/${ll.lon}`}
              target="_blank"
              rel="noreferrer"
              className="ml-auto inline-flex items-center gap-1 text-brand-blue hover:underline"
            >
              Ver no mapa <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        {avaliacao.alertas.length > 0 && (
          <div className="mt-3 flex flex-col gap-2">
            {avaliacao.alertas.map((a, i) => (
              <p key={i} className={cn("rounded-lg border px-3 py-2 text-sm", COR_ALERTA[a.status])}>
                {a.mensagem}
              </p>
            ))}
          </div>
        )}
      </Secao>
      <CroquiMapa
        projetoId={projetoId}
        dados={dados}
        alterar={alterar}
        sateliteDisponivel={sateliteDisponivel}
        mapaEstaticoDisponivel={mapaEstaticoDisponivel}
        somenteLeitura={somenteLeitura}
      />
    </div>
  );
}

export function EtapaPadrao({ dados, alterar }: Props) {
  const p = dados.padrao;
  return (
    <div className="flex flex-col gap-4">
      <Secao titulo="Ligação e disjuntor geral">
        <div className="grid gap-4 sm:grid-cols-2">
          <CampoGrupo label="Tipo de ligação" className="sm:col-span-2">
            <Opcoes
              valor={p.ligacao}
              onValor={(v) => alterar((d) => void (d.padrao.ligacao = v))}
              opcoes={LIGACOES.map((l) => ({ valor: l, label: LABEL_LIGACAO[l] }))}
              obrigatorio
            />
          </CampoGrupo>
          <CampoGrupo label="Tensão">
            <p className="flex h-10 items-center text-sm text-slate-700">127/220 V</p>
          </CampoGrupo>
          <CampoNum
            label="Disjuntor geral"
            unidade="A"
            valor={p.disjuntorGeralA}
            onValor={(v) => alterar((d) => void (d.padrao.disjuntorGeralA = v))}
            obrigatorio
          />
          <CampoNum
            label="Potência disponibilizada"
            unidade="kW"
            valor={p.potenciaDisponibilizadaKw}
            onValor={(v) => alterar((d) => void (d.padrao.potenciaDisponibilizadaKw = v))}
            dica="Opcional. Se informada, o cálculo confere a potência dos inversores contra ela."
          />
        </div>
      </Secao>

      <Secao titulo="Ramal de entrada">
        <div className="grid gap-4 sm:grid-cols-3">
          <CampoGrupo label="Tipo" className="sm:col-span-3">
            <Opcoes
              valor={p.ramal.tipo}
              onValor={(v) => alterar((d) => void (d.padrao.ramal.tipo = v))}
              opcoes={[
                { valor: "aereo", label: "Aéreo" },
                { valor: "subterraneo", label: "Subterrâneo" },
              ]}
              obrigatorio
            />
          </CampoGrupo>
          <CampoNum
            label="Bitola das fases"
            unidade="mm²"
            valor={p.ramal.bitolaFaseMm2}
            onValor={(v) => alterar((d) => void (d.padrao.ramal.bitolaFaseMm2 = v))}
            obrigatorio
          />
          <CampoNum
            label="Bitola do neutro"
            unidade="mm²"
            valor={p.ramal.bitolaNeutroMm2}
            onValor={(v) => alterar((d) => void (d.padrao.ramal.bitolaNeutroMm2 = v))}
            obrigatorio
          />
        </div>
      </Secao>

      <Secao titulo="Montagem e aterramento">
        <div className="grid gap-4 sm:grid-cols-3">
          <CampoGrupo label="Padrão montado em" className="sm:col-span-3">
            <Opcoes
              valor={p.montagem}
              onValor={(v) => alterar((d) => void (d.padrao.montagem = v))}
              opcoes={[
                { valor: "poste", label: "Poste" },
                { valor: "mureta", label: "Mureta" },
              ]}
              obrigatorio
            />
          </CampoGrupo>
          <CampoNum
            label="Hastes de aterramento"
            inteiro
            valor={p.aterramento.hastes}
            onValor={(v) => alterar((d) => void (d.padrao.aterramento.hastes = v))}
            obrigatorio
          />
          <CampoNum
            label="Condutor de aterramento"
            unidade="mm²"
            valor={p.aterramento.bitolaMm2}
            onValor={(v) => alterar((d) => void (d.padrao.aterramento.bitolaMm2 = v))}
            obrigatorio
          />
        </div>
      </Secao>
    </div>
  );
}

export function EtapaTipo({ dados, alterar }: Props) {
  return (
    <Secao titulo="Tipo de projeto">
      <div className="flex flex-col gap-4">
        <Opcoes
          valor={dados.tipo}
          onValor={(v) => alterar((d) => void (d.tipo = v))}
          opcoes={[
            { valor: "novo", label: "Novo — primeira geração na UC" },
            { valor: "ampliacao", label: "Ampliação — a UC já tem geração" },
          ]}
        />
        {dados.tipo === "ampliacao" && (
          <>
            <CampoTexto
              label="Nº do projeto/processo anterior na Energisa"
              valor={dados.ampliacao.projetoAnteriorNumero}
              onValor={(v) => alterar((d) => void (d.ampliacao.projetoAnteriorNumero = v))}
              obrigatorio
              className="max-w-sm"
            />
            <p className="text-sm text-slate-600">
              Na etapa <strong>Geração</strong>, marque como <strong>existente</strong> os inversores que já estão instalados e como{" "}
              <strong>novo</strong> os da ampliação. Os dois aparecem na prancha, com legenda.
            </p>
          </>
        )}
      </div>
    </Secao>
  );
}
