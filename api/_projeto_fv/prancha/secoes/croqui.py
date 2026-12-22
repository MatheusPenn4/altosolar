"""Croqui de localização: vias do OpenStreetMap, imagem de satélite ou imagem enviada.

A área do croqui na folha (133 × 116 mm) mostra o mesmo que a prévia da aba
Croqui do painel: o mapa da tela tem 532 × 464 px (4 px por mm da folha) e usa
o mesmo zoom do Leaflet (Web Mercator). O ponto do padrão de entrada fica no
centro e o norte fica sempre para cima.

As vias chegam já recortadas e simplificadas pelo servidor Node (este código não
acessa a rede). Aqui só se projeta, desenha e posiciona os nomes.
"""

from __future__ import annotations

import base64
import io
import math
from dataclasses import dataclass

from reportlab.lib.colors import Color, HexColor, white
from PIL import Image
from reportlab.lib.utils import ImageReader

from contrato import CroquiPrancha, ViaCroqui
from prancha.base import C_GRY, C_INK, C_LGR, D
from prancha.modelo import Modelo

# Moldura do croqui na folha (mm). Espelho de `lib/projetoFv/croqui.ts`.
X0, Y0, X1, Y1 = 553.0, 262.0, 686.0, 378.0
LARGURA_MM, ALTURA_MM = X1 - X0, Y1 - Y0
PX_POR_MM = 4.0
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2

RAIO_TERRA = 6378137.0
M_POR_PX_Z0 = 2 * math.pi * RAIO_TERRA / 256

VERMELHO = HexColor("#C0392B")
FUNDO = HexColor("#EEF0EA")
CONTORNO = HexColor("#A9AEA4")
AGUA = HexColor("#9CC3E6")
AGUA_TXT = HexColor("#4A7FB0")
CREDITO_OSM = "© colaboradores do OpenStreetMap"

# Largura das vias: (largura real aproximada em m, mínimo na folha em mm), por classe.
# Quanto maior o zoom, mais as vias se aproximam da largura real (como na prancha de referência).
LARGURA_CLASSE: dict[str, tuple[float, float]] = {
    "motorway": (20, 2.6), "trunk": (18, 2.5), "primary": (14, 2.3), "secondary": (12, 2.0),
    "tertiary": (10, 1.7), "unclassified": (7, 1.3), "residential": (8, 1.3), "living_street": (6, 1.2),
    "road": (7, 1.2), "pedestrian": (5, 0.9), "service": (4, 0.8), "track": (4, 0.9),
}
LARGURA_MAX_MM = 7.5
ORDEM_CLASSE = ["track", "service", "pedestrian", "living_street", "road", "residential", "unclassified",
                "tertiary", "secondary", "primary", "trunk", "motorway"]
CLASSES_AGUA = {"rio": 0.9, "corrego": 0.45, "canal": 0.6}

Caixa = tuple[float, float, float, float]


def classe_base(classe: str) -> str:
    return classe.removesuffix("_link")


def m_por_mm(zoom: int) -> float:
    """Metros de Mercator por mm da folha."""
    return M_POR_PX_Z0 / 2**zoom * PX_POR_MM


def mercator(lat: float, lon: float) -> tuple[float, float]:
    lat = max(min(lat, 85.0), -85.0)
    return RAIO_TERRA * math.radians(lon), RAIO_TERRA * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


class Projecao:
    def __init__(self, lat: float, lon: float, zoom: int) -> None:
        self.cx, self.cy = mercator(lat, lon)
        self.escala = m_por_mm(zoom)
        # metros reais por mm (para a barra de escala e a largura das vias)
        self.m_real_por_mm = self.escala * math.cos(math.radians(lat))

    def __call__(self, lat: float, lon: float) -> tuple[float, float]:
        x, y = mercator(lat, lon)
        return CX + (x - self.cx) / self.escala, CY + (y - self.cy) / self.escala


def largura_via(classe: str, m_real_por_mm: float) -> float:
    real, minimo = LARGURA_CLASSE.get(classe_base(classe), (6, 1.1))
    return min(max(real / m_real_por_mm, minimo), LARGURA_MAX_MM)


# ---------------------------------------------------------------------------
# Rótulos
# ---------------------------------------------------------------------------


