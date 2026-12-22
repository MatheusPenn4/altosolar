/**
 * Croqui de localização: geometria compartilhada entre a tela (Leaflet) e a prancha.
 *
 * A área do croqui na folha tem 133 × 116 mm. O mapa da aba Croqui tem
 * 532 × 464 px (4 px por mm) e usa o mesmo zoom (Web Mercator), então a prancha
 * mostra exatamente a área vista na tela, com o ponto da UC no centro.
 * Espelho de `api/_projeto_fv/prancha/secoes/croqui.py`.
 */
import type { ViaCroqui } from "./prancha";
import { ZOOM_MAX, ZOOM_MIN, ZOOM_PADRAO } from "./schema";

export const CROQUI_LARGURA_MM = 133;
export const CROQUI_ALTURA_MM = 116;
export const PX_POR_MM = 4;
export const MAPA_LARGURA_PX = CROQUI_LARGURA_MM * PX_POR_MM;
export const MAPA_ALTURA_PX = CROQUI_ALTURA_MM * PX_POR_MM;

export const CREDITO_OSM = "© colaboradores do OpenStreetMap";
export const CREDITO_GOOGLE = "Imagem: Google";
/** Exigido pela Geoapify no plano gratuito. */
export const CREDITO_MAPA_ESTATICO = "Powered by Geoapify | © OpenMapTiles © OpenStreetMap contributors";

const RAIO_TERRA = 6378137;
const M_POR_PX_Z0 = (2 * Math.PI * RAIO_TERRA) / 256;

export function mercator(lat: number, lon: number): [number, number] {
  const la = Math.max(Math.min(lat, 85), -85);
  return [RAIO_TERRA * ((lon * Math.PI) / 180), RAIO_TERRA * Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360))];
}

export function mercatorInverso(x: number, y: number): [number, number] {
  const lat = (2 * Math.atan(Math.exp(y / RAIO_TERRA)) - Math.PI / 2) * (180 / Math.PI);
  return [lat, (x / RAIO_TERRA) * (180 / Math.PI)];
}

/** Metros de Mercator por mm da folha. */
export function mPorMm(zoom: number): number {
  return (M_POR_PX_Z0 / 2 ** zoom) * PX_POR_MM;
}

/** Raio (m reais) que cobre a moldura inteira com o ponto no centro, com folga, em centenas de metros. */
export function raioNecessarioM(zoom: number, lat: number): number {
  const meiaDiagonalMm = Math.hypot(CROQUI_LARGURA_MM, CROQUI_ALTURA_MM) / 2;
  const m = meiaDiagonalMm * mPorMm(zoom) * Math.cos((lat * Math.PI) / 180) * 1.1;
  return Math.ceil(m / 100) * 100;
}

/** Raio da consulta: no mínimo o do zoom padrão (~900 m em Cuiabá), para uma busca servir aos zooms 16, 17 e 18. */
export function raioConsultaM(zoom: number, lat: number): number {
  return raioNecessarioM(Math.min(zoom, ZOOM_PADRAO), lat);
}

/** Cantos (graus) da área que a tela e a prancha mostram, com o ponto no centro. */
export function cantosDoMapa(lat: number, lon: number, zoom: number): { sul: number; oeste: number; norte: number; leste: number } {
  const [x, y] = mercator(lat, lon);
  const mx = (CROQUI_LARGURA_MM / 2) * mPorMm(zoom);
  const my = (CROQUI_ALTURA_MM / 2) * mPorMm(zoom);
  const [sul, oeste] = mercatorInverso(x - mx, y - my);
  const [norte, leste] = mercatorInverso(x + mx, y + my);
  return { sul, oeste, norte, leste };
}

export function zoomValido(z: unknown): number | null {
  const n = Number(z);
  return Number.isInteger(n) && n >= ZOOM_MIN && n <= ZOOM_MAX ? n : null;
}

/** Distância aproximada em metros (suficiente para decidir se o cache cobre a área). */
export function distanciaM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const kx = 111_320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * 110_574);
}

// ---------------------------------------------------------------------------
// Overpass
// ---------------------------------------------------------------------------

const CLASSES_VIA = [
  "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
  "living_street", "service", "track", "road", "pedestrian",
];
const CLASSES_AGUA: Record<string, string> = { river: "rio", stream: "corrego", canal: "canal" };

/** Classes aceitas nas vias já convertidas (highway=* ou curso d'água). */
export function classeValida(classe: string): boolean {
  return CLASSES_VIA.includes(classeBase(classe)) || Object.values(CLASSES_AGUA).includes(classe);
}

