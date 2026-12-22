# Módulo "Projeto Fotovoltaico": plano (Fase 0)

> Status: **plano aprovado**. As decisões sobre as perguntas da seção 10 estão registradas na seção 11.
> Fases 1 (dados) e 2 (motor de cálculo) aprovadas. Fase 3 (prancha, prévia e emissão) concluída; aguardando o ok para a Fase 4.
> Branch de trabalho: `claude/awesome-ride-3c0qbq`.

---

## 1. O que encontrei no repositório

| Item | Situação atual |
|---|---|
| Linguagem / framework | TypeScript, **Next.js 15** (App Router, Server Actions, Route Handlers), React 19, Tailwind, react-hook-form + Zod |
| Banco | **Supabase** (Postgres + Auth + Storage). Migrations SQL numeradas em `supabase/migrations/` (0001 a 0008), aplicadas à mão no SQL Editor |
| Hospedagem / deploy | **Vercel**. O repositório **já roda Python 3.12** na Vercel: `api/gerar-proposta-pdf.py` é uma Vercel Python Function que desenha o PDF da proposta com `reportlab`, e as dependências vêm do `requirements.txt` da raiz |
| Autenticação | Supabase Auth com e-mail e senha. `middleware.ts` protege `/painel/**` e `/api/{orcamentos,propostas,clientes}/**`. Tabela `profiles` com `ativo` e `is_admin` |
| Permissões (RLS) | Ferramenta de uma equipe só: qualquer usuário com `profiles.ativo = true` lê e escreve tudo (`is_usuario_ativo()`). Ações sensíveis (credenciais de IA) exigem `is_admin_ativo()` |
| Gerador de propostas | Assistente de 9 etapas em `app/painel/propostas/nova` → `proposals` (+ `technical_data` jsonb) → `POST /api/propostas/[id]/gerar-pdf` (Node) normaliza os dados e chama a função Python com um segredo compartilhado (`PROPOSAL_PDF_INTERNAL_SECRET`) → o PDF volta em base64 → vai para o bucket privado `propostas-geradas/{id}/v{n}.pdf` → é registrado em `proposal_versions` (com snapshot, sha256 e versão do template) → download por URL assinada |
| IA | "AI Manager" em `lib/ai/`: adaptadores por provedor (hoje só Gemini), fallback, credenciais cifradas (AES-256-GCM) cadastradas na tela *Configurações → Inteligência Artificial*, log em `ai_events` e cache de extração por hash do arquivo |
| Testes | Vitest (TS) e pytest (gerador Python) |
| Útil para o módulo | Polígono de MT em `scripts/mt.json` (para validar coordenadas), `lib/domain/numeracao.ts` (códigos sequenciais), `ConfirmDialog`, `Field`, `Toast` e `AdminShell` (menu lateral) |

### Dá para criar o projeto a partir de uma proposta aprovada?

**Em parte, sim.** O que a proposta já guarda:

- **Cliente** (`clients`): nome, CPF/CNPJ, e-mail, telefone, endereço, número, bairro, cidade, CEP, UC e tipo de ligação. Isso **pré-preenche toda a parte de cliente e UC**.
- **Equipamentos** (`technical_data.equipamentos`): apenas **texto livre** (descrição, fabricante, quantidade, potência unitária), sem vínculo com um cadastro técnico.

Na prática, o sistema traz o cliente e as quantidades e **sugere** o módulo e o inversor do cadastro cujo nome bate com a proposta. O usuário confirma a escolha e define as strings, porque a proposta não diz como os módulos são divididos por MPPT. A proposta usa o status `accepted` ("aceita") como "aprovada".

---

## 2. Arquitetura escolhida

**Variante da opção B, no padrão que o repositório já usa:** o motor de cálculo e o gerador da prancha em **Python** (reportlab + pyproj), publicados como **Vercel Python Functions na mesma implantação** do painel. Não haverá um serviço separado.

Motivos:

1. A hospedagem atual já executa Python em produção para o PDF da proposta. É o mesmo mecanismo, sem custo nem infraestrutura nova.
2. O fluxo "Node guarda os dados, Python só calcula ou desenha" já está testado: segredo compartilhado, PDF em base64, upload para bucket privado e versões com hash. Vou repetir esse fluxo.
3. Um FastAPI separado exigiria outra hospedagem, outro deploy e outro monitoramento, sem ganho para um sistema com um usuário.

```
app/painel/projetos/**             telas (Next.js)
app/painel/equipamentos/**         cadastro de módulos e inversores
app/api/projetos-fv/[id]/...       rotas Node: verificar, gerar PDF, croqui, download
lib/projetoFv/                     contrato Zod, montagem do payload e chamada ao Python
api/projeto-fv-calcular.py         POST → cálculos + verificações (JSON)
api/projeto-fv-gerar-pdf.py        POST → cálculos + prancha (PDF base64)
api/_projeto_fv/                   pacote Python (sem acesso ao banco nem à rede)
  contrato.py                      modelos pydantic da entrada (espelho do Zod)
  calculo/                         motor da seção 5 (funções puras)
  prancha/base.py                  primitivas e símbolos (do código de referência)
  prancha/layout.py                motor de layout dinâmico (faixas, compactação, 2 folhas)
  prancha/secoes/*.py              multifilar, unifilar, legenda, notas, padrão,
                                   croqui, arranjo, quadro, carimbo
  croqui/utm.py                    UTM SIRGAS 2000 (EPSG 31980/81/82) → lat/long
  assets/fonts/                    DejaVu Sans Condensed (TTF embutida)
  tests/                           pytest: casos 7.2 e 7.3, sobreposição, regressão
```

Decisões de arquitetura:

