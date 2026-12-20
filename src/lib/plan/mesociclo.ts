/**
 * Semana efetiva do mesociclo. `plano.mesociclo.semana_atual` é gravado como 1 na geração
 * e nunca é atualizado; a semana real vem dos TREINOS FEITOS desde o início do bloco.
 *
 * Desde 12/2026 o bloco conta treinos, não dias: 6 semanas × N treinos por semana. Treino que
 * faltou não conta e continua por fazer: a semana só vira quando os N treinos dela foram feitos.
 * A semana também nunca passa a do calendário (treinar 2× num dia não adianta o bloco).
 *
 * Início do bloco: `data_inicio` do calendário; sem ela, o primeiro treino registrado
 * desde que o plano foi criado. Sem nenhum dos dois, fica a semana salva.
 * A semana pode passar de `total_semanas` (bloco terminou e o plano não foi refeito).
 */
import type { AppState, Mesociclo, Plano } from "@/lib/domain";
import { diaSP } from "@/lib/inicio";
import { treinosFeitos } from "@/lib/plan/treinos-feitos";

type FonteMeso = { plano: Plano | null | undefined; registros?: AppState["registros"]; sessoes?: AppState["sessoes"] };

/** Dia (YYYY-MM-DD) em que o bloco começou, ou null se ainda não dá pra saber. */
export function inicioDoBloco(fonte: FonteMeso): string | null {
  const plano = fonte.plano;
  if (!plano) return null;
  if (plano.mesociclo?.data_inicio) return plano.mesociclo.data_inicio;
  const criado = diaSP(plano.criado_em);
  let min: string | null = null;
  for (const r of fonte.registros ?? []) {
    const d = diaSP(r.executado_em);
    if (!d || (criado && d < criado)) continue;
    if (!min || d < min) min = d;
  }
  return min;
}

/** Semana do calendário (1-based) desde o início do bloco. null sem início ou data. */
export function semanaDoCalendario(fonte: FonteMeso, hojeIso: string | null | undefined): number | null {
  const inicio = inicioDoBloco(fonte);
  const dia = hojeIso ? diaSP(hojeIso) : null;
  if (!inicio || !dia) return null;
  const ms = Date.parse(dia + "T12:00:00Z") - Date.parse(inicio + "T12:00:00Z");
  if (!Number.isFinite(ms)) return null;
  return Math.max(1, Math.floor(ms / 86400000 / 7) + 1);
}

export type ProgressoBloco = {
  inicio: string;
  /** Treinos por semana do plano. */
  por_semana: number;
  /** Treinos do bloco inteiro (semanas × treinos por semana). */
  total: number;
  /** Feitos desde o início do bloco até o dia. */
  feitos: number;
  /** Semana do calendário (pode estar à frente quando faltou treino). */
  semana_calendario: number;
  /** Semana efetiva (pelos treinos feitos, nunca à frente do calendário). */
  semana: number;
  /** Treinos que faltaram até agora: o calendário pedia, não foram feitos (continuam por fazer). */
  faltaram: number;
  /** Ainda por fazer no bloco. */
  restantes: number;
};

/** Onde o bloco está contando os treinos feitos. null sem plano/início. */
export function progressoDoBloco(fonte: FonteMeso, hojeIso: string | null | undefined): ProgressoBloco | null {
  const plano = fonte.plano;
  const inicio = inicioDoBloco(fonte);
  const dia = hojeIso ? diaSP(hojeIso) : null;
  const semCal = semanaDoCalendario(fonte, hojeIso);
  if (!plano || !inicio || !dia || semCal == null) return null;
  const totalSem = plano.mesociclo?.total_semanas ?? 6;
  const porSemana = Math.max(1, plano.dias_por_semana || 1);
  const total = totalSem * porSemana;
  const feitos = dia < inicio ? 0 : treinosFeitos({ registros: fonte.registros ?? [], sessoes: fonte.sessoes ?? [] }, { desde: inicio, ate: dia }).length;
  const semana = Math.max(1, Math.min(semCal, Math.floor(feitos / porSemana) + 1));
  // Esperados até a semana passada inteira + o que já devia ter sido feito desta (sem contar hoje).
  const esperadosAteAqui = Math.min(total, (semCal - 1) * porSemana);
  return {
    inicio,
    por_semana: porSemana,
    total,
    feitos,
    semana_calendario: semCal,
    semana,
    faltaram: Math.max(0, esperadosAteAqui - feitos),
    restantes: Math.max(0, total - feitos),
  };
}

/** Semana (1-based) do bloco em `hojeIso`, pelos treinos feitos. */
export function semanaDoBloco(fonte: FonteMeso, hojeIso: string | null | undefined): number {
  const salva = fonte.plano?.mesociclo?.semana_atual ?? 1;
  const p = progressoDoBloco(fonte, hojeIso);
  return p ? p.semana : salva;
}

/** Mesociclo do plano com `semana_atual` calculada para `hojeIso`. null sem plano. */
export function mesocicloEfetivo(fonte: FonteMeso, hojeIso: string | null | undefined): Mesociclo | null {
  const meso = fonte.plano?.mesociclo;
  if (!meso) return null;
  return { ...meso, semana_atual: semanaDoBloco(fonte, hojeIso) };
}

/**
 * Semana de deload programado (R6): só a ÚLTIMA semana do bloco, em blocos de acúmulo
 * ou intensificação. Depois do fim do bloco não há deload programado (o R5 segue valendo).
 */
export function ehSemanaDeload(
  meso: { semana_atual: number; total_semanas: number; foco: string } | null | undefined,
): boolean {
  if (!meso) return false;
  return (
    meso.semana_atual === meso.total_semanas &&
    (meso.foco === "acumulo" || meso.foco === "intensificacao")
  );
}

/** Foco do dia: "deload" na semana de deload programado (ou se o plano já é deload). */
export function focoDoDia(meso: Mesociclo | null | undefined): string | null {
  if (!meso) return null;
  return ehSemanaDeload(meso) ? "deload" : meso.foco;
}
