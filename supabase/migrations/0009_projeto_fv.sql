-- Alto Solar — Painel Administrativo
-- 0009: módulo "Projeto Fotovoltaico" (Fase 1 — dados)
--
-- Cadastro técnico de equipamentos (módulos e inversores), projetos de
-- microgeração (prancha Energisa MT) e as revisões emitidas de cada projeto.
--
-- Regras de acesso:
--   * equipamentos: qualquer usuário ativo LÊ; só administradores
--     (profiles.is_admin) criam, editam ou desativam. Toda alteração fica
--     registrada em audit_logs (quem e quando) por trigger — não depende da
--     aplicação lembrar de gravar.
--   * projetos e revisões: qualquer usuário ativo, como propostas.
--
-- Dados técnicos ausentes ficam NULL (nunca preenchidos com valores típicos).
-- A aplicação trata como "pendência"; `pendencias` guarda só observações
-- manuais do tipo "confirmar pela plaqueta".
--
-- Só CRIA objetos novos (prefixo pv_ e buckets projetos-fv/equipamentos-fontes).
-- Não altera tabelas, políticas nem dados existentes. Roda numa transação:
-- se qualquer comando falhar (ex.: rodada duas vezes), nada é aplicado.

begin;

-- ---------------------------------------------------------------------------
-- Histórico de alterações (audit_logs) para tabelas de cadastro técnico
-- ---------------------------------------------------------------------------
create or replace function pv_registrar_historico()
returns trigger as $$
begin
  -- Salvar sem mudar nada não vira histórico.
  if tg_op = 'UPDATE'
     and (to_jsonb(old) - 'updated_at' - 'updated_by') = (to_jsonb(new) - 'updated_at' - 'updated_by') then
    return new;
  end if;
  insert into public.audit_logs (entity_type, entity_id, action, old_data, new_data, user_id)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    lower(tg_op),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    (select id from public.profiles where id = auth.uid())
  );
  return coalesce(new, old);
end;
$$ language plpgsql security definer set search_path = public;

create or replace function pv_marcar_autor()
returns trigger as $$
begin
  new.updated_by = (select id from public.profiles where id = auth.uid());
  if tg_op = 'INSERT' and new.created_by is null then
    new.created_by = new.updated_by;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

-- ---------------------------------------------------------------------------
-- pv_modulos — módulos fotovoltaicos
-- ---------------------------------------------------------------------------
create table pv_modulos (
  id uuid primary key default gen_random_uuid(),
  fabricante text not null,
  modelo text not null,

  pmax_w numeric,
  voc_v numeric,
  vmp_v numeric,
  isc_a numeric,
  imp_a numeric,
  coef_voc_pct_c numeric,
  coef_isc_pct_c numeric,
  coef_pmax_pct_c numeric,
  tensao_max_sistema_v numeric,
  fusivel_max_a numeric,
  comprimento_mm numeric,
  largura_mm numeric,
  espessura_mm numeric,
  peso_kg numeric,

  inmetro_codigo text,
  energisa_fabricante text,
  energisa_modelo text,

  fonte_tipo text not null default 'datasheet'
    check (fonte_tipo in ('datasheet', 'plaqueta', 'manual_fabricante', 'site', 'informado')),
  fonte_descricao text,
  fonte_arquivo_path text,
  fonte_sha256 text,
  pendencias jsonb not null default '[]'::jsonb,
  observacoes text,
  ativo boolean not null default true,

  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fabricante, modelo)
);

comment on column pv_modulos.coef_voc_pct_c is 'Coeficiente de temperatura de Voc em %/°C, como no datasheet (ex.: -0.25).';
comment on column pv_modulos.pendencias is 'Observações manuais [{campo, motivo}] — ex.: valor a confirmar pela plaqueta. Campos vazios são pendências calculadas pela aplicação.';

