"""Função serverless da Vercel (Python): prancha A1 do Projeto FV.

Recebe do backend Next.js (`app/api/projetos-fv/[id]/prancha/...`) a mesma
entrada do motor de cálculo e os dados do documento (código, revisão, data,
latitude/longitude). Calcula e desenha a prancha; devolve o PDF em base64, o
hash, o nome do arquivo e o resultado do cálculo usado no desenho. Não acessa o
Supabase nem a rede.

Protegido pelo segredo compartilhado `PROPOSAL_PDF_INTERNAL_SECRET`.
"""

from __future__ import annotations

import base64
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "_projeto_fv"))

from pydantic import ValidationError  # noqa: E402

from contrato import PedidoPrancha  # noqa: E402
from http_comum import HandlerJson, resumir_erros  # noqa: E402
from prancha import PranchaIndisponivel, gerar_prancha  # noqa: E402


class handler(HandlerJson):
    # O croqui pode trazer uma imagem (satélite ou enviada, até ~2,5 MB) em base64.
    # Abaixo do limite de 4,5 MB do corpo das funções da Vercel.
    MAX_BODY_BYTES = 4 * 1024 * 1024

    def do_POST(self) -> None:  # noqa: N802
        payload = self._ler_corpo_autenticado()
        if payload is None:
            return
        try:
            pedido = PedidoPrancha.model_validate(payload)
        except ValidationError as exc:
            self._send_json(422, {"sucesso": False, "erro": resumir_erros(exc, "Dados inválidos para a prancha"), "tipo": "validacao"})
            return

        try:
            p = gerar_prancha(pedido.entrada, pedido.documento)
        except PranchaIndisponivel as exc:
            self._send_json(422, {"sucesso": False, "erro": exc.mensagem, "tipo": exc.tipo})
            return
        except Exception as exc:  # nunca vaza detalhe interno/stack trace ao cliente
            print(f"Erro inesperado na prancha do projeto FV: {type(exc).__name__}", file=sys.stderr)
            self._send_json(500, {"sucesso": False, "erro": "Falha interna ao gerar a prancha.", "tipo": "interno"})
            return

        self._send_json(
            200,
            {
                "sucesso": True,
                "pdfBase64": base64.b64encode(p.pdf).decode("ascii"),
                "sha256": p.sha256,
                "tamanhoBytes": len(p.pdf),
                "folhas": p.folhas,
                "nomeArquivo": p.nome_arquivo,
                "versaoGerador": p.versao_gerador,
                "resultado": p.resultado,
                "faltasEmissao": p.faltas_emissao,
            },
        )
