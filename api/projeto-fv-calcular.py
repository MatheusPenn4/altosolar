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

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "_projeto_fv"))

from pydantic import ValidationError  # noqa: E402

from calculo import calcular  # noqa: E402
from contrato import EntradaCalculo  # noqa: E402
from http_comum import HandlerJson, resumir_erros  # noqa: E402


class handler(HandlerJson):
    def do_POST(self) -> None:  # noqa: N802
        payload = self._ler_corpo_autenticado()
        if payload is None:
            return
        entrada = payload.get("entrada")
        if not isinstance(entrada, dict):
            self._send_json(400, {"sucesso": False, "erro": "Campo 'entrada' ausente ou inválido.", "tipo": "validacao"})
            return

        try:
            resultado = calcular(EntradaCalculo.model_validate(entrada))
        except ValidationError as exc:
            self._send_json(422, {"sucesso": False, "erro": resumir_erros(exc, "Dados inválidos para o cálculo"), "tipo": "validacao"})
            return
        except Exception as exc:  # nunca vaza detalhe interno/stack trace ao cliente
            print(f"Erro inesperado no cálculo do projeto FV: {type(exc).__name__}", file=sys.stderr)
            self._send_json(500, {"sucesso": False, "erro": "Falha interna no cálculo.", "tipo": "interno"})
            return

        self._send_json(200, {"sucesso": True, "resultado": resultado})
