/**
 * Croqui de localização no servidor: vias do OpenStreetMap (Overpass + cache),
 * imagem de satélite (Google Static Maps, só com chave) e imagem enviada.
 * Só importar de Route Handlers. A chave do Google nunca sai daqui.
 */
import type { createClient } from "@/lib/supabase/server";
import {
  CREDITO_GOOGLE,
  CREDITO_OSM,
  MAPA_ALTURA_PX,
  MAPA_LARGURA_PX,
  consultaOverpass,
  distanciaM,
  lerRespostaOverpass,
  raioConsultaM,
  raioNecessarioM,
  viasParaPrancha,
} from "./croqui";
import { montarDocumento, type CroquiPrancha, type DocumentoPrancha, type ViaCroqui } from "./prancha";
import type { DadosProjeto } from "./schema";

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

export const BUCKET_CROQUI = "projetos-fv";
/** Imagem enviada: já reduzida no navegador; o limite cobre o envio ao gerador da prancha. */
export const TAMANHO_MAX_IMAGEM = 2_500_000;

/** Identifica o sistema para os servidores da Overpass (política de uso). */
const USER_AGENT = "AltoSolarPainel-ProjetoFV/1.0 (croqui de localizacao; 1 consulta por projeto)";
const OVERPASS_PADRAO = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

export class ErroCroqui extends Error {}

function servidoresOverpass(): string[] {
  const env = process.env.OVERPASS_URLS?.split(",").map((s) => s.trim()).filter(Boolean);
  return env && env.length ? env : OVERPASS_PADRAO;
}

/** Consulta a Overpass, tentando os servidores em ordem, dentro de ~45 s no total. */
export async function consultarOverpass(lat: number, lon: number, raioM: number): Promise<{ vias: ViaCroqui[]; fonte: string }> {
  const corpo = new URLSearchParams({ data: consultaOverpass(lat, lon, raioM) });
  const inicio = Date.now();
  const falhas: string[] = [];
  for (const url of servidoresOverpass()) {
    const restante = 45_000 - (Date.now() - inicio);
    if (restante < 5_000) break;
    const host = new URL(url).host;
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: corpo,
        signal: AbortSignal.timeout(Math.min(25_000, restante)),
        cache: "no-store",
      });
      if (!resp.ok) {
        falhas.push(`${host}: HTTP ${resp.status}`);
        continue;
      }
      const texto = await resp.text();
      let json: unknown;
      try {
        json = JSON.parse(texto);
      } catch {
        falhas.push(`${host}: resposta sem JSON`);
        continue;
      }
      return { vias: lerRespostaOverpass(json), fonte: host };
    } catch (e) {
      falhas.push(`${host}: ${e instanceof Error ? e.name : "falha"}`);
    }
  }
  console.error(`Croqui: Overpass indisponível (${falhas.join("; ")}).`);
  throw new ErroCroqui("Os servidores do OpenStreetMap (Overpass) não responderam. Tente de novo em alguns minutos ou use outra opção de croqui.");
}

export interface ViasCarregadas {
  vias: ViaCroqui[];
  consultadoEm: string;
  origem: "cache" | "overpass";
  raioM: number;
}

/** Vias do cache que cobrem a área do zoom pedido (sem acessar a Overpass). */
export async function viasEmCache(supabase: ClienteSupabase, lat: number, lon: number, zoom: number): Promise<ViasCarregadas | null> {
  const precisa = raioNecessarioM(zoom, lat);
  const janela = 0.05; // ~5 km
  const { data } = await supabase
    .from("pv_mapa_cache")
    .select("lat, lon, raio_m, vias, consultado_em")
    .gte("lat", lat - janela)
    .lte("lat", lat + janela)
    .gte("lon", lon - janela)
    .lte("lon", lon + janela)
    .order("consultado_em", { ascending: false })
    .limit(20);
  for (const linha of data ?? []) {
    if (distanciaM({ lat, lon }, linha) + precisa <= linha.raio_m) {
      return { vias: linha.vias as ViaCroqui[], consultadoEm: linha.consultado_em, origem: "cache", raioM: linha.raio_m };
    }
  }
  return null;
}

/** Vias para o ponto: do cache ou, se não houver (ou se pedido), uma consulta à Overpass guardada no cache. */
export async function obterVias(
  supabase: ClienteSupabase,
  lat: number,
  lon: number,
  zoom: number,
  forcar = false,
): Promise<ViasCarregadas> {
  if (!forcar) {
    const cache = await viasEmCache(supabase, lat, lon, zoom);
    if (cache) return cache;
  }
  const raioM = raioConsultaM(zoom, lat);
  const { vias, fonte } = await consultarOverpass(lat, lon, raioM);
  const consultadoEm = new Date().toISOString();
  const chave = `${lat.toFixed(5)},${lon.toFixed(5)},${raioM}`;
  const { error } = await supabase
    .from("pv_mapa_cache")
    .upsert({ chave, lat, lon, raio_m: raioM, vias, fonte, consultado_em: consultadoEm }, { onConflict: "chave" });
  if (error) console.error(`Croqui: cache das vias não gravado (${error.code ?? "erro"}).`);
  return { vias, consultadoEm, origem: "overpass", raioM };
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
      const { vias } = await obterVias(supabase, ponto.lat, ponto.lon, zoom);
      return { ...base, vias: viasParaPrancha(vias, ponto.lat, ponto.lon, zoom), credito: CREDITO_OSM };
    }
    const img = modo === "satelite" ? await buscarSatelite(ponto.lat, ponto.lon, zoom) : await lerImagemCroqui(supabase, projetoId, imagemPath);
    if (!img) return base;
    return {
      ...base,
      imagemBase64: Buffer.from(img.bytes).toString("base64"),
      imagemTipo: img.tipo,
      credito: modo === "satelite" ? CREDITO_GOOGLE : null,
    };
  } catch (e) {
    if (!(e instanceof ErroCroqui)) console.error("Croqui: falha inesperada ao montar o mapa.", e);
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
