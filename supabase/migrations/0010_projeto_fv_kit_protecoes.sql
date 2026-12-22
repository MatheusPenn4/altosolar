-- =============================================================================
-- 0010 — Projeto FV: kit padrão de proteções
--
-- Só CRIA um objeto novo (tabela pv_configuracoes, com prefixo pv_). Não altera
-- tabelas, políticas nem dados existentes. Pode ser aplicada depois da 0009.
--
-- Guarda os valores de DPS e de capacidade de interrupção que o cálculo não
-- sugere. Eles preenchem os campos dos inversores NOVOS no editor de projetos;
-- os existentes continuam com o que for informado. Só administradores editam;
-- cada alteração fica no histórico (audit_logs) pelo mesmo trigger da 0009.
-- =============================================================================
begin;

create table pv_configuracoes (
  id uuid primary key default gen_random_uuid(),
  -- Linha única: a restrição garante que só exista uma configuração.
  unica boolean not null default true unique check (unica),
  -- Mesmas chaves de pv_projetos.dados.inversores[].protecoes (camelCase).
  kit_protecoes jsonb not null default '{}'::jsonb,

  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table pv_configuracoes is 'Configurações do módulo Projeto FV (linha única).';
comment on column pv_configuracoes.kit_protecoes is
  'Kit padrão de proteções: preenche DPS e capacidade de interrupção dos inversores novos.';

create trigger set_updated_at before update on pv_configuracoes for each row execute function set_updated_at();
create trigger pv_marcar_autor before insert or update on pv_configuracoes for each row execute function pv_marcar_autor();
create trigger pv_historico after insert or update or delete on pv_configuracoes for each row execute function pv_registrar_historico();

alter table pv_configuracoes enable row level security;
create policy "pv_configuracoes_select_usuarios_ativos" on pv_configuracoes for select using (is_usuario_ativo());
create policy "pv_configuracoes_update_admins" on pv_configuracoes
  for update using (is_admin_ativo()) with check (is_admin_ativo());

insert into pv_configuracoes (kit_protecoes) values (
  '{
    "disjuntorCcVcc": 1000,
    "dpsCcUcpvV": 1000,
    "dpsCcInKa": 40,
    "dpsCcImaxKa": 40,
    "disjuntorCaKa": 3,
    "dpsCaUcV": 275,
    "dpsCaInKa": 20,
    "dpsCaImaxKa": 40
  }'::jsonb
);

commit;
