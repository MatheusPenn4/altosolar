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
 * Só vale quando o contorno do município não está disponível (ainda carregando
 * ou município fora da malha, como Boa Esperança do Norte).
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

// ---------------------------------------------------------------------------
// Contorno dos municípios (IBGE, malha de MT via geodata-br, domínio público)
// ---------------------------------------------------------------------------

/** Anéis do polígono de cada município, em [lon, lat]. */
export type ContornosMunicipios = Map<number, [number, number][][]>;

/**
 * Fora do município só gera alerta além desta distância da divisa: a malha é
 * simplificada (erro de algumas centenas de metros na linha de divisa).
 */
export const TOLERANCIA_DIVISA_KM = 1;

interface ContornoCodificado {
  municipios: { ibge: number; aneis: number[][] }[];
}

/** Decodifica o arquivo compacto (coordenadas em 1e-4 grau, em diferenças). */
export function decodificarContornos(json: ContornoCodificado): ContornosMunicipios {
  const mapa: ContornosMunicipios = new Map();
  for (const m of json.municipios) {
    mapa.set(
      m.ibge,
      m.aneis.map((flat) => {
        const anel: [number, number][] = [];
        let x = 0;
        let y = 0;
        for (let i = 0; i < flat.length; i += 2) {
          x += flat[i];
          y += flat[i + 1];
          anel.push([x / 1e4, y / 1e4]);
        }
        return anel;
      })
    );
  }
  return mapa;
}

let contornosCarregados: Promise<ContornosMunicipios> | null = null;

/** Carrega o contorno dos municípios sob demanda (arquivo separado, ~125 kB compactado). */
export function carregarContornosMunicipios(): Promise<ContornosMunicipios> {
  contornosCarregados ??= import("./dados/municipiosMTContorno.json").then((m) =>
    decodificarContornos((m.default ?? m) as unknown as ContornoCodificado)
  );
  return contornosCarregados;
}

function dentroDosAneis({ lat, lon }: LatLon, aneis: [number, number][][]): boolean {
  let dentro = false;
  for (const anel of aneis) {
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const [xi, yi] = anel[i];
      const [xj, yj] = anel[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
  }
  return dentro;
}

function distanciaDivisaKm({ lat, lon }: LatLon, aneis: [number, number][][]): number {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const ky = 110.574;
  let melhor = Infinity;
  for (const anel of aneis) {
    for (let i = 1; i < anel.length; i++) {
      const ax = (anel[i - 1][0] - lon) * kx;
      const ay = (anel[i - 1][1] - lat) * ky;
      const dx = (anel[i][0] - lon) * kx - ax;
      const dy = (anel[i][1] - lat) * ky - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2));
      melhor = Math.min(melhor, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return melhor;
}

/** Município (pela malha) que contém o ponto. */
export function municipioDoPonto(ponto: LatLon, contornos: ContornosMunicipios): MunicipioMT | null {
  for (const [ibge, aneis] of contornos) {
    if (dentroDosAneis(ponto, aneis)) return MUNICIPIOS_MT.find((m) => m.ibge === ibge) ?? null;
  }
  return null;
}

/**
 * @param contornos contorno dos municípios. Com ele, confere se o ponto cai no
 *   município informado; sem ele (ainda carregando) ou para município fora da
 *   malha (Boa Esperança do Norte), confere a distância até a sede.
 */
export function avaliarLocalizacao(
  fuso: number | null | undefined,
  este: number | null | undefined,
  norte: number | null | undefined,
  municipio: string | null | undefined,
  contornos?: ContornosMunicipios | null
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
    const aneis = contornos?.get(sede.ibge);
    if (aneis && contornos) {
      if (!dentroDosAneis(latLon, aneis)) {
        const divisa = distanciaDivisaKm(latLon, aneis);
        if (divisa > TOLERANCIA_DIVISA_KM) {
          const onde = municipioDoPonto(latLon, contornos);
          alertas.push({
            status: "atencao",
            mensagem: `Pelo contorno do IBGE, o ponto fica fora do município de ${sede.nome} (a ${divisa.toFixed(1).replace(".", ",")} km da divisa)${
              onde ? `, em ${onde.nome}` : ""
            }. Confira as coordenadas e o município da UC.`,
          });
        }
      }
    } else if (distanciaSedeKm > DISTANCIA_MAX_SEDE_KM) {
      const proximo = municipioMaisProximo(latLon);
      alertas.push({
        status: "atencao",
        mensagem: `O ponto está a ${Math.round(distanciaSedeKm)} km da sede de ${sede.nome}. A sede mais próxima é ${proximo.municipio.nome} (${Math.round(proximo.distanciaKm)} km). Confira as coordenadas e o município.`,
      });
    }
  }

  return { latLon, alertas, distanciaSedeKm };
}
