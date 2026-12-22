"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatarNumeroBR, lerNumeroBR } from "@/lib/projetoFv/numero";
import { Input } from "./Field";

/**
 * Campo numérico em padrão brasileiro (vírgula decimal). Aceita colar
 * valores de datasheet em inglês ("42.38"); ao sair do campo reformata em
 * pt-BR para o usuário ver como o número foi entendido (ver lib/projetoFv/numero.ts).
 */
export function NumeroInput({
  valor,
  onValor,
  unidade,
  className,
  destacarVazio,
  inteiro,
  positivo,
  ...props
}: {
  valor: number | null | undefined;
  onValor: (v: number | null) => void;
  unidade?: string;
  /** Realça o campo vazio (pendência). */
  destacarVazio?: boolean;
  /** Só aceita número inteiro (ex.: quantidade de módulos). */
  inteiro?: boolean;
  /** Só aceita número maior que zero. */
  positivo?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [texto, setTexto] = useState(formatarNumeroBR(valor, 6));
  const [invalido, setInvalido] = useState<string | null>(null);
  const focado = useRef(false);

  useEffect(() => {
    if (!focado.current) {
      setTexto(formatarNumeroBR(valor, 6));
      setInvalido(null);
    }
  }, [valor]);

  function problema(lido: number | null, t: string): string | null {
    if (t.trim() === "") return null;
    if (lido === null) return "Número inválido.";
    if (inteiro && !Number.isInteger(lido)) return "Use um número inteiro.";
    if (positivo && lido <= 0) return "Use um número maior que zero.";
    return null;
  }

  const vazio = valor == null && texto.trim() === "";

  return (
    <div className="relative">
      <Input
        {...props}
        inputMode="decimal"
        autoComplete="off"
        value={texto}
        error={invalido !== null}
        className={cn(
          unidade && "pr-12",
          destacarVazio && vazio && !props.disabled && "border-amber-400 bg-amber-50/60",
          className
        )}
        onFocus={(e) => {
          focado.current = true;
          props.onFocus?.(e);
        }}
        onChange={(e) => {
          const t = e.target.value;
          setTexto(t);
          const lido = lerNumeroBR(t);
          const erro = problema(lido, t);
          setInvalido(erro);
          if (!erro) onValor(lido);
        }}
        onBlur={(e) => {
          focado.current = false;
          const lido = lerNumeroBR(texto);
          if (lido !== null && !problema(lido, texto)) {
            setTexto(formatarNumeroBR(lido, 6));
            setInvalido(null);
          }
          props.onBlur?.(e);
        }}
      />
      {unidade && (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-slate-400">{unidade}</span>
      )}
      {invalido && <p className="mt-1 text-xs font-medium text-red-600">{invalido}</p>}
    </div>
  );
}
