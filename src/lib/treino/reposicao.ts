/**
 * Reposição de exercício não feito (determinístico).
 *
 * Ao encerrar um treino, cada exercício previsto no início (`plano_do_dia`) sem nenhuma série de
 * trabalho ficou de fora. Ele vai para o próximo treino planejado que trabalha o mesmo músculo,
 * só naquele dia, com a carga da memória (não sobe nem desce por ter sido pulado).
 *
 * Não repõe quando:
 * - o treino terminou sem nenhuma série (não é "fiz outro no lugar");
 * - um exercício de fora do treino do dia, do mesmo músculo, teve série (foi trocado: o volume foi feito);
 * - foi tirado pelo tempo curto (`pulado_hoje`: esse já volta na semana seguinte);
 * - é ele mesmo uma reposição (não fica pulando de treino em treino).
 *
 * No treino de destino: se o exercício já está lá, ganha as séries; senão entra depois do último
 * exercício do mesmo músculo. Respeita o teto de 10 séries diretas do músculo na sessão. A base do
 * plano não muda: a reposição sai ao concluir e no próximo início. Expira em 7 dias.
 */
import type { AppState, Exercicio, EstadoExercicio, Prescricao, Reposicao, Sessao } from "@/lib/domain";
import { ehSeriePreparatoria } from "@/lib/domain/enums";
import { aplicarEstadoNaPrescricao } from "@/lib/engine/progression";
import { MAX_SERIES_SESSAO_GRUPO } from "@/lib/plan/equilibrar-volume";
import { agendaEfetiva } from "@/lib/plan/pendente";

export const VALIDADE_REPOSICAO_DIAS = 7;

