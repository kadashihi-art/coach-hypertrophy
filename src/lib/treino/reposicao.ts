/**
 * Reposição do volume que faltou num treino (determinístico).
 *
 * A conta é por MÚSCULO, não por exercício. Ao começar, o treino guarda o previsto
 * (`plano_do_dia`: exercício e séries). Ao encerrar, compara o volume previsto de cada músculo
 * com o feito (séries de trabalho registradas), no mesmo critério do volume semanal:
 * série direta = 1 no músculo principal, 0,5 em cada secundário.
 *
 * - Trocar por outro exercício do mesmo músculo (supino com halteres → supino reto ou inclinado)
 *   não deixa nada faltando: o músculo recebeu o volume.
 * - Exercício que ajuda por tabela também conta: cadeira abdutora no lugar do hip thrust
 *   cobre meia série de glúteo por série feita.
 * - Faltou = o menor entre (a) séries diretas previstas − feitas do músculo e (b) volume efetivo
 *   previsto − feito, arredondado para baixo. Assim o que foi feito por tabela desconta, mas a
 *   reposição nunca passa das séries diretas que ficaram sem fazer. Músculo só trabalhado por
 *   tabela não gera reposição.
 * - Treino encerrado sem nenhuma série não repõe nada.
 *
 * O que faltou vai para os próximos treinos planejados que têm exercício desse músculo (até 2),
 * só naquele dia, nos exercícios do músculo que já estão lá: primeiro o mesmo exercício que
 * ficou de fora, depois o composto, uma série de cada vez. Teto: 10 séries diretas do músculo
 * na sessão. Não entra em semana de deload. Expira em 7 dias. Cargas não mudam.
 */
import type { AppState, Exercicio, GrupoMuscular, Prescricao, Reposicao, Sessao } from "@/lib/domain";
import { ehSeriePreparatoria } from "@/lib/domain/enums";
import { volumeExtraDoRegistro } from "@/lib/engine/tecnicas";
import { MAX_SERIES_SESSAO_GRUPO } from "@/lib/plan/equilibrar-volume";
import { agendaEfetiva } from "@/lib/plan/pendente";
import { labelGrupo } from "@/lib/labels";

export const VALIDADE_REPOSICAO_DIAS = 7;
/** Quantos treinos seguintes podem receber o que faltou de um músculo. */
export const MAX_DESTINOS_REPOSICAO = 2;

/** Tira a marca de reposição do treino anterior (as séries voltam pela base em `voltarParaBase`). */
export function semReposicao(ps: Prescricao[]): Prescricao[] {
  if (!ps.some((p) => p.series_reposicao)) return ps;
  return ps.map((p) => {
    if (!p.series_reposicao) return p;
    const { series_reposicao: _r, ...rest } = p;
    void _r;
    return rest;
  });
}

function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400_000);
}

