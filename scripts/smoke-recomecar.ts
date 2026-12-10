/**
 * Smoke: recomeçar o treino de hoje, trocar o treino de hoje apagando as séries e volume real.
 * - Recomeçar em andamento: séries de hoje saem, treino volta a planejado hoje.
 * - Recomeçar concluído hoje: cargas voltam ao snapshot, decisões saem, volume recalculado.
 * - Concluir → recomeçar → concluir de novo não conta o volume em dobro (falso "acima do limite").
 * - Trocar com séries: sem `descartar` recusa; com `descartar` troca e o antigo volta pra fila.
 * - Semana anterior em ano com 53 semanas (2027-W01 → 2026-W53).
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { AppStateSchema, type AppState, type Perfil, type RegistroSerie, type Sessao } from "../src/lib/domain";
import { concluirSessao } from "../src/lib/engine/concluir-sessao";
import { comVolumeRecalculado, isoWeekDoDia, volumeSemanalDosRegistros } from "../src/lib/engine/volume";
import { alertaVolumeAindaVale, previousIsoWeek } from "../src/lib/engine/alertas-volume";
import { recomecarTreinoHoje, podeRecomecar } from "../src/lib/treino/recomecar";
import { trocarTreinoHoje } from "../src/lib/plan/trocar-hoje";

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const C = CATALOG_EXERCICIOS;
const HOJE = "2026-12-10";

const perfil: Perfil = {
  id: "smoke-recomecar", peso_kg: 80, altura_cm: 178, experiencia: "intermediario",
  dias_por_semana: 4, minutos_por_sessao: 60, cardio_min_semana: 0,
  equipamentos: ["barra", "halteres", "maquina", "cabo"], restricoes: [], objetivo: "hipertrofia",
  onboarding_concluido: true, parq_liberado: true, parq_respondido_em: "2026-10-01T10:00:00.000Z",
  parq_respostas: [false, false, false, false, false, false, false], criado_em: "2026-10-01T10:00:00.000Z",
};
const g = gerarPlanoFromPerfil(perfil, C);
const A0: Sessao = { ...g.sessoes[0]!, data: HOJE };
const B0: Sessao = g.sessoes[1]!;
const base: AppState = AppStateSchema.parse({
  perfil, exercicios: C, guias: [], plano: g.plano, sessoes: [A0, ...g.sessoes.slice(1)], registros: [], estados: g.estados,
  checkins: [], alertas: [], decisoes: [], volumes_semanais: [], active_sessao_id: null, logger_prescricao_id: null,
});

function regs(sess: Sessao, kg: number, reps: number): RegistroSerie[] {
  return sess.prescricoes.flatMap((p) =>
    [1, 2, 3].map((n) => ({
      id: `${p.id}-r${n}-${kg}`, sessao_id: sess.id, prescricao_id: p.id, exercicio_id: p.exercicio_id,
      numero: n, tipo_serie: "trabalho" as const, carga_kg: kg, reps, rir_percebido: 1, dor: false,
      executado_em: `${HOJE}T13:00:00.000Z`,
    })),
  );
}
function abrir(s: AppState, sid: string, rs: RegistroSerie[]): AppState {
  return {
    ...s,
    active_sessao_id: sid,
    sessoes: s.sessoes.map((x) => (x.id === sid ? { ...x, status: "em_andamento" as const, data: HOJE, iniciada_em: `${HOJE}T12:50:00.000Z` } : x)),
    registros: [...s.registros, ...rs],
  };
}
const concluir = (s: AppState) => concluirSessao(s, { gravarSnapshot: true, agora: `${HOJE}T14:00:00.000Z` }).state;
const totalVol = (s: AppState) => s.volumes_semanais.reduce((n, v) => n + v.series_diretas, 0);
const ex1 = A0.prescricoes[0]!.exercicio_id;
const carga = (s: AppState) => s.estados.find((e) => e.exercicio_id === ex1)?.alvo_proxima_sessao.carga_kg;

// —— Recomeçar em andamento ——
const rsA = regs(A0, 60, 12);
const andando = abrir(base, A0.id, rsA.slice(0, 4));
ok(podeRecomecar(andando, A0.id, HOJE), "em andamento pode recomeçar");
const r1 = recomecarTreinoHoje(andando, A0.id, HOJE);
ok(r1.ok && r1.seriesApagadas === 4, "em andamento: 4 séries apagadas");
if (r1.ok) {
  const s = r1.state.sessoes.find((x) => x.id === A0.id)!;
  ok(s.status === "planejada" && s.data === HOJE, "em andamento: volta a planejado hoje");
  ok(r1.state.active_sessao_id === null, "em andamento: treino ativo limpo");
  ok(!r1.state.registros.some((r) => r.sessao_id === A0.id), "em andamento: sem séries do treino");
}

// —— Recomeçar concluído hoje: progressão volta ——
const feito1 = concluir(abrir(base, A0.id, rsA));
ok(feito1.sessoes.find((x) => x.id === A0.id)?.status === "concluida", "concluiu A");
ok(feito1.decisoes.some((d) => d.sessao_id === A0.id), "conclusão gerou decisões");
const vol1 = totalVol(feito1);
ok(vol1 === rsA.length, `volume = séries registradas (${vol1}/${rsA.length})`);
const r2 = recomecarTreinoHoje(feito1, A0.id, HOJE);
ok(r2.ok, "concluído hoje pode recomeçar");
if (r2.ok) {
  ok(carga(r2.state) === carga(base), `carga voltou (${carga(feito1)} → ${carga(r2.state)}, antes ${carga(base)})`);
  ok(!r2.state.decisoes.some((d) => d.sessao_id === A0.id), "decisões do treino saíram");
  ok(totalVol(r2.state) === 0, "volume recalculado sem o treino apagado");
  // Refaz e conclui de novo: volume NÃO dobra.
  const feito2 = concluir(abrir(r2.state, A0.id, rsA));
  ok(totalVol(feito2) === rsA.length, `refeito no dia: volume não dobra (${totalVol(feito2)})`);
}

// Antes: o acumulado contava em dobro. O recálculo ao carregar conserta.
const inflado: AppState = { ...feito1, volumes_semanais: feito1.volumes_semanais.map((v) => ({ ...v, series_diretas: v.series_diretas * 2, series_efetivas: v.series_efetivas * 2 })) };
ok(totalVol(comVolumeRecalculado(inflado)) === rsA.length, "ao carregar: acumulado inflado volta ao real");
ok(comVolumeRecalculado(feito1) === feito1, "ao carregar: sem diferença, mesmo objeto");

// Alerta de volume que não bate mais com o volume real some da tela.
const semana = isoWeekDoDia(HOJE);
const g1 = C.find((e) => e.id === ex1)!.grupo_primario;
const motivo = `[R11:${g1}:${semana}] Volume efetivo alto.`;
ok(!alertaVolumeAindaVale(motivo, feito1.volumes_semanais), "R11 com volume dentro do limite: não aparece");
ok(alertaVolumeAindaVale(motivo, [{ semana_iso: semana, grupo: g1, series_diretas: 40, series_indiretas: 0, series_efetivas: 40 }]), "R11 acima do limite: aparece");
ok(alertaVolumeAindaVale("Check-in: dormiu pouco", []), "alerta que não é de volume: sempre aparece");

// —— Trocar com séries ——
const comSeries = abrir(base, A0.id, rsA.slice(0, 3));
const t1 = trocarTreinoHoje(comSeries, B0.id, HOJE);
ok(!t1.ok && t1.motivo === "com_series", "trocar sem descartar: recusa");
const t2 = trocarTreinoHoje(comSeries, B0.id, HOJE, { descartar: [A0.id] });
ok(t2.ok, "trocar descartando: troca");
if (t2.ok) {
  ok(t2.seriesApagadas === 3, "trocar descartando: 3 séries apagadas");
  ok(t2.state.sessoes.find((x) => x.id === B0.id)?.data === HOJE, "B fica hoje");
  const a = t2.state.sessoes.find((x) => x.id === A0.id)!;
  ok(a.status === "planejada" && a.data !== HOJE, "A volta pra fila");
  ok(!t2.state.registros.some((r) => r.sessao_id === A0.id), "séries de A saíram");
}
// Treino já concluído hoje: trocar descartando volta a progressão e põe outro hoje.
const t3 = trocarTreinoHoje(feito1, B0.id, HOJE, { descartar: [A0.id] });
ok(t3.ok, "concluído hoje: trocar descartando");
if (t3.ok) {
  ok(carga(t3.state) === carga(base), "concluído hoje: carga voltou");
  ok(t3.state.sessoes.find((x) => x.id === B0.id)?.data === HOJE, "concluído hoje: B fica hoje");
  ok(totalVol(t3.state) === 0, "concluído hoje: volume sem o treino apagado");
}
ok(!trocarTreinoHoje(feito1, A0.id, HOJE, { descartar: [A0.id] }).ok, "não troca pelo próprio treino descartado");

// —— Outro dia não recomeça ——
const ontem: AppState = { ...feito1, sessoes: feito1.sessoes.map((x) => (x.id === A0.id ? { ...x, data: "2026-12-09" } : x)) };
const r3 = recomecarTreinoHoje(ontem, A0.id, HOJE);
ok(!r3.ok && r3.motivo === "outro_dia", "treino de outro dia: não recomeça");

// —— Volume por semana do dia do treino ——
const vs = volumeSemanalDosRegistros(feito1.registros, feito1.sessoes, C);
ok(vs.every((v) => v.semana_iso === semana), "volume na semana do dia do treino");

// —— Ano com 53 semanas ——
ok(previousIsoWeek("2027-W01") === "2026-W53", `2027-W01 → ${previousIsoWeek("2027-W01")}`);
ok(previousIsoWeek("2026-W01") === "2025-W52", `2026-W01 → ${previousIsoWeek("2026-W01")}`);
ok(previousIsoWeek("2026-W50") === "2026-W49", "2026-W50 → 2026-W49");

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nOK smoke-recomecar");
