-- =============================================================================
-- 0012 — Projeto FV: importar de PDF com IA (Claude, da Anthropic)
--
-- Só ACRESCENTA: colunas novas (todas opcionais ou com valor padrão), uma
-- tabela nova (pv_ia_extracoes) e mais valores aceitos em ai_events.operacao.
-- Nada é apagado nem renomeado: a versão anterior do painel continua
-- funcionando com o banco já migrado (pode voltar o deploy sem desfazer esta
-- migration). Pode ser aplicada depois da 0011.
--
-- A chave da Anthropic NÃO fica no banco: só na variável de ambiente
-- ANTHROPIC_API_KEY do servidor.
-- =============================================================================
begin;

-- -----------------------------------------------------------------------------
-- Liga/desliga e modelo (linha única de pv_configuracoes). Começa DESLIGADO.
-- -----------------------------------------------------------------------------
alter table pv_configuracoes
  add column ia_importacao_ativa boolean not null default false,
  add column ia_modelo text not null default 'claude-sonnet-5-6',
  add column ia_esforco text not null default 'low' check (ia_esforco in ('low', 'medium', 'high'));

comment on column pv_configuracoes.ia_importacao_ativa is
  'Mostra o botão "Importar de PDF" no projeto e no cadastro de equipamentos. Desligado por padrão.';
comment on column pv_configuracoes.ia_modelo is
  'Modelo do Claude usado na leitura dos PDFs (ID exato da Anthropic). Alterado em Configurações → Inteligência Artificial.';
comment on column pv_configuracoes.ia_esforco is
  'Esforço de raciocínio do Claude na leitura (low, medium, high). Mais alto lê melhor documentos difíceis, mas demora e custa mais.';

-- -----------------------------------------------------------------------------
-- Log de uso: tokens, custo e campos extraídos de cada chamada (ai_events).
-- Continua sem guardar a chave nem o conteúdo do documento: só os NOMES dos
-- campos que vieram preenchidos e o hash do arquivo.
-- -----------------------------------------------------------------------------
alter table ai_events
  add column tokens_entrada integer,
  add column tokens_saida integer,
  add column custo_usd numeric(12, 6),
  add column campos_extraidos text[],
  add column arquivo_sha256 text;

comment on column ai_events.custo_usd is
  'Custo estimado da chamada em US$ (tokens × preço por milhão de tokens do modelo, tabela em lib/projetoFv/ia/precos.ts).';
comment on column ai_events.campos_extraidos is
  'Nomes dos campos que a IA preencheu (ex.: uc.titular). Nunca os valores.';

alter table ai_events drop constraint if exists ai_events_operacao_check;
alter table ai_events add constraint ai_events_operacao_check check (
  operacao in (
    'analisar_orcamento',
    'analisar_fatura',
    'testar_conexao',
    'pv_importar_projeto',
    'pv_importar_modulo',
    'pv_importar_inversor'
  )
);

-- -----------------------------------------------------------------------------
-- Cache de datasheets e plaquetas: o mesmo arquivo (mesmo SHA-256) não é
-- enviado de novo à IA. Só dados técnicos de equipamento (sem dado pessoal).
-- -----------------------------------------------------------------------------
create table pv_ia_extracoes (
  id uuid primary key default gen_random_uuid(),
  sha256 text not null,
  tipo text not null check (tipo in ('modulo', 'inversor')),
  -- Muda quando o pedido feito à IA muda; extrações antigas deixam de valer.
  versao_extracao text not null,
  modelo text not null,
  resultado jsonb not null,
  tokens_entrada integer,
  tokens_saida integer,
  custo_usd numeric(12, 6),
  created_by uuid references profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (sha256, tipo, versao_extracao)
);

comment on table pv_ia_extracoes is
  'Leituras de datasheets/plaquetas feitas pela IA, por SHA-256 do arquivo. Evita pagar duas vezes pelo mesmo arquivo.';

alter table pv_ia_extracoes enable row level security;
create policy "pv_ia_extracoes_select_usuarios_ativos" on pv_ia_extracoes
  for select using (is_usuario_ativo());
-- Só o cadastro de equipamentos (administradores) importa datasheets.
create policy "pv_ia_extracoes_insert_admins" on pv_ia_extracoes
  for insert with check (is_admin_ativo());

commit;