/** Retângulo (graus) que contém o círculo de raio `raioM`. */
export function caixaDoRaio(lat: number, lon: number, raioM: number): { sul: number; oeste: number; norte: number; leste: number } {
  const dLat = raioM / 110_574;
  const dLon = raioM / (111_320 * Math.cos((lat * Math.PI) / 180));
  return { sul: lat - dLat, oeste: lon - dLon, norte: lat + dLat, leste: lon + dLon };
}

/** Só vias e cursos d'água da caixa: etiquetas e geometria, sem os nós. A caixa é mais leve que `around`. */
export function consultaOverpass(lat: number, lon: number, raioM: number): string {
  const c = caixaDoRaio(lat, lon, raioM);
  const caixa = [c.sul, c.oeste, c.norte, c.leste].map((v) => v.toFixed(6)).join(",");
  return (
    `[out:json][timeout:25][bbox:${caixa}];(` +
    `way["highway"~"^(${CLASSES_VIA.join("|")})(_link)?$"];` +
    `way["waterway"~"^(${Object.keys(CLASSES_AGUA).join("|")})$"];` +
    `);out tags geom;`
  );
}

/** Corta as vias na área consultada: uma rodovia longa não precisa ir inteira para o cache. */
export function recortarNoRaio(vias: ViaCroqui[], lat: number, lon: number, raioM: number): ViaCroqui[] {
  const c = caixaDoRaio(lat, lon, raioM);
  return vias.flatMap((v) =>
    recortarPolilinha(v.pontos as Pt[], c.sul, c.oeste, c.norte, c.leste).map((p) => ({
      classe: v.classe,
      nome: v.nome,
      pontos: p.map(([la, lo]) => [arred(la), arred(lo)]),
    })),
  );
}

/** Nome que vai no mapa: a sigla da rodovia (MT-339, BR-070) ou o nome da via. */
export function rotuloVia(tags: Record<string, string>): string | null {
  const ref = (tags.ref ?? "").split(";")[0].trim();
  const sigla = /^([A-Z]{2})[\s-]?(\d{2,3})$/i.exec(ref);
  if (sigla && tags.highway) return `${sigla[1].toUpperCase()}-${sigla[2]}`;
  const nome = (tags.name ?? "").trim();
  return nome || null;
}

interface ElementoOverpass {
  type?: string;
  tags?: Record<string, string>;
  geometry?: ({ lat: number; lon: number } | null)[];
}

/** Converte a resposta da Overpass em vias simples (classe, nome, pontos [lat, lon]). */
export function lerRespostaOverpass(json: unknown): ViaCroqui[] {
  const elementos = (json as { elements?: unknown })?.elements;
  if (!Array.isArray(elementos)) throw new Error("Resposta da Overpass sem a lista de elementos.");
  const vias: ViaCroqui[] = [];
  for (const el of elementos as ElementoOverpass[]) {
    if (el?.type !== "way" || !el.tags || !Array.isArray(el.geometry)) continue;
    const highway = el.tags.highway;
    const classe = highway ? highway : CLASSES_AGUA[el.tags.waterway ?? ""];
    if (!classe) continue;
    const pontos = el.geometry
      .filter((g): g is { lat: number; lon: number } => g != null && Number.isFinite(g.lat) && Number.isFinite(g.lon))
      .map((g) => [arred(g.lat), arred(g.lon)]);
    if (pontos.length < 2) continue;
    vias.push({ classe, nome: rotuloVia(el.tags), pontos });
  }
  return vias;
}

function arred(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

// ---------------------------------------------------------------------------
// Preparação para a prancha: recorte na moldura e simplificação
// ---------------------------------------------------------------------------

type Pt = [number, number];

/** Classes que só aparecem com zoom alto (em zoom baixo viram ruído). */
const ZOOM_MIN_CLASSE: Record<string, number> = { service: 16, pedestrian: 16 };

function classeBase(classe: string): string {
  return classe.replace(/_link$/, "");
}

/** Recorte de segmento (Liang–Barsky). */
function recortarSegmento(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number): [Pt, Pt] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const testes: [number, number][] = [
    [-dx, a[0] - x0],
    [dx, x1 - a[0]],
    [-dy, a[1] - y0],
    [dy, y1 - a[1]],
  ];
  for (const [p, q] of testes) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ];
}

