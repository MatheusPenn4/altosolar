/**
 * Números digitados em padrão brasileiro nos formulários do projeto FV.
 *
 * Regra de leitura (o usuário pode colar valores de datasheets em inglês):
 *   - com vírgula: vírgula é decimal e pontos são separadores de milhar
 *     ("427.807,56" → 427807.56; "0,0216" → 0.0216)
 *   - sem vírgula e com mais de um ponto: todos são milhar ("8.272.098")
 *   - sem vírgula e com um ponto seguido de exatamente 3 dígitos: milhar
 *     ("605.330" → 605330; "1.500" → 1500)
 *   - sem vírgula e com um ponto seguido de 1, 2 ou 4+ dígitos: decimal
 *     ("42.38" → 42.38; "13.5" → 13.5)
 * Ao sair do campo o valor é reformatado em pt-BR, então o usuário sempre vê
 * como o número foi interpretado.
 */
export function lerNumeroBR(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, "").replace(/−/g, "-");
  if (limpo === "" || limpo === "-") return null;
  if (!/^-?[\d.,]+$/.test(limpo)) return null;

  let normalizado: string;
  if (limpo.includes(",")) {
    if (limpo.indexOf(",") !== limpo.lastIndexOf(",")) return null;
    normalizado = limpo.replace(/\./g, "").replace(",", ".");
  } else {
    const pontos = limpo.split(".").length - 1;
    if (pontos === 0) normalizado = limpo;
    else if (pontos > 1) normalizado = limpo.replace(/\./g, "");
    else {
      const depois = limpo.split(".")[1];
      normalizado = depois.length === 3 ? limpo.replace(".", "") : limpo;
    }
  }

  const valor = Number(normalizado);
  return Number.isFinite(valor) ? valor : null;
}

export function formatarNumeroBR(valor: number | null | undefined, casasMax = 4): string {
  if (valor == null || !Number.isFinite(valor)) return "";
  return valor.toLocaleString("pt-BR", { maximumFractionDigits: casasMax, useGrouping: true });
}

/** Formata com casas fixas — para exibição de resultados (ex.: "405,3 V"). */
export function formatarFixoBR(valor: number, casas: number): string {
  return valor.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
