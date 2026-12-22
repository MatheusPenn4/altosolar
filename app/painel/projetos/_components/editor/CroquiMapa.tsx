"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as MapaLeaflet, Marker, LayerGroup, TileLayer } from "leaflet";
import "leaflet/dist/leaflet.css";
import { ImageUp, Loader2, Minus, Plus, RefreshCw, Search } from "lucide-react";
import { Button } from "@/app/painel/_components/ui/Button";
import { cn } from "@/lib/utils";
import {
  CROQUI_ALTURA_MM,
  CROQUI_LARGURA_MM,
  LARGURA_AGUA_MM,
  MAPA_ALTURA_PX,
  MAPA_LARGURA_PX,
  PX_POR_MM,
  larguraViaMm,
} from "@/lib/projetoFv/croqui";
import { latLonParaUtm, utmParaLatLon, type FusoUtm } from "@/lib/projetoFv/geo";
import { formatarNumeroBR } from "@/lib/projetoFv/numero";
import type { ViaCroqui } from "@/lib/projetoFv/prancha";
import { ZOOM_MAX, ZOOM_MIN, type DadosProjeto, type ModoCroqui, type RotacaoImagem } from "@/lib/projetoFv/schema";
import { CampoGrupo, Opcoes, Secao, type Alterar } from "./comuns";

const FUNDO = "#EEF0EA";
const CONTORNO = "#A9AEA4";
const AGUA = "#9CC3E6";
const ORDEM = [
  "track",
  "service",
  "pedestrian",
  "living_street",
  "road",
  "residential",
  "unclassified",
  "tertiary",
  "secondary",
  "primary",
  "trunk",
  "motorway",
];

/** Quadro com titular e coordenadas que a prancha põe no canto inferior esquerdo (mm, aproximado). */
const QUADRO = { esquerda: 2, base: 19, largura: 92, altura: 18 };

/** Rotação (graus, horário) que põe o norte para cima, conforme onde o norte está na imagem. */
const ORIENTACOES: { valor: RotacaoImagem; label: string }[] = [
  { valor: 0, label: "Para cima (sem girar)" },
  { valor: 90, label: "À esquerda (girar 90° ↻)" },
  { valor: 180, label: "Para baixo (girar 180°)" },
  { valor: 270, label: "À direita (girar 90° ↺)" },
];

const PINO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="28" viewBox="0 0 20 28"><path d="M10 27 L1.6 13.5 A9.6 9.6 0 1 1 18.4 13.5 Z" fill="#C0392B"/><circle cx="10" cy="9.6" r="3.6" fill="#fff"/></svg>';

interface EstadoVias {
  carregando: boolean;
  vias: ViaCroqui[] | null;
  consultadoEm: string | null;
  erro: string | null;
}

function ordemClasse(classe: string): number {
  const i = ORDEM.indexOf(classe.replace(/_link$/, ""));
  return i < 0 ? 0 : i;
}

