import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OpcoesGerarJSON } from "../provedores/tipos";
import fixture from "@/lib/gemini/fixtures/belenergy-referencia.json";

const gerarJSON = vi.hoisted(() => vi.fn());
vi.mock("../provedores/gemini", () => ({ adaptadorGemini: { provider: "google_gemini", gerarJSON } }));
vi.mock("../credenciais", () => ({
  listarConfiguracoesDisponiveis: async () =>
    ["a", "b"].map((id, i) => ({ id, nome: id, provider: "google_gemini", modelo: `modelo-${id}`, apiKey: "x", prioridade: i })),
}));

import { analisarOrcamentoPdf } from "../documentos/orcamento";

const consulta = { select: () => consulta, eq: () => consulta, maybeSingle: async () => ({ data: null }), insert: async () => ({ error: null }), update: () => ({ eq: async () => ({ error: null }) }) };
const supabase = { from: () => consulta } as unknown as SupabaseClient;

afterEach(() => vi.useRealTimers());

describe("analisarOrcamentoPdf", () => {
  it("primeiro modelo trava 45 s e o reserva leva 38 s: a leitura dá certo (com 60 s de rota, falhava)", async () => {
    vi.useFakeTimers();
    gerarJSON.mockImplementation(
      ({ modelo, timeoutMs }: OpcoesGerarJSON) =>
        new Promise((ok, falha) => {
          const duracao = modelo === "modelo-a" ? Infinity : 38_000;
          if (duracao <= timeoutMs) setTimeout(() => ok({ texto: JSON.stringify(fixture) }), duracao);
          else setTimeout(() => falha(new Error("This operation was aborted")), timeoutMs);
        })
    );
    const promessa = analisarOrcamentoPdf(supabase, Buffer.from("%PDF-"), "u");
    await vi.advanceTimersByTimeAsync(110_000);
    const r = await promessa;
    expect(r.sucesso).toBe(true);
    expect(r.modelo).toBe("modelo-b");
    expect(r.duracaoMs).toBeLessThan(105_000);
  });
});
