/**
 * Como compensar o volume que faltou de um músculo na semana (determinístico).
 *
 * Opções, cada uma com o "por quê" e o estudo (só estudos cadastrados em ESTUDOS):
 * 1) Repor nos próximos treinos do músculo (padrão). O que faz crescer é o volume da semana, e
 *    repor em outro dia vale o mesmo (Schoenfeld, Grgic & Krieger, 2019). Com dois treinos do
 *    músculo ainda na semana, divide: o ganho por série cai quando a mesma sessão acumula muitas
 *    séries do músculo (Remmert, Pelland et al., pré-print).
 * 2) Bloco curto em outro treino da semana: um isolador do músculo (pouca fadiga extra) no fim
 *    de um treino que não trabalha esse músculo, a 48 h ou mais de qualquer treino dele. O
 *    exercício sai pela evidência (MERITO), pelo histórico, por equipamento e restrições. Até 4
 *    séries por músculo e 6 no treino somando os blocos.
 * 3) Deixar pra lá: uma semana com poucas séries a menos muda pouco o resultado (relação gradual,
 *    Schoenfeld, Ogborn & Krieger, 2017). É a recomendada quando o feedback do músculo indica
 *    dor articular ou recuperação ruim: somar séries aí rende menos que recuperar.
 *
 * Recomendação: recuperação ruim → deixar; senão, treino do músculo ainda nesta semana → repor
 * nos próximos; senão, bloco curto em outro treino da semana; senão, a semana que vem (só uma
 * vez); 1 série que só caberia na semana que vem → deixar.
 * Ao encerrar o treino, o app grava a recomendada (`auto`); o usuário pode trocar no fim do treino.
 * Nada muda o plano salvo: tudo vale só no dia, e a carga vem da memória de carga.
 */
import type { AppState, Compensacao, Exercicio, GrupoMuscular, Sessao } from "@/lib/domain";
import { exercicioAceitaTecnica } from "@/lib/engine/tecnicas";
import { ocorrenciasDoMusculo } from "@/lib/inteligencia/volume-autorregulado";
import { inicioDaSemana, fimDaSemana } from "@/lib/cardio";
import { agendaEfetiva } from "@/lib/plan/pendente";
import { ESTUDOS, MERITO, bonusHipertrofia, type Estudo } from "@/lib/plan/evidencia-exercicio";
import { permitido } from "@/lib/plan/trocar-exercicio";
import { inventarioAcademia } from "@/lib/catalog/academia";
import { pontosHistorico, sinalDoExercicio } from "@/lib/plan/sugestao-exercicio";
import { labelGrupo } from "@/lib/labels";
import { compensacaoDe, semReposicao, type ReposicaoGerada } from "./reposicao";

export type ModoCompensacao = Compensacao["modo"];

export type OpcaoCompensacao = {
  modo: ModoCompensacao;
  titulo: string;
  detalhe: string;
  porque: string;
  estudo: Estudo | null;
  recomendada: boolean;
  sessao_id?: string;
  exercicio_id?: string;
  series?: number;
};

/** Séries do bloco curto: até 4 por músculo (uns 10 minutos no fim do treino). */
export const MAX_SERIES_BLOCO = 4;
/** Somando os blocos de vários músculos no mesmo treino: até 6 séries (o treino não vira outro). */
export const MAX_SERIES_BLOCO_TREINO = 6;
const DIAS_RECUPERACAO = 2;
/** Feedback do músculo que ainda vale para decidir (dias). */
const JANELA_FEEDBACK_DIAS = 14;

const exDe = (exercicios: Exercicio[], id: string) => exercicios.find((e) => e.id === id);
const diaMs = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const distDias = (a: string, b: string) => Math.abs(Math.round((diaMs(a) - diaMs(b)) / 86400_000));
const lower = (g: GrupoMuscular) => labelGrupo(g).toLowerCase();
const series = (n: number) => (n === 1 ? "1 série" : `${n} séries`);