/** Reduz a imagem no navegador (máx. 1600 px, JPEG) antes de enviar. */
async function reduzirImagem(arquivo: File): Promise<Blob> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error("Imagem inválida."));
      i.src = url;
    });
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * escala);
    canvas.height = Math.round(img.naturalHeight * escala);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Navegador sem suporte a imagens.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok, falha) =>
      canvas.toBlob((b) => (b ? ok(b) : falha(new Error("Falha ao preparar a imagem."))), "image/jpeg", 0.86),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CroquiMapa({
  projetoId,
  dados,
  alterar,
  sateliteDisponivel,
  somenteLeitura,
}: {
  projetoId: string;
  dados: DadosProjeto;
  alterar: Alterar;
  sateliteDisponivel: boolean;
  somenteLeitura: boolean;
}) {
  const { fuso, este, norte } = dados.localizacao;
  const { modo, zoom, imagemPath, imagemRotacao } = dados.croqui;
  const ponto = fuso != null && este != null && norte != null ? utmParaLatLon(fuso, este, norte) : null;
  const pontoValido = ponto != null && Number.isFinite(ponto.lat) && Number.isFinite(ponto.lon) && Math.abs(ponto.lat) < 85;
  const lat = pontoValido ? ponto.lat : null;
  const lon = pontoValido ? ponto.lon : null;

  const [vias, setVias] = useState<EstadoVias>({
    carregando: false,
    vias: null,
    consultadoEm: null,
    erro: null,
  });
  const [fundoOsm, setFundoOsm] = useState(false);
  const [pendente, setPendente] = useState<{ lat: number; lon: number } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erroImagem, setErroImagem] = useState<string | null>(null);
  const [erroSatelite, setErroSatelite] = useState(false);
  const [mapaPronto, setMapaPronto] = useState(0);

  const divMapa = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapaLeaflet | null>(null);
  const marcador = useRef<Marker | null>(null);
  const camadaVias = useRef<LayerGroup | null>(null);
  const camadaFundo = useRef<TileLayer | null>(null);
  const leaflet = useRef<typeof import("leaflet") | null>(null);

  const setZoom = useCallback(
    (z: number) => {
      const novo = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
      if (novo !== zoom) alterar((d) => void (d.croqui.zoom = novo));
    },
    [alterar, zoom],
  );

  // ---------- vias (cache; Overpass só quando pedido) ----------
  const carregarVias = useCallback(
    async (acao: "cache" | "buscar" | "forcar") => {
      if (lat == null || lon == null) return;
      setVias((v) => ({ ...v, carregando: true, erro: null }));
      const q = new URLSearchParams({
        lat: String(lat),
        lon: String(lon),
        zoom: String(zoom),
      });
      if (acao !== "cache") q.set(acao, "1");
      try {
        const resp = await fetch(`/api/projetos-fv/${projetoId}/croqui/vias?${q}`, { cache: "no-store" });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(json.erro ?? "Não foi possível carregar as vias.");
        setVias({
          carregando: false,
          vias: json.vias ?? null,
          consultadoEm: json.consultadoEm ?? null,
          erro: null,
        });
      } catch (e) {
        setVias((v) => ({
          ...v,
          carregando: false,
          erro: e instanceof Error ? e.message : "Falha ao carregar as vias.",
        }));
      }
    },
    [lat, lon, zoom, projetoId],
  );

  useEffect(() => {
    if (modo === "desenho") void carregarVias("cache");
  }, [modo, carregarVias]);

  // ---------- mapa Leaflet (modo desenho) ----------
  useEffect(() => {
    if (modo !== "desenho" || lat == null || lon == null || !divMapa.current) return;
    let cancelado = false;
    void (async () => {
      const L = leaflet.current ?? (await import("leaflet")).default;
      leaflet.current = L;
      if (cancelado || !divMapa.current) return;
      if (!mapa.current) {
        const m = L.map(divMapa.current, {
          center: [lat, lon],
          zoom,
          minZoom: ZOOM_MIN,
          maxZoom: ZOOM_MAX,
          zoomSnap: 1,
          // O croqui é sempre centrado no ponto: arrastar o mapa não muda a prancha.
          dragging: false,
          scrollWheelZoom: "center",
          doubleClickZoom: "center",
          touchZoom: "center",
          boxZoom: false,
          keyboard: false,
          zoomControl: false,
          attributionControl: true,
        });
        m.attributionControl.setPrefix(false);
        m.on("zoomend", () => setZoom(m.getZoom()));
        camadaVias.current = L.layerGroup().addTo(m);
        const icone = L.divIcon({
          html: PINO,
          className: "",
          iconSize: [20, 28],
          iconAnchor: [10, 27],
        });
        const mk = L.marker([lat, lon], {
          icon: icone,
          draggable: !somenteLeitura,
          autoPan: false,
          keyboard: false,
        }).addTo(m);
        mk.on("dragend", () => {
          const p = mk.getLatLng();
          setPendente({ lat: p.lat, lon: p.lng });
        });
        mapa.current = m;
        marcador.current = mk;
        setMapaPronto((n) => n + 1);
      }
      const m = mapa.current;
      if (m.getZoom() !== zoom || m.getCenter().distanceTo([lat, lon]) > 0.01) m.setView([lat, lon], zoom, { animate: false });
      marcador.current?.setLatLng([lat, lon]);
    })();
    return () => {
      cancelado = true;
    };
  }, [modo, lat, lon, zoom, somenteLeitura, setZoom]);

  // remove o mapa ao sair do modo desenho / desmontar
  useEffect(() => {
    if (modo === "desenho" && lat != null) return;
    mapa.current?.remove();
    mapa.current = null;
    marcador.current = null;
    camadaVias.current = null;
    camadaFundo.current = null;
  }, [modo, lat]);
  // troca de satélite → desenho: nova tentativa da imagem quando voltar
  useEffect(() => setErroSatelite(false), [modo, lat, lon, zoom]);
  useEffect(
    () => () => {
      mapa.current?.remove();
      mapa.current = null;
    },
    [],
  );

  // fundo do OpenStreetMap (só para se localizar; não vai para a prancha)
  useEffect(() => {
    const L = leaflet.current;
    const m = mapa.current;
    if (!L || !m) return;
    if (fundoOsm && !camadaFundo.current) {
      camadaFundo.current = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        opacity: 0.55,
        attribution: "© colaboradores do OpenStreetMap",
      }).addTo(m);
    } else if (!fundoOsm && camadaFundo.current) {
      camadaFundo.current.remove();
      camadaFundo.current = null;
    }
  }, [fundoOsm, mapaPronto]);

  // desenha as vias como na prancha
  useEffect(() => {
    const L = leaflet.current;
    const grupo = camadaVias.current;
    if (!L || !grupo || lat == null) return;
    grupo.clearLayers();
    const lista = [...(vias.vias ?? [])];
    const agua = lista.filter((v) => v.classe in LARGURA_AGUA_MM);
    const ruas = lista.filter((v) => !(v.classe in LARGURA_AGUA_MM)).sort((a, b) => ordemClasse(a.classe) - ordemClasse(b.classe));
    const px = (v: ViaCroqui) => larguraViaMm(v.classe, zoom, lat) * PX_POR_MM;
    const pts = (v: ViaCroqui) => v.pontos.map(([a, b]) => [a, b] as [number, number]);
    for (const v of agua)
      L.polyline(pts(v), {
        color: AGUA,
        weight: px(v),
        interactive: false,
      }).addTo(grupo);
    for (const v of ruas)
      L.polyline(pts(v), {
        color: CONTORNO,
        weight: px(v) + 0.55 * PX_POR_MM,
        interactive: false,
        lineCap: "round",
      }).addTo(grupo);
    for (const v of ruas)
      L.polyline(pts(v), {
        color: "#fff",
        weight: px(v),
        interactive: false,
        lineCap: "round",
      })
        .bindTooltip(v.nome ?? "", { sticky: true })
        .addTo(grupo);
  }, [vias, zoom, lat, mapaPronto]);

  // ---------- ações ----------
  function confirmarPonto() {
    if (!pendente || fuso == null) return;
    const utm = latLonParaUtm(fuso as FusoUtm, pendente);
    alterar((d) => {
      d.localizacao.este = Math.round(utm.este * 100) / 100;
      d.localizacao.norte = Math.round(utm.norte * 100) / 100;
    });
    setPendente(null);
  }

  function desfazerPonto() {
    setPendente(null);
    if (lat != null && lon != null) marcador.current?.setLatLng([lat, lon]);
  }

  async function enviarImagem(arquivo: File | undefined) {
    if (!arquivo) return;
    setErroImagem(null);
    if (!/^image\/(png|jpeg)$/.test(arquivo.type)) {
      setErroImagem("Use uma imagem PNG ou JPEG (por exemplo, um print do mapa).");
      return;
    }
    setEnviando(true);
    try {
      const blob = await reduzirImagem(arquivo);
      const form = new FormData();
      form.set("arquivo", blob, "croqui.jpg");
      if (imagemPath) form.set("anterior", imagemPath);
      const resp = await fetch(`/api/projetos-fv/${projetoId}/croqui/imagem`, {
        method: "POST",
        body: form,
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.erro ?? "Não foi possível enviar a imagem.");
      alterar((d) => {
        d.croqui.imagemPath = json.caminho;
        d.croqui.modo = "imagem";
        // imagem nova: a orientação precisa ser confirmada de novo
        d.croqui.imagemRotacao = null;
      });
    } catch (e) {
      setErroImagem(e instanceof Error ? e.message : "Não foi possível enviar a imagem.");
    } finally {
      setEnviando(false);
    }
  }

  const opcoesModo: {
    valor: ModoCroqui;
    label: string;
    desabilitado?: boolean;
  }[] = [
    { valor: "desenho", label: "Desenho (OpenStreetMap)" },
    ...(sateliteDisponivel ? [{ valor: "satelite" as const, label: "Imagem de satélite" }] : []),
    { valor: "imagem", label: "Imagem própria" },
  ];

  const utmPendente = pendente && fuso != null ? latLonParaUtm(fuso as FusoUtm, pendente) : null;
  const dataConsulta = vias.consultadoEm
    ? new Date(vias.consultadoEm).toLocaleDateString("pt-BR", {
        timeZone: "America/Cuiaba",
      })
    : null;
  const qs =
    lat != null && lon != null
      ? new URLSearchParams({
          lat: String(lat),
          lon: String(lon),
          zoom: String(zoom),
        })
      : null;

  return (
    <Secao
      titulo="Croqui de localização"
      descricao="O que aparece aqui é a área que vai para a prancha, com o ponto no centro e o norte para cima."
    >
      {lat == null || lon == null ? (
        <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">Informe as coordenadas UTM acima para ver o mapa.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <CampoGrupo label="Como o croqui sai na prancha">
            <Opcoes
              valor={modo}
              onValor={(v) => !somenteLeitura && alterar((d) => void (d.croqui.modo = v))}
              opcoes={opcoesModo.map((o) => ({
                ...o,
                desabilitado: o.desabilitado || somenteLeitura,
              }))}
            />
          </CampoGrupo>

          <div className="flex flex-wrap items-start gap-4">
            <div
              className="relative shrink-0 overflow-hidden rounded border border-slate-300"
              style={{
                width: MAPA_LARGURA_PX,
                height: MAPA_ALTURA_PX,
                background: FUNDO,
              }}
            >
              {modo === "desenho" && (
                <div ref={divMapa} data-testid="croqui-mapa" className="absolute inset-0" style={{ background: FUNDO }} />
              )}
              {modo === "satelite" && qs && (
                <>
                  {!erroSatelite ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={qs.toString()}
                      src={`/api/projetos-fv/${projetoId}/croqui/satelite?${qs}`}
                      alt="Imagem de satélite da área do croqui"
                      className="absolute inset-0 h-full w-full object-cover"
                      onError={() => setErroSatelite(true)}
                    />
                  ) : (
                    <p className="absolute inset-x-6 top-1/3 text-center text-sm text-slate-600">
                      Não foi possível carregar a imagem de satélite.
                    </p>
                  )}
                  <span
                    className="pointer-events-none absolute left-1/2 top-1/2"
                    style={{ transform: "translate(-10px, -27px)" }}
                    dangerouslySetInnerHTML={{ __html: PINO }}
                  />
                </>
              )}
              {modo === "imagem" &&
                (imagemPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/projetos-fv/${projetoId}/croqui/imagem?caminho=${encodeURIComponent(imagemPath)}`}
                    alt="Imagem enviada para o croqui"
                    data-testid="croqui-imagem"
                    className="absolute left-1/2 top-1/2 max-w-none object-cover"
                    // girada como na prancha: preenche a área depois do giro
                    style={(() => {
                      const deitada = imagemRotacao === 90 || imagemRotacao === 270;
                      return {
                        width: deitada ? MAPA_ALTURA_PX : MAPA_LARGURA_PX,
                        height: deitada ? MAPA_LARGURA_PX : MAPA_ALTURA_PX,
                        transform: `translate(-50%, -50%) rotate(${imagemRotacao ?? 0}deg)`,
                      };
                    })()}
                  />
                ) : (
                  <p className="absolute inset-x-6 top-1/3 text-center text-sm text-slate-600">Nenhuma imagem enviada ainda.</p>
                ))}
              {/* quadro que a prancha põe por cima do mapa */}
              <div
                className="pointer-events-none absolute z-[500] flex items-center justify-center border border-dashed border-slate-400 bg-white/70 text-[11px] text-slate-500"
                style={{
                  left: QUADRO.esquerda * PX_POR_MM,
                  bottom: QUADRO.base * PX_POR_MM,
                  width: QUADRO.largura * PX_POR_MM,
                  height: QUADRO.altura * PX_POR_MM,
                }}
              >
                quadro com titular, endereço e coordenadas
              </div>
              {(modo === "desenho" || modo === "satelite") && (
                <div className="absolute right-2 top-2 z-[600] flex flex-col overflow-hidden rounded border border-slate-300 bg-white text-slate-700 shadow-sm">
                  <button
                    type="button"
                    aria-label="Aproximar"
                    className="p-1.5 hover:bg-slate-100 disabled:opacity-40"
                    disabled={zoom >= ZOOM_MAX || somenteLeitura}
                    onClick={() => setZoom(zoom + 1)}
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Afastar"
                    className="border-t border-slate-200 p-1.5 hover:bg-slate-100 disabled:opacity-40"
                    disabled={zoom <= ZOOM_MIN || somenteLeitura}
                    onClick={() => setZoom(zoom - 1)}
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex min-w-[16rem] flex-1 flex-col gap-3 text-sm text-slate-700">
              {(modo === "desenho" || modo === "satelite") && (
                <p>
                  Zoom <strong data-testid="croqui-zoom">{zoom}</strong> · a área tem cerca de{" "}
                  {formatarNumeroBR((CROQUI_LARGURA_MM * 156543.034 * Math.cos((lat * Math.PI) / 180) * PX_POR_MM) / 2 ** zoom / 1000, 1)}{" "}
                  km de largura.
                </p>
              )}

              {modo === "desenho" && (
                <>
                  {pendente && utmPendente ? (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2" data-testid="croqui-confirmar-ponto">
                      <p>
                        Mover o ponto para <strong>E {formatarNumeroBR(utmPendente.este, 2)} m</strong> ·{" "}
                        <strong>N {formatarNumeroBR(utmPendente.norte, 2)} m</strong> (fuso {fuso} S)?
                      </p>
                      <p className="mt-1 text-xs text-slate-600">As coordenadas do projeto (e da prancha) passam a ser estas.</p>
                      <div className="mt-2 flex gap-2">
                        <Button onClick={confirmarPonto}>Confirmar</Button>
                        <Button variant="ghost" onClick={desfazerPonto}>
                          Desfazer
                        </Button>
                      </div>
                    </div>
                  ) : (
                    !somenteLeitura && <p className="text-slate-500">Arraste o marcador para ajustar o ponto do padrão de entrada.</p>
                  )}

                  {vias.carregando ? (
                    <p className="flex items-center gap-2 text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" /> Carregando vias…
                    </p>
                  ) : vias.vias == null ? (
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p>As vias desta área ainda não foram buscadas no OpenStreetMap.</p>
                      <Button className="mt-2" variant="secondary" onClick={() => void carregarVias("buscar")} disabled={somenteLeitura}>
                        <Search className="h-4 w-4" /> Buscar vias
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {vias.vias.length === 0 && (
                        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
                          O OpenStreetMap não tem vias mapeadas nesta área. Em zona rural, use a imagem de satélite ou envie uma imagem
                          própria.
                        </p>
                      )}
                      <p className="text-xs text-slate-500">
                        Vias do OpenStreetMap
                        {dataConsulta ? ` consultadas em ${dataConsulta}` : ""}. Os nomes são posicionados na prancha.
                      </p>
                      <button
                        type="button"
                        className="inline-flex w-fit items-center gap-1 text-xs text-brand-blue hover:underline disabled:opacity-50"
                        onClick={() => void carregarVias("forcar")}
                        disabled={somenteLeitura}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Buscar de novo (se o mapa mudou)
                      </button>
                    </div>
                  )}
                  {vias.erro && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">{vias.erro}</p>}

                  <label className="flex items-center gap-2 text-slate-600">
                    <input type="checkbox" checked={fundoOsm} onChange={(e) => setFundoOsm(e.target.checked)} />
                    Mostrar o mapa do OpenStreetMap ao fundo (só na tela, para se localizar)
                  </label>
                </>
              )}

              {modo === "satelite" && (
                <p className="text-slate-500">
                  Imagem do Google na mesma área. O crédito do Google sai na prancha. Para ajustar o ponto, use o modo Desenho.
                </p>
              )}

              {modo === "imagem" && (
                <div className="flex flex-col gap-2">
                  <p className="text-slate-500">
                    Envie um print do mapa (PNG ou JPEG). Depois, diga onde está o norte na imagem. Ela preenche a área do croqui (as bordas
                    que sobrarem são cortadas, como na tela ao lado). Sem escala conhecida, o croqui sai como “sem escala”.
                  </p>
                  <label
                    className={cn(
                      "inline-flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 hover:bg-slate-50",
                      (enviando || somenteLeitura) && "pointer-events-none opacity-50",
                    )}
                  >
                    {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4" />}
                    {imagemPath ? "Trocar imagem" : "Enviar imagem"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      data-testid="croqui-upload"
                      onChange={(e) => {
                        void enviarImagem(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {imagemPath && (
                    <div
                      data-testid="croqui-orientacao"
                      className={cn("rounded-lg border px-3 py-2", imagemRotacao == null ? "border-amber-300 bg-amber-50" : "border-slate-200")}
                    >
                      <p className="mb-2 font-medium text-slate-700">Onde está o norte na imagem?</p>
                      <Opcoes
                        valor={imagemRotacao}
                        onValor={(v) => !somenteLeitura && alterar((d) => void (d.croqui.imagemRotacao = v))}
                        opcoes={ORIENTACOES.map((o) => ({ ...o, desabilitado: somenteLeitura }))}
                        obrigatorio
                      />
                      <p className="mt-2 text-xs text-slate-500">
                        {imagemRotacao == null
                          ? "Sem esta confirmação a prévia funciona, mas a emissão fica travada."
                          : imagemRotacao === 0
                            ? "A imagem está com o norte para cima."
                            : `A imagem é girada ${imagemRotacao === 270 ? "90° no sentido anti-horário" : `${imagemRotacao}° no sentido horário`} para o norte ficar para cima.`}
                      </p>
                    </div>
                  )}
                  {erroImagem && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">{erroImagem}</p>}
                </div>
              )}
              <p className="text-xs text-slate-400">
                Área do croqui na prancha: {CROQUI_LARGURA_MM} × {CROQUI_ALTURA_MM} mm.
              </p>
            </div>
          </div>
        </div>
      )}
    </Secao>
  );
}