- **O Python fica "puro":** recebe JSON e devolve JSON ou PDF. Não acessa o Supabase nem a internet. A consulta ao OpenStreetMap (Overpass) e a imagem de satélite são feitas pelo Node, guardadas em cache e enviadas prontas ao Python. Assim o PDF é determinístico e os testes rodam sem rede.
- **Uma única fonte de cálculo:** a tela de verificações e o quadro da prancha usam o mesmo endpoint `/calcular`, então os números na tela e no PDF nunca divergem. Custo: cada verificação leva cerca de 1 a 2 s quando a função está "fria". A tela verifica ao clicar em "Verificar" e ao abrir a etapa, não a cada tecla.
- **Contrato duplicado com teste:** o Zod (TS) e o pydantic (Python) descrevem a mesma entrada, e os dois validam os mesmos arquivos de fixture nos testes. Assim, se um lado mudar e o outro não, o teste quebra.
- **Snapshot por revisão:** cada PDF guarda a entrada completa, **incluindo uma cópia dos dados técnicos dos equipamentos** naquele momento. Se o cadastro de um equipamento mudar depois, as revisões antigas continuam reproduzíveis.
- **Desenvolvimento local:** `next dev` não executa as funções Python. Vou adicionar um pequeno servidor local (`npm run dev:python`) e uma variável `PROJETO_FV_PY_URL` usada só em desenvolvimento.
- **Novas dependências Python:** `pyproj` e `pydantic`. O `requirements.txt` é compartilhado pelas funções Python, então a função da proposta também passa a carregá-las. Isso não muda o comportamento dela, só o tamanho do pacote. Vou rodar os testes da proposta para confirmar.

---

## 3. Modelo de dados (migration `0009_projeto_fv.sql`)

O padrão segue o resto do painel: RLS por `is_usuario_ativo()`, `created_by`, `created_at`/`updated_at` e buckets privados.

### `pv_modulos`: cadastro de módulos

| Campo | Tipo | Obs. |
|---|---|---|
| `fabricante`, `modelo` | text | `unique (fabricante, modelo)` |
| `pmax_w`, `voc_v`, `vmp_v`, `isc_a`, `imp_a` | numeric | |
| `coef_voc_pct_c`, `coef_isc_pct_c`, `coef_pmax_pct_c` | numeric | %/°C, como no datasheet (ex.: −0,25) |
| `tensao_max_sistema_v`, `fusivel_max_a` | numeric | |
| `comprimento_mm`, `largura_mm`, `espessura_mm`, `peso_kg` | numeric | |
| `inmetro_codigo` | text null | |
| `energisa_fabricante`, `energisa_modelo` | text null | ex.: "250 - DAH", "2290 - DHN-66Z16-DG610W" |
| `fonte_tipo` | text | `datasheet` · `plaqueta` · `manual_fabricante` · `site` |
| `fonte_descricao` | text | ex.: "datasheet publicado no site, rev. 2024" |
| `fonte_arquivo_path`, `fonte_sha256` | text null | arquivo no bucket `equipamentos-fontes` (o hash evita reprocessar na Fase 6) |
| `pendencias` | text[] | campos ainda não confirmados (ver pergunta Q5) |
| `ativo` | bool | desativar em vez de apagar (projetos antigos referenciam) |

### `pv_inversores`: cadastro de inversores

| Campo | Tipo | Obs. |
|---|---|---|
| `fabricante`, `modelo` | text | único |
| `potencia_ca_w`, `potencia_cc_max_w` | numeric | |
| `relacao_cc_ca_max` | numeric null | limite declarado pelo fabricante, se houver (ver Q4) |
| `tensao_cc_max_v`, `mppt_min_v`, `mppt_max_v`, `tensao_partida_v` | numeric | |
| `mppts` | jsonb | `[{ "strings": 1, "imax_a": 13.5, "isc_max_a": 16.9 }, …]`, um item por MPPT (cobre 13,5/27 A) |
| `conexao_ca` | text | `mono_fn` · `mono_ff` · `trifasico` |
| `tensao_ca_v`, `corrente_ca_max_a` | numeric | |
| `protecoes` | jsonb | `{ dps_cc, dps_ca, seccionadora_cc, afci, anti_ilhamento }` (booleans) |
| `inmetro_certificado`, `inmetro_registro` | bool / text | |
| `energisa_fabricante`, `energisa_modelo`, `fonte_*`, `pendencias`, `ativo` | | como em módulos |

### `pv_projetos`: o projeto

| Campo | Tipo | Obs. |
|---|---|---|
| `codigo` | text unique | ex.: `PFV-2026-0001` (reaproveita `lib/domain/numeracao.ts`) |
| `client_id` | uuid → `clients` | |
| `proposal_id` | uuid null → `proposals` | quando criado a partir de uma proposta |
| `tipo` | text | `novo` · `ampliacao` |
| `status` | text | `rascunho` · `emitido` (tem ao menos uma revisão emitida) · `arquivado` |
| `dados` | jsonb | **toda a entrada do formulário**, validada pelo Zod (versão do schema em `dados.versao`): UC, localização, padrão, ampliação, inversores → MPPTs → strings, proteções e cabos (sugerido × editado), cargas, beneficiárias, premissas, opções de croqui |
| `ultima_verificacao` | jsonb null | último resultado do `/calcular` (para a lista mostrar "2 erros") |

Uso jsonb para a parte aninhada (inversores → MPPTs → strings), como a proposta já faz com `technical_data`. Com tabelas relacionais seriam cinco tabelas e cinco formulários para salvar um projeto, sem ganho para consultas. Os equipamentos são referenciados por `id` dentro do JSON.

### `pv_projeto_revisoes`: cada PDF gerado

| Campo | Tipo | Obs. |
|---|---|---|
| `projeto_id`, `revisao` | uuid, int | `unique (projeto_id, revisao)`; `revisao` 0 = "R00" |
| `entrada` | jsonb | snapshot completo (dados + cópia dos equipamentos) |
| `resultado_calculo`, `alertas` | jsonb | |
| `confirmado_com_erros` | bool | o usuário clicou em "gerar mesmo assim" |
| `pdf_path`, `pdf_sha256`, `pdf_tamanho_bytes`, `folhas` | | bucket `projetos-fv/{projeto}/R00.pdf` |
| `nome_arquivo` | text | `PROJETO_UFV_<TITULAR>_UC<numero>.pdf` |
| `gerador_versao` | text | versão do gerador Python |
| `gerado_por`, `gerado_em` | | |

### `pv_mapa_cache`: cache do OpenStreetMap

| Campo | Obs. |
|---|---|
| `chave` | lat/long arredondados (5 casas) + raio |
| `vias` | jsonb já simplificado (geometria reduzida, só nome/classe/pontos) |
| `consultado_em` | uma consulta por projeto; só refaz se o usuário pedir |

### Storage (privado, URL assinada)

