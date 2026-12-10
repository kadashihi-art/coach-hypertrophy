import { ehSeriePreparatoria } from "@/lib/domain/enums";
/**
 * Volume efetivo = diretas + 0,5×indiretas (brief §4 / P5).
 * Faixa alvo 10–20 séries efetivas por grupo/semana.
 */
import type {
  Exercicio,
  GrupoMuscular,
  RegistroSerie,
  Sessao,
  VolumePorGrupo,
  VolumeSemanal,
} from "@/lib/domain";
import { volumeEfetivo, VOLUME_MAX, VOLUME_MIN } from "@/lib/domain";
import { diaSP } from "@/lib/inicio";
import { volumeExtraDoRegistro } from "./tecnicas";

export { volumeEfetivo, VOLUME_MAX, VOLUME_MIN };

/**
 * Semana ISO de um dia "YYYY-MM-DD" — segunda a domingo, calendário puro.
 * Domingo pertence à semana que começou na segunda anterior.
 * Não usa fuso do aparelho: a data já é o dia local.
 */
export function isoWeekDoDia(dia: string): string {
  const [y, m, d] = dia.split("-").map(Number);
  if (!y || !m || !d) return "";
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Semana ISO de um instante, no calendário de São Paulo (não no fuso do aparelho).
 * Ex.: domingo 23:30 em SP = segunda 02:30 UTC → continua na semana do domingo.
 */
export function isoWeekDe(d: Date): string {
  if (Number.isNaN(d.getTime())) return "";
  const dia = diaSP(d.toISOString());
  return dia ? isoWeekDoDia(dia) : "";
}

export function currentIsoWeek(): string {
  return isoWeekDe(new Date());
}

/** Conta séries de trabalho (exclui aquecimento) por grupo nesta sessão. */
export function volumeSessaoPorGrupo(
  series: RegistroSerie[],
  exercicios: Exercicio[],
): VolumePorGrupo[] {
  const map = new Map<GrupoMuscular, { planejado: number; realizado: number }>();
  const trabalho = series.filter((s) => !ehSeriePreparatoria(s.tipo_serie));
  for (const s of trabalho) {
    const ex = exercicios.find((e) => e.id === s.exercicio_id);
    if (!ex) continue;
    const cur = map.get(ex.grupo_primario) ?? { planejado: 0, realizado: 0 };
    cur.realizado += 1 + volumeExtraDoRegistro(s);
    map.set(ex.grupo_primario, cur);
  }
  return [...map.entries()].map(([grupo, v]) => ({
    grupo,
    planejado: v.planejado,
    realizado: v.realizado,
  }));
}

/**
 * Soma volume semanal efetivo a partir das séries da sessão.
 * Diretas = grupo_primario; indiretas = grupos_secundarios (0,5 cada).
 */
export function acumularVolumeSemanal(
  existing: VolumeSemanal[],
  series: RegistroSerie[],
  exercicios: Exercicio[],
  semanaIso = currentIsoWeek(),
): VolumeSemanal[] {
  const trabalho = series.filter((s) => !ehSeriePreparatoria(s.tipo_serie));
  const delta = new Map<
    GrupoMuscular,
    { diretas: number; indiretas: number }
  >();

  for (const s of trabalho) {
    const ex = exercicios.find((e) => e.id === s.exercicio_id);
    if (!ex) continue;
    const prim = delta.get(ex.grupo_primario) ?? { diretas: 0, indiretas: 0 };
    // Técnica na última série: extensão soma +0,5 direta (drop/rest-pause/myo), nada nos secundários.
    prim.diretas += 1 + volumeExtraDoRegistro(s);
    delta.set(ex.grupo_primario, prim);
    for (const sec of ex.grupos_secundarios) {
      const cur = delta.get(sec) ?? { diretas: 0, indiretas: 0 };
      cur.indiretas += 1;
      delta.set(sec, cur);
    }
  }

  const next = [...existing];
  for (const [grupo, d] of delta) {
    const idx = next.findIndex(
      (v) => v.semana_iso === semanaIso && v.grupo === grupo,
    );
    if (idx >= 0) {
      const prev = next[idx]!;
      const diretas = prev.series_diretas + d.diretas;
      const indiretas = prev.series_indiretas + d.indiretas;
      next[idx] = {
        ...prev,
        series_diretas: diretas,
        series_indiretas: indiretas,
        series_efetivas: volumeEfetivo(diretas, indiretas),
      };
    } else {
      next.push({
        semana_iso: semanaIso,
        grupo,
        series_diretas: d.diretas,
        series_indiretas: d.indiretas,
        series_efetivas: volumeEfetivo(d.diretas, d.indiretas),
      });
    }
  }
  return next;
}

/** Mescla realizado no volume_por_grupo da sessão (preserva planejado). */
export function mergeVolumeSessao(
  planejado: VolumePorGrupo[],
  realizado: VolumePorGrupo[],
): VolumePorGrupo[] {
  const map = new Map<GrupoMuscular, VolumePorGrupo>();
  for (const p of planejado) {
    map.set(p.grupo, { ...p, realizado: 0 });
  }
  for (const r of realizado) {
    const prev = map.get(r.grupo);
    if (prev) {
      map.set(r.grupo, { ...prev, realizado: r.realizado });
    } else {
      map.set(r.grupo, {
        grupo: r.grupo,
        planejado: r.realizado,
        realizado: r.realizado,
      });
    }
  }
  return [...map.values()];
}

/**
 * Volume semanal recalculado a partir das séries registradas (a fonte de verdade).
 *
 * Antes o volume era um acumulado: cada conclusão somava as séries da sessão e nada subtraía.
 * Recomeçar um treino, trocar um treino com séries ou refazê-lo no mesmo dia contava as séries
 * duas vezes, e o alerta de "acima do limite" disparava sem o músculo ter passado do limite.
 *
 * Conta só séries de treinos feitos (concluída/parcial, inclusive execuções guardadas `…#feito-…`)
 * e as das sessões em `incluir` (a que está sendo concluída). Cada série entra na semana do dia
 * do treino (`sessao.data`); sem data, no dia de São Paulo em que a série foi feita.
 * `semanaDe` força a semana de uma sessão (a que está sendo concluída sem data).
 */
export function volumeSemanalDosRegistros(
  registros: RegistroSerie[],
  sessoes: Pick<Sessao, "id" | "status" | "data">[],
  exercicios: Exercicio[],
  opts: { incluir?: string[]; semanaDe?: Record<string, string> } = {},
): VolumeSemanal[] {
  const incluir = new Set(opts.incluir ?? []);
  const porId = new Map(sessoes.map((s) => [s.id, s]));
  const porSemana = new Map<string, RegistroSerie[]>();
  for (const r of registros) {
    const s = porId.get(r.sessao_id);
    if (!s) continue;
    const feita = s.status === "concluida" || s.status === "parcial";
    if (!feita && !incluir.has(s.id)) continue;
    const semana = opts.semanaDe?.[s.id] ?? (s.data ? isoWeekDoDia(s.data) : isoWeekDe(new Date(r.executado_em)));
    if (!semana) continue;
    const l = porSemana.get(semana) ?? [];
    l.push(r);
    porSemana.set(semana, l);
  }
  let out: VolumeSemanal[] = [];
  for (const semana of [...porSemana.keys()].sort()) {
    out = acumularVolumeSemanal(out, porSemana.get(semana)!, exercicios, semana);
  }
  return out;
}

/**
 * Estado com o volume semanal recalculado das séries (conserta, ao carregar, acumulados que
 * contaram o mesmo treino duas vezes). Sem diferença, devolve o mesmo objeto.
 */
export function comVolumeRecalculado<
  S extends { registros: RegistroSerie[]; sessoes: Sessao[]; exercicios: Exercicio[]; volumes_semanais: VolumeSemanal[] },
>(state: S): S {
  const novo = volumeSemanalDosRegistros(state.registros ?? [], state.sessoes ?? [], state.exercicios ?? []);
  const chave = (vs: VolumeSemanal[]) =>
    JSON.stringify(
      [...vs]
        .filter((v) => v.series_diretas > 0 || v.series_indiretas > 0)
        .sort((a, b) => a.semana_iso.localeCompare(b.semana_iso) || a.grupo.localeCompare(b.grupo))
        .map((v) => [v.semana_iso, v.grupo, v.series_diretas, v.series_indiretas]),
    );
  if (chave(novo) === chave(state.volumes_semanais ?? [])) return state;
  return { ...state, volumes_semanais: novo };
}
