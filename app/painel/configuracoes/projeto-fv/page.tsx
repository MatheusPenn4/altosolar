import { Card, CardHeader } from "@/app/painel/_components/ui/Card";
import { SubNavConfiguracoes } from "@/app/painel/configuracoes/_components/SubNavConfiguracoes";
import { carregarKitProtecoes, carregarRegrasCalculo, usuarioAtual } from "@/lib/projetoFv/servidor";
import { lerConfigImportacaoIa } from "@/lib/projetoFv/ia/servidor";
import { ImportacaoIaForm } from "./_components/ImportacaoIaForm";
import { KitProtecoesForm } from "./_components/KitProtecoesForm";
import { RegrasProtecaoStringForm } from "./_components/RegrasProtecaoStringForm";

export const metadata = { title: "Configurações · Projeto FV" };

export default async function ConfiguracoesProjetoFvPage() {
  const { supabase, admin } = await usuarioAtual();
  const [kit, ia, regras] = await Promise.all([
    carregarKitProtecoes(supabase),
    lerConfigImportacaoIa(supabase),
    carregarRegrasCalculo(supabase),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Configurações</h1>
        <p className="text-sm text-slate-500">Padrões usados nos projetos fotovoltaicos.</p>
      </div>
      <SubNavConfiguracoes ativo="projeto-fv" />
      <Card>
        <CardHeader
          title="Kit padrão de proteções"
          description="Preenche estes campos quando um inversor NOVO é incluído num projeto (os existentes ficam com o que for informado). Os valores continuam editáveis em cada projeto. O cálculo não sugere DPS nem capacidade de interrupção: eles vêm do componente que a empresa compra."
        />
        {kit ? (
          <>
            {!admin && <p className="mb-4 text-sm text-slate-500">Somente administradores podem alterar o kit.</p>}
            <KitProtecoesForm inicial={kit} podeEditar={admin} />
          </>
        ) : (
          <p className="text-sm text-amber-800">
            O kit ainda não está disponível: aplique a migration <code>0010_projeto_fv_kit_protecoes.sql</code> no Supabase.
          </p>
        )}
      </Card>
      <Card>
        <CardHeader
          title="Proteção por string (strings em paralelo)"
          description="Regras da NBR 16690 que o responsável técnico pode ajustar depois de conferir o texto da norma. O padrão é o lado conservador."
        />
        {regras.migrationAplicada ? (
          <RegrasProtecaoStringForm inicial={regras.regras} podeEditar={admin} />
        ) : (
          <p className="text-sm text-amber-800">
            Usando o padrão conservador. Para ajustar, aplique a migration <code>0013_projeto_fv_regras_protecao_string.sql</code> no Supabase.
          </p>
        )}
      </Card>
      <Card>
        <CardHeader
          title="Importar de PDF com IA (Claude)"
          description="Mostra o botão “Importar de PDF” no projeto (formulários da Energisa ou prancha antiga) e no cadastro de equipamentos (datasheet ou foto da plaqueta). A IA só lê o documento e sugere os campos; o usuário revisa e confirma cada um. Cálculo e desenho continuam em código. Começa desligado."
        />
        {ia.migrationAplicada ? (
          <ImportacaoIaForm ativaInicial={ia.ativa} modelo={ia.modelo} chaveConfigurada={ia.chaveConfigurada} podeEditar={admin} />
        ) : (
          <p className="text-sm text-amber-800">
            Ainda não disponível: aplique a migration <code>0012_projeto_fv_ia.sql</code> no Supabase.
          </p>
        )}
      </Card>
    </div>
  );
}