- `projetos-fv`: PDFs gerados e imagens de croqui enviadas pelo usuário.
- `equipamentos-fontes`: datasheets (PDF) e fotos de plaqueta (PNG/JPG).

### Fase 6 (só quando chegar lá)

- `ai_events`: liberar `provider = 'anthropic'`, novas operações (`extrair_datasheet`, `extrair_formulario_energisa`) e colunas `tokens_entrada` e `tokens_saida`.

---

## 4. Telas e fluxo do usuário

Haverá dois itens novos no menu lateral: **Projetos FV** e **Equipamentos**.

### Equipamentos (`/painel/equipamentos`)

- Lista com abas **Módulos | Inversores**, busca e selo "completo" ou "com pendências".
- Formulário com todos os campos da seção 4.1, anexo da fonte (datasheet ou foto) e, no inversor, uma tabela de MPPTs (adicionar ou remover linha).
- Campos sem valor ficam destacados. Um equipamento com pendência em campo usado no cálculo **não pode ser escolhido** num projeto até ser completado.

### Projetos (`/painel/projetos`)

1. **Novo projeto**: três opções: *em branco*, *a partir de proposta aceita* (pré-preenche o cliente e sugere equipamentos) e, na Fase 6, *importar de PDF*.
2. **Editor do projeto** (`/painel/projetos/[id]`), em etapas com salvamento automático no banco:
   1. **Cliente e UC**: escolhe ou cadastra o cliente (reaproveita o cadastro existente), UC, classe e contatos.
   2. **Localização**: UTM E/N + fuso (20/21/22). Mostra lat/long e alerta se o ponto cair fora de MT ou longe do município.
   3. **Padrão de entrada**: ligação, tensão, disjuntor geral, ramal, poste/mureta, aterramento e potência disponibilizada.
   4. **Tipo de projeto**: novo ou ampliação (nº do projeto anterior).
   5. **Geração**: cartões por inversor (existente/novo, fases) → MPPTs → strings (módulo + nº em série). Mostra potência CC e CA ao vivo.
   6. **Proteções e cabos**: para cada inversor, mostra o valor **sugerido** ao lado do **valor usado**, com o botão "usar sugerido" e as distâncias opcionais.
   7. **Demais dados**: cargas, demanda, UCs beneficiárias com %, data.
   8. **Verificações**: tabela OK / ATENÇÃO / ERRO com as mensagens da seção 5.
   9. **Croqui**: prévia em mapa interativo (Leaflet), marcador arrastável (atualiza a UTM e pede confirmação), zoom/raio, alternar entre desenho e satélite (se houver chave) e enviar imagem própria.
   10. **Gerar prancha**: escolher entre prévia e revisão (ver Q2). Se houver ERRO, aparece a confirmação "gerar mesmo assim". Histórico de revisões com download.

---

## 5. Motor de cálculo: como cada regra será implementada

As fórmulas, as premissas e a tabela de verificações da seção 5 serão implementadas **exatamente como estão no pedido**. As premissas ficam editáveis por projeto, com os padrões da seção 5. Conferi manualmente os números esperados:

| Caso | Calculado | Esperado |
|---|---|---|
| Jinko 9 em série | Voc 0 °C 405,26 · Vmp 70 °C 279,96 · Vmp 0 °C 335,17 | 405,3 · 280,0 · 335,2 ✓ |
| DAH 610 × 11 | 563,34 · 399,29 · 478,02 | 563,3 · 399,3 · 478,0 ✓ |
| DAH 585 × 10 | 548,25 · 388,72 · 465,38; Tlim −1,36 °C | 548,3 · 388,7 · 465,4; −1,4 °C ✓ |
| Rosilene | 8,46 + 13,42 = 21,88 kWp; 38,3 + 46,0 = 84,3 A | ✓ |
| José Carlos | 35,10 kWp; 31,8 × 2 + 45,5 = 109,1 A | ✓ |
| Lmáx CC 6 mm² (1 %) | 45,5 m (com Vmp a 25 °C e Imp) | 45 m ✓ |
| Lmáx CA 10 mm² (2 %, 45,5 A, 220 V) | 22,4 m | 22 m ✓ |

Interpretações que adotei para bater com os resultados esperados (se discordar de alguma, me avise):

- **Lmáx CC** usa a Vmp da string a 25 °C. Com a Vmp a 70 °C, daria 40 m em vez de 45 m.
- **Lmáx CA** usa a corrente máxima de saída do inversor, não o In do disjuntor. Com 50 A daria 20 m em vez de 22 m.
- **Comprimento máximo arredondado para baixo** (45,5 → 45 m; 22,4 → 22 m), a favor da segurança.
- **Corrente CA por par de fases:** os inversores são agrupados pelas fases em que se conectam, e cada grupo é comparado com o disjuntor geral.
- **Iz do cabo:** usa a tabela da seção 5 (B1, 2 condutores carregados). Para trifásico, ver a pergunta Q8.

Cada verificação devolve `{ codigo, status, mensagem, valores }`. A tela e o quadro da prancha usam a mesma lista.

---

## 6. Gerador da prancha

- **Primitivas e símbolos:** reaproveito `base.py` quase como está, com fontes TTF do próprio pacote (DejaVu Sans Condensed, licença livre) em vez de `/usr/share/fonts`, que não existe na Vercel.
- **Motor de layout:** as seções do código de referência têm coordenadas fixas. No gerador, cada seção recebe a sua **área da folha** (o mapa do cabeçalho de `main.py`) e calcula as próprias posições. No multifilar, a altura de cada faixa de inversor vem do maior nº de módulos por string. Quando não couber, nesta ordem: reduzir o passo, depois desenhar a string resumida ("M1, M2, ⋮ (n módulos), Mn") e, por último, usar duas folhas.
- **"Nada se sobrepõe":** todo texto e símbolo desenhado registra a sua caixa delimitadora. Um teste automático falha se duas caixas se cruzarem ou se alguma sair da sua área. É o critério objetivo para a Fase 3.
- **Regressão visual:** os casos 7.2 e 7.3 são renderizados em PNG lado a lado com as referências, para você comparar a cada fase.
- **Textos:** as notas e normas vêm de uma lista central revisada (sem NBR 14039, sem "Strig", "ERP" ou "unitifilar"; potência sempre "10,5 kW"; aterramento sempre TN-C-S). O mesmo valor (disjuntor geral, coordenadas, modelo do módulo) vem de **um único campo** para todas as seções, o que elimina por construção os erros da seção 6.4.
- **Nome do arquivo:** `PROJETO_UFV_<TITULAR>_UC<numero>.pdf`, sem acentos ou símbolos.

