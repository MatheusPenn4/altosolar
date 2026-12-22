"""Partes comuns das funções HTTP do Projeto FV (autenticação, leitura do corpo, erros)."""

from __future__ import annotations

import hmac
import json
import os
from http.server import BaseHTTPRequestHandler
from typing import Any, Optional

from pydantic import ValidationError

MAX_ERROS_LISTADOS = 10


def resumir_erros(exc: ValidationError, prefixo: str) -> str:
    # Só caminho e motivo: nunca ecoa os valores recebidos.
    linhas = [
        f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}"
        for e in exc.errors(include_input=False, include_url=False)[:MAX_ERROS_LISTADOS]
    ]
    extra = exc.error_count() - len(linhas)
    if extra > 0:
        linhas.append(f"(+{extra} erro(s))")
    return f"{prefixo}: " + "; ".join(linhas)


class HandlerJson(BaseHTTPRequestHandler):
    MAX_BODY_BYTES = 1 * 1024 * 1024  # só JSON de formulário

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _ler_corpo_autenticado(self) -> Optional[dict[str, Any]]:
        """Confere o segredo interno e devolve o JSON do corpo; em falha já responde e devolve None."""
        segredo_esperado = os.environ.get("PROPOSAL_PDF_INTERNAL_SECRET")
        segredo_recebido = self.headers.get("X-Internal-Secret") or ""
        if not segredo_esperado or not hmac.compare_digest(segredo_recebido.encode(), segredo_esperado.encode()):
            self._send_json(401, {"sucesso": False, "erro": "Não autorizado.", "tipo": "auth"})
            return None
        content_length = int(self.headers.get("Content-Length", 0) or 0)
        if content_length <= 0:
            self._send_json(400, {"sucesso": False, "erro": "Corpo da requisição vazio.", "tipo": "validacao"})
            return None
        if content_length > self.MAX_BODY_BYTES:
            self._send_json(413, {"sucesso": False, "erro": "Payload excede o limite permitido.", "tipo": "validacao"})
            return None
        try:
            payload = json.loads(self.rfile.read(content_length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self._send_json(400, {"sucesso": False, "erro": "JSON inválido.", "tipo": "validacao"})
            return None
        if not isinstance(payload, dict):
            self._send_json(400, {"sucesso": False, "erro": "Corpo deve ser um objeto JSON.", "tipo": "validacao"})
            return None
        return payload

    def do_GET(self) -> None:  # noqa: N802
        self._send_json(405, {"sucesso": False, "erro": "Use POST.", "tipo": "metodo"})
