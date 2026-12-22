# Fixtures dos casos de referência (seção 7 do pedido)

| Arquivo | Caso |
|---|---|
| `caso1-ampliacao-growatt-hypontech.json` | Ampliação: Growatt existente (2 × 9 Jinko 470 W) + Hypontech novo (2 × 11 DAH 610 W), bifásico, disjuntor geral 63 A |
| `caso2-ampliacao-tres-solis.json` | Ampliação: 2 × Solis 7 kW existentes + Solis 10 kW novo (2 × 10 DAH 585 W cada), bifásico, disjuntor geral 90 A |

Endereço, coordenadas e dados técnicos são os reais. **Nome, CPF, e-mail e
telefone são fictícios** (decisão do responsável, para não guardar dados
pessoais no repositório). Os PDFs de referência não entram no git.

Os `equipamentoId`/`moduloId` são os IDs fixos do pré-cadastro em
`supabase/migrations/0009_projeto_fv.sql`.

Os valores de proteção são os das pranchas de referência (entrada do
usuário). No caso 2 o disjuntor CC de 40 A é um valor **editado** pelo usuário
(a sugestão automática para o DAH 585 é 20 A — decisão Q3 do plano).

Dados que a referência não traz e ficaram em branco de propósito (aparecem
como pendência): classe da UC, CEP, ramal e nº do projeto anterior do caso 2.
