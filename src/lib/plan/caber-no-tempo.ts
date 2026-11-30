/**
 * Faz cada treino do plano caber no tempo do perfil (+10%), depois do equilíbrio de volume.
 *
 * Antes, o equilíbrio só respeitava o tempo ao ACRESCENTAR séries: o treino-base já podia sair
 * acima (ex.: 45 min escolhidos, treino de 65 min). Aqui o excesso sai do que menos faz falta:
 *  1. uma série de um exercício (isolador antes de composto) do músculo com mais volume na
 *     semana acima do piso; nunca abaixo de 2 séries por exercício;
 *  2. sem série para tirar: sai o último isolador cujo músculo tem outro exercício na semana;
 *  3. nunca deixa um treino com menos de 3 exercícios.
 * Determinístico. Grupos opcionais (abdômen, antebraço…) não contam no tempo, como no equilíbrio.
 */
import type { Exercicio, GrupoMuscular, Perfil, Prescricao } from "@/lib/domain";
import { alvoSemanalGrupo, volumeSemanalDasSessoes } from "./equilibrar-volume";

type SessaoComPrescricoes = { id: string; prescricoes: Prescricao[] };

export type CaberNoTempoCtx = {
  catalog: Pick<Exercicio, "id" | "grupo_primario" | "grupos_secundarios" | "composto">[];
  perfil: Pick<Perfil, "experiencia" | "objetivo"> & { prioridades_musculares?: GrupoMuscular[] };
  /** Minutos estimados do treino (sem os opcionais). */
  duracao: (ps: Prescricao[]) => number;
  limiteMin: number;
};

const MIN_SERIES = 2;
const MIN_EXERCICIOS = 3;

export function caberNoTempo(sessoes: SessaoComPrescricoes[], ctx: CaberNoTempoCtx): { cortes: number } {
  const byId = new Map(ctx.catalog.map((e) => [e.id, e]));
  let cortes = 0;
  for (const sess of sessoes) {
    for (let guarda = 0; guarda < 200 && ctx.duracao(sess.prescricoes) > ctx.limiteMin; guarda++) {
      const vol = volumeSemanalDasSessoes(sessoes, ctx.catalog);
      // Folga do músculo na semana: quanto passa do piso (quanto maior, menos falta faz uma série).
      const folga = (g: GrupoMuscular) => (vol.get(g)?.efetivo ?? 0) - alvoSemanalGrupo(g, ctx.perfil).min;
      const candidatos = sess.prescricoes
        .map((p, i) => ({ p, i, ex: byId.get(p.exercicio_id) }))
        .filter((c) => c.ex && c.p.series > MIN_SERIES)
        .sort((a, b) => {
          const fa = folga(a.ex!.grupo_primario);
          const fb = folga(b.ex!.grupo_primario);
          if (fa !== fb) return fb - fa;
          if (!!a.ex!.composto !== !!b.ex!.composto) return a.ex!.composto ? 1 : -1;
          return b.i - a.i;
        });
      const alvo = candidatos[0];
      if (alvo) {
        sess.prescricoes[alvo.i] = { ...alvo.p, series: alvo.p.series - 1 };
        cortes++;
        continue;
      }
      if (sess.prescricoes.length <= MIN_EXERCICIOS) break;
      // Todos já em 2 séries: sai o último isolador de um músculo que tem outro exercício na semana.
      const contaGrupo = (g: GrupoMuscular) =>
        sessoes.reduce((n, s) => n + s.prescricoes.filter((p) => byId.get(p.exercicio_id)?.grupo_primario === g).length, 0);
      let idx = -1;
      for (let i = sess.prescricoes.length - 1; i >= 0; i--) {
        const ex = byId.get(sess.prescricoes[i]!.exercicio_id);
        if (ex && !ex.composto && contaGrupo(ex.grupo_primario) > 1) { idx = i; break; }
      }
      if (idx < 0) break;
      sess.prescricoes.splice(idx, 1);
      sess.prescricoes.forEach((p, i) => { p.ordem = i + 1; });
      cortes++;
    }
  }
  return { cortes };
}
