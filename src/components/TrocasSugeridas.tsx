"use client";

import { useMemo } from "react";
import { useApp } from "@/components/AppProvider";
import { Card } from "@/components/ui";
import { sugerirTrocas } from "@/lib/plan/sugerir-trocas";

/**
 * Card "Trocas que eu sugiro" no plano: exercícios com uma opção claramente melhor
 * (evidência, estabilidade, progressão de carga, academia). "Ver troca" abre a prévia;
 * nada muda sem "Confirmar troca". "Agora não" some com a sugestão.
 */
export function TrocasSugeridas({ hojeIso, onVer }: { hojeIso: string; onVer: (deId: string, paraId: string) => void }) {
  const { state, dispensarTrocaSugerida } = useApp();
  const sugestoes = useMemo(() => (hojeIso ? sugerirTrocas(state, hojeIso) : []), [state, hojeIso]);
  if (!sugestoes.length) return null;
  return (
    <Card className="mb-4">
      <p className="text-sm font-semibold">Trocas que eu sugiro</p>
      <p className="mb-3 text-xs text-muted">
        Opções do mesmo movimento e músculo, mais estáveis e mais fáceis de progredir carga. Você vê a prévia antes de mudar.
      </p>
      <div className="space-y-2" data-testid="trocas-sugeridas">
        {sugestoes.map((s) => (
          <div key={`${s.de.id}>${s.para.id}`} className="rounded-2xl border border-border bg-ink-900 px-4 py-3" data-testid="troca-sugerida">
            <p className="text-sm font-semibold text-bone-50">
              {s.de.nome} <span className="text-accent">→</span> {s.para.nome}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">{s.porque}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => onVer(s.de.id, s.para.id)}
                className="min-h-10 flex-1 rounded-xl bg-accent/15 px-3 text-sm font-semibold text-accent"
                data-testid="troca-sugerida-ver"
              >
                Ver troca
              </button>
              <button
                type="button"
                onClick={() => dispensarTrocaSugerida(s.de.id, s.para.id)}
                className="min-h-10 flex-1 rounded-xl bg-white/5 px-3 text-sm text-muted"
                data-testid="troca-sugerida-dispensar"
              >
                Agora não
              </button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