---

## 7. Croqui de localização

*(Atualizado na Fase 4.)*

- **Onde fica:** na etapa 2 (Localização), abaixo das coordenadas. O mapa da tela tem 532 × 464 px, 4 px por mm da área do croqui na prancha (133 × 116 mm), e usa o mesmo zoom (Web Mercator, 14 a 18; padrão 16). A prancha mostra exatamente a área vista na tela, com o ponto no centro e o norte para cima.
- **Conversão:** `proj4` no Node (UTM SIRGAS 2000 ↔ lat/long), a mesma usada desde a Fase 1; o Python recebe lat/long prontos e só projeta em Mercator. Um teste confere que a escala é a mesma nos dois lados.
- **Ajuste do ponto:** o marcador é arrastável; ao soltar, a tela mostra a nova UTM e pede confirmação. Confirmado, as coordenadas do projeto mudam.
- **OpenStreetMap (padrão):** consulta à Overpass (detalhes na seção 17), com o resultado guardado em `pv_mapa_cache` (migration 0011). Nova consulta só se o ponto sair da área guardada ou se o usuário pedir ("Buscar de novo"). Vias brancas com contorno cinza, largura por classe (perto da largura real nos zooms altos), cursos d'água em azul, nomes ao longo das vias sem sobrepor nada (a sigla da rodovia quando houver, ex.: MT-339), barra de escala gráfica e o crédito "© colaboradores do OpenStreetMap". O Node recorta e simplifica as vias para a área antes de enviar ao gerador.
- **Satélite:** Google Static Maps, só se `GOOGLE_MAPS_API_KEY` existir (senão a opção não aparece). A chave fica no servidor; a imagem leva o crédito do Google.
- **Imagem própria:** upload de PNG/JPEG (reduzido no navegador para no máximo 1600 px), guardado no bucket `projetos-fv`. Preenche a área do croqui, cortando o que sobrar. Depois do envio, o usuário diz onde está o norte na imagem (para cima, ou girar 90°, 180°, 270°); sem essa confirmação, a emissão trava com "Croqui: confirme a orientação da imagem".
- **Subtítulo:** "escala gráfica" quando há barra de escala (desenho e satélite); "sem escala" na imagem própria.
- **Município:** com o contorno dos municípios do IBGE (malha de MT via geodata-br, domínio público, 141 municípios), o alerta passa a ser "ponto fora do município informado", com tolerância de 1 km da divisa (a malha é simplificada) e o nome do município onde o ponto cai. Para município fora da malha (Boa Esperança do Norte) ou enquanto o contorno carrega, vale a distância de até 80 km da sede. Por essa malha, o ponto do caso 7.3 cai em Nova Olímpia, a 2,3 km da divisa com Barra do Bugres.
- **Emissão:** sem vias carregadas, sem imagem de satélite ou sem a imagem enviada, a prévia sai com o aviso e a emissão fica travada com "Croqui: …" na lista do que falta. Área sem nenhuma via mapeada também trava (desde a seção 17).

---

## 8. Fases, tarefas e estimativas

As estimativas são em dias de trabalho de desenvolvimento. Ao fim de cada fase eu paro, mostro o resultado e só sigo com o seu ok.

| Fase | Tarefas principais | Estimativa | Critério de aceite |
|---|---|---|---|
| **0. Plano** | Este documento | feito | Sua aprovação |
| **1. Dados** | Migration 0009 + buckets; Zod do projeto; telas de Equipamentos e do editor de projeto (sem verificações); pré-cadastro dos 7 equipamentos da seção 7.1; "criar a partir de proposta" | 3–4 | Os dois casos de teste cadastrados pela interface |
| **2. Cálculo** | Pacote Python `calculo/` + `/calcular`; sugestão de proteções e cabos; tela de verificações; pytest dos casos 7.2 e 7.3 (±0,1) + teste de paridade Zod/pydantic | 2–3 | Testes passando, com todos os alertas esperados |
| **3. Prancha** | Motor de layout + 9 seções para projeto **novo**, 1–3 inversores, mono/bi; `/gerar-pdf`; revisões no banco e no storage; teste de sobreposição | 5–6 | PDFs sem sobreposição: 1 inversor/2 strings, 2 e 3 inversores (enviados a você) |
| **4. Croqui** | Overpass + cache, desenho OSM, prévia Leaflet com marcador, upload de imagem, satélite opcional | 3 | Croquis corretos para as duas coordenadas |
| **5. Variações** | Ampliação (cinza), trifásico (F3), strings em paralelo, mais de 3 inversores (resumo / 2 folhas), mureta | 4–5 | Casos 7.2 e 7.3 equivalentes às referências |
| **6. IA** | **Parada no início** para você criar a conta e a chave da Anthropic. Adaptador Anthropic no AI Manager, "Importar de PDF" (datasheet, plaqueta e formulário Energisa), tool use com schema, validações pós-extração, cache por hash, tokens no log | 3 | Formulário da Rosilene importado, com os erros conhecidos apontados |
| **7. Implantação** | Instruções de deploy, variáveis, aplicar a migration, backup; **parada** antes de publicar | 1 | Sua confirmação |

Total estimado: cerca de 21–25 dias de desenvolvimento.

---

## 9. Riscos

| Risco | Mitigação |
|---|---|
| **Layout dinâmico** é a parte mais difícil (vários inversores, strings longas, 2 folhas) | Teste automático de sobreposição e casos sintéticos extremos (6 inversores, strings de 20 módulos) |
| **Limites da Vercel** (tempo da função, tamanho do pacote Python, inicialização "fria") | Prancha sem rede no Python, `maxDuration` de 60 s para o PDF, medir o tamanho do pacote na Fase 3 |
| **Dados de equipamento faltando** (ver Q5) | Cadastro com "pendências"; sem inventar valores |
| **Overpass** instável ou sem as vias rurais (caso José Carlos) | Cache, satélite e upload de imagem como alternativas |
| **Termos do Google Maps** para uso da imagem em documento impresso | Recurso opcional, com atribuição. Recomendo ler os termos antes de usar com frequência |
| **Dados pessoais reais** (CPF, e-mail, telefone) nos testes e no repositório | Ver Q6 |
| **Rede deste ambiente de desenvolvimento** bloqueia `overpass-api.de` e `api.anthropic.com` | Vou pedir a liberação desses hosts quando chegar nas Fases 4 e 6 |

