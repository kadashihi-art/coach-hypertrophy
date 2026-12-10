/**
 * Reposição do volume que faltou na SEMANA (determinístico).
 *
 * A conta é por músculo e pela semana (seg–dom, dia de São Paulo), não por treino. Ao começar,
 * cada treino guarda o previsto (`plano_do_dia`: exercício e séries). A cada momento, para os
 * treinos feitos na semana (concluídos ou parciais, com ao menos uma série de trabalho), soma o
 * volume previsto de cada músculo e compara com o feito (séries de trabalho registradas), no
 * mesmo critério do volume semanal: série direta = 1 no músculo principal, 0,5 em cada secundário.
 *
 * - Trocar por outro exercício do mesmo músculo (supino com halteres → supino reto ou inclinado)
 *   não deixa nada faltando: o músculo recebeu o volume.
 * - Exercício que ajuda por tabela também conta: cadeira abdutora no lugar do hip thrust cobre
 *   meia série de glúteo por série feita.
 * - Fazer a mais em outro dia da semana compensa o que faltou. Séries de reposição feitas entram
 *   no feito (não no previsto), então zeram a falta: nada é reposto duas vezes.
 * - Falta = o menor entre (a) séries diretas previstas − feitas do músculo e (b) volume efetivo
 *   previsto − feito, arredondado para baixo. Músculo só trabalhado por tabela não gera reposição.
 * - Treino sem nenhuma série (pulado, marcado à mão) não entra: quem cuida dele é a agenda (pendente).
 * - Zera na segunda-feira: nada passa de uma semana para a outra. Não há dívida guardada; tudo é
 *   recalculado a partir das séries registradas.
 *
 * Ao começar um treino da semana que tem exercício do músculo, a falta entra só naquele dia, nos
 * exercícios do músculo que já estão lá: primeiro o mesmo exercício que ficou de fora, depois o
 * composto, uma série de cada vez. Teto: 10 séries diretas do músculo na sessão; o que não couber
 * fica para o próximo treino da semana. Não entra em semana de deload. Cargas não mudam.
 */
import type { AppState, Exercicio, GrupoMuscular, Prescricao, Sessao } from "@/lib/domain";
import { ehSeriePreparatoria } from "@/lib/domain/enums";
import { volumeExtraDoRegistro } from "@/lib/engine/tecnicas";
import { MAX_SERIES_SESSAO_GRUPO } from "@/lib/plan/equilibrar-volume";
import { agendaEfetiva } from "@/lib/plan/pendente";
import { inicioDaSemana, fimDaSemana } from "@/lib/cardio";
import { labelGrupo } from "@/lib/labels";

/** Tira a marca de reposição de um treino anterior (as séries voltam pela base em `voltarParaBase`). */
export function semReposicao(ps: Prescricao[]): Prescricao[] {
  if (!ps.some((p) => p.series_reposicao)) return ps;
  return ps.map((p) => {
    if (!p.series_reposicao) return p;
    const { series_reposicao: _r, ...rest } = p;
    void _r;
    return rest;
  });
}

const exDe = (exercicios: Exercicio[], id: string) => exercicios.find((e) => e.id === id);

type Vol = Map<GrupoMuscular, { efetivo: number; diretas: number }>;
function somar(vol: Vol, ex: Exercicio | undefined, diretas: number) {
  if (!ex || diretas <= 0) return;
  const p = vol.get(ex.grupo_primario) ?? { efetivo: 0, diretas: 0 };
  p.efetivo += diretas;
  p.diretas += diretas;
  vol.set(ex.grupo_primario, p);
  for (const g of ex.grupos_secundarios) {
    const s = vol.get(g) ?? { efetivo: 0, diretas: 0 };
    s.efetivo += diretas * 0.5;
    vol.set(g, s);
  }
}

/** Previsto do treino: o que foi guardado ao começar, sem as séries de reposição. */
function previstoDoTreino(sess: Sessao): { exercicio_id: string; series: number }[] {
  return (
    sess.plano_do_dia ??
    sess.prescricoes.filter((p) => !p.pulado_hoje).map((p) => ({ exercicio_id: p.exercicio_id, series: p.series - (p.series_reposicao ?? 0) }))
  );
}

export type Faltou = { grupo: GrupoMuscular; series: number; nao_feitos: string[] };