function diaDaSemana(iso?: string | null): string {
  if (!iso) return "";
  return ` de ${new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "")}`;
}

const temGrupo = (s: Sessao, exercicios: Exercicio[], g: GrupoMuscular) =>
  semReposicao(s.prescricoes).some((p) => !p.pulado_hoje && exDe(exercicios, p.exercicio_id)?.grupo_primario === g) ||
  (s.plano_do_dia ?? []).some((p) => p.series > 0 && exDe(exercicios, p.exercicio_id)?.grupo_primario === g);

/** Último feedback do músculo indica dor articular ou recuperação ruim? Devolve o motivo. */
export function sinalDeRecuperacao(state: Pick<AppState, "feedbacks_musculo">, grupo: GrupoMuscular, hoje: string): string | null {
  const oc = ocorrenciasDoMusculo(state.feedbacks_musculo ?? [], grupo);
  const ult = oc[oc.length - 1];
  if (!ult || ult.delta >= 0 || !ult.motivo) return null;
  return distDias(ult.data, hoje) <= JANELA_FEEDBACK_DIAS ? ult.motivo : null;
}

/**
 * Treino desta semana para o bloco curto: planejado, sem exercício do músculo e a pelo menos 48 h
 * de qualquer treino da semana que trabalha o músculo (feito ou planejado).
 */
export function treinoParaBloco(state: AppState, grupo: GrupoMuscular, hoje: string, excluir?: string | null): Sessao | null {
  const ini = inicioDaSemana(hoje);
  const fim = fimDaSemana(hoje);
  const agenda = agendaEfetiva(state, hoje).sessoes;
  const diasDoMusculo = agenda
    .filter((s) => !!s.data && s.data >= ini && s.data <= fim && s.status !== "pulada" && temGrupo(s, state.exercicios, grupo))
    .map((s) => s.data!);
  const candidatos = agenda
    .filter(
      (s) =>
        s.status === "planejada" &&
        s.id !== excluir &&
        !s.id.includes("#") &&
        s.prescricoes.length > 0 &&
        !!s.data &&
        s.data >= hoje &&
        s.data <= fim &&
        !temGrupo(s, state.exercicios, grupo) &&
        diasDoMusculo.every((d) => distDias(d, s.data!) >= DIAS_RECUPERACAO),
    )
    .sort((a, b) => a.data!.localeCompare(b.data!) || (a.ordem ?? 0) - (b.ordem ?? 0));
  return candidatos[0] ?? null;
}

/**
 * Melhor isolador do músculo para o bloco: o que ficou de fora (se for isolador), depois a nota
 * de evidência, o histórico (já fez, sem dor recente), máquina/cabo (fácil ir perto da falha) e
 * o que tem na academia do usuário (o exercício ou uma variação dele no inventário).
 * Sem isolador permitido, aceita composto com pontuação menor.
 */
export function exercicioParaBloco(state: AppState, grupo: GrupoMuscular, naoFeitos: string[], hoje: string, evitar: string[] = []): Exercicio | null {
  const fonte = { registros: state.registros, estados: state.estados, hojeIso: hoje };
  const cands = state.exercicios.filter(
    (e) => e.grupo_primario === grupo && !e.base_id && !evitar.includes(e.id) && permitido(e, state.perfil),
  );
  const inv = inventarioAcademia(state.perfil);
  const naAcad = (e: Exercicio) =>
    inv.size > 0 && state.exercicios.some((x) => (x.id === e.id || x.base_id === e.id) && inv.has(x.id));
  const nota = (e: Exercicio) =>
    (e.composto ? -15 : 0) +
    (naAcad(e) ? 4 : 0) +
    (naoFeitos.includes(e.id) && !e.composto ? 20 : 0) +
    bonusHipertrofia(e.id) +
    pontosHistorico(sinalDoExercicio(e, fonte)) +
    (e.equipamento === "maquina" || e.equipamento === "cabo" ? 2 : 0);
  const melhor = [...cands].sort((a, b) => nota(b) - nota(a) || a.id.localeCompare(b.id))[0] ?? null;
  // Tem a versão de máquina na academia (e não a base)? Prescreve a versão que a pessoa tem.
  if (melhor && inv.size > 0 && !inv.has(melhor.id)) {
    const versao = state.exercicios.find(
      (x) => x.base_id === melhor.id && inv.has(x.id) && !evitar.includes(x.id) && permitido(x, state.perfil),
    );
    if (versao) return versao;
  }
  return melhor;
}

