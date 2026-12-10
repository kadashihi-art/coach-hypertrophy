/**
 * Recomeçar o treino de hoje (só depois do usuário confirmar na tela).
 *
 * Vale para o treino em andamento (com ou sem série) e para o treino concluído hoje.
 * - As séries de hoje desse treino são apagadas e ele volta para "não iniciado", fixo hoje.
 * - Treino concluído: a progressão que ele aplicou volta (cargas de antes do treino, decisões
 *   saem) e as sessões planejadas voltam a usar essas cargas. Só quando é o último treino
 *   concluído com aqueles exercícios: senão desfazer apagaria a progressão de um treino depois.
 * - O volume semanal é recalculado das séries que ficaram (não conta o treino apagado).
 * - Reposições: as que entraram neste treino voltam a esperar por ele; as que ele mandou para
 *   outros treinos (exercício não feito) saem, porque o treino vai ser refeito.
 * - Alertas de volume salvos ficam (evitam reaplicar o mesmo ajuste ao concluir de novo); a tela
 *   só mostra os que ainda batem com o volume real (`alertaVolumeAindaVale`).
 */
import type { AppState, EstadoExercicio, Sessao } from "@/lib/domain";
import { aplicarEstadoNaPrescricao } from "@/lib/engine/progression";
import { voltarParaBase } from "@/lib/engine/rampa-volume";
import { volumeSemanalDosRegistros } from "@/lib/engine/volume";
import { limparPulos } from "@/lib/inteligencia/tempo-curto";
import { semReposicao } from "@/lib/treino/reposicao";

export type ResultadoRecomecar =
  | { ok: true; state: AppState; seriesApagadas: number }
  | { ok: false; motivo: "invalido" | "outro_dia" | "treino_depois" };

const feita = (s: Pick<Sessao, "status">) => s.status === "concluida" || s.status === "parcial";

/** Treino que pode ser recomeçado hoje: em andamento, ou concluído com data de hoje. */
export function podeRecomecar(state: AppState, sessaoId: string | null | undefined, hoje: string): boolean {
  if (!sessaoId || sessaoId.includes("#")) return false;
  const s = state.sessoes.find((x) => x.id === sessaoId);
  if (!s) return false;
  if (s.status === "em_andamento") return true;
  return feita(s) && s.data === hoje;
}

export function recomecarTreinoHoje(state: AppState, sessaoId: string, hoje: string): ResultadoRecomecar {
  if (!podeRecomecar(state, sessaoId, hoje)) {
    const s = state.sessoes.find((x) => x.id === sessaoId);
    return { ok: false, motivo: s && feita(s) ? "outro_dia" : "invalido" };
  }
  const sess = state.sessoes.find((x) => x.id === sessaoId)!;
  const registros = (state.registros ?? []).filter((r) => r.sessao_id !== sessaoId);
  const seriesApagadas = (state.registros ?? []).length - registros.length;

  let estados = state.estados;
  let decisoes = state.decisoes;
  if (feita(sess)) {
    const snap = sess.snapshot_conclusao;
    const exs = new Set(sess.prescricoes.map((p) => p.exercicio_id));
    // Outro treino concluído depois deste com algum dos mesmos exercícios: não dá pra voltar a carga.
    const fim = sess.finalizada_em ?? "";
    const depois = state.sessoes.some(
      (x) =>
        x.id !== sessaoId &&
        feita(x) &&
        (x.finalizada_em ?? "") > fim &&
        state.decisoes.some((d) => d.sessao_id === x.id && exs.has(d.exercicio_id)),
    );
    if (depois) return { ok: false, motivo: "treino_depois" };
    if (snap) {
      const antes = new Map<string, EstadoExercicio>(snap.estados_antes.map((e) => [e.exercicio_id, e]));
      estados = state.estados.map((e) => antes.get(e.exercicio_id) ?? e);
    }
    decisoes = state.decisoes.filter((d) => d.sessao_id !== sessaoId);
  }

  const comEstado = (ps: Sessao["prescricoes"]) =>
    ps.map((p) => {
      const est = estados.find((e) => e.exercicio_id === p.exercicio_id);
      return est ? aplicarEstadoNaPrescricao(p, est) : p;
    });
  const mudouEstado = estados !== state.estados;
  const sessoes = state.sessoes.map((x) => {
    if (x.id === sessaoId) {
      return {
        ...x,
        status: "planejada" as const,
        data: hoje,
        data_manual: true,
        iniciada_em: undefined,
        finalizada_em: undefined,
        snapshot_conclusao: undefined,
        duracao_real_min: null,
        prescricoes: comEstado(semReposicao(limparPulos(voltarParaBase(x.prescricoes)))),
        plano_do_dia: undefined,
        reposicoes_pendentes: x.reposicoes_aplicadas ?? x.reposicoes_pendentes,
        reposicoes_aplicadas: undefined,
        reposicoes_geradas: undefined,
        rest_timer: { status: "idle" as const, segundos_totais: 0, segundos_restantes: 0 },
      };
    }
    let y = x;
    if (y.reposicoes_pendentes?.some((r) => r.de_sessao_id === sessaoId)) {
      const resto = y.reposicoes_pendentes.filter((r) => r.de_sessao_id !== sessaoId);
      y = { ...y, reposicoes_pendentes: resto.length ? resto : undefined };
    }
    if (mudouEstado && (y.status === "planejada" || y.status === "parcial")) {
      return { ...y, prescricoes: comEstado(y.prescricoes) };
    }
    return y;
  });

  const ativo = state.active_sessao_id === sessaoId;
  return {
    ok: true,
    seriesApagadas,
    state: {
      ...state,
      registros,
      estados,
      decisoes,
      sessoes,
      volumes_semanais: volumeSemanalDosRegistros(registros, sessoes, state.exercicios),
      // Feedback por músculo dado no fim deste treino sai junto (o treino não aconteceu).
      ...(state.feedbacks_musculo
        ? { feedbacks_musculo: state.feedbacks_musculo.filter((f) => !(f.sessao_id === sessaoId && f.momento === "pos")) }
        : {}),
      edicao_ao_vivo: state.edicao_ao_vivo?.sessao_id === sessaoId ? null : state.edicao_ao_vivo,
      active_sessao_id: ativo ? null : state.active_sessao_id,
      logger_prescricao_id: ativo ? null : state.logger_prescricao_id,
    },
  };
}
