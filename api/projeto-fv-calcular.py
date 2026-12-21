"""Função serverless da Vercel (Python): motor de cálculo do Projeto FV.

Recebe do backend Next.js (`app/api/projetos-fv/[id]/verificar/route.ts`) os
dados do projeto e a cópia dos dados técnicos dos equipamentos usados, e
devolve o resultado do cálculo (valores, sugestões e verificações). Não acessa
o Supabase: quem lê e grava no banco é o Node.

Cálculo 100 % determinístico (`_projeto_fv/calculo`): a mesma entrada sempre
gera a mesma saída. Protegido pelo mesmo segredo compartilhado do gerador de
propostas (`PROPOSAL_PDF_INTERNAL_SECRET`), porque uma função Python roda fora
do middleware/sessão do Next.js.
"""

from __future__ import annotations

import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "_projeto_fv"))

from pydantic import ValidationError  # noqa: E402

from calculo import calcular  # noqa: E402
from contrato import EntradaCalculo  # noqa: E402

MAX_BODY_BYTES = 1 * 1024 * 1024  # só JSON de formulário
MAX_ERROS_LISTADOS = 10


def _resumir_erros(exc: ValidationError) -> str:
    # Só caminho e motivo: nunca ecoa os valores recebidos.
    linhas = [
        f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}"
        for e in exc.errors(include_input=False, include_url=False)[:MAX_ERROS_LISTADOS]
    ]
    extra = exc.error_count() - len(linhas)
    if extra > 0:
        linhas.append(f"(+{extra} erro(s))")
    return "Dados inválidos para o cálculo: " + "; ".join(linhas)


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        segredo_esperado = os.environ.get("PROPOSAL_PDF_INTERNAL_SECRET")
        segredo_recebido = self.headers.get("X-Internal-Secret") or ""
        if not segredo_esperado or not hmac.compare_digest(segredo_recebido.encode(), segredo_esperado.encode()):
            self._send_json(401, {"sucesso": False, "erro": "Não autorizado.", "tipo": "auth"})
            return

        content_length = int(self.headers.get("Content-Length", 0) or 0)
        if content_length <= 0:
            self._send_json(400, {"sucesso": False, "erro": "Corpo da requisição vazio.", "tipo": "validacao"})
            return
        if content_length > MAX_BODY_BYTES:
            self._send_json(413, {"sucesso": False, "erro": "Payload excede o limite permitido.", "tipo": "validacao"})
            return

        try:
            payload = json.loads(self.rfile.read(content_length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self._send_json(400, {"sucesso": False, "erro": "JSON inválido.", "tipo": "validacao"})
            return

        entrada = payload.get("entrada") if isinstance(payload, dict) else None
        if not isinstance(entrada, dict):
            self._send_json(400, {"sucesso": False, "erro": "Campo 'entrada' ausente ou inválido.", "tipo": "validacao"})
            return

        try:
            resultado = calcular(EntradaCalculo.model_validate(entrada))
        except ValidationError as exc:
            self._send_json(422, {"sucesso": False, "erro": _resumir_erros(exc), "tipo": "validacao"})
            return
        except Exception as exc:  # nunca vaza detalhe interno/stack trace ao cliente
            print(f"Erro inesperado no cálculo do projeto FV: {type(exc).__name__}", file=sys.stderr)
            self._send_json(500, {"sucesso": False, "erro": "Falha interna no cálculo.", "tipo": "interno"})
            return

        self._send_json(200, {"sucesso": True, "resultado": resultado})

    def do_GET(self) -> None:  # noqa: N802
        self._send_json(405, {"sucesso": False, "erro": "Use POST.", "tipo": "metodo"})