/** Tira as reposições de um treino anterior (ponto de partida de todo início, como `voltarParaBase`). */
export function semReposicao(ps: Prescricao[]): Prescricao[] {
  return ps.some((p) => p.reposicao) ? ps.filter((p) => !p.reposicao) : ps;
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

const grupoDe = (exercicios: Exercicio[], id: string) => exercicios.find((e) => e.id === id)?.grupo_primario;

/** Exercícios previstos que ficaram de fora deste treino (ver regras no topo). */
export function exerciciosNaoFeitos(state: Pick<AppState, "registros" | "exercicios">, sess: Sessao): Prescricao[] {
  const trabalho = state.registros.filter((r) => r.sessao_id === sess.id && !ehSeriePreparatoria(r.tipo_serie));
  if (trabalho.length === 0) return [];
  const feitos = new Set(trabalho.map((r) => r.exercicio_id));
  const previstos = new Set(sess.plano_do_dia ?? sess.prescricoes.filter((p) => !p.pulado_hoje && !p.reposicao).map((p) => p.exercicio_id));
  // Exercício de fora do previsto com série: entrou no lugar de um do mesmo músculo.
  const cobertos = new Set(
    [...feitos].filter((id) => !previstos.has(id)).map((id) => grupoDe(state.exercicios, id)).filter(Boolean),
  );
  const vistos = new Set<string>();
  return sess.prescricoes.filter((p) => {
    if (p.pulado_hoje || p.reposicao || !previstos.has(p.exercicio_id)) return false;
    if (feitos.has(p.exercicio_id) || vistos.has(p.exercicio_id)) return false;
    vistos.add(p.exercicio_id);
    const g = grupoDe(state.exercicios, p.exercicio_id);
    return !!g && !cobertos.has(g);
  });
}

export type ReposicaoGerada = { exercicio_id: string; series: number; destino_id: string; destino_nome: string };

/**
 * Depois de concluir `sessaoId`: guarda cada exercício não feito no próximo treino planejado que
 * trabalha o mesmo músculo. Sem destino (nenhum treino planejado com o músculo), não guarda.
 */
export function planejarReposicoes(state: AppState, sessaoId: string, hoje: string): { state: AppState; geradas: ReposicaoGerada[] } {
  const sess = state.sessoes.find((x) => x.id === sessaoId);
  if (!sess) return { state, geradas: [] };
  const naoFeitos = exerciciosNaoFeitos(state, sess);
  if (!naoFeitos.length) return { state, geradas: [] };
  const deData = sess.data ?? hoje;
  const fila = agendaEfetiva(state, hoje)
    .sessoes.filter((x) => x.status === "planejada" && x.id !== sessaoId && !x.id.includes("#") && x.prescricoes.length > 0)
    .sort((a, b) => (a.data ?? "9999").localeCompare(b.data ?? "9999") || (a.ordem ?? 0) - (b.ordem ?? 0));
  const novas = new Map<string, Reposicao[]>();
  const geradas: ReposicaoGerada[] = [];
  for (const p of naoFeitos) {
    const g = grupoDe(state.exercicios, p.exercicio_id);
    const destino = fila.find((x) => x.prescricoes.some((q) => !q.reposicao && grupoDe(state.exercicios, q.exercicio_id) === g));
    if (!destino) continue;
    const { ajuste_series_dia: _a, pulado_hoje: _p, ...origem } = p;
    void _a;
    void _p;
    const r: Reposicao = {
      exercicio_id: p.exercicio_id,
      series: Math.max(1, p.series - (p.ajuste_series_dia ?? 0)),
      de_sessao_id: sess.id,
      de_nome: sess.nome,
      de_data: deData,
      origem,
    };
    novas.set(destino.id, [...(novas.get(destino.id) ?? []), r]);
    geradas.push({ exercicio_id: p.exercicio_id, series: r.series, destino_id: destino.id, destino_nome: destino.nome });
  }
  if (!geradas.length) return { state, geradas: [] };
  return {
    geradas,
    state: {
      ...state,
      sessoes: state.sessoes.map((x) => {
        const add = novas.get(x.id);
        if (!add) return x;
        // Mesmo exercício já esperando: fica a reposição nova (não soma duas vezes).
        const ids = new Set(add.map((r) => r.exercicio_id));
        const mant = reposicoesValidas(x.reposicoes_pendentes, hoje).filter((r) => !ids.has(r.exercicio_id));
        return { ...x, reposicoes_pendentes: [...mant, ...add] };
      }),
    },
  };
}

export type ReposicaoAplicada = { exercicio_id: string; series: number; de_nome: string; nova: boolean };

/**
 * Põe as reposições nas prescrições do dia (no início do treino e na prévia do Hoje).
 * Mesmo exercício já no treino: + séries. Senão entra depois do último do mesmo músculo.
 * Teto: 10 séries diretas do músculo na sessão (o que não cabe fica de fora).
 */
export function aplicarReposicoes(input: {
  prescricoes: Prescricao[];
  reposicoes: Reposicao[] | undefined;
  exercicios: Exercicio[];
  estados: EstadoExercicio[];
  sessaoId: string;
  hoje: string;
}): { prescricoes: Prescricao[]; aplicadas: ReposicaoAplicada[]; usadas: Reposicao[] } {
  const validas = reposicoesValidas(input.reposicoes, input.hoje);
  let ps = [...input.prescricoes];
  const aplicadas: ReposicaoAplicada[] = [];
  const usadas: Reposicao[] = [];
  const g = (id: string) => grupoDe(input.exercicios, id);
  for (const r of validas) {
    const grupo = g(r.exercicio_id);
    if (!grupo) continue;
    const ativos = ps.filter((p) => !p.pulado_hoje);
    const noGrupo = ativos.filter((p) => g(p.exercicio_id) === grupo).reduce((n, p) => n + p.series, 0);
    const n = Math.min(r.series, MAX_SERIES_SESSAO_GRUPO - noGrupo);
    if (n <= 0) continue;
    const i = ps.findIndex((p) => !p.pulado_hoje && p.exercicio_id === r.exercicio_id);
    if (i >= 0) {
      ps[i] = { ...ps[i]!, series: ps[i]!.series + n };
      aplicadas.push({ exercicio_id: r.exercicio_id, series: n, de_nome: r.de_nome, nova: false });
    } else {
      const est = input.estados.find((e) => e.exercicio_id === r.exercicio_id);
      const base: Prescricao = {
        ...r.origem,
        id: `${r.origem.id}~rep-${input.sessaoId}`,
        sessao_id: input.sessaoId,
        series: n,
        reposicao: { de_sessao_id: r.de_sessao_id, de_nome: r.de_nome, de_data: r.de_data },
      };
      const nova = est ? aplicarEstadoNaPrescricao(base, est) : base;
      let pos = -1;
      ps.forEach((p, j) => {
        if (!p.pulado_hoje && g(p.exercicio_id) === grupo) pos = j;
      });
      const at = pos >= 0 ? pos + 1 : ps.length;
      ps = [...ps.slice(0, at), { ...nova, ordem: ps[at - 1]?.ordem ?? 0 }, ...ps.slice(at)];
      aplicadas.push({ exercicio_id: r.exercicio_id, series: n, de_nome: r.de_nome, nova: true });
    }
    usadas.push(r);
  }
  return { prescricoes: ps, aplicadas, usadas };
}

/** "Supino reto (3 séries), que ficou de fora no Upper A" — para o Hoje e o fim do treino. */
export function textoReposicoes(aplicadas: ReposicaoAplicada[], exercicios: Exercicio[]): string {
  const nome = (id: string) => exercicios.find((e) => e.id === id)?.nome ?? "Exercício";
  return aplicadas
    .map((a) => `${nome(a.exercicio_id)} (${a.series === 1 ? "1 série" : `${a.series} séries`}), que ficou de fora no ${a.de_nome}`)
    .join("; ");
}
