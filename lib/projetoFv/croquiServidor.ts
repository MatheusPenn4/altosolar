/**
 * Croqui de localização no servidor: vias do OpenStreetMap (Overpass + cache),
 * mapa estático (Geoapify) e satélite (Google), só com chave, e imagem enviada.
 * Só importar de Route Handlers. As chaves nunca saem daqui.
 */
import type { createClient } from "@/lib/supabase/server";
import {
  CREDITO_GOOGLE,
  CREDITO_MAPA_ESTATICO,
  CREDITO_OSM,
  MAPA_ALTURA_PX,
  MAPA_LARGURA_PX,
  cantosDoMapa,
  distanciaM,
  raioConsultaM,
  raioNecessarioM,
  viasParaPrancha,
} from "./croqui";
import { ErroOverpass, SERVIDORES_OVERPASS, consultarOverpass, type OpcoesOverpass, type TentativaOverpass } from "./overpass";
import { montarDocumento, type CroquiPrancha, type DocumentoPrancha, type ViaCroqui } from "./prancha";
import type { DadosProjeto } from "./schema";

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

export const BUCKET_CROQUI = "projetos-fv";
/** Imagem enviada: já reduzida no navegador; o limite cobre o envio ao gerador da prancha. */
export const TAMANHO_MAX_IMAGEM = 2_500_000;

/** Identifica o sistema para os servidores da Overpass (política de uso). */
const USER_AGENT = "AltoSolarPainel-ProjetoFV/1.0 (croqui de localizacao; 1 consulta por projeto)";

export class ErroCroqui extends Error {}

function servidoresOverpass(): string[] {
  const env = process.env.OVERPASS_URLS?.split(",").map((s) => s.trim()).filter(Boolean);
  return env && env.length ? env : SERVIDORES_OVERPASS;
}

/** Uma linha por tentativa no log da função (na Vercel: Logs → buscar por "croqui-vias"). */
function registrarTentativa(t: TentativaOverpass) {
  const linha =
    `[croqui-vias] servidor=${t.servidor} tentativa=${t.tentativa} status=${t.status ?? "sem-resposta"} ` +
    `tempo=${t.tempoMs}ms ${t.erro == null ? "resultado=ok" : `erro="${t.erro.replace(/"/g, "'")}"`}`;
  if (t.erro == null) console.info(linha);
  else console.error(linha);
}

export interface ViasCarregadas {
  vias: ViaCroqui[];
  consultadoEm: string;
  origem: "cache" | "overpass" | "navegador";
  raioM: number;
  /** false = a consulta deu certo, mas não foi possível gravar no cache. */
  guardado: boolean;
}

/**
 * O banco devolve lat/lon com 15 algarismos: a distância até o próprio ponto não dá zero exato.
 * Sem tolerância, um raio igual ao necessário nunca era reaproveitado. Cabe na folga de 10 % de `raioNecessarioM`.
 */
const TOLERANCIA_CACHE_M = 30;

/**
 * Vias do cache que cobrem a área do zoom pedido (sem acessar a Overpass).
 * O cache é de todos os usuários e vale para qualquer zoom que caiba no raio guardado.
 */
export async function viasEmCache(supabase: ClienteSupabase, lat: number, lon: number, zoom: number): Promise<ViasCarregadas | null> {
  const precisa = raioNecessarioM(zoom, lat);
  const janela = 0.05; // ~5 km
  // Primeiro só os pontos (leve), para não perder a busca certa entre muitas da mesma cidade.
  const { data, error } = await supabase
    .from("pv_mapa_cache")
    .select("id, lat, lon, raio_m")
    .gte("raio_m", precisa)
    .gte("lat", lat - janela)
    .lte("lat", lat + janela)
    .gte("lon", lon - janela)
    .lte("lon", lon + janela)
    .order("consultado_em", { ascending: false })
    .limit(1000);
  if (error) console.error(`[croqui-vias] cache não lido (${error.code ?? "erro"}).`);
  const achada = (data ?? []).find((l) => distanciaM({ lat, lon }, l) + precisa <= l.raio_m + TOLERANCIA_CACHE_M);
  if (!achada) return null;
  const { data: linha, error: erroVias } = await supabase
    .from("pv_mapa_cache")
    .select("raio_m, vias, consultado_em")
    .eq("id", achada.id)
    .maybeSingle();
  if (erroVias) console.error(`[croqui-vias] cache não lido (${erroVias.code ?? "erro"}).`);
  if (!linha) return null;
  return { vias: linha.vias as ViaCroqui[], consultadoEm: linha.consultado_em, origem: "cache", raioM: linha.raio_m, guardado: true };
}