-- ---------------------------------------------------------------------------
-- pv_inversores — inversores
-- ---------------------------------------------------------------------------
create table pv_inversores (
  id uuid primary key default gen_random_uuid(),
  fabricante text not null,
  modelo text not null,

  potencia_ca_w numeric,
  -- quando o fabricante declara potência menor na tensão de conexão (ex.: 10,1 kW em 220 V)
  potencia_ca_tensao_conexao_w numeric,
  potencia_cc_max_w numeric,
  relacao_cc_ca_max numeric,
  tensao_cc_max_v numeric,
  mppt_min_v numeric,
  mppt_max_v numeric,
  tensao_partida_v numeric,
  -- um item por MPPT: {"strings": 1, "imax_a": 13.5, "isc_max_a": 16.9}
  mppts jsonb not null default '[]'::jsonb,
  conexao_ca text check (conexao_ca in ('mono_fn', 'mono_ff', 'trifasico')),
  tensao_ca_v numeric,
  corrente_ca_max_a numeric,
  -- {"dps_cc": bool|null, "dps_ca": ..., "seccionadora_cc": ..., "afci": ..., "anti_ilhamento": ...}
  protecoes jsonb not null default '{}'::jsonb,
  inmetro_certificado boolean,
  inmetro_registro text,

  energisa_fabricante text,
  energisa_modelo text,

  fonte_tipo text not null default 'datasheet'
    check (fonte_tipo in ('datasheet', 'plaqueta', 'manual_fabricante', 'site', 'informado')),
  fonte_descricao text,
  fonte_arquivo_path text,
  fonte_sha256 text,
  pendencias jsonb not null default '[]'::jsonb,
  observacoes text,
  ativo boolean not null default true,

  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fabricante, modelo)
);

comment on column pv_inversores.mppts is 'Um item por MPPT: {strings, imax_a, isc_max_a}. Valores podem diferir entre MPPTs (ex.: 13,5 A / 27 A).';
comment on column pv_inversores.relacao_cc_ca_max is 'Limite de relação CC/CA declarado pelo fabricante, se houver.';

-- ---------------------------------------------------------------------------
-- pv_projetos — projeto de microgeração (uma prancha)
-- ---------------------------------------------------------------------------
create table pv_projetos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  client_id uuid not null references clients (id),
  proposal_id uuid references proposals (id) on delete set null,
  tipo text not null default 'novo' check (tipo in ('novo', 'ampliacao')),
  status text not null default 'rascunho' check (status in ('rascunho', 'emitido', 'arquivado')),
  -- Toda a entrada do formulário (validada por lib/projetoFv/schema.ts).
  dados jsonb not null default '{}'::jsonb,
  ultima_verificacao jsonb,

  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pv_projetos_client_idx on pv_projetos (client_id);
create index pv_projetos_proposal_idx on pv_projetos (proposal_id);
create index pv_projetos_status_idx on pv_projetos (status);

-- ---------------------------------------------------------------------------
-- pv_projeto_revisoes — revisões EMITIDAS (R00, R01…). Prévias não numeradas
-- não entram aqui.
-- ---------------------------------------------------------------------------
create table pv_projeto_revisoes (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references pv_projetos (id) on delete cascade,
  revisao integer not null check (revisao >= 0),
  entrada jsonb not null,
  resultado_calculo jsonb,
  alertas jsonb,
  confirmado_com_erros boolean not null default false,
  pdf_path text,
  pdf_sha256 text,
  pdf_tamanho_bytes bigint,
  folhas integer,
  nome_arquivo text,
  gerador_versao text,
  gerado_por uuid references profiles (id),
  gerado_em timestamptz not null default now(),
  unique (projeto_id, revisao)
);

create index pv_projeto_revisoes_projeto_idx on pv_projeto_revisoes (projeto_id);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger set_updated_at before update on pv_modulos for each row execute function set_updated_at();
create trigger set_updated_at before update on pv_inversores for each row execute function set_updated_at();
create trigger set_updated_at before update on pv_projetos for each row execute function set_updated_at();

create trigger pv_marcar_autor before insert or update on pv_modulos for each row execute function pv_marcar_autor();
create trigger pv_marcar_autor before insert or update on pv_inversores for each row execute function pv_marcar_autor();
create trigger pv_marcar_autor before insert or update on pv_projetos for each row execute function pv_marcar_autor();

create trigger pv_historico after insert or update or delete on pv_modulos for each row execute function pv_registrar_historico();
create trigger pv_historico after insert or update or delete on pv_inversores for each row execute function pv_registrar_historico();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table pv_modulos enable row level security;
alter table pv_inversores enable row level security;
alter table pv_projetos enable row level security;
alter table pv_projeto_revisoes enable row level security;

