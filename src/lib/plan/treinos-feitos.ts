/**
 * Treinos feitos de verdade, um por (treino, dia). Fonte única para o bloco de 6 semanas,
 * a reavaliação de nível e a avaliação do bloco.
 *
 * Os objetos de sessão do plano são reaproveitados toda semana (o "Upper A" volta a ficar
 * planejado), então contar `sessoes` com status concluída pega só a execução mais recente.
 * Aqui contam:
 *  - os registros de séries (aquecimento/feeder fora), agrupados por treino e dia;
 *  - treinos marcados como feitos no calendário sem séries (status concluída/parcial com data).
 * Treino que faltou (pulado ou que passou do dia sem ser feito) não conta.
 */
import type { AppState } from "@/lib/domain";
import { ehSeriePreparatoria } from "@/lib/domain";
import { diaSP } from "@/lib/inicio";

export type TreinoFeito = {
  /** Id do treino no plano (sem o sufixo de registro avulso). */
  sessao_id: string;
  /** Dia (YYYY-MM-DD, horário de São Paulo). */
  dia: string;
  /** Meio-dia do dia em São Paulo (ms), pra janelas de tempo. */
  t: number;
  /** Teve séries registradas (false = marcado como feito no calendário). */
  com_series: boolean;
};

const baseId = (id: string) => id.split("#")[0]!;
const meioDia = (dia: string) => Date.parse(`${dia}T12:00:00-03:00`);

export function treinosFeitos(state: Pick<AppState, "registros" | "sessoes">, opts: { desde?: string | null; ate?: string | null } = {}): TreinoFeito[] {
  const por = new Map<string, TreinoFeito>();
  const dentro = (d: string) => (!opts.desde || d >= opts.desde) && (!opts.ate || d <= opts.ate);
  for (const r of state.registros ?? []) {
    if (ehSeriePreparatoria(r.tipo_serie) || !(r.reps > 0)) continue;
    const dia = diaSP(r.executado_em);
    if (!dia || !dentro(dia)) continue;
    const id = baseId(r.sessao_id);
    const k = `${id}|${dia}`;
    if (!por.has(k)) por.set(k, { sessao_id: id, dia, t: meioDia(dia), com_series: true });
  }
  for (const s of state.sessoes ?? []) {
    if ((s.status !== "concluida" && s.status !== "parcial") || !s.data) continue;
    const dia = diaSP(s.data);
    if (!dia || !dentro(dia)) continue;
    const id = baseId(s.id);
    const k = `${id}|${dia}`;
    if (!por.has(k)) por.set(k, { sessao_id: id, dia, t: meioDia(dia), com_series: false });
  }
  return [...por.values()].sort((a, b) => a.dia.localeCompare(b.dia) || a.sessao_id.localeCompare(b.sessao_id));
}
