/**
 * Preferências de som e vibração (por aparelho, em localStorage: não vão pro plano nem pra nuvem).
 * Puro, sem DOM, pra testar no smoke.
 */
export const SOM_STORAGE_KEY = "coach-hypertrophy:som";

export type VolumeSom = "baixo" | "medio" | "alto";

export type PrefSom = {
  /** Sons ligados (cronômetro, série, fim do treino). */
  ativo: boolean;
  volume: VolumeSom;
  /** Aviso aos 10 s e bipes de 3, 2, 1 antes do fim do descanso. */
  contagem: boolean;
  /** Sons ao concluir série e ao finalizar o treino. */
  sons_treino: boolean;
  vibrar: boolean;
};

export const PREF_SOM_PADRAO: PrefSom = { ativo: true, volume: "alto", contagem: true, sons_treino: true, vibrar: true };

/** Ganho do volume mestre (passa por um compressor, então "alto" não distorce). */
export const GANHO_VOLUME: Record<VolumeSom, number> = { baixo: 0.3, medio: 0.6, alto: 1 };

export function lerPrefSom(raw: string | null | undefined): PrefSom {
  if (!raw) return { ...PREF_SOM_PADRAO };
  try {
    const o = JSON.parse(raw) as Partial<PrefSom>;
    const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
    return {
      ativo: bool(o.ativo, PREF_SOM_PADRAO.ativo),
      volume: o.volume === "baixo" || o.volume === "medio" || o.volume === "alto" ? o.volume : PREF_SOM_PADRAO.volume,
      contagem: bool(o.contagem, PREF_SOM_PADRAO.contagem),
      sons_treino: bool(o.sons_treino, PREF_SOM_PADRAO.sons_treino),
      vibrar: bool(o.vibrar, PREF_SOM_PADRAO.vibrar),
    };
  } catch {
    return { ...PREF_SOM_PADRAO };
  }
}