/**
 * O que falta na semana de `hoje`, por músculo (ver regras no topo).
 * `incluir`: treino em andamento que conta como feito (o que está sendo encerrado).
 */
export function faltaDaSemana(
  state: Pick<AppState, "registros" | "exercicios" | "sessoes">,
  hoje: string,
  opts: { incluir?: string } = {},
): Faltou[] {
  const ini = inicioDaSemana(hoje);
  const fim = fimDaSemana(hoje);
  const trabalho = (state.registros ?? []).filter((r) => !ehSeriePreparatoria(r.tipo_serie));
  const porSessao = new Map<string, typeof trabalho>();
  for (const r of trabalho) porSessao.set(r.sessao_id, [...(porSessao.get(r.sessao_id) ?? []), r]);

  const prev: Vol = new Map();
  const feito: Vol = new Map();
  const naoFeitos = new Map<GrupoMuscular, string[]>();
  for (const s of state.sessoes) {
    const feita = s.status === "concluida" || s.status === "parcial" || s.id === opts.incluir;
    if (!feita || !s.data || s.data < ini || s.data > fim) continue;
    const regs = porSessao.get(s.id);
    if (!regs?.length) continue;
    const previsto = previstoDoTreino(s);
    for (const p of previsto) somar(prev, exDe(state.exercicios, p.exercicio_id), p.series);
    for (const r of regs) somar(feito, exDe(state.exercicios, r.exercicio_id), 1 + volumeExtraDoRegistro(r));
    const comSerie = new Set(regs.map((r) => r.exercicio_id));
    for (const p of previsto) {
      const g = exDe(state.exercicios, p.exercicio_id)?.grupo_primario;
      if (!g || p.series <= 0 || comSerie.has(p.exercicio_id)) continue;
      const l = naoFeitos.get(g) ?? [];
      if (!l.includes(p.exercicio_id)) naoFeitos.set(g, [...l, p.exercicio_id]);
    }
  }

  const out: Faltou[] = [];
  for (const [grupo, v] of prev) {
    if (v.diretas <= 0) continue;
    const f = feito.get(grupo);
    const falta = Math.floor(Math.min(v.diretas - (f?.diretas ?? 0), v.efetivo - (f?.efetivo ?? 0)) + 1e-9);
    if (falta > 0) out.push({ grupo, series: falta, nao_feitos: naoFeitos.get(grupo) ?? [] });
  }
  return out;
}

const seriesDoGrupo = (ps: Prescricao[], exercicios: Exercicio[], grupo: GrupoMuscular) =>
  ps.filter((p) => !p.pulado_hoje && exDe(exercicios, p.exercicio_id)?.grupo_primario === grupo).reduce((n, p) => n + p.series, 0);

export type ReposicaoAplicada = { grupo: GrupoMuscular; series: number; por_exercicio: { exercicio_id: string; series: number }[] };

/**
 * Põe as séries que faltam na semana nos exercícios do músculo que estão no treino de hoje.
 * Ordem: o mesmo exercício que ficou de fora, depois composto, depois a ordem do treino; uma
 * série de cada vez. Teto 10/sessão. Sem deload.
 */
export function aplicarReposicoes(input: {
  prescricoes: Prescricao[];
  faltas: Faltou[];
  exercicios: Exercicio[];
  deload?: boolean;
}): { prescricoes: Prescricao[]; aplicadas: ReposicaoAplicada[] } {
  const ps = input.prescricoes.map((p) => ({ ...p }));
  const aplicadas: ReposicaoAplicada[] = [];
  if (input.deload) return { prescricoes: ps, aplicadas };
  for (const r of input.faltas) {
    const alvo = ps
      .map((p, i) => ({ p, i, ex: exDe(input.exercicios, p.exercicio_id) }))
      .filter((x) => !x.p.pulado_hoje && x.ex?.grupo_primario === r.grupo)
      .sort((a, b) => {
        const na = r.nao_feitos.includes(a.p.exercicio_id) ? 0 : 1;
        const nb = r.nao_feitos.includes(b.p.exercicio_id) ? 0 : 1;
        if (na !== nb) return na - nb;
        const ca = a.ex?.composto ? 0 : 1;
        const cb = b.ex?.composto ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return a.i - b.i;
      });
    if (!alvo.length) continue;
    const n = Math.min(r.series, MAX_SERIES_SESSAO_GRUPO - seriesDoGrupo(ps, input.exercicios, r.grupo));
    if (n <= 0) continue;
    const porEx = new Map<string, number>();
    for (let k = 0; k < n; k++) {
      const { i } = alvo[k % alvo.length]!;
      const p = ps[i]!;
      ps[i] = { ...p, series: p.series + 1, series_reposicao: (p.series_reposicao ?? 0) + 1 };
      porEx.set(p.exercicio_id, (porEx.get(p.exercicio_id) ?? 0) + 1);
    }
    aplicadas.push({ grupo: r.grupo, series: n, por_exercicio: [...porEx].map(([exercicio_id, series]) => ({ exercicio_id, series })) });
  }
  return { prescricoes: ps, aplicadas };
}

