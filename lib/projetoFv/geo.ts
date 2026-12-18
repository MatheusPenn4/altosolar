/**
 * Localização do padrão de entrada: UTM SIRGAS 2000 (fusos 20, 21 e 22 Sul —
 * EPSG 31980/31981/31982) ↔ latitude/longitude, e validações de que o ponto
 * cai em Mato Grosso e perto do município informado.
 *
 * Esta conversão (proj4) serve à tela (exibir lat/long, arrastar o marcador).
 * O PDF usa a conversão do gerador Python (pyproj); um teste garante que as
 * duas coincidem nas coordenadas de referência.
 */
import proj4 from "proj4";
import contornoMT from "./dados/contornoMT.json";
import municipiosMT from "./dados/municipiosMT.json";

export type FusoUtm = 20 | 21 | 22;
export const FUSOS_MT: FusoUtm[] = [20, 21, 22];

const DEFINICOES: Record<FusoUtm, string> = {
  20: "+proj=utm +zone=20 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs",
  21: "+proj=utm +zone=21 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs",
  22: "+proj=utm +zone=22 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs",
};
const WGS84_GEOGRAFICO = "+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +no_defs";

export const EPSG_POR_FUSO: Record<FusoUtm, number> = { 20: 31980, 21: 31981, 22: 31982 };

export interface LatLon {
  lat: number;
  lon: number;
}

export function utmParaLatLon(fuso: FusoUtm, este: number, norte: number): LatLon {
  const [lon, lat] = proj4(DEFINICOES[fuso], WGS84_GEOGRAFICO, [este, norte]);
  return { lat, lon };
}

export function latLonParaUtm(fuso: FusoUtm, ponto: LatLon): { este: number; norte: number } {
  const [este, norte] = proj4(WGS84_GEOGRAFICO, DEFINICOES[fuso], [ponto.lon, ponto.lat]);
  return { este, norte };
}

/** Fuso UTM "natural" de uma longitude (cada fuso tem 6°; o 21 vai de −60° a −54°). */
export function fusoDaLongitude(lon: number): number {
  return Math.floor((lon + 180) / 6) + 1;
}

/** Ray casting no contorno oficial de MT (IBGE, simplificado). */
export function pontoDentroDeMT({ lat, lon }: LatLon): boolean {
  const anel = contornoMT as [number, number][];
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i];
    const [xj, yj] = anel[j];
    const cruza = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

export function distanciaKm(a: LatLon, b: LatLon): number {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface MunicipioMT {
  ibge: number;
  nome: string;
  lat: number;
  lon: number;
}

export const MUNICIPIOS_MT = municipiosMT as MunicipioMT[];

function normalizarNome(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function encontrarMunicipioMT(nome: string | null | undefined): MunicipioMT | null {
  if (!nome) return null;
  const alvo = normalizarNome(nome);
  return MUNICIPIOS_MT.find((m) => normalizarNome(m.nome) === alvo) ?? null;
}

export function municipioMaisProximo(ponto: LatLon): { municipio: MunicipioMT; distanciaKm: number } {
  let melhor = MUNICIPIOS_MT[0];
  let melhorDist = Infinity;
  for (const m of MUNICIPIOS_MT) {
    const d = distanciaKm(ponto, m);
    if (d < melhorDist) {
      melhor = m;
      melhorDist = d;
    }
  }
  return { municipio: melhor, distanciaKm: melhorDist };
}

/**
 * Distância máxima aceita (sem alerta) entre o ponto e a SEDE do município.
 * Municípios de MT são muito extensos (o ponto de referência da zona rural de
 * Barra do Bugres fica a ~55 km da sede), por isso o limite é largo; o alerta
 * existe para pegar coordenada de outro projeto ou fuso errado, que costumam
 * deslocar o ponto por centenas de km.
 */
export const DISTANCIA_MAX_SEDE_KM = 80;

export type StatusVerificacao = "ok" | "atencao" | "erro";

export interface AlertaLocalizacao {
  status: StatusVerificacao;
  mensagem: string;
}

export interface ResultadoLocalizacao {
  latLon: LatLon | null;
  alertas: AlertaLocalizacao[];
  distanciaSedeKm: number | null;
}

/** Faixas plausíveis de UTM em MT (evita converter lixo e mostrar um ponto no oceano). */
const ESTE_MIN = 100_000;
const ESTE_MAX = 900_000;
const NORTE_MIN = 7_800_000;
const NORTE_MAX = 9_100_000;

export function avaliarLocalizacao(
  fuso: number | null | undefined,
  este: number | null | undefined,
  norte: number | null | undefined,
  municipio: string | null | undefined
): ResultadoLocalizacao {
  const alertas: AlertaLocalizacao[] = [];
  if (fuso == null || este == null || norte == null) {
    return { latLon: null, alertas, distanciaSedeKm: null };
  }
  if (!FUSOS_MT.includes(fuso as FusoUtm)) {
    alertas.push({ status: "erro", mensagem: "Fuso UTM inválido para Mato Grosso (use 20, 21 ou 22)." });
    return { latLon: null, alertas, distanciaSedeKm: null };
  }
  if (este < ESTE_MIN || este > ESTE_MAX || norte < NORTE_MIN || norte > NORTE_MAX) {
    alertas.push({
      status: "erro",
      mensagem:
        "Coordenada UTM fora da faixa esperada para MT (E entre 100.000 e 900.000 m; N entre 7.800.000 e 9.100.000 m). Confira se E e N não estão trocados.",
    });
    return { latLon: null, alertas, distanciaSedeKm: null };
  }

  const latLon = utmParaLatLon(fuso as FusoUtm, este, norte);

  if (!pontoDentroDeMT(latLon)) {
    alertas.push({
      status: "atencao",
      mensagem: "O ponto convertido fica fora de Mato Grosso. Confira as coordenadas e o fuso.",
    });
  }

  const fusoNatural = fusoDaLongitude(latLon.lon);
  if (fusoNatural !== fuso && Math.abs(fusoNatural - fuso) === 1) {
    alertas.push({
      status: "atencao",
      mensagem: `A longitude convertida (${latLon.lon.toFixed(4)}°) pertence ao fuso ${fusoNatural}. Confira se o fuso ${fuso} está correto.`,
    });
  }

  let distanciaSedeKm: number | null = null;
  const sede = encontrarMunicipioMT(municipio);
  if (municipio && !sede) {
    alertas.push({
      status: "atencao",
      mensagem: `Município "${municipio}" não encontrado na lista de municípios de MT — não foi possível conferir a proximidade.`,
    });
  } else if (sede) {
    distanciaSedeKm = distanciaKm(latLon, sede);
    if (distanciaSedeKm > DISTANCIA_MAX_SEDE_KM) {
      const proximo = municipioMaisProximo(latLon);
      alertas.push({
        status: "atencao",
        mensagem: `O ponto está a ${Math.round(distanciaSedeKm)} km da sede de ${sede.nome}. A sede mais próxima é ${proximo.municipio.nome} (${Math.round(proximo.distanciaKm)} km). Confira as coordenadas e o município.`,
      });
    }
  }

  return { latLon, alertas, distanciaSedeKm };
}