create policy "pv_modulos_select_usuarios_ativos" on pv_modulos for select using (is_usuario_ativo());
create policy "pv_modulos_insert_admins" on pv_modulos for insert with check (is_admin_ativo());
create policy "pv_modulos_update_admins" on pv_modulos for update using (is_admin_ativo()) with check (is_admin_ativo());
create policy "pv_modulos_delete_admins" on pv_modulos for delete using (is_admin_ativo());

create policy "pv_inversores_select_usuarios_ativos" on pv_inversores for select using (is_usuario_ativo());
create policy "pv_inversores_insert_admins" on pv_inversores for insert with check (is_admin_ativo());
create policy "pv_inversores_update_admins" on pv_inversores for update using (is_admin_ativo()) with check (is_admin_ativo());
create policy "pv_inversores_delete_admins" on pv_inversores for delete using (is_admin_ativo());

create policy "pv_projetos_all_usuarios_ativos" on pv_projetos
  for all using (is_usuario_ativo()) with check (is_usuario_ativo());

-- Revisões emitidas são registro histórico: sem update/delete pela aplicação.
create policy "pv_projeto_revisoes_select_usuarios_ativos" on pv_projeto_revisoes
  for select using (is_usuario_ativo());
create policy "pv_projeto_revisoes_insert_usuarios_ativos" on pv_projeto_revisoes
  for insert with check (is_usuario_ativo());