/** Opções para compensar a falta de um músculo, com a recomendada marcada. */
export function opcoesCompensacao(state: AppState, f: ReposicaoGerada, hoje: string, sessaoAtual?: string | null): OpcaoCompensacao[] {
  const g = f.grupo;
  const recuperacao = sinalDeRecuperacao(state, g, hoje);
  const nestaSemana = f.destinos.filter((d) => !d.semana_seguinte);
  const seguinte = f.destinos.find((d) => d.semana_seguinte);

  const opcoes: OpcaoCompensacao[] = [];
  if (f.destinos.length) {
    const dividido = nestaSemana.length > 1;
    opcoes.push({
      modo: "proximos_treinos",
      titulo: nestaSemana.length ? `Repor nos treinos de ${lower(g)}` : "Repor no treino da semana que vem",
      detalhe: f.destinos
        .map((d) => `${d.nome}${diaDaSemana(d.data)}${d.semana_seguinte ? " da semana que vem" : ""} +${d.series}`)
        .join(" e "),
      porque: dividido
        ? "Dividido em dois treinos: o ganho por série cai quando a mesma sessão junta muitas séries do músculo."
        : nestaSemana.length
          ? "O que faz crescer é o volume da semana: repor em outro dia vale o mesmo."
          : "Não tem outro treino desse músculo nesta semana, então passa uma vez para o primeiro da semana que vem.",
      estudo: dividido ? ESTUDOS.remmert_volume_sessao : ESTUDOS.schoenfeld_2019_frequencia,
      recomendada: false,
    });
  }

  const host = treinoParaBloco(state, g, hoje, sessaoAtual);
  const ex = host ? exercicioParaBloco(state, g, f.nao_feitos, hoje, host.prescricoes.map((p) => p.exercicio_id)) : null;
  // Blocos de outros músculos já marcados nesse treino contam no limite do treino.
  const usado = host
    ? (state.compensacoes ?? [])
        .filter((c) => c.semana === inicioDaSemana(hoje) && c.grupo !== g && c.modo === "bloco_extra" && c.sessao_id === host.id)
        .reduce((n, c) => n + (c.series ?? 0), 0)
    : 0;
  const cabe = Math.min(MAX_SERIES_BLOCO, MAX_SERIES_BLOCO_TREINO - usado);
  if (host && ex && cabe >= 2) {
    const n = Math.min(f.faltou, cabe);
    const merito = MERITO[ex.id];
    opcoes.push({
      modo: "bloco_extra",
      titulo: `Bloco curto no ${host.nome}${diaDaSemana(host.data)}`,
      detalhe: `${series(n)} de ${ex.nome} no fim do treino${
        f.faltou > n ? ` (o resto, ${series(f.faltou - n)}, ${seguinte ? `vai pro ${seguinte.nome} da semana que vem` : "fica fora"})` : ""
      }`,
      porque: `Isolador no fim de outro treino repõe ${lower(g)} com pouca fadiga extra, a 48 h ou mais do próximo treino desse músculo.${merito ? ` ${merito.vantagem}` : ""}`,
      estudo: merito?.estudo ? ESTUDOS[merito.estudo] : ex.equipamento === "maquina" || ex.equipamento === "cabo" ? ESTUDOS.haugen_2023_maquina : null,
      recomendada: false,
      sessao_id: host.id,
      exercicio_id: ex.id,
      series: n,
    });
  }

  opcoes.push({
    modo: "deixar",
    titulo: "Deixar pra lá",
    detalhe: "A falta sai da conta desta semana e não passa para a próxima.",
    porque: recuperacao
      ? `No ${lower(g)}, ${recuperacao}: agora rende mais recuperar do que somar séries.`
      : `${series(f.faltou)} a menos numa semana muda pouco: o que pesa é o volume somado das semanas.`,
    estudo: recuperacao ? null : ESTUDOS.schoenfeld_2017_volume,
    recomendada: false,
  });

  const rec = recuperacao
    ? "deixar"
    : nestaSemana.length
      ? "proximos_treinos"
      : opcoes.some((o) => o.modo === "bloco_extra")
        ? "bloco_extra"
        : seguinte && f.faltou > 1
          ? "proximos_treinos"
          : "deixar";
  return opcoes.map((o) => ({ ...o, recomendada: o.modo === rec }));
}