/** Recorta uma polilinha num retângulo, devolvendo os pedaços que ficam dentro. */
export function recortarPolilinha(pts: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[][] {
  const pedacos: Pt[][] = [];
  let atual: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = recortarSegmento(pts[i], pts[i + 1], x0, y0, x1, y1);
    if (!seg) {
      if (atual.length > 1) pedacos.push(atual);
      atual = [];
      continue;
    }
    const [a, b] = seg;
    const ultimo = atual[atual.length - 1];
    if (!ultimo || Math.hypot(ultimo[0] - a[0], ultimo[1] - a[1]) > 1e-9) {
      if (atual.length > 1) pedacos.push(atual);
      atual = [a];
    }
    atual.push(b);
    // saiu do retângulo no fim deste segmento: fecha o pedaço
    if (b[0] !== pts[i + 1][0] || b[1] !== pts[i + 1][1]) {
      if (atual.length > 1) pedacos.push(atual);
      atual = [];
    }
  }
  if (atual.length > 1) pedacos.push(atual);
  return pedacos;
}

/** Douglas–Peucker. */
export function simplificar(pts: Pt[], tolerancia: number): Pt[] {
  if (pts.length <= 2) return pts;
  const manter = new Array<boolean>(pts.length).fill(false);
  manter[0] = manter[pts.length - 1] = true;
  const pilha: [number, number][] = [[0, pts.length - 1]];
  while (pilha.length) {
    const [i, j] = pilha.pop()!;
    const [ax, ay] = pts[i];
    const [bx, by] = pts[j];
    const comp = Math.hypot(bx - ax, by - ay);
    let maior = -1;
    let idx = -1;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = pts[k];
      const d = comp === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / comp;
      if (d > maior) {
        maior = d;
        idx = k;
      }
    }
    if (maior > tolerancia && idx > 0) {
      manter[idx] = true;
      pilha.push([i, idx], [idx, j]);
    }
  }
  return pts.filter((_, k) => manter[k]);
}

/**
 * Vias que vão para a prancha: só o que aparece na moldura (com 6 mm de folga),
 * simplificado a 0,1 mm da folha e sem as classes pequenas em zoom baixo.
 */
export function viasParaPrancha(vias: ViaCroqui[], lat: number, lon: number, zoom: number): ViaCroqui[] {
  const [cx, cy] = mercator(lat, lon);
  const esc = mPorMm(zoom);
  const folga = 6;
  const mx = CROQUI_LARGURA_MM / 2 + folga;
  const my = CROQUI_ALTURA_MM / 2 + folga;
  const saida: ViaCroqui[] = [];
  for (const via of vias) {
    const minimo = ZOOM_MIN_CLASSE[classeBase(via.classe)];
    if (minimo != null && zoom < minimo) continue;
    const mm: Pt[] = via.pontos.map(([la, lo]) => {
      const [x, y] = mercator(la, lo);
      return [(x - cx) / esc, (y - cy) / esc];
    });
    for (const pedaco of recortarPolilinha(mm, -mx, -my, mx, my)) {
      const simples = simplificar(pedaco, 0.1);
      const comprimento = simples.reduce((s, p, k) => (k ? s + Math.hypot(p[0] - simples[k - 1][0], p[1] - simples[k - 1][1]) : 0), 0);
      if (comprimento < 0.5) continue;
      saida.push({
        classe: via.classe,
        nome: via.nome,
        pontos: simples.map(([x, y]) => {
          const [la, lo] = mercatorInverso(cx + x * esc, cy + y * esc);
          return [arred(la), arred(lo)];
        }),
      });
    }
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Largura das vias (mesma regra do gerador da prancha)
// ---------------------------------------------------------------------------

/** (largura real aproximada em m, mínimo na folha em mm), por classe. */
const LARGURA_CLASSE: Record<string, [number, number]> = {
  motorway: [20, 2.6], trunk: [18, 2.5], primary: [14, 2.3], secondary: [12, 2.0],
  tertiary: [10, 1.7], unclassified: [7, 1.3], residential: [8, 1.3], living_street: [6, 1.2],
  road: [7, 1.2], pedestrian: [5, 0.9], service: [4, 0.8], track: [4, 0.9],
};
export const LARGURA_AGUA_MM: Record<string, number> = { rio: 0.9, corrego: 0.45, canal: 0.6 };
const LARGURA_MAX_MM = 7.5;

export function larguraViaMm(classe: string, zoom: number, lat: number): number {
  if (classe in LARGURA_AGUA_MM) return LARGURA_AGUA_MM[classe];
  const [real, minimo] = LARGURA_CLASSE[classeBase(classe)] ?? [6, 1.1];
  const mRealPorMm = mPorMm(zoom) * Math.cos((lat * Math.PI) / 180);
  return Math.min(Math.max(real / mRealPorMm, minimo), LARGURA_MAX_MM);
}