/** Grava uma busca bem-sucedida, reaproveitada por qualquer usuário. */
export async function guardarVias(
  supabase: ClienteSupabase,
  lat: number,
  lon: number,
  raioM: number,
  vias: ViaCroqui[],
  fonte: string,
): Promise<{ consultadoEm: string; guardado: boolean }> {
  const consultadoEm = new Date().toISOString();
  const chave = `${lat.toFixed(5)},${lon.toFixed(5)},${raioM}`;
  const { error } = await supabase
    .from("pv_mapa_cache")
    .upsert({ chave, lat, lon, raio_m: raioM, vias, fonte, consultado_em: consultadoEm }, { onConflict: "chave" });
  if (error) console.error(`[croqui-vias] cache não gravado (${error.code ?? "erro"}).`);
  return { consultadoEm, guardado: !error };
}

/** Vias para o ponto: do cache ou, se não houver (ou se pedido), uma consulta à Overpass guardada no cache. */
export async function obterVias(
  supabase: ClienteSupabase,
  lat: number,
  lon: number,
  zoom: number,
  { forcar = false, ...opcoes }: { forcar?: boolean } & OpcoesOverpass = {},
): Promise<ViasCarregadas> {
  const cache = forcar ? null : await viasEmCache(supabase, lat, lon, zoom);
  // Cache vazio não dispensa a consulta: pode ter vindo de um servidor com defeito.
  if (cache && cache.vias.length > 0) return cache;
  const raioM = raioConsultaM(zoom, lat);
  try {
    const { vias, servidor } = await consultarOverpass(lat, lon, raioM, {
      urls: servidoresOverpass(),
      cabecalhos: { "User-Agent": USER_AGENT, Accept: "application/json" },
      registrar: registrarTentativa,
      ...opcoes,
    });
    return { vias, origem: "overpass", raioM, ...(await guardarVias(supabase, lat, lon, raioM, vias, servidor)) };
  } catch (e) {
    if (e instanceof ErroOverpass && cache) return cache;
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Satélite e imagem enviada
// ---------------------------------------------------------------------------

export function sateliteDisponivel(): boolean {
  return Boolean(process.env.GOOGLE_MAPS_API_KEY);
}

/** Imagem de satélite do Google na mesma área do mapa da tela (a chave fica só no servidor). */
export async function buscarSatelite(lat: number, lon: number, zoom: number): Promise<{ bytes: Uint8Array; tipo: "image/png" | "image/jpeg" }> {
  const chave = process.env.GOOGLE_MAPS_API_KEY;
  if (!chave) throw new ErroCroqui("Imagem de satélite indisponível: chave do Google Maps não configurada.");
  const params = new URLSearchParams({
    center: `${lat.toFixed(6)},${lon.toFixed(6)}`,
    zoom: String(zoom),
    size: `${MAPA_LARGURA_PX}x${MAPA_ALTURA_PX}`,
    scale: "2",
    maptype: "satellite",
    format: "jpg",
    key: chave,
  });
  let resp: Response;
  try {
    resp = await fetch(`https://maps.googleapis.com/maps/api/staticmap?${params}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  } catch {
    throw new ErroCroqui("O Google Maps não respondeu. Tente de novo.");
  }
  const tipo = resp.headers.get("content-type") ?? "";
  if (!resp.ok || !/^image\/(png|jpeg)/.test(tipo)) {
    // nunca registrar a URL (tem a chave)
    console.error(`Croqui: Google Static Maps respondeu ${resp.status}.`);
    throw new ErroCroqui("O Google Maps recusou o pedido da imagem de satélite.");
  }
  return { bytes: new Uint8Array(await resp.arrayBuffer()), tipo: tipo.startsWith("image/png") ? "image/png" : "image/jpeg" };
}

export function mapaEstaticoDisponivel(): boolean {
  return Boolean(process.env.GEOAPIFY_API_KEY);
}

/**
 * Mapa de ruas pronto (Geoapify, dados do OpenStreetMap), alternativa quando a Overpass falha.
 * Os termos permitem guardar e imprimir a imagem, com o crédito. A área vai pelos cantos:
 * assim não depende da convenção de zoom do provedor.
 */
export async function buscarMapaEstatico(lat: number, lon: number, zoom: number): Promise<{ bytes: Uint8Array; tipo: "image/png" | "image/jpeg" }> {
  const chave = process.env.GEOAPIFY_API_KEY;
  if (!chave) throw new ErroCroqui("Mapa estático indisponível: chave não configurada.");
  const c = cantosDoMapa(lat, lon, zoom);
  const params = new URLSearchParams({
    style: "osm-bright",
    width: String(MAPA_LARGURA_PX),
    height: String(MAPA_ALTURA_PX),
    area: `rect:${c.oeste.toFixed(6)},${c.sul.toFixed(6)},${c.leste.toFixed(6)},${c.norte.toFixed(6)}`,
    scaleFactor: "2",
    format: "png",
    apiKey: chave,
  });
  let resp: Response;
  let bytes: Uint8Array;
  try {
    resp = await fetch(`https://maps.geoapify.com/v1/staticmap?${params}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    bytes = new Uint8Array(await resp.arrayBuffer());
  } catch {
    console.error("[croqui-mapa] Geoapify sem resposta.");
    throw new ErroCroqui("O provedor do mapa estático não respondeu. Tente de novo.");
  }
  const tipo = resp.headers.get("content-type") ?? "";
  if (!resp.ok || !/^image\/(png|jpeg)/.test(tipo) || bytes.length > TAMANHO_MAX_IMAGEM) {
    // nunca registrar a URL (tem a chave)
    console.error(`[croqui-mapa] Geoapify status=${resp.status} tipo=${tipo} bytes=${bytes.length}`);
    throw new ErroCroqui("O provedor do mapa estático recusou o pedido.");
  }
  return { bytes, tipo: tipo.startsWith("image/png") ? "image/png" : "image/jpeg" };
}

export function caminhoImagemValido(projetoId: string, caminho: string | null | undefined): caminho is string {
  return typeof caminho === "string" && new RegExp(`^${projetoId}/croqui/[0-9a-f-]{36}\\.(png|jpg)$`).test(caminho);
}

export async function lerImagemCroqui(
  supabase: ClienteSupabase,
  projetoId: string,
  caminho: string | null,
): Promise<{ bytes: Uint8Array; tipo: "image/png" | "image/jpeg" } | null> {
  if (!caminhoImagemValido(projetoId, caminho)) return null;
  const { data, error } = await supabase.storage.from(BUCKET_CROQUI).download(caminho);
  if (error || !data) return null;
  return { bytes: new Uint8Array(await data.arrayBuffer()), tipo: caminho.endsWith(".png") ? "image/png" : "image/jpeg" };
}

// ---------------------------------------------------------------------------
// Croqui pronto para o gerador da prancha
// ---------------------------------------------------------------------------

/** Na prévia e na emissão (60 s no total) a consulta é curta: a busca completa é a do botão "Buscar vias". */
const OVERPASS_NA_PRANCHA: OpcoesOverpass = { tentativasPorServidor: 1, timeoutMs: 8_000, orcamentoMs: 20_000 };

/**
 * Monta o croqui do documento da prancha. Nunca lança: o que não carregar vai
 * como ausente e o gerador lista isso nas faltas (a prévia sai, a emissão trava).
 */
export async function resolverCroqui(
  supabase: ClienteSupabase,
  projetoId: string,
  dados: DadosProjeto,
  ponto: { lat: number; lon: number } | null,
): Promise<CroquiPrancha | null> {
  if (!ponto) return null;
  const { modo, zoom, imagemPath, imagemRotacao } = dados.croqui;
  const base: CroquiPrancha = {
    modo,
    zoom,
    vias: null,
    imagemBase64: null,
    imagemTipo: null,
    imagemRotacao: modo === "imagem" ? imagemRotacao : null,
    credito: null,
  };
  try {
    if (modo === "desenho") {
      const { vias } = await obterVias(supabase, ponto.lat, ponto.lon, zoom, OVERPASS_NA_PRANCHA);
      return { ...base, vias: viasParaPrancha(vias, ponto.lat, ponto.lon, zoom), credito: CREDITO_OSM };
    }
    const img =
      modo === "satelite"
        ? await buscarSatelite(ponto.lat, ponto.lon, zoom)
        : modo === "mapa"
          ? await buscarMapaEstatico(ponto.lat, ponto.lon, zoom)
          : await lerImagemCroqui(supabase, projetoId, imagemPath);
    if (!img) return base;
    return {
      ...base,
      imagemBase64: Buffer.from(img.bytes).toString("base64"),
      imagemTipo: img.tipo,
      credito: modo === "satelite" ? CREDITO_GOOGLE : modo === "mapa" ? CREDITO_MAPA_ESTATICO : null,
    };
  } catch (e) {
    if (!(e instanceof ErroCroqui || e instanceof ErroOverpass)) console.error("Croqui: falha inesperada ao montar o mapa.", e);
    return base;
  }
}

/** Documento da prancha com o croqui já resolvido (prévia e emissão). */
export async function montarDocumentoComCroqui(
  supabase: ClienteSupabase,
  projetoId: string,
  codigo: string,
  revisao: string | null,
  dados: DadosProjeto,
): Promise<DocumentoPrancha> {
  const doc = montarDocumento(codigo, revisao, dados);
  const ponto = doc.latitude != null && doc.longitude != null ? { lat: doc.latitude, lon: doc.longitude } : null;
  return { ...doc, croqui: await resolverCroqui(supabase, projetoId, dados, ponto) };
}