def _caixa_rotacionada(x: float, y: float, w: float, h: float, ang: float) -> list[tuple[float, float]]:
    """Cantos do retângulo w×h centrado em (x, y) e girado `ang` graus."""
    a = math.radians(ang)
    ca, sa = math.cos(a), math.sin(a)
    return [(x + px * ca - py * sa, y + px * sa + py * ca) for px, py in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]


def _eixos(pol: list[tuple[float, float]]) -> list[tuple[float, float]]:
    eixos = []
    for i in range(len(pol)):
        x1, y1 = pol[i]
        x2, y2 = pol[(i + 1) % len(pol)]
        eixos.append((-(y2 - y1), x2 - x1))
    return eixos


def poligonos_se_tocam(a: list[tuple[float, float]], b: list[tuple[float, float]]) -> bool:
    """Teorema do eixo separador (polígonos convexos)."""
    for ex, ey in _eixos(a) + _eixos(b):
        pa = [x * ex + y * ey for x, y in a]
        pb = [x * ex + y * ey for x, y in b]
        if max(pa) < min(pb) or max(pb) < min(pa):
            return False
    return True


def _ret(c: Caixa) -> list[tuple[float, float]]:
    return [(c[0], c[1]), (c[2], c[1]), (c[2], c[3]), (c[0], c[3])]


@dataclass
class Trecho:
    """Trecho quase reto de uma via, candidato a receber o nome."""

    x: float
    y: float
    comprimento: float
    angulo: float  # graus, já virado para ficar legível (-90..90)