-- ---------------------------------------------------------------------------
-- Storage (privado — download só por URL assinada)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('projetos-fv', 'projetos-fv', false, 15728640,
    array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  ('equipamentos-fontes', 'equipamentos-fontes', false, 15728640,
    array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "projetos_fv_select_usuarios_ativos" on storage.objects for select
  using (bucket_id = 'projetos-fv' and is_usuario_ativo());
create policy "projetos_fv_insert_usuarios_ativos" on storage.objects for insert
  with check (bucket_id = 'projetos-fv' and is_usuario_ativo());
create policy "projetos_fv_update_usuarios_ativos" on storage.objects for update
  using (bucket_id = 'projetos-fv' and is_usuario_ativo());
create policy "projetos_fv_delete_usuarios_ativos" on storage.objects for delete
  using (bucket_id = 'projetos-fv' and is_usuario_ativo());

create policy "equipamentos_fontes_select_usuarios_ativos" on storage.objects for select
  using (bucket_id = 'equipamentos-fontes' and is_usuario_ativo());
create policy "equipamentos_fontes_insert_admins" on storage.objects for insert
  with check (bucket_id = 'equipamentos-fontes' and is_admin_ativo());
create policy "equipamentos_fontes_delete_admins" on storage.objects for delete
  using (bucket_id = 'equipamentos-fontes' and is_admin_ativo());

-- ---------------------------------------------------------------------------
-- Pré-cadastro (seção 7.1 do pedido). IDs fixos para as fixtures de teste.
-- Valores ausentes na fonte ficam NULL — viram pendência na tela.
-- ---------------------------------------------------------------------------
insert into pv_modulos (
  id, fabricante, modelo, pmax_w, voc_v, vmp_v, isc_a, imp_a,
  coef_voc_pct_c, coef_isc_pct_c, coef_pmax_pct_c, tensao_max_sistema_v, fusivel_max_a,
  comprimento_mm, largura_mm, espessura_mm, peso_kg,
  energisa_fabricante, energisa_modelo, fonte_tipo, fonte_descricao, pendencias
) values
  ('00000000-0000-4000-a000-000000000101', 'Jinko', 'JKM470N-60HL4-V', 470, 42.38, 35.05, 14.15, 13.41,
    -0.25, 0.046, -0.30, 1500, 25, 1903, 1134, 30, 24.2,
    '254 - JINKO', '1930 - JKM470N-60HL4-V', 'datasheet',
    'Datasheet Jinko JKM460-480N-60HL4-V (pacote de referência).', '[]'::jsonb),
  ('00000000-0000-4000-a000-000000000102', 'DAH', 'DHN-66Z16/DG-610W', 610, 48.2, 40.9, 15.88, 14.91,
    -0.25, null, null, 1500, 30, 2382, 1134, null, null,
    '250 - DAH', '2290 - DHN-66Z16-DG610W', 'site',
    'Datasheet publicado na internet (seção 7.1 do pedido). Substituir pelo datasheet oficial.', '[]'::jsonb),
  ('00000000-0000-4000-a000-000000000103', 'DAH', 'DHN-72X16/DG-585W', 585, 51.6, 43.8, 14.20, 13.36,
    -0.25, null, null, 1500, 30, 2278, 1134, null, null,
    '250 - DAH', null, 'site',
    'Datasheet publicado na internet (seção 7.1 do pedido). Substituir pelo datasheet oficial.', '[]'::jsonb);

insert into pv_inversores (
  id, fabricante, modelo, potencia_ca_w, potencia_ca_tensao_conexao_w, potencia_cc_max_w, tensao_cc_max_v, mppt_min_v, mppt_max_v,
  tensao_partida_v, mppts, conexao_ca, tensao_ca_v, corrente_ca_max_a, protecoes, inmetro_certificado,
  energisa_fabricante, energisa_modelo, fonte_tipo, fonte_descricao, pendencias, observacoes
) values
  ('00000000-0000-4000-a000-000000000201', 'Growatt', 'MIN 8000TL-X(E)', 8000, null, 12000, 600, 60, 550, 100,
    '[{"strings": 1, "imax_a": 13.5, "isc_max_a": 16.9}, {"strings": 2, "imax_a": 27, "isc_max_a": 33.8}]'::jsonb,
    'mono_ff', 220, 38.3,
    '{"dps_cc": true, "dps_ca": true, "seccionadora_cc": true, "afci": null, "anti_ilhamento": true}'::jsonb, true,
    '197 - GROWATT', '654 - MIN 8000TL-X(E)', 'datasheet',
    'Datasheet Growatt MIN 7000~10000 TL-X (ficha de dados em português).', '[]'::jsonb,
    'Datasheet: proteção contra sobretensão Type II (CC) / Type III (CA); AFCI opcional (confirmar se a unidade instalada tem).'),
  ('00000000-0000-4000-a000-000000000202', 'Hypontech', 'HPS-10500T', 10500, 10100, 15000, 600, 80, 550, 70,
    '[{"strings": null, "imax_a": 16, "isc_max_a": 20}, {"strings": null, "imax_a": 16, "isc_max_a": 20}, {"strings": null, "imax_a": 16, "isc_max_a": 20}]'::jsonb,
    'mono_ff', 220, 46.0, '{}'::jsonb, null,
    '354 - HYPONTECH', '1385 - HPS-10500T', 'manual_fabricante',
    'Datasheet publicado na internet; correntes de entrada do manual da série HPS Pro.',
    '[{"campo": "mppts", "motivo": "Correntes de entrada (16 A / 20 A) informadas por string no manual da série HPS Pro. Confirmar pela plaqueta o nº de strings e a corrente por MPPT."}]'::jsonb,
    null),
  ('00000000-0000-4000-a000-000000000203', 'Solis', 'S6-GR1P7K2', 7000, null, 11900, 550, 90, 500, 90,
    '[{"strings": null, "imax_a": 14, "isc_max_a": 19.5}, {"strings": null, "imax_a": 14, "isc_max_a": 19.5}]'::jsonb,
    'mono_ff', 220, 31.8, '{}'::jsonb, null,
    null, null, 'site',
    'Datasheet Solis S6-GR1P(7-8)K2 publicado na internet.',
    '[{"campo": "tensaoCcMaxV", "motivo": "Há versão do datasheet com 600 V. Cadastrado o valor mais restritivo (550 V); confirmar pela plaqueta."}]'::jsonb,
    null),
  ('00000000-0000-4000-a000-000000000204', 'Solis', 'S6-GR1P10K03-NV-ND', 10000, null, null, 550, 50, 500, null,
    '[{"strings": null, "imax_a": 20, "isc_max_a": 25}, {"strings": null, "imax_a": 20, "isc_max_a": 25}, {"strings": null, "imax_a": 20, "isc_max_a": 25}]'::jsonb,
    'mono_ff', 220, 45.5, '{}'::jsonb, null,
    null, null, 'plaqueta',
    'Foto da plaqueta (pacote de referência).', '[]'::jsonb,
    'Plaqueta: 1/N/PE 220 V; em rede 127/220 V é ligado entre duas fases.');

commit;
