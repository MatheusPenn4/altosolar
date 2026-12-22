/**
 * Importar de PDF (cadastro de equipamentos): lê o datasheet ou a foto da
 * plaqueta com o Claude e devolve os dados lidos. NÃO salva o equipamento —
 * o usuário revisa, aplica no formulário e salva.
 *
 * - O arquivo fica guardado como fonte do equipamento (bucket
 *   equipamentos-fontes, nome = SHA-256), como no botão "Anexar".
 * - Cache: o mesmo arquivo (mesmo SHA-256) não é enviado de novo à IA; a
 *   leitura guardada em pv_ia_extracoes é reaproveitada sem custo.
 *
 * POST multipart: "arquivo" (PDF ou imagem, até 4 MB), "tipo" (modulo | inversor).
 */
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { extrairComClaude } from "@/lib/projetoFv/ia/claude";
import {
  INSTRUCOES_INVERSOR,
  INSTRUCOES_MODULO,
  VERSAO_EXTRACAO_INVERSOR,
  VERSAO_EXTRACAO_MODULO,
  extracaoInversorSchema,
  extracaoModuloSchema,
  type ExtracaoInversor,
  type ExtracaoModulo,
} from "@/lib/projetoFv/ia/esquemas";
import type * as z from "zod";
import { camposPreenchidosEquipamento } from "@/lib/projetoFv/ia/equipamento";
import { MENSAGEM_ARQUIVO_GRANDE, PRAZO_IA_MS, TAMANHO_MAXIMO_IMPORTACAO, lerConfigImportacaoIa, registrarUsoIa, tipoDoArquivo } from "@/lib/projetoFv/ia/servidor";
import { usuarioAtual } from "@/lib/projetoFv/servidor";

export const runtime = "nodejs";
// Fluid compute: até 300 s por função. 120 s cobre leituras com esforço alto;
// a chamada à Anthropic tem prazo de 110 s (PRAZO_IA_MS) para sobrar tempo à resposta.
export const maxDuration = 120;
const BUCKET = "equipamentos-fontes";

