"""UTM SIRGAS 2000 (fusos Sul) → latitude/longitude, sem dependências externas.

Transversa de Mercator inversa no elipsoide GRS80 (Snyder, "Map Projections –
A Working Manual", eq. 8-12 a 8-25). Erro abaixo de 1 mm na faixa do fuso,
igual ao proj4 usado na tela (um teste confere os dois nas coordenadas reais).
"""

from __future__ import annotations

import math

_A = 6_378_137.0
_F = 1 / 298.257222101  # GRS80
_E2 = _F * (2 - _F)
_EP2 = _E2 / (1 - _E2)
_K0 = 0.9996
_FALSO_ESTE = 500_000.0
_FALSO_NORTE_SUL = 10_000_000.0

# Distância máxima aceita entre a lat/long do documento e o ponto da UTM.
TOLERANCIA_COORDENADAS_M = 10.0


def utm_para_latlon(fuso: int, este: float, norte: float) -> tuple[float, float]:
    """(lat, lon) em graus decimais de um ponto UTM do hemisfério Sul."""
    x = este - _FALSO_ESTE
    y = norte - _FALSO_NORTE_SUL
    lon0 = math.radians((fuso - 1) * 6 - 180 + 3)

    m = y / _K0
    mu = m / (_A * (1 - _E2 / 4 - 3 * _E2**2 / 64 - 5 * _E2**3 / 256))
    e1 = (1 - math.sqrt(1 - _E2)) / (1 + math.sqrt(1 - _E2))
    fi1 = (mu + (3 * e1 / 2 - 27 * e1**3 / 32) * math.sin(2 * mu)
           + (21 * e1**2 / 16 - 55 * e1**4 / 32) * math.sin(4 * mu)
           + (151 * e1**3 / 96) * math.sin(6 * mu)
           + (1097 * e1**4 / 512) * math.sin(8 * mu))

    sen, cos, tan = math.sin(fi1), math.cos(fi1), math.tan(fi1)
    c1 = _EP2 * cos**2
    t1 = tan**2
    n1 = _A / math.sqrt(1 - _E2 * sen**2)
    r1 = _A * (1 - _E2) / (1 - _E2 * sen**2) ** 1.5
    d = x / (n1 * _K0)

    lat = fi1 - (n1 * tan / r1) * (
        d**2 / 2
        - (5 + 3 * t1 + 10 * c1 - 4 * c1**2 - 9 * _EP2) * d**4 / 24
        + (61 + 90 * t1 + 298 * c1 + 45 * t1**2 - 252 * _EP2 - 3 * c1**2) * d**6 / 720
    )
    lon = lon0 + (
        d
        - (1 + 2 * t1 + c1) * d**3 / 6
        + (5 - 2 * c1 + 28 * t1 - 3 * c1**2 + 8 * _EP2 + 24 * t1**2) * d**5 / 120
    ) / cos
    return math.degrees(lat), math.degrees(lon)


def distancia_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Distância (m) entre dois pontos (lat, lon), pela fórmula de haversine."""
    r = 6_371_000.0
    f1, f2 = math.radians(a[0]), math.radians(b[0])
    df = f2 - f1
    dl = math.radians(b[1] - a[1])
    h = math.sin(df / 2) ** 2 + math.cos(f1) * math.cos(f2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))