---

## 10. Perguntas em aberto

Estas mudam o resultado. Entre parênteses está o que farei se você não se opuser.

- **Q1. Plano da Vercel:** Hobby ou Pro? Isso muda o tempo máximo da função de PDF. *(Assumo que 60 s está disponível.)*
- **Q2. Revisões:** cada clique em "gerar" vira uma nova revisão (R00, R01…), ou existe uma **prévia** (sem número, sobrescrita) e um botão separado **"emitir revisão"**? *(Proposta: prévia + emitir, para não chegar à Energisa já com R05.)*
- **Q3. Disjuntor CC:** pela regra, o sugerido para o DAH 585 é **20 A** (1,25 × 14,20 = 17,75 → 20 A), mas a prancha de referência usa **40 A**, acima do fusível máximo de 30 A do módulo. *(Proposta: aplicar o limite "≤ fusível máximo" só quando houver 2 ou mais strings em paralelo no MPPT, como diz o parêntese da seção 5. A fixture do José Carlos guarda 40 A como valor editado pelo usuário, para reproduzir a referência.)*
- **Q4. Relação CC/CA:** os inversores existentes do José Carlos têm 11,70 kWp em 7 kW, ou seja, **1,67**. Pela tabela isso é ERRO, mas a prancha de referência não mostra alerta, e o próprio inversor admite 11,9 kW CC. *(Proposta: quando a potência CC máxima do inversor está cadastrada e é respeitada, ela vale como "limite do fabricante" e o status é ATENÇÃO, não ERRO.)*
- **Q5. Dados que faltam na seção 7.1:**
  - coeficientes de Isc e de Pmáx e peso dos módulos DAH
  - potência CC máxima e tensão de partida do Solis 10 kW
  - a tensão máxima correta do Solis 7K2 (550 ou 600 V)
  - quantas strings por MPPT e qual corrente por MPPT tem o Hypontech

  *(Proposta: cadastrar com "pendências". O motor só bloqueia o uso se faltar um dado que o cálculo precisa. Você pode me enviar os datasheets ou as fotos das plaquetas? O datasheet da Jinko já está no pacote e vou usá-lo.)*
- **Q6. Dados reais nos testes:** posso guardar no repositório os PDFs de referência e os dados reais dos dois clientes (nome, CPF, UC, endereço)? *(Proposta: os dados técnicos e o endereço ficam reais. CPF, e-mail e telefone ficam fictícios nas fixtures. Os PDFs de referência não entram no git e ficam só para comparação local.)*
- **Q7. IA (Fase 6):** o painel já tem um gerenciador de IA com a tela de credenciais. *(Proposta: adicionar a Anthropic como mais um provedor dessa estrutura, lendo `ANTHROPIC_API_KEY` da variável de ambiente, como pedido, e aproveitando o log de uso e o diagnóstico que já existem. O Gemini continua para propostas e faturas.)*
- **Q8. Trifásico:**
  - **Cor da F3:** *(proposta: magenta `#C2185B`, que se distingue bem do laranja e do roxo.)*
  - **Iz para 3 condutores carregados:** a tabela da seção 5 é para 2. *(Proposta: usar a coluna B1 de 3 condutores da NBR 5410: 15,5 / 21 / 28 / 36 / 50 / 68 / 89 / 110 A.)*
- **Q9. Permissões:** todos os usuários ativos podem criar projetos e editar o cadastro de equipamentos, como no resto do painel? *(Proposta: sim. Desativar um equipamento também fica liberado para todos.)*

## 11. Decisões aprovadas

- **Q1. Vercel:** Hobby ou Pro, conforme a conta. Com Fluid compute o Hobby já permite 300 s por função, então 60 s não é restrição. Se estivermos no Hobby, migramos para o Pro por causa dos termos de uso.
- **Q2. Revisões:** prévia (sem número, sobrescrita) + ação separada **"emitir revisão"** (R00, R01…).
- **Q3. Disjuntor CC:** o limite "≤ fusível máximo do módulo" só vale com 2 ou mais strings em paralelo no MPPT. O caso José Carlos (Cliente Teste 2) guarda 40 A como valor editado pelo usuário; o sugerido seria 20 A.
- **Q4. Relação CC/CA:** quando a potência CC máxima do inversor está cadastrada e é respeitada, o status é ATENÇÃO, não ERRO.
- **Q5. Equipamentos:** cadastro com pendências; o motor só bloqueia se faltar dado que o cálculo usa. O usuário vai enviar os datasheets do DAH 585, DAH 610, Hypontech HPS-10500T e Solis 10 kW e a foto da plaqueta do Solis 7K2.
- **Q6. Fixtures:** nomes fictícios ("Cliente Teste 1" e "Cliente Teste 2"), CPF, e-mail e telefone fictícios. Endereço, coordenadas e dados técnicos reais. PDFs de referência fora do git.
- **Q7. IA (Fase 6):** usar o gerenciador de IA existente, com o provedor da extração **configurável (Anthropic ou Gemini)**, para comparar os dois no formulário da Rosilene.
- **Q8. Trifásico:** F3 em magenta `#C2185B`; Iz pela coluna B1 de 3 condutores carregados da NBR 5410 (15,5 / 21 / 28 / 36 / 50 / 68 / 89 / 110 A).
- **Q9. Permissões:** todos os usuários ativos criam e editam projetos. Criar, editar e desativar equipamentos: **só administradores** (`profiles.is_admin`). Toda alteração no cadastro de equipamentos fica no histórico (`audit_logs`: quem, quando, o que mudou).

## 12. Ajustes aprovados na Fase 2 e regras da Fase 3

