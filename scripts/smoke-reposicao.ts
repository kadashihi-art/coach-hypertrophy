/**
 * Smoke: exercício não feito vai pro próximo treino do mesmo músculo (só naquele dia).
 * - Pulou um exercício do treino e fez outro do mesmo treino: repõe.
 * - Fez um exercício de fora do treino do mesmo músculo: é troca, não repõe.
 * - Treino sem nenhuma série, tempo curto e a própria reposição: não repõe.
 * - Destino: próximo treino planejado com o músculo; mesmo exercício ganha séries; teto 10/sessão.
 * - Carga do exercício pulado não muda; reposição sai da base; expira em 7 dias.
 * - Recomeçar o treino devolve as reposições.
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { AppStateSchema, type AppState, type Perfil, type RegistroSerie, type Sessao } from "../src/lib/domain";
import { concluirSessao } from "../src/lib/engine/concluir-sessao";
import {
  aplicarReposicoes,
  exerciciosNaoFeitos,
  planejarReposicoes,
  reposicoesValidas,
  semReposicao,
} from "../src/lib/treino/reposicao";
import { recomecarTreinoHoje } from "../src/lib/treino/recomecar";
import { MAX_SERIES_SESSAO_GRUPO } from "../src/lib/plan/equilibrar-volume";

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const C = CATALOG_EXERCICIOS;
const HOJE = "2026-12-10";

const perfil: Perfil = {
  id: "smoke-repo", peso_kg: 80, altura_cm: 178, experiencia: "intermediario",
  dias_por_semana: 4, minutos_por_sessao: 60, cardio_min_semana: 0,
  equipamentos: ["barra", "halteres", "maquina", "cabo"], restricoes: [], objetivo: "hipertrofia",
  onboarding_concluido: true, parq_liberado: true, parq_respondido_em: "2026-10-01T10:00:00.000Z",
  parq_respostas: [false, false, false, false, false, false, false], criado_em: "2026-10-01T10:00:00.000Z",
};
const g = gerarPlanoFromPerfil(perfil, C);
const grupo = (id: string) => C.find((e) => e.id === id)!.grupo_primario;
const A0 = g.sessoes[0]!;
// Exercício pulado: o primeiro de A cujo músculo aparece em outro treino do plano.
const pulado = A0.prescricoes.find((p) => g.sessoes.slice(1).some((s) => s.prescricoes.some((q) => grupo(q.exercicio_id) === grupo(p.exercicio_id))))!;
const gPulado = grupo(pulado.exercicio_id);
const destinoEsperado = g.sessoes.slice(1).find((s) => s.prescricoes.some((q) => grupo(q.exercicio_id) === gPulado))!;
const outros = A0.prescricoes.filter((p) => p.id !== pulado.id);
console.log(`pulado: ${pulado.exercicio_id} (${gPulado}) → esperado em ${destinoEsperado.nome}`);

const base: AppState = AppStateSchema.parse({
  perfil, exercicios: C, guias: [], plano: g.plano, registros: [], estados: g.estados,
  checkins: [], alertas: [], decisoes: [], volumes_semanais: [], active_sessao_id: null, logger_prescricao_id: null,
  sessoes: g.sessoes.map((s, i) => ({ ...s, data: i === 0 ? HOJE : null })),
});

function regs(sid: string, ps: { id: string; exercicio_id: string }[]): RegistroSerie[] {
  return ps.flatMap((p) => [1, 2].map((n) => ({
    id: `${sid}-${p.id}-${n}`, sessao_id: sid, prescricao_id: p.id, exercicio_id: p.exercicio_id, numero: n,
    tipo_serie: "trabalho" as const, carga_kg: 40, reps: 10, rir_percebido: 2, dor: false, executado_em: `${HOJE}T13:00:00.000Z`,
  })));
}
function emAndamento(s: AppState, sid: string, rs: RegistroSerie[], extra: Partial<Sessao> = {}): AppState {
  return {
    ...s,
    active_sessao_id: sid,
    registros: [...s.registros, ...rs],
    sessoes: s.sessoes.map((x) =>
      x.id === sid ? { ...x, status: "em_andamento" as const, data: HOJE, plano_do_dia: x.prescricoes.map((p) => p.exercicio_id), ...extra } : x,
    ),
  };
}
/** Mesmo caminho do finishSession: conclui e planeja as reposições. */
function encerrar(s: AppState, sid: string) {
  const r = concluirSessao(s, { gravarSnapshot: true, agora: `${HOJE}T14:00:00.000Z` }).state;
  return planejarReposicoes(r, sid, HOJE);
}
const carga = (s: AppState, ex: string) => s.estados.find((e) => e.exercicio_id === ex)?.alvo_proxima_sessao.carga_kg;

// —— Pulou um, fez os outros do mesmo treino ——
const s1 = emAndamento(base, A0.id, regs(A0.id, outros));
const nf = exerciciosNaoFeitos(s1, s1.sessoes.find((x) => x.id === A0.id)!);
ok(nf.length === 1 && nf[0]!.id === pulado.id, "detecta o exercício sem série");
const e1 = encerrar(s1, A0.id);
ok(e1.geradas.length === 1 && e1.geradas[0]!.destino_id === destinoEsperado.id, `vai para ${e1.geradas[0]?.destino_nome}`);
const dest = e1.state.sessoes.find((x) => x.id === destinoEsperado.id)!;
ok(dest.reposicoes_pendentes?.[0]?.exercicio_id === pulado.exercicio_id, "fica esperando no destino");
ok(carga(e1.state, pulado.exercicio_id) === carga(base, pulado.exercicio_id), "carga do pulado não muda");
ok(!e1.state.decisoes.some((d) => d.exercicio_id === pulado.exercicio_id), "nenhuma decisão de progressão para o pulado");
const forma = (ps: Sessao["prescricoes"]) => JSON.stringify(ps.map((p) => [p.id, p.exercicio_id, p.series]));
ok(forma(dest.prescricoes) === forma(base.sessoes.find((x) => x.id === dest.id)!.prescricoes), "base do destino não muda (exercícios e séries)");