/** Reposição do treino `sessaoId` que vai começar hoje (no início e na prévia do Hoje). */
export function reposicaoDoDia(input: {
  state: Pick<AppState, "registros" | "exercicios" | "sessoes">;
  sessaoId: string;
  prescricoes: Prescricao[];
  hoje: string;
  deload?: boolean;
}): { prescricoes: Prescricao[]; aplicadas: ReposicaoAplicada[] } {
  if (input.deload) return { prescricoes: input.prescricoes, aplicadas: [] };
  // O treino que vai começar não conta como feito (se foi recomeçado, já voltou a planejado).
  const state = { ...input.state, sessoes: input.state.sessoes.filter((s) => s.id !== input.sessaoId) };
  const faltas = faltaDaSemana(state, input.hoje);
  if (!faltas.length) return { prescricoes: input.prescricoes, aplicadas: [] };
  return aplicarReposicoes({ prescricoes: input.prescricoes, faltas, exercicios: input.state.exercicios });
}

export type ReposicaoGerada = NonNullable<Sessao["reposicoes_geradas"]>[number];

/**
 * Ao encerrar `sessaoId`: o que ainda falta na semana por músculo e em quais treinos planejados
 * desta semana deve entrar (dentro do teto de 10 por sessão). Em deload, nada.
 */
export function faltaAoEncerrar(state: AppState, sessaoId: string, hoje: string, deload?: boolean): ReposicaoGerada[] {
  if (deload) return [];
  const faltas = faltaDaSemana(state, hoje, { incluir: sessaoId });
  if (!faltas.length) return [];
  const fim = fimDaSemana(hoje);
  const fila = agendaEfetiva(state, hoje)
    .sessoes.filter(
      (x) =>
        x.status === "planejada" &&
        x.id !== sessaoId &&
        !x.id.includes("#") &&
        x.prescricoes.length > 0 &&
        // Sem data na agenda (plano sem início marcado): pode ser nesta semana, entra depois dos datados.
        (!x.data || (x.data >= hoje && x.data <= fim)),
    )
    .sort((a, b) => (a.data ?? "9999").localeCompare(b.data ?? "9999") || (a.ordem ?? 0) - (b.ordem ?? 0));
  return faltas.map((f) => {
    let resta = f.series;
    const destinos: ReposicaoGerada["destinos"] = [];
    for (const d of fila) {
      if (resta <= 0) break;
      const base = semReposicao(d.prescricoes).filter((p) => !p.pulado_hoje);
      if (!base.some((p) => exDe(state.exercicios, p.exercicio_id)?.grupo_primario === f.grupo)) continue;
      const cabe = Math.min(resta, MAX_SERIES_SESSAO_GRUPO - seriesDoGrupo(base, state.exercicios, f.grupo));
      if (cabe <= 0) continue;
      destinos.push({ sessao_id: d.id, nome: d.nome, series: cabe });
      resta -= cabe;
    }
    return { grupo: f.grupo, faltou: f.series, nao_feitos: f.nao_feitos, destinos };
  });
}

/** "+4 de glúteos (Hip thrust +4) e +4 de isquiotibiais (Cadeira flexora +4)". */
export function textoReposicoes(aplicadas: ReposicaoAplicada[], exercicios: Exercicio[]): string {
  const nome = (id: string) => exDe(exercicios, id)?.nome ?? "Exercício";
  const xs = aplicadas.map(
    (a) => `+${a.series} de ${labelGrupo(a.grupo).toLowerCase()} (${a.por_exercicio.map((x) => `${nome(x.exercicio_id)} +${x.series}`).join(", ")})`,
  );
  return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}` : (xs[0] ?? "");
}
