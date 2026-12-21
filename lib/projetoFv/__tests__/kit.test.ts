import { describe, expect, it } from "vitest";
import { aplicarKit, aplicarKitSeNovo, lerKitProtecoes } from "../kit";
import { novoInversor, protecoesVazias } from "../schema";

const KIT = lerKitProtecoes({
  disjuntorCcVcc: 1000, dpsCcUcpvV: 1000, dpsCcInKa: 40, dpsCcImaxKa: 40,
  disjuntorCaKa: 3, dpsCaUcV: 275, dpsCaInKa: 20, dpsCaImaxKa: 40,
});

describe("kit padrão de proteções", () => {
  it("lê o jsonb e descarta valores inválidos", () => {
    expect(lerKitProtecoes({ dpsCcInKa: -1, dpsCaUcV: "x", extra: 9 })).toEqual({
      disjuntorCcVcc: null, dpsCcUcpvV: null, dpsCcInKa: null, dpsCcImaxKa: null,
      disjuntorCaKa: null, dpsCaUcV: null, dpsCaInKa: null, dpsCaImaxKa: null,
    });
    expect(lerKitProtecoes(null).dpsCaUcV).toBeNull();
  });

  it("preenche só os campos vazios e nunca disjuntores em A nem cabos", () => {
    const p = { ...protecoesVazias(), dpsCcInKa: 15 };
    const r = aplicarKit(p, KIT);
    expect(r.dpsCcInKa).toBe(15); // informado pelo usuário: mantém
    expect(r.dpsCaImaxKa).toBe(40);
    expect(r.disjuntorCaKa).toBe(3);
    expect(r.disjuntorCcA).toBeNull(); // calculado, não vem do kit
    expect(r.disjuntorCaA).toBeNull();
  });

  it("vale só para inversor novo", () => {
    const existente = novoInversor("existente");
    aplicarKitSeNovo(existente, KIT);
    expect(existente.protecoes).toEqual(protecoesVazias());
    const novo = novoInversor("novo");
    aplicarKitSeNovo(novo, KIT);
    expect(novo.protecoes.dpsCaUcV).toBe(275);
    aplicarKitSeNovo(novo, null);
    expect(novo.protecoes.dpsCaUcV).toBe(275);
  });
});