// —— Aplica no início do destino ——
const ap = aplicarReposicoes({ prescricoes: dest.prescricoes, reposicoes: dest.reposicoes_pendentes, exercicios: C, estados: e1.state.estados, sessaoId: dest.id, hoje: "2026-12-12" });
ok(ap.aplicadas.length === 1, "reposição entra no dia");
const noGrupo = (ps: typeof ap.prescricoes) => ps.filter((p) => grupo(p.exercicio_id) === gPulado).reduce((n, p) => n + p.series, 0);
ok(noGrupo(ap.prescricoes) <= MAX_SERIES_SESSAO_GRUPO, `teto por sessão respeitado (${noGrupo(ap.prescricoes)})`);
const jaTinha = dest.prescricoes.some((p) => p.exercicio_id === pulado.exercicio_id);
if (jaTinha) {
  ok(ap.prescricoes.length === dest.prescricoes.length && !ap.aplicadas[0]!.nova, "mesmo exercício no destino: ganha séries");
} else {
  const nova = ap.prescricoes.find((p) => p.reposicao);
  ok(!!nova && nova.exercicio_id === pulado.exercicio_id, "exercício novo entra marcado como reposição");
  const idx = ap.prescricoes.findIndex((p) => p.reposicao);
  ok(idx > 0 && grupo(ap.prescricoes[idx - 1]!.exercicio_id) === gPulado, "entra depois do último do mesmo músculo");
  ok(semReposicao(ap.prescricoes).length === dest.prescricoes.length, "semReposicao tira a reposição (base intacta)");
}
// Expira em 7 dias.
ok(reposicoesValidas(dest.reposicoes_pendentes, "2026-12-17").length === 1, "vale até 7 dias");
ok(reposicoesValidas(dest.reposicoes_pendentes, "2026-12-18").length === 0, "expira depois de 7 dias");

// Teto: destino já com 10 séries do músculo → nada entra.
const cheio = dest.prescricoes.map((p) => (grupo(p.exercicio_id) === gPulado ? { ...p, series: MAX_SERIES_SESSAO_GRUPO } : p));
const ap2 = aplicarReposicoes({ prescricoes: cheio, reposicoes: dest.reposicoes_pendentes, exercicios: C, estados: base.estados, sessaoId: dest.id, hoje: HOJE });
ok(ap2.aplicadas.length === 0, "músculo no teto: não repõe");

// —— Trocou por exercício de fora do treino (mesmo músculo): não repõe ——
const fora = C.find((e) => e.grupo_primario === gPulado && !A0.prescricoes.some((p) => p.exercicio_id === e.id))!;
const s2 = emAndamento(base, A0.id, [...regs(A0.id, outros), ...regs(A0.id, [{ id: "extra", exercicio_id: fora.id }])]);
ok(exerciciosNaoFeitos(s2, s2.sessoes.find((x) => x.id === A0.id)!).length === 0, `fez ${fora.id} no lugar: não repõe`);

// —— Sem nenhuma série: não repõe ——
const s3 = emAndamento(base, A0.id, []);
ok(exerciciosNaoFeitos(s3, s3.sessoes.find((x) => x.id === A0.id)!).length === 0, "treino sem série: não repõe");

// —— Tempo curto (pulado_hoje) e reposição: não repõem ——
const s4 = emAndamento(base, A0.id, regs(A0.id, outros), {
  prescricoes: A0.prescricoes.map((p) => (p.id === pulado.id ? { ...p, pulado_hoje: true } : p)),
  plano_do_dia: outros.map((p) => p.exercicio_id),
});
ok(exerciciosNaoFeitos(s4, s4.sessoes.find((x) => x.id === A0.id)!).length === 0, "tirado pelo tempo curto: não repõe");
const s5 = emAndamento(base, A0.id, regs(A0.id, outros), {
  prescricoes: A0.prescricoes.map((p) => (p.id === pulado.id ? { ...p, reposicao: { de_sessao_id: "x", de_nome: "X", de_data: HOJE } } : p)),
});
ok(exerciciosNaoFeitos(s5, s5.sessoes.find((x) => x.id === A0.id)!).length === 0, "reposição não feita: não repõe de novo");

// —— Recomeçar devolve: tira o que mandou pros outros ——
const rec = recomecarTreinoHoje(e1.state, A0.id, HOJE);
ok(rec.ok, "recomeçar o treino concluído");
if (rec.ok) {
  ok(!rec.state.sessoes.some((x) => x.reposicoes_pendentes?.some((r) => r.de_sessao_id === A0.id)), "recomeçar: reposições geradas por ele saem");
}
// Recomeçar devolve as que entraram nele.
const comAplicada: AppState = {
  ...s1,
  sessoes: s1.sessoes.map((x) => (x.id === A0.id ? { ...x, reposicoes_aplicadas: dest.reposicoes_pendentes } : x)),
};
const rec2 = recomecarTreinoHoje(comAplicada, A0.id, HOJE);
ok(rec2.ok && rec2.state.sessoes.find((x) => x.id === A0.id)?.reposicoes_pendentes?.length === 1, "recomeçar: reposição aplicada volta a esperar");

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nOK smoke-reposicao");
