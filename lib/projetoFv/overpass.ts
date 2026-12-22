/**
 * Consulta à Overpass (OpenStreetMap) com vários servidores e nova tentativa.
 * Usado pelo servidor e, como reserva, pelo navegador (a Overpass aceita CORS).
 * Sem nada de Node nem segredo aqui.
 */
import { consultaOverpass, lerRespostaOverpass, recortarNoRaio } from "./croqui";
import type { ViaCroqui } from "./prancha";

export const SERVIDORES_OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
export const HOSTS_OVERPASS = SERVIDORES_OVERPASS.map((u) => new URL(u).host);

export interface TentativaOverpass {
  servidor: string;
  tentativa: number;
  /** null = não houve resposta (tempo esgotado, conexão recusada…). */
  status: number | null;
  tempoMs: number;
  /** null = deu certo. */
  erro: string | null;
}

export class ErroOverpass extends Error {
  constructor(readonly tentativas: TentativaOverpass[]) {
    super("Os servidores do OpenStreetMap (Overpass) não responderam.");
  }
}

export interface OpcoesOverpass {
  urls?: string[];
  tentativasPorServidor?: number;
  timeoutMs?: number;
  /** Tempo total, somando tudo. */
  orcamentoMs?: number;
  esperaMs?: number;
  cabecalhos?: Record<string, string>;
  registrar?: (t: TentativaOverpass) => void;
}

/** Texto curto, em uma linha, para o log. */
function resumir(texto: string): string {
  return texto.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

/**
 * Lê a resposta. A Overpass às vezes responde HTTP 200 com uma página de erro ou
 * com `remark: "runtime error…"` e a lista vazia: isso é falha, não "área sem vias".
 */
export function interpretarOverpass(texto: string): { vias: ViaCroqui[] } | { erro: string } {
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    const motivo = /Error[^:]*:\s*(.+)/i.exec(resumirLongo(texto))?.[1];
    return { erro: `resposta sem JSON: ${resumir(motivo ?? texto)}` };
  }
  const aviso = (json as { remark?: unknown })?.remark;
  if (typeof aviso === "string" && /error|timed out|out of memory/i.test(aviso)) return { erro: resumir(aviso) };
  try {
    return { vias: lerRespostaOverpass(json) };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "resposta inesperada" };
  }
}

function resumirLongo(texto: string): string {
  return texto.slice(0, 5000).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

/** Recusa que não melhora repetindo na hora: insistir só aumenta o risco de bloqueio do IP. */
function recusaDefinitiva(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408;
}

export async function consultarOverpass(
  lat: number,
  lon: number,
  raioM: number,
  opcoes: OpcoesOverpass = {},
): Promise<{ vias: ViaCroqui[]; servidor: string; tentativas: TentativaOverpass[] }> {
  const {
    urls = SERVIDORES_OVERPASS,
    tentativasPorServidor = 2,
    timeoutMs = 25_000,
    orcamentoMs = 160_000,
    esperaMs = 1_500,
    cabecalhos = {},
    registrar = () => {},
  } = opcoes;
  const corpo = new URLSearchParams({ data: consultaOverpass(lat, lon, raioM) }).toString();
  const inicio = Date.now();
  const tentativas: TentativaOverpass[] = [];

  for (const url of urls) {
    const servidor = new URL(url).host;
    for (let n = 1; n <= tentativasPorServidor; n++) {
      if (n > 1) await new Promise((ok) => setTimeout(ok, esperaMs));
      const restante = orcamentoMs - (Date.now() - inicio);
      if (restante < 1_000) throw new ErroOverpass(tentativas);
      const comeco = Date.now();
      let status: number | null = null;
      let erro: string | null = null;
      let vias: ViaCroqui[] | null = null;
      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", ...cabecalhos },
          body: corpo,
          signal: AbortSignal.timeout(Math.min(timeoutMs, restante)),
          cache: "no-store",
        });
        status = resp.status;
        const texto = await resp.text();
        if (!resp.ok) {
          erro = resumir(texto) || "sem detalhe";
        } else {
          const lido = interpretarOverpass(texto);
          if ("erro" in lido) erro = lido.erro;
          else vias = recortarNoRaio(lido.vias, lat, lon, raioM);
        }
      } catch (e) {
        if (e instanceof Error && e.name === "TimeoutError") erro = "tempo esgotado";
        else {
          const causa = e instanceof Error ? (e.cause as { code?: string } | undefined)?.code : undefined;
          erro = `sem conexão (${causa ?? (e instanceof Error ? e.message : "falha")})`;
        }
      }
      const t: TentativaOverpass = { servidor, tentativa: n, status, tempoMs: Date.now() - comeco, erro };
      tentativas.push(t);
      registrar(t);
      if (vias) return { vias, servidor, tentativas };
      if (status != null && recusaDefinitiva(status)) break;
    }
  }
  throw new ErroOverpass(tentativas);
}