/** Dica para pouco tempo: técnica na última série de um isolador do treino que vai repor. */
export function dicaTecnica(state: AppState, f: ReposicaoGerada): string | null {
  if (f.faltou > 2) return null;
  for (const d of f.destinos) {
    const s = state.sessoes.find((x) => x.id === d.sessao_id);
    const p = s?.prescricoes.find((q) => {
      const ex = exDe(state.exercicios, q.exercicio_id);
      return ex?.grupo_primario === f.grupo && exercicioAceitaTecnica(ex);
    });
    const ex = p ? exDe(state.exercicios, p.exercicio_id) : undefined;
    if (ex) return `Sem tempo? Myo-reps ou rest-pause na última série de ${ex.nome} contam meia série a mais cada (até 2 técnicas por treino).`;
  }
  return null;
}

/** Compensação gravável a partir de uma opção. */
export function compensacaoDaOpcao(o: OpcaoCompensacao, grupo: GrupoMuscular, hoje: string, auto: boolean, agoraIso: string): Compensacao {
  return {
    semana: inicioDaSemana(hoje),
    grupo,
    modo: o.modo,
    ...(o.sessao_id ? { sessao_id: o.sessao_id } : {}),
    ...(o.exercicio_id ? { exercicio_id: o.exercicio_id } : {}),
    ...(o.series ? { series: o.series } : {}),
    ...(auto ? { auto: true } : {}),
    escolhido_em: agoraIso,
  };
}

/** Grava (ou troca) a compensação do músculo na semana e limpa as de mais de 3 semanas. */
export function comCompensacao(state: AppState, c: Compensacao): AppState {
  const limite = new Date(diaMs(c.semana) - 21 * 86400_000).toISOString().slice(0, 10);
  const resto = (state.compensacoes ?? []).filter((x) => !(x.semana === c.semana && x.grupo === c.grupo) && x.semana >= limite);
  return { ...state, compensacoes: [...resto, c] };
}

/**
 * Ao encerrar: para cada músculo que ficou faltando sem escolha do usuário nesta semana, grava a
 * recomendada (`auto`). Escolha feita pelo usuário fica.
 */
export function escolherAutomaticamente(state: AppState, geradas: ReposicaoGerada[], hoje: string, sessaoAtual: string, agoraIso: string): AppState {
  let s = state;
  for (const f of geradas) {
    const atual = compensacaoDe(s, hoje, f.grupo);
    if (atual && !atual.auto) continue;
    const rec = opcoesCompensacao(s, f, hoje, sessaoAtual).find((o) => o.recomendada);
    if (rec) s = comCompensacao(s, compensacaoDaOpcao(rec, f.grupo, hoje, true, agoraIso));
  }
  return s;
}

/** Tira as escolhas automáticas da semana (para recalcular ao encerrar outro treino). */
export function semAutomaticas(state: AppState, hoje: string): AppState {
  const semana = inicioDaSemana(hoje);
  const cs = state.compensacoes ?? [];
  if (!cs.some((c) => c.auto && c.semana === semana)) return state;
  return { ...state, compensacoes: cs.filter((c) => !(c.auto && c.semana === semana)) };
}
