-- =============================================================================
-- 0011 — Projeto FV: cache das vias do OpenStreetMap (croqui de localização)
--
-- Só CRIA um objeto novo (tabela pv_mapa_cache, com prefixo pv_). Não altera
-- tabelas, políticas nem dados existentes. Pode ser aplicada depois da 0010.
--
-- A política de uso da Overpass API pede poucas consultas: o painel faz uma
-- consulta por ponto e guarda aqui as vias já simplificadas. Uma nova consulta
-- só acontece se o ponto sair da área guardada ou se o usuário pedir.
-- Não guarda dado pessoal: só coordenadas e vias públicas do OpenStreetMap.
-- =============================================================================
begin;

create table pv_mapa_cache (
  id uuid primary key default gen_random_uuid(),
  -- lat/long com 5 casas + raio: a mesma consulta não é repetida.
  chave text not null unique,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  raio_m integer not null check (raio_m between 100 and 10000),
  -- [{ classe, nome, pontos: [[lat, lon], …] }, …] (dados © colaboradores do OpenStreetMap, ODbL)
  vias jsonb not null,
  fonte text not null,
  consultado_em timestamptz not null default now(),
  consultado_por uuid references profiles (id) default auth.uid()
);

comment on table pv_mapa_cache is 'Vias do OpenStreetMap usadas no croqui do Projeto FV (cache da Overpass API).';

create index pv_mapa_cache_lat_lon on pv_mapa_cache (lat, lon);

alter table pv_mapa_cache enable row level security;
create policy "pv_mapa_cache_select_usuarios_ativos" on pv_mapa_cache for select using (is_usuario_ativo());
create policy "pv_mapa_cache_insert_usuarios_ativos" on pv_mapa_cache for insert with check (is_usuario_ativo());
create policy "pv_mapa_cache_update_usuarios_ativos" on pv_mapa_cache
  for update using (is_usuario_ativo()) with check (is_usuario_ativo());

commit;