- **Queda de tensão CC:** até 1 % OK, de 1 a 3 % ATENÇÃO, acima de 3 % ERRO.
- **Queda de tensão CA (inversor → QDG):** limite de alerta configurável (padrão 3 %). De 2 a 3 % ATENÇÃO; acima de 3 % ERRO, com o aviso de que a tensão no inversor pode passar de 1,1 pu.
- **Kit padrão de proteções** (`pv_configuracoes.kit_protecoes`, migration `0010`): só administradores alteram, em Configurações → Projeto FV. Ele preenche apenas os campos vazios de um inversor **novo** incluído no projeto. Valores iniciais: DPS CC 1000 V / 40 kA / 40 kA; DPS CA 275 V / 20 kA / 40 kA; disjuntor CA 3 kA; disjuntor CC 1000 Vcc.
- **A prancha nunca escreve "ERRO" nem "ATENÇÃO".** O quadro de dimensionamento mostra os valores, com ✓ em todo item que atende o limite, inclusive os que no painel são ATENÇÃO (ex.: Voc 548,3 V ≤ 550 V; relação CC/CA 1,67 dentro da potência CC máxima do fabricante). Ficam sem ✓ os itens com ERRO e os não conferidos por falta de dado (o motor marca `conferido: false`). Exceção: Imp acima da corrente máxima do MPPT é ATENÇÃO (o inversor limita a corrente), mas passa do limite escrito no quadro, então fica sem ✓. Os alertas ficam no painel. *(Regra revisada após a aprovação da Fase 3.)*
- **Emitir com ERRO em aberto** pede a confirmação "Emitir mesmo assim". A revisão grava `confirmado_com_erros` e `gerado_por`.
- **Prévia:** gerada na hora, não é guardada, leva a marca "PRÉVIA – SEM VALOR PARA PROTOCOLO" na margem e "PRÉVIA" no campo de revisão.
- **Sem "—" em revisão emitida:** a prévia sai com "—" nos campos vazios, mas a emissão fica travada e lista o que preencher (proteções, cabos, dados de equipamento, padrão, UC, coordenadas). Uma rede de segurança no gerador também trava se algum "—" escapar da lista.
- **Data do carimbo:** a data de emissão da revisão (na prévia, a data do dia em Cuiabá). O campo "Data do projeto" saiu do editor.
- **Isolação do cabo CA por circuito:** PVC 750 V (70 °C, padrão) ou EPR/HEPR 0,6/1 kV (90 °C). A Iz vem da NBR 5410, método B1, cobre: EPR 2 condutores carregados 23 / 31 / 42 / 54 / 75 / 100 / 133 / 164 A e 3 condutores 20 / 28 / 37 / 48 / 66 / 88 / 117 / 144 A (1,5 a 35 mm²). O texto da prancha acompanha a escolha. Projetos antigos ficam em PVC.
- **Multifilar com 1 ou 2 inversores:** módulos e passo maiores para ocupar a altura livre. A largura já é toda usada pelo diagrama (strings até a rede), então uma escala uniforme maior exigiria refazer a disposição horizontal.
- **Fica para a Fase 4:** o mapa do croqui. Até lá, o quadro do croqui mostra o marcador, o norte e os dados de localização.
- **Fica para a Fase 5:** ligação trifásica, strings em paralelo, mais de 3 inversores e mureta (feito; ver seção 13).
- **Opcional adiado:** dividir a distância "inversor → QDG" em dois trechos, com bitolas diferentes.
- **Pacote Python medido:** `api/_projeto_fv` tem cerca de 2,2 MB (1,9 MB são as fontes DejaVu); o reportlab tem cerca de 7 MB.

## 13. Fase 5: variações da prancha

- **Strings em paralelo:** as strings do mesmo MPPT ficam lado a lado no multifilar e se unem (+ no alto, − embaixo, com ponto de junção) antes da string box. Um disjuntor CC por MPPT, não por string (Q1/Q2… seguem os MPPTs em uso). O texto do grupo mostra "STRINGS 2 e 3 → MPPT 2", "2 × 9 × 470 Wp", "Imp 2×13,41 A". No unifilar, os traços contam os condutores que chegam à string box (2 por MPPT). No quadro, a configuração diz "(1 no MPPT1, 2 no MPPT2)" e o quadro explica a regra da proteção por string (revisada na seção 15).
- **Limites do desenho:** até 4 MPPTs em uso, até 3 strings em paralelo por MPPT e até 6 strings por inversor; até 6 inversores. Acima disso a prancha recusa com mensagem clara ("A prancha não desenha: …").
- **Trifásico:** barramento F3 (magenta) no QDG, rede com F1/F2/F3/N, disjuntor geral tripolar. Inversor trifásico com saída L1/L2/L3 (+N), disjuntor tripolar no QDCA (neutro não seccionado), um DPS por condutor, "4 × Cu" no texto do cabo, "3F+N+PE" no unifilar e "três fases e neutro" na nota do circuito CA. Inversores monofásicos podem ficar em qualquer par de fases ou fase-neutro. O gerador também confere as fases (inversor trifásico em F1, F2 e F3; fases que não existem no padrão), como o painel já faz.
- **Mureta:** detalhe genérico, a confirmar com a Energisa: mureta de alvenaria com a caixa de medição embutida e fundação; no ramal aéreo, pontalete de aço galvanizado fixado na mureta, com armação, isolador e eletroduto de entrada com pingadeira; no subterrâneo, eletroduto de entrada pelo solo. Subtítulo "em mureta – sem escala" e lista de itens própria.
- **Mais de 3 inversores:** a prancha sai em duas folhas A1 completas (Folha 01/02 e 02/02). Os inversores se dividem ao meio (4 → 2 + 2, 5 → 3 + 2, 6 → 3 + 3). Em cada folha, o multifilar, o unifilar, o quadro e o arranjo mostram os inversores dessa folha. O padrão, o croqui, a legenda, as notas, o resumo da central e o carimbo se repetem. O QDG e o unifilar indicam "INV-4, INV-5 e INV-6: ver folha 02/02". A numeração dos módulos e dos disjuntores continua entre as folhas.
- **Existente em cinza:** etiquetas, nomes de inversor e títulos dos arranjos existentes em cinza `#7A7A7A`; ampliação em verde-azulado, como na referência.
- **Outros:** "127/220 V" com V maiúsculo no texto do padrão e no resumo (antes saía "v"). Versão do gerador 1.3.0.


## 14. Fase 6: importar de PDF com IA