export async function POST(request: NextRequest) {
  const { supabase, user, admin } = await usuarioAtual();
  if (!user) return NextResponse.json({ erro: "Sessão expirada. Entre de novo." }, { status: 401 });
  if (!admin) return NextResponse.json({ erro: "Apenas administradores podem alterar o cadastro de equipamentos." }, { status: 403 });

  const config = await lerConfigImportacaoIa(supabase);
  if (!config.disponivel) return NextResponse.json({ erro: "A importação com IA está desligada." }, { status: 409 });

  const form = await request.formData().catch(() => null);
  const arquivo = form?.get("arquivo");
  const tipoEquip = form?.get("tipo");
  if (tipoEquip !== "modulo" && tipoEquip !== "inversor") return NextResponse.json({ erro: "Tipo de equipamento inválido." }, { status: 400 });
  if (!(arquivo instanceof File)) return NextResponse.json({ erro: "Nenhum arquivo enviado." }, { status: 400 });
  if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO) return NextResponse.json({ erro: MENSAGEM_ARQUIVO_GRANDE }, { status: 400 });
  const bytes = Buffer.from(await arquivo.arrayBuffer());
  const tipo = tipoDoArquivo(bytes);
  if (!tipo) return NextResponse.json({ erro: "Envie um PDF ou uma imagem (PNG, JPG ou WEBP)." }, { status: 400 });
  const sha256 = createHash("sha256").update(bytes).digest("hex");

  // Guarda o arquivo como fonte (idempotente: mesmo conteúdo, mesmo nome).
  const caminho = `${sha256}.${tipo.ext}`;
  const { error: erroUpload } = await supabase.storage.from(BUCKET).upload(caminho, bytes, { contentType: tipo.mime, upsert: false });
  if (erroUpload && !/already exists|duplicate/i.test(erroUpload.message))
    return NextResponse.json({ erro: "Falha ao guardar o arquivo no armazenamento." }, { status: 500 });
  const anexo = { caminho, sha256, nomeOriginal: arquivo.name, ehImagem: tipo.mime !== "application/pdf" };

  // Equipamentos já cadastrados com este mesmo arquivo.
  const tabela = tipoEquip === "modulo" ? "pv_modulos" : "pv_inversores";
  const { data: usados } = await supabase.from(tabela).select("id, fabricante, modelo").eq("fonte_sha256", sha256);
  const jaCadastrados = (usados ?? []).map((e) => ({ id: e.id as string, nome: `${e.fabricante} ${e.modelo}` }));

  // Mudar o modelo ou o esforço faz uma leitura nova (a do cache pode ter vindo fraca).
  const versao = `${tipoEquip === "modulo" ? VERSAO_EXTRACAO_MODULO : VERSAO_EXTRACAO_INVERSOR}|${config.modelo}|${config.esforco}`;
  const esquema = tipoEquip === "modulo" ? extracaoModuloSchema : extracaoInversorSchema;
  const operacao = tipoEquip === "modulo" ? "pv_importar_modulo" : "pv_importar_inversor";

  const { data: cache } = await supabase
    .from("pv_ia_extracoes")
    .select("resultado, modelo, created_at")
    .eq("sha256", sha256)
    .eq("tipo", tipoEquip)
    .eq("versao_extracao", versao)
    .maybeSingle();
  const doCache = cache ? esquema.safeParse(cache.resultado) : null;
  if (cache && doCache?.success) {
    const uso = { modelo: cache.modelo as string, tokensEntrada: 0, tokensSaida: 0, custoUsd: 0, duracaoMs: 0 };
    return NextResponse.json({ sucesso: true, deCache: true, lidoEm: cache.created_at, extracao: doCache.data, uso, anexo, jaCadastrados });
  }

  const r = await extrairComClaude({
    modelo: config.modelo,
    arquivo: { bytes, mime: tipo.mime },
    instrucoes: tipoEquip === "modulo" ? INSTRUCOES_MODULO : INSTRUCOES_INVERSOR,
    esquema: esquema as z.ZodType<ExtracaoModulo | ExtracaoInversor>,
    prazoMs: PRAZO_IA_MS,
    esforco: config.esforco,
  });

  const campos = r.ok ? camposPreenchidosEquipamento(r.dados) : null;
  await registrarUsoIa(supabase, {
    operacao,
    modelo: r.modelo,
    resultado: r.ok ? "sucesso" : "erro",
    categoriaErro: r.ok ? null : r.categoria,
    codigoHttp: r.ok ? null : r.codigoHttp,
    mensagem: r.ok ? null : r.mensagemLog,
    duracaoMs: r.duracaoMs,
    uso: r.uso,
    camposExtraidos: campos,
    arquivoSha256: sha256,
    userId: user.id,
  });

  const uso = { modelo: r.modelo, tokensEntrada: r.uso.tokensEntrada, tokensSaida: r.uso.tokensSaida, custoUsd: r.uso.custoUsd, duracaoMs: r.duracaoMs };
  if (!r.ok) return NextResponse.json({ erro: r.erro, uso, anexo, jaCadastrados }, { status: 502 });

  const { error: erroCache } = await supabase.from("pv_ia_extracoes").insert({
    sha256,
    tipo: tipoEquip,
    versao_extracao: versao,
    modelo: r.modelo,
    resultado: r.dados,
    tokens_entrada: r.uso.tokensEntrada,
    tokens_saida: r.uso.tokensSaida,
    custo_usd: r.uso.custoUsd,
  });
  if (erroCache && !/duplicate|unique/i.test(erroCache.message)) console.error("[ia projeto-fv] cache não gravado:", erroCache.message);

  return NextResponse.json({ sucesso: true, deCache: false, extracao: r.dados, uso, anexo, jaCadastrados, camposExtraidos: campos });
}