export function reposicoesValidas(ps: Reposicao[] | undefined, hoje: string): Reposicao[] {
  return (ps ?? []).filter((r) => {
    const d = diasEntre(r.de_data, hoje);
    return Number.isFinite(d) && d >= 0 && d <= VALIDADE_REPOSICAO_DIAS;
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

export type Faltou = { grupo: GrupoMuscular; series: number; nao_feitos: string[] };

/** Volume que faltou por músculo neste treino (ver regras no topo). */
export function volumeQueFaltou(state: Pick<AppState, "registros" | "exercicios">, sess: Sessao): Faltou[] {
  const trabalho = state.registros.filter((r) => r.sessao_id === sess.id && !ehSeriePreparatoria(r.tipo_serie));
  if (trabalho.length === 0) return [];
  const previsto =
    sess.plano_do_dia ??
    sess.prescricoes.filter((p) => !p.pulado_hoje).map((p) => ({ exercicio_id: p.exercicio_id, series: p.series - (p.series_reposicao ?? 0) }));
  const prev: Vol = new Map();
  for (const p of previsto) somar(prev, exDe(state.exercicios, p.exercicio_id), p.series);
  const feito: Vol = new Map();
  for (const r of trabalho) somar(feito, exDe(state.exercicios, r.exercicio_id), 1 + volumeExtraDoRegistro(r));
  const comSerie = new Set(trabalho.map((r) => r.exercicio_id));
  const out: Faltou[] = [];
  for (const [grupo, v] of prev) {
    if (v.diretas <= 0) continue;
    const f = feito.get(grupo);
    const falta = Math.floor(Math.min(v.diretas - (f?.diretas ?? 0), v.efetivo - (f?.efetivo ?? 0)) + 1e-9);
    if (falta <= 0) continue;
    const naoFeitos = [
      ...new Set(
        previsto
          .filter((p) => !comSerie.has(p.exercicio_id) && exDe(state.exercicios, p.exercicio_id)?.grupo_primario === grupo)
          .map((p) => p.exercicio_id),
      ),
    ];
    out.push({ grupo, series: falta, nao_feitos: naoFeitos });
  }
  return out;
}

export type ReposicaoGerada = NonNullable<Sessao["reposicoes_geradas"]>[number];

const seriesDoGrupo = (ps: Prescricao[], exercicios: Exercicio[], grupo: GrupoMuscular) =>
  ps.filter((p) => !p.pulado_hoje && exDe(exercicios, p.exercicio_id)?.grupo_primario === grupo).reduce((n, p) => n + p.series, 0);

/**
 * Depois de concluir `sessaoId`: o que faltou de cada músculo vai para os próximos treinos
 * planejados com exercício desse músculo (até 2), dentro do teto de 10 séries por sessão.
 */
export function planejarReposicoes(state: AppState, sessaoId: string, hoje: string): { state: AppState; geradas: ReposicaoGerada[] } {
  const sess = state.sessoes.find((x) => x.id === sessaoId);
  if (!sess) return { state, geradas: [] };
  const faltas = volumeQueFaltou(state, sess);
  if (!faltas.length) return { state, geradas: [] };
  const fila = agendaEfetiva(state, hoje)
    .sessoes.filter((x) => x.status === "planejada" && x.id !== sessaoId && !x.id.includes("#") && x.prescricoes.length > 0)
    .sort((a, b) => (a.data ?? "9999").localeCompare(b.data ?? "9999") || (a.ordem ?? 0) - (b.ordem ?? 0));
  const novas = new Map<string, Reposicao[]>();
  const geradas: ReposicaoGerada[] = [];
  for (const f of faltas) {
    let resta = f.series;
    const destinos: ReposicaoGerada["destinos"] = [];
    for (const d of fila) {
      if (resta <= 0 || destinos.length >= MAX_DESTINOS_REPOSICAO) break;
      const base = semReposicao(d.prescricoes);
      if (!base.some((p) => exDe(state.exercicios, p.exercicio_id)?.grupo_primario === f.grupo)) continue;
      const jaVem = (novas.get(d.id) ?? []).filter((r) => r.grupo === f.grupo).reduce((n, r) => n + r.series, 0);
      const cabe = Math.min(resta, MAX_SERIES_SESSAO_GRUPO - seriesDoGrupo(base, state.exercicios, f.grupo) - jaVem);
      if (cabe <= 0) continue;
      novas.set(d.id, [
        ...(novas.get(d.id) ?? []),
        { grupo: f.grupo, series: cabe, de_sessao_id: sess.id, de_nome: sess.nome, de_data: sess.data ?? hoje, nao_feitos: f.nao_feitos },
      ]);
      destinos.push({ sessao_id: d.id, nome: d.nome, series: cabe });
      resta -= cabe;
    }
    if (destinos.length) geradas.push({ grupo: f.grupo, faltou: f.series, nao_feitos: f.nao_feitos, destinos });
  }
  if (!geradas.length) return { state, geradas: [] };
  return {
    geradas,
    state: {
      ...state,
      sessoes: state.sessoes.map((x) => {
        const add = novas.get(x.id);
        if (!add) return x;
        // O mesmo treino de origem mandando de novo (refeito): fica só o novo.
        const mant = reposicoesValidas(x.reposicoes_pendentes, hoje).filter((r) => r.de_sessao_id !== sessaoId);
        return { ...x, reposicoes_pendentes: [...mant, ...add] };
      }),
    },
  };
}

export type ReposicaoAplicada = { grupo: GrupoMuscular; series: number; de_nome: string; por_exercicio: { exercicio_id: string; series: number }[] };

/**
 * Põe as séries que faltaram nos exercícios do músculo que estão no treino de hoje
 * (no início do treino e na prévia do Hoje). Ordem: o mesmo exercício que ficou de fora,
 * depois composto, depois a ordem do treino; uma série de cada vez. Teto 10/sessão. Sem deload.
 */
export function aplicarReposicoes(input: {
  prescricoes: Prescricao[];
  reposicoes: Reposicao[] | undefined;
  exercicios: Exercicio[];
  hoje: string;
  deload?: boolean;
}): { prescricoes: Prescricao[]; aplicadas: ReposicaoAplicada[]; usadas: Reposicao[] } {
  const validas = input.deload ? [] : reposicoesValidas(input.reposicoes, input.hoje);
  const ps = input.prescricoes.map((p) => ({ ...p }));
  const aplicadas: ReposicaoAplicada[] = [];
  const usadas: Reposicao[] = [];
  for (const r of validas) {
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
    aplicadas.push({
      grupo: r.grupo,
      series: n,
      de_nome: r.de_nome,
      por_exercicio: [...porEx].map(([exercicio_id, series]) => ({ exercicio_id, series })),
    });
    usadas.push(r);
  }
  return { prescricoes: ps, aplicadas, usadas };
}


/** "Séries que faltaram no Lower A: +4 de glúteos (Hip thrust +4) e +4 de isquiotibiais (Cadeira flexora +4)". */
export function textoReposicoes(aplicadas: ReposicaoAplicada[], exercicios: Exercicio[]): string {
  const nome = (id: string) => exDe(exercicios, id)?.nome ?? "Exercício";
  const porOrigem = new Map<string, ReposicaoAplicada[]>();
  for (const a of aplicadas) porOrigem.set(a.de_nome, [...(porOrigem.get(a.de_nome) ?? []), a]);
  const e = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}` : (xs[0] ?? ""));
  return [...porOrigem]
    .map(
      ([de, as]) =>
        `séries que faltaram no ${de}: ${e(
          as.map(
            (a) => `+${a.series} de ${labelGrupo(a.grupo).toLowerCase()} (${a.por_exercicio.map((x) => `${nome(x.exercicio_id)} +${x.series}`).join(", ")})`,
          ),
        )}`,
    )
    .join("; ");
}