- **Onde:** botão "Importar de PDF" no editor do projeto (formulários da Energisa ou prancha antiga; qualquer usuário ativo) e no cadastro de módulo e de inversor (datasheet ou foto da plaqueta; só administradores). PDF, PNG, JPG ou WEBP, até 4 MB (a Vercel recusa acima de 4,5 MB).
- **Liga/desliga:** `pv_configuracoes.ia_importacao_ativa` (migration `0012`), em Configurações → Projeto FV. Começa **desligado**. O botão só aparece com a chave ligada **e** `ANTHROPIC_API_KEY` no servidor; sem isso tudo continua manual.
- **Modelo:** `pv_configuracoes.ia_modelo`, padrão `claude-sonnet-5-6`, trocado em Configurações → Inteligência Artificial (cartão "Claude (Anthropic)"), com "Testar conexão" (consulta a lista de modelos da Anthropic, sem gastar tokens). Os provedores Gemini da mesma página continuam só com orçamentos e faturas.
- **Chamada:** Messages API, documento em base64 (`document` para PDF, `image` para foto), resposta estruturada (`output_config.format` com JSON Schema gerado do Zod e validada de novo com o Zod), esforço configurável (padrão `low`; ver seção 15), sem streaming. Com o Sonnet 5.6, se o filtro de segurança recusar, a própria API repete no Sonnet 5.5 (mesmo preço). `schema_enforcement_failed` repete uma vez. Recusa, resposta cortada ou fora do formato viram erro; nada é preenchido.
- **A IA só copia.** Somas, conversões (kW → W, % /K = %/°C), qual coordenada é a Este, o fuso "21K" → 21, a ligação F-F de inversor monofásico 220 V e a busca no cadastro são código (`lib/projetoFv/ia/projeto.ts` e `equipamento.ts`). Coeficientes em mV/°C não são convertidos: ficam para o usuário.
- **Revisão humana:** uma janela mostra campo a campo o valor atual e o lido. Vem marcado o que preenche campo vazio; o que substituiria um valor fica desmarcado e destacado. Os não encontrados aparecem listados em amarelo. Só os marcados vão para o projeto (que salva sozinho, como sempre) ou para o formulário do equipamento (que só grava ao clicar em Salvar). Nada é calculado: a verificação continua sendo o botão Verificar.
- **Conferências do documento (seção 6.4):** subtotal de linha ≠ quantidade × unitário; potência de geração declarada ≠ soma dos módulos (existentes + novos); inversor "10500 kW"; área 0 m²; terra menor que a fase até 16 mm²; potência instalada da UC ≠ relação de cargas; soma das cargas e das demandas; geração compartilhada com beneficiária do mesmo CPF/CNPJ; percentuais acima de 100 %; coordenadas com rótulo trocado ou mais de um par; tensão fora de 127/220; equipamento fora do cadastro; divergências apontadas pela leitura (ex.: disjuntor 63 A × 80 A). No datasheet: Vmp ≥ Voc, Imp ≥ Isc, Vmp × Imp longe da Pmáx, coeficiente de Voc positivo, faixa de MPPT invertida ou acima da tensão CC máxima.
- **Inversores do formulário:** os que estão no cadastro entram no projeto (existente/novo) com os MPPTs vazios e o kit nos novos; se o projeto já tiver inversores, a inclusão vem desmarcada. Módulos só aparecem como aviso (as strings são montadas na etapa Geração).
- **Cache:** datasheets e plaquetas por SHA-256 + versão do esquema (`pv_ia_extracoes`): o mesmo arquivo não é reenviado (custo zero). Formulários da Energisa não são guardados (dados pessoais). O arquivo do equipamento fica anexado como fonte (bucket `equipamentos-fontes`), e o painel avisa se ele já é fonte de outro equipamento.
- **Log de uso:** cada chamada grava em `ai_events` o modelo, os tokens de entrada e saída, o custo em US$ (tokens × tabela `lib/projetoFv/ia/precos.ts`, somando as tentativas), os **nomes** dos campos lidos e o SHA-256 do arquivo. Nunca a chave nem o conteúdo. A página de IA mostra esses dados em "Eventos recentes".


## 15. Ajustes antes do merge da Fase 6 (Fases 5 e 6)

- **Strings em paralelo (revisa a regra da Fase 2):** a proteção por string só é obrigatória quando a corrente reversa possível, (Sp − 1) × Isc da string, passa do fusível máximo do módulo (NBR 16690). O disjuntor CC por MPPT segue só In ≥ 1,25 × Isc total, **sem** o limite "≤ fusível". Quando obrigatória (ex.: 3 Jinko → 2 × 14,15 = 28,3 A > 25 A), o motor exige `protecoes.protecaoStringA` com 1,5 × Isc < In < 2,4 × Isc e In ≤ fusível do módulo (verificação `protecao_string`), sugerindo o menor valor da escala usual de fusíveis gPV (10, 12, 15, 16, 20, 25, 30, 32 A) que caiba. A prancha desenha um fusível por string (FS1, FS2… — "F" já é usado pelas fases) no + antes da junção, lista "FS1 a FS3 (nas strings): fusível gPV 25 A – 1000 Vcc" na string box e no unifilar, e o quadro explica qual caso se aplica. Sem valor que caiba, a emissão fica travada. O campo aparece na etapa Proteções só quando há strings em paralelo. Isc usado: o de STC do módulo, como no exemplo aprovado. Motor 1.3.0, gerador 1.4.0.
- **Coordenadas:** o gerador recusa (`coordenadas_divergentes`) quando a lat/long do documento fica a mais de 10 m do ponto da UTM, com a conversão própria (Transversa de Mercator no GRS80, igual ao proj4 da tela em menos de 1 mm). O painel já calcula a lat/long a partir da UTM; a trava pega qualquer divergência futura. O helper dos testes passou a tirar a lat/long da UTM do próprio projeto (o caso 7.2 sai em −15,62684 / −56,01737).
- **Duas folhas:** a fonte do rótulo dos módulos diminui na folha inteira para caber "M100" em diante com a potência; a nota do arranjo mostra a quantidade e a área da folha e o total do projeto; o resumo "mód. · m²" de um arranjo estreito vai para baixo da cota de largura.
- **Mantidos:** Nova Olímpia com o aviso amarelo; mureta genérica; mais de 4 MPPTs ou 8 strings fica para depois.
- **Importar de PDF:** as rotas de importação têm `maxDuration = 120` (Fluid compute permite 300 s) e dão 110 s à Anthropic. O esforço (`pv_configuracoes.ia_esforco`: low, medium, high; padrão low, na mesma migration 0012) é escolhido em Configurações → Inteligência Artificial; `max_tokens` cresce com ele (16 k, 24 k, 32 k). O cache de datasheets passou a considerar o modelo e o esforço: subir o esforço lê o arquivo de novo. Acima de 4 MB a mensagem sugere reduzir o PDF ou enviar só as páginas de especificação. "Testar conexão" lê a lista de modelos da chave (`models.list`) e diz se o modelo configurado — e o reserva — aparece nela.
- **"1 Issue" do Next.js (só em desenvolvimento):** era o screenshot do Playwright, que esconde o cursor pondo `caret-color: transparent` nos campos antes de o React terminar a hidratação; o React acusava a diferença entre o HTML do servidor e o do navegador. Não aparece para quem usa o painel nem em produção. Os screenshots agora esperam a página e não escondem o cursor. Na mesma revisão: três textos saíam brancos sobre fundo branco (o `body` do site é branco): "Chave configurada no servidor" nas duas telas de configuração e o horário dos "Eventos recentes" (este desde antes da Fase 6).


