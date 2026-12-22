-- =============================================================================
-- 0013 — Projeto FV: regras ajustáveis da proteção por string
--
-- Só ACRESCENTA duas colunas, com valor padrão, à linha única de
-- pv_configuracoes. Nada é apagado nem renomeado: a versão anterior do painel
-- continua funcionando com o banco já migrado (pode voltar o deploy sem desfazer
-- esta migration). Pode ser aplicada depois da 0012.
--
-- O padrão é o lado conservador, até o responsável técnico confirmar o texto da
-- NBR 16690. Só administradores alteram (política de update já existente) e
-- cada alteração fica no histórico (audit_logs) pelo trigger da 0010.
-- =============================================================================
begin;

alter table pv_configuracoes
  add column protecao_string_criterio text not null default 'isc_max'
    check (protecao_string_criterio in ('isc_max', 'isc_stc')),
  add column protecao_string_polos text not null default 'ambos'
    check (protecao_string_polos in ('ambos', 'positivo'));

comment on column pv_configuracoes.protecao_string_criterio is
  'Corrente reversa que torna obrigatória a proteção por string: isc_max = (Sp − 1) × 1,25 × Isc STC (padrão); isc_stc = (Sp − 1) × Isc STC.';
comment on column pv_configuracoes.protecao_string_polos is
  'Fusível de string nos dois polos (ambos, padrão: arranjo não aterrado, inversor sem transformador) ou só no positivo.';

commit;
