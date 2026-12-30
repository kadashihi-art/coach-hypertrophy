/**
 * Quando tocar cada aviso do descanso, a partir do tempo que falta. Puro (testado no smoke:sons).
 * - "aviso": dois toques suaves aos 10 s (só em descanso de 30 s ou mais), pra ir se posicionando.
 * - "tick": bipes aos 3, 2 e 1 s, subindo de tom.
 * - "fim": sino forte no zero.
 */
import type { PrefSom } from "./preferencias";

export type TipoAviso = "aviso" | "tick" | "fim";
export type Aviso = { tipo: TipoAviso; /** ms a partir de agora */ emMs: number; /** 3, 2, 1 nos ticks */ n?: number };

export const AVISO_ANTES_S = 10;
export const CONTAGEM_S = 3;
export const DESCANSO_MIN_AVISO_S = 30;

export function avisosDoDescanso(
  restanteMs: number,
  totalSeg: number,
  pref: Pick<PrefSom, "contagem">,
): Aviso[] {
  if (restanteMs <= 0) return [];
  const out: Aviso[] = [];
  if (pref.contagem) {
    const aviso = restanteMs - AVISO_ANTES_S * 1000;
    // Margem de 300 ms: começar o descanso já com 10 s não dispara o aviso em cima do toque.
    if (totalSeg >= DESCANSO_MIN_AVISO_S && aviso > 300) out.push({ tipo: "aviso", emMs: aviso });
    for (let n = CONTAGEM_S; n >= 1; n--) {
      const em = restanteMs - n * 1000;
      if (em >= 0) out.push({ tipo: "tick", emMs: em, n });
    }
  }
  out.push({ tipo: "fim", emMs: restanteMs });
  return out;
}

/** Padrões de vibração (ms) de cada aviso. */
export const VIBRACAO: Record<TipoAviso | "serie" | "treino", number[]> = {
  aviso: [40, 80, 40],
  tick: [35],
  fim: [220, 90, 220, 90, 450],
  serie: [25],
  treino: [80, 60, 80, 60, 200],
};