## 16. Ajustes depois do merge da Fase 6 (proteção por string e cabo da junção)

- **Critério (conservador até o responsável técnico confirmar a NBR 16690):** a proteção por string é obrigatória quando (Sp − 1) × 1,25 × Isc STC passa do fusível máximo do módulo. A faixa do fusível continua 1,5 × Isc < In < 2,4 × Isc (Isc STC) e In ≤ fusível do módulo. Ex.: 3 Jinko → (3 − 1) × 1,25 × 14,15 = 35,38 A > 25 A; 2 strings → 17,69 A ≤ 25 A (o exemplo de 40 A continua com ✓).
- **Polos:** por padrão um fusível em cada polo de cada string (arranjo não aterrado, inversor sem transformador). A prancha desenha FS1+ no alto e FS1− embaixo de cada string; a string box e o unifilar dizem "FS1+/− a FS3+/− (nas strings, polos + e −)".
- **Configurável:** Configurações → Projeto FV → "Proteção por string" (só administradores; migration `0013`, colunas `pv_configuracoes.protecao_string_criterio` = `isc_max` | `isc_stc` e `protecao_string_polos` = `ambos` | `positivo`). As regras vão para o motor junto com a entrada (`regras`), ficam gravadas em cada revisão emitida e entram no hash: trocar uma regra deixa a verificação desatualizada e a aba Verificações refaz a conta. Sem a migration vale o padrão.
- **Cabo depois da junção:** com strings em paralelo, o trecho da junção até o inversor (campo "Cabo CC depois da junção das strings", `cabos.ccJuncaoMm2`) precisa de Iz ≥ In do disjuntor CC do MPPT; senão é ERRO (`cabo_cc_juncao`). Em branco, o cálculo sugere a menor seção, a partir da do cabo das strings, que atende. Iz: coluna B1 de cobre a 90 °C da NBR 5410, 2 condutores carregados (6 mm² = 54 A, 10 mm² = 75 A, 16 mm² = 100 A), conservadora para o cabo solar da NBR 16612; sem fatores de temperatura ou agrupamento. A prancha mostra a seção no subtítulo do arranjo e no unifilar ("6 mm² / 10 mm²", strings / junção) e o quadro ganha a linha "Cabo CC da junção ao inversor".
- Motor 1.4.0.


## 17. Croqui estável em produção (Overpass)

- **Servidores:** `overpass-api.de`, `overpass.kumi.systems` e `overpass.private.coffee`, nesta ordem (`OVERPASS_URLS` troca a lista), com 25 s por tentativa e uma nova tentativa depois de 1,5 s (total de 160 s; rota com `maxDuration = 180`). Recusas 4xx (429, 406…) passam direto ao próximo servidor: insistir na hora aumenta o risco de bloqueio do IP. Em 22/12/2026 os dois últimos responderam com o mesmo cabeçalho (`PC-Overpass-Worker`) e a mesma falha: são, na prática, um serviço só.
- **HTTP 200 com erro dentro** (página HTML ou `remark: runtime error`) conta como falha; antes, a lista vazia com `remark` seria guardada como "área sem vias". Cache vazio não impede uma nova busca.
- **Log:** uma linha por tentativa: `[croqui-vias] servidor=… tentativa=… status=… tempo=…ms resultado=ok | erro="…"`.
- **Reserva pelo navegador:** se o servidor não consegue, a tela faz a mesma consulta (uma tentativa por servidor) e envia o resultado (`POST …/croqui/vias`). O servidor confere tamanho (3 MB), formato, classes e se todos os pontos estão na área, e grava com `fonte = navegador:<host>`.
- **Consulta:** caixa em vez de `around`, só `highway` e cursos d'água, etiquetas e geometria. Raio: o do zoom 16 (~900 m em Cuiabá) para os zooms 16, 17 e 18; 1,8 km no 15; 3,6 km no 14. As vias são cortadas na área antes de ir para o cache.
- **Cache:** é de todos os usuários e vale para qualquer zoom que caiba no raio. Corrigido: o banco devolve lat/lon com 15 algarismos, e a comparação exata impedia o reaproveitamento quando o raio guardado era igual ao necessário (zooms 14 e 15). Agora há 30 m de tolerância.
- **Prévia e emissão** usam o cache; sem ele, fazem só uma consulta curta (até 20 s) para não estourar o tempo.
- **Mapa estático:** modo `mapa`, Geoapify (`GEOAPIFY_API_KEY`; sem a chave a opção não aparece). A página da Static Maps API permite guardar e imprimir a imagem; o plano gratuito aceita uso comercial, com o crédito "Powered by Geoapify". Sai como "sem escala". O Google Static Maps foi descartado: a FAQ da Google Maps Platform não permite os mapas em documentos gerados. O mesmo vale para o modo satélite, que continua desligado enquanto não houver `GOOGLE_MAPS_API_KEY`.
- **Emissão:** trava com "Croqui: vias não carregadas – busque de novo, use mapa estático ou envie imagem própria". A prévia sai com o aviso.
- Sem migration. Voltar para a versão anterior do código só afeta projetos salvos no modo Mapa estático (a versão antiga não conhece esse modo e bloqueia o salvamento).
