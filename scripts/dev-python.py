"""Servidor local das funções Python, só para desenvolvimento.

`next dev` não executa as funções Python da pasta api/ (na Vercel elas rodam
sozinhas). Este servidor atende as mesmas rotas localmente:

    npm run dev:python          # http://127.0.0.1:3001

e o Next.js passa a usá-lo com, no .env.local:

    PROJETO_FV_PY_URL=http://127.0.0.1:3001

Usa o PROPOSAL_PDF_INTERNAL_SECRET do .env.local. Nunca usar em produção.
"""

from __future__ import annotations

import importlib.util
import os
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
FUNCOES = {
    "/api/projeto-fv-calcular": RAIZ / "api" / "projeto-fv-calcular.py",
    "/api/projeto-fv-gerar-pdf": RAIZ / "api" / "projeto-fv-gerar-pdf.py",
    "/api/gerar-proposta-pdf": RAIZ / "api" / "gerar-proposta-pdf.py",
}


def carregar_env_local() -> None:
    arquivo = RAIZ / ".env.local"
    if not arquivo.exists():
        return
    for linha in arquivo.read_text(encoding="utf-8").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        nome, valor = linha.split("=", 1)
        os.environ.setdefault(nome.strip(), valor.strip().strip('"').strip("'"))


def carregar_handler(caminho: Path):
    spec = importlib.util.spec_from_file_location(caminho.stem.replace("-", "_"), caminho)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)  # type: ignore[union-attr]
    return modulo.handler


def main() -> None:
    carregar_env_local()
    handlers = {rota: carregar_handler(arq) for rota, arq in FUNCOES.items()}
    base = next(iter(handlers.values()))

    class Roteador(base):  # type: ignore[misc, valid-type]
        def _rotear(self, metodo: str) -> None:
            alvo = handlers.get(self.path.split("?")[0])
            if alvo is None:
                self._send_json(404, {"sucesso": False, "erro": "Rota não encontrada.", "tipo": "metodo"})
                return
            # Cada função é um BaseHTTPRequestHandler: troca a classe e atende.
            self.__class__ = alvo
            getattr(self, metodo)()

        def do_POST(self) -> None:  # noqa: N802
            self._rotear("do_POST")

        def do_GET(self) -> None:  # noqa: N802
            self._rotear("do_GET")

    porta = int(os.environ.get("DEV_PYTHON_PORT", "3001"))
    servidor = ThreadingHTTPServer(("127.0.0.1", porta), Roteador)
    print(f"Funções Python em http://127.0.0.1:{porta} ({', '.join(FUNCOES)})", file=sys.stderr)
    servidor.serve_forever()


if __name__ == "__main__":
    main()