def trechos_retos(pts: list[tuple[float, float]], tolerancia_graus: float = 14) -> list[Trecho]:
    """Agrupa segmentos consecutivos com direção parecida."""
    trechos: list[Trecho] = []
    i = 0
    n = len(pts)
    while i < n - 1:
        j = i + 1
        ang0 = math.degrees(math.atan2(pts[j][1] - pts[i][1], pts[j][0] - pts[i][0]))
        while j < n - 1:
            ang = math.degrees(math.atan2(pts[j + 1][1] - pts[j][1], pts[j + 1][0] - pts[j][0]))
            dif = (ang - ang0 + 180) % 360 - 180
            if abs(dif) > tolerancia_graus:
                break
            j += 1
        x1, y1 = pts[i]
        x2, y2 = pts[j]
        comp = math.hypot(x2 - x1, y2 - y1)
        if comp > 0:
            ang = math.degrees(math.atan2(y2 - y1, x2 - x1))
            if ang > 90:
                ang -= 180
            elif ang <= -90:
                ang += 180
            # trecho longo vira pedaços de ~35 mm: o nome pode se repetir ao longo da via
            partes = max(1, int(comp // 35))
            for k in range(partes):
                f = (k + 0.5) / partes
                trechos.append(Trecho(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, comp / partes, ang))
        i = j
    return trechos


def _dentro(pol: list[tuple[float, float]], caixa: Caixa, margem: float = 1.0) -> bool:
    return all(caixa[0] + margem <= x <= caixa[2] - margem and caixa[1] + margem <= y <= caixa[3] - margem for x, y in pol)


# ---------------------------------------------------------------------------
# Desenho
# ---------------------------------------------------------------------------


@dataclass
class ViaProjetada:
    via: ViaCroqui
    pts: list[tuple[float, float]]
    largura: float


def _desenhar_vias(d: D, vias: list[ViaProjetada]) -> None:
    c = d.c
    c.setLineCap(1)
    c.setLineJoin(1)
    agua = [v for v in vias if v.via.classe in CLASSES_AGUA]
    ruas = [v for v in vias if v.via.classe not in CLASSES_AGUA]
    for v in agua:
        _linha(c, v.pts, AGUA, v.largura)
    ruas.sort(key=lambda v: ORDEM_CLASSE.index(classe_base(v.via.classe)) if classe_base(v.via.classe) in ORDEM_CLASSE else 0)
    # Contorno de todas antes do miolo branco: os cruzamentos se fundem.
    for v in ruas:
        _linha(c, v.pts, CONTORNO, v.largura + 0.55)
    for v in ruas:
        _linha(c, v.pts, white, v.largura)
    c.setLineCap(0)
    c.setLineJoin(0)


def _linha(c, pts: list[tuple[float, float]], cor: Color, largura: float) -> None:
    c.setStrokeColor(cor)
    c.setLineWidth(largura)
    p = c.beginPath()
    p.moveTo(*pts[0])
    for x, y in pts[1:]:
        p.lineTo(x, y)
    c.drawPath(p, stroke=1, fill=0)


def _rotulos(d: D, vias: list[ViaProjetada], ocupadas: list[list[tuple[float, float]]]) -> None:
    """Nome ao longo de cada via (uma vez por nome; duas se a via for longa), sem sobrepor nada."""
    por_nome: dict[str, list[ViaProjetada]] = {}
    for v in vias:
        if v.via.nome:
            por_nome.setdefault(v.via.nome, []).append(v)

    def peso(nome: str) -> tuple[int, float]:
        vs = por_nome[nome]
        maior = max((ORDEM_CLASSE.index(classe_base(v.via.classe)) if classe_base(v.via.classe) in ORDEM_CLASSE else -1) for v in vs)
        return (-maior, -max(v.largura for v in vs))

    area = (X0, Y0, X1, Y1)
    for nome in sorted(por_nome, key=peso):
        vs = por_nome[nome]
        agua = vs[0].via.classe in CLASSES_AGUA
        larg = max(v.largura for v in vs)
        tam = 2.2 if larg >= 2.0 else 1.95
        fonte = "FI" if agua else ("FB" if larg >= 2.2 and not _cabe_dentro(larg, tam) else "F")
        cor = AGUA_TXT if agua else C_GRY
        w = d.tw(nome, tam, fonte)
        h = tam * 1.05
        candidatos: list[tuple[Trecho, float]] = []
        for v in vs:
            dentro = _cabe_dentro(v.largura, tam) and not agua
            desloc = 0.0 if dentro else v.largura / 2 + 0.9 + h / 2
            for t in trechos_retos(v.pts):
                if t.comprimento >= w + 3:
                    candidatos.append((t, desloc))
        # Trechos mais longos primeiro; entre iguais, o mais perto do centro.
        candidatos.sort(key=lambda tc: (-round(tc[0].comprimento / 8), math.hypot(tc[0].x - CX, tc[0].y - CY)))
        colocados: list[tuple[float, float]] = []
        # nome repetido só em via longa dentro da área visível
        visivel = sum(t.comprimento for t, _ in candidatos if X0 < t.x < X1 and Y0 < t.y < Y1)
        limite = 2 if visivel > 100 else 1
        for t, desloc in candidatos:
            if len(colocados) >= limite:
                break
            # o mesmo nome repetido fica longe do primeiro
            if any(math.dist((t.x, t.y), p) < 50 for p in colocados):
                continue
            a = math.radians(t.angulo)
            # deslocamento para o lado de cima da via (normal "para cima" do texto)
            x, y = t.x - math.sin(a) * desloc, t.y + math.cos(a) * desloc
            pol = _caixa_rotacionada(x, y, w + 0.8, h + 0.4, t.angulo)
            if not _dentro(pol, area, 1.5) or any(poligonos_se_tocam(pol, o) for o in ocupadas):
                continue
            # linha de base: centro do texto menos meia altura visual
            bx = x + math.sin(a) * tam * 0.34
            by = y - math.cos(a) * tam * 0.34
            d.text(bx, by, nome, tam, fonte, cor, "c", rot=t.angulo)
            ocupadas.append(pol)
            colocados.append((t.x, t.y))


def _cabe_dentro(largura: float, tam: float) -> bool:
    return largura >= tam * 1.15


def _marcador(d: D, x: float, y: float, rotulo: str) -> Caixa:
    """Alfinete com a ponta exatamente no ponto (x, y)."""
    d.circle(x, y + 6.3, 2.4, VERMELHO, 0.1, fill=VERMELHO)
    d.poligono([(x - 2.1, y + 5.2), (x + 2.1, y + 5.2), (x, y)], None, VERMELHO)
    d.circle(x, y + 6.3, 0.9, white, 0.1, fill=white)
    w = d.tw(rotulo, 2.2, "FB")
    # fundo claro atrás do rótulo para ler sobre as vias e o satélite
    d.rect(x + 4.4, y + 4.2, w + 1.2, 3.0, None, 0, fill=Color(1, 1, 1, alpha=0.8), r=0.5)
    d.text(x + 5, y + 5.4, rotulo, 2.2, "FB", VERMELHO)
    return (x - 2.6, y - 0.3, x + 5.6 + w, y + 9.0)


def _barra_escala(d: D, m_real_por_mm: float) -> Caixa:
    """Barra gráfica: o desenho está em escala (a folha diz 'sem escala' por ser só referência)."""
    alvo = 22 * m_real_por_mm
    passos = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000]
    metros = min(passos, key=lambda p: abs(p - alvo))
    comp = metros / m_real_por_mm
    x, y = X1 - 4 - comp, Y0 + 5.2
    d.rect(x - 1.5, y - 2.6, comp + 3, 7.4, None, 0, fill=Color(1, 1, 1, alpha=0.85), r=0.6)
    d.frect(x, y, comp / 2, 1.0, C_INK)
    d.rect(x, y, comp, 1.0, C_INK, 0.2)
    rot = f"{metros // 1000} km" if metros >= 1000 else f"{metros} m"
    d.text(x, y + 2.0, "0", 1.7, "F", C_INK, "c")
    d.text(x + comp, y + 2.0, rot, 1.7, "F", C_INK, "c")
    return (x - 1.5, y - 2.6, x + comp + 1.5, y + 4.8)


def _credito(d: D, texto: str) -> Caixa:
    w = d.tw(texto, 1.55, "F")
    x, y = X1 - 1.2 - w, Y0 + 1.1
    d.rect(x - 0.7, y - 0.7, w + 1.4, 2.4, None, 0, fill=Color(1, 1, 1, alpha=0.85))
    d.text(x, y, texto, 1.55, "F", C_GRY)
    return (x - 0.7, y - 0.7, X1, y + 1.7)


def _caixa_dados(d: D, m: Modelo) -> Caixa:
    uc = m.dados.uc
    linhas = [(f"{uc.titular} – UC {uc.numero_uc}", "FB", C_INK), m.endereco(), m.utm_txt()]
    if m.latlong_txt():
        linhas.append(m.latlong_txt())
    larg = min(max(d.tw(t[0] if isinstance(t, tuple) else t, 1.95, t[1] if isinstance(t, tuple) else "F") for t in linhas) + 3.2, 100)
    alt = 2.4 + 3.9 * len(linhas)
    x, y = X0 + 2, Y0 + 19
    d.rect(x, y, larg, alt, C_LGR, 0.25, fill=white)
    d.lines(x + 1.5, y + alt - 3.4, linhas, 1.95, 3.9, maxw=larg - 3)
    return (x, y, x + larg, y + alt)


def _imagem(d: D, croqui: CroquiPrancha) -> bool:
    if not croqui.imagem_base64:
        return False
    try:
        bruto = base64.b64decode(croqui.imagem_base64, validate=True)
        giro = croqui.imagem_rotacao if croqui.modo == "imagem" else 0
        if giro:
            # graus no sentido horário (PIL gira no anti-horário)
            pil = Image.open(io.BytesIO(bruto)).convert("RGB").rotate(-giro, expand=True)
            buf = io.BytesIO()
            pil.save(buf, "JPEG", quality=90)
            bruto = buf.getvalue()
        img = ImageReader(io.BytesIO(bruto))
        iw, ih = img.getSize()
    except Exception:  # noqa: BLE001 - imagem inválida vira falta, não erro 500
        return False
    # "cover": preenche a moldura e corta o excesso (centralizado)
    esc = max(LARGURA_MM / iw, ALTURA_MM / ih)
    w, h = iw * esc, ih * esc
    d.c.drawImage(img, CX - w / 2, CY - h / 2, w, h)
    return True


def _clip(d: D) -> None:
    p = d.c.beginPath()
    p.rect(X0, Y0, LARGURA_MM, ALTURA_MM)
    d.c.clipPath(p, stroke=0, fill=0)


def imagem_valida(cq: CroquiPrancha) -> bool:
    if not cq.imagem_base64:
        return False
    try:
        ImageReader(io.BytesIO(base64.b64decode(cq.imagem_base64, validate=True))).getSize()
    except Exception:  # noqa: BLE001
        return False
    return True


def falta_croqui(m: Modelo) -> str | None:
    """Por que o croqui não pode ir para uma revisão emitida (None = pode)."""
    cq = m.doc.croqui
    if m.doc.latitude is None or m.doc.longitude is None:
        return None  # já listado como falta das coordenadas UTM
    if cq is None:
        return "mapa não carregado"
    if cq.modo == "desenho" and cq.vias is None:
        return "vias não carregadas – busque de novo, use mapa estático ou envie imagem própria"
    if cq.modo == "desenho" and not cq.vias:
        return "nenhuma via mapeada nesta área – afaste o zoom, use mapa estático ou envie imagem própria"
    if cq.modo == "mapa" and not imagem_valida(cq):
        return "mapa estático não carregado – tente de novo ou envie imagem própria"
    if cq.modo == "satelite" and not imagem_valida(cq):
        return "imagem de satélite não carregada"
    if cq.modo == "imagem" and not imagem_valida(cq):
        return "envie a imagem do croqui"
    if cq.modo == "imagem" and cq.imagem_rotacao is None:
        return "confirme a orientação da imagem"
    return None


def croqui(d: D, m: Modelo) -> None:
    d.regiao = "croqui"
    cq = m.doc.croqui
    d.rect(X0, Y0, LARGURA_MM, ALTURA_MM, C_LGR, 0.3, fill=FUNDO)
    tem_ponto = m.doc.latitude is not None and m.doc.longitude is not None
    rotulo = f"UC {m.dados.uc.numero_uc}"

    ocupadas: list[list[tuple[float, float]]] = []
    aviso: str | None = None
    proj: Projecao | None = None
    vias: list[ViaProjetada] = []
    if not tem_ponto:
        aviso = "Sem coordenadas"
    elif cq is None:
        aviso = "Mapa não carregado"
    elif cq.modo == "desenho":
        if cq.vias is None:
            aviso = "Vias do OpenStreetMap não carregadas"
        else:
            proj = Projecao(m.doc.latitude, m.doc.longitude, cq.zoom)
            for v in cq.vias:
                pts = [proj(lat, lon) for lat, lon in v.pontos]
                larg = CLASSES_AGUA.get(v.classe) or largura_via(v.classe, proj.m_real_por_mm)
                vias.append(ViaProjetada(v, pts, larg))
            d.c.saveState()
            _clip(d)
            _desenhar_vias(d, vias)
            d.c.restoreState()
            if not vias:
                aviso = "Nenhuma via mapeada no OpenStreetMap nesta área"
    else:
        d.c.saveState()
        _clip(d)
        ok = _imagem(d, cq)
        d.c.restoreState()
        if not ok:
            aviso = "Imagem do croqui não carregada"
        elif cq.modo == "satelite":
            proj = Projecao(m.doc.latitude, m.doc.longitude, cq.zoom)

    # moldura por cima das vias e da imagem
    d.rect(X0, Y0, LARGURA_MM, ALTURA_MM, C_LGR, 0.3)

    # Elementos fixos (registrados como ocupados antes dos nomes das vias).
    ocupadas.append(_ret(_caixa_dados(d, m)))
    d.north(X0 + 9, Y1 - 17, 0.95)
    ocupadas.append(_ret((X0 + 4, Y1 - 22, X0 + 14, Y1 - 2)))
    if cq is not None and cq.credito:
        ocupadas.append(_ret(_credito(d, cq.credito)))
    if proj is not None:
        ocupadas.append(_ret(_barra_escala(d, proj.m_real_por_mm)))
    # Com a barra (desenho e satélite), a escala é gráfica; mapa estático e imagem própria saem sem escala.
    d.title(553, 384, "CROQUI DE LOCALIZAÇÃO", 3.8, "escala gráfica" if proj is not None else "sem escala")

    if aviso:
        d.text(CX, CY - 7, aviso, 2.0, "FI", C_GRY, "c")
    if tem_ponto and (cq is None or cq.modo != "imagem"):
        ocupadas.append(_ret(_marcador(d, CX, CY, rotulo)))
    if vias:
        _rotulos(d, vias, ocupadas)
