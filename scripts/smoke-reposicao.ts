/**
 * Smoke: reposição do volume que faltou, por músculo.
 * - Perna: sem Stiff e sem Hip thrust, com cadeira abdutora no lugar → faltam isquiotibiais e glúteos;
 *   o que a abdutora fez por tabela desconta; vai para o próximo treino de perna.
 * - Troca por exercício do mesmo músculo (supino com halteres → supino reto): não falta nada.
 * - Treino sem série, músculo só por tabela, teto 10/sessão, deload, validade 7 dias.
 * - Carga do exercício não feito não muda; base do plano não muda; recomeçar devolve.
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { AppStateSchema, type AppState, type Perfil, type Prescricao, type RegistroSerie, type Sessao } from "../src/lib/domain";
import { concluirSessao } from "../src/lib/engine/concluir-sessao";
import { aplicarReposicoes, planejarReposicoes, reposicoesValidas, semReposicao, volumeQueFaltou } from "../src/lib/treino/reposicao";
import { recomecarTreinoHoje } from "../src/lib/treino/recomecar";
import { MAX_SERIES_SESSAO_GRUPO } from "../src/lib/plan/equilibrar-volume";

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const C = CATALOG_EXERCICIOS;
const HOJE = "2026-12-10";
const grupo = (id: string) => C.find((e) => e.id === id)!.grupo_primario;

const perfil: Perfil = {
  id: "smoke-repo", peso_kg: 80, altura_cm: 178, experiencia: "intermediario",
  dias_por_semana: 4, minutos_por_sessao: 60, cardio_min_semana: 0,
  equipamentos: ["barra", "halteres", "maquina", "cabo"], restricoes: [], objetivo: "hipertrofia",
  onboarding_concluido: true, parq_liberado: true, parq_respondido_em: "2026-10-01T10:00:00.000Z",
  parq_respostas: [false, false, false, false, false, false, false], criado_em: "2026-10-01T10:00:00.000Z",
};
const g = gerarPlanoFromPerfil(perfil, C);
const upperA = g.sessoes.find((s) => s.nome === "Upper A")!;
const lowerA0 = g.sessoes.find((s) => s.nome === "Lower A")!;
const lowerB0 = g.sessoes.find((s) => s.nome === "Lower B")!;
const molde = lowerA0.prescricoes[0]!;
const presc = (sid: string, ex: string, series: number, i: number): Prescricao => ({ ...molde, id: `${sid}-p${i}`, sessao_id: sid, exercicio_id: ex, series, ordem: i });
// Perna do exemplo: agachamento, stiff, hip thrust, extensora, flexora.
const lowerA: Sessao = {
  ...lowerA0,
  prescricoes: [
    presc(lowerA0.id, "agachamento_barra", 4, 0),
    presc(lowerA0.id, "stiff_rdl", 4, 1),
    presc(lowerA0.id, "hip_thrust", 4, 2),
    presc(lowerA0.id, "cadeira_extensora", 3, 3),
    presc(lowerA0.id, "cadeira_flexora_sentada", 3, 4),
  ],
};
const lowerB: Sessao = {
  ...lowerB0,
  prescricoes: [
    presc(lowerB0.id, "leg_press", 4, 0),
    presc(lowerB0.id, "cadeira_flexora_sentada", 3, 1),
    presc(lowerB0.id, "hip_thrust_maquina", 3, 2),
    presc(lowerB0.id, "panturrilha_pe", 3, 3),
  ],
};
const base: AppState = AppStateSchema.parse({
  perfil, exercicios: C, guias: [], plano: g.plano, registros: [], estados: g.estados,
  checkins: [], alertas: [], decisoes: [], volumes_semanais: [], active_sessao_id: null, logger_prescricao_id: null,
  sessoes: g.sessoes.map((s) => (s.id === lowerA.id ? { ...lowerA, data: HOJE } : s.id === lowerB.id ? lowerB : { ...s, data: null })),
});

function regs(sid: string, feitos: [string, number][]): RegistroSerie[] {
  const sess = [lowerA, lowerB, upperA].find((x) => x.id === sid)!;
  return feitos.flatMap(([ex, n]) => Array.from({ length: n }, (_, k) => ({
    id: `${sid}-${ex}-${k}`, sessao_id: sid, prescricao_id: sess.prescricoes.find((p) => p.exercicio_id === ex)?.id ?? `${sid}-extra-${ex}`, exercicio_id: ex, numero: k + 1,
    tipo_serie: "trabalho" as const, carga_kg: 40, reps: 10, rir_percebido: 2, dor: false, executado_em: `${HOJE}T13:00:00.000Z`,
  })));
}
function emAndamento(s: AppState, sid: string, rs: RegistroSerie[]): AppState {
  return {
    ...s,
    active_sessao_id: sid,
    registros: [...s.registros, ...rs],
    sessoes: s.sessoes.map((x) =>
      x.id === sid
        ? { ...x, status: "em_andamento" as const, data: HOJE, plano_do_dia: x.prescricoes.map((p) => ({ exercicio_id: p.exercicio_id, series: p.series })) }
        : x,
    ),
  };
}
function encerrar(s: AppState, sid: string) {
  const r = concluirSessao(s, { gravarSnapshot: true, agora: `${HOJE}T14:00:00.000Z` }).state;
  return planejarReposicoes(r, sid, HOJE);
}
const carga = (s: AppState, ex: string) => s.estados.find((e) => e.exercicio_id === ex)?.alvo_proxima_sessao.carga_kg;

// —— Exemplo da perna ——
const feitosPerna: [string, number][] = [["agachamento_barra", 4], ["cadeira_extensora", 3], ["cadeira_flexora_sentada", 3], ["cadeira_abdutora", 3]];
const s1 = emAndamento(base, lowerA.id, regs(lowerA.id, feitosPerna));
const faltou = volumeQueFaltou(s1, s1.sessoes.find((x) => x.id === lowerA.id)!);
const f = (gr: string) => faltou.find((x) => x.grupo === gr);
console.log("faltou:", JSON.stringify(faltou));
ok(f("isquiotibiais")?.series === 4, `isquiotibiais: faltam 4 (stiff) → ${f("isquiotibiais")?.series}`);
ok(f("gluteos")?.series === 4, `glúteos: faltam 4 (hip thrust; abdutora desconta 1,5 por tabela) → ${f("gluteos")?.series}`);
ok(!f("quadriceps"), "quadríceps: nada falta");
ok(!f("abdutores"), "abdutores (fora do previsto): não gera reposição");
ok(!f("costas"), "costas (só por tabela no stiff): não gera reposição");
ok(JSON.stringify(f("isquiotibiais")?.nao_feitos) === JSON.stringify(["stiff_rdl"]), "isquiotibiais: stiff sem série");

// Abdutora em volume alto cobre parte do glúteo por tabela.
const sMais = emAndamento(base, lowerA.id, regs(lowerA.id, [["agachamento_barra", 4], ["cadeira_extensora", 3], ["cadeira_flexora_sentada", 3], ["cadeira_abdutora", 6]]));
ok(volumeQueFaltou(sMais, sMais.sessoes.find((x) => x.id === lowerA.id)!).find((x) => x.grupo === "gluteos")?.series === 3, "abdutora 6 séries: glúteos faltam 3");

const e1 = encerrar(s1, lowerA.id);
const gIsq = e1.geradas.find((x) => x.grupo === "isquiotibiais");
ok(gIsq?.destinos[0]?.sessao_id === lowerB.id, `isquiotibiais vão para ${gIsq?.destinos[0]?.nome}`);
const dest = e1.state.sessoes.find((x) => x.id === lowerB.id)!;
ok((dest.reposicoes_pendentes ?? []).length === 2, "Lower B espera isquiotibiais e glúteos");
ok(carga(e1.state, "stiff_rdl") === carga(base, "stiff_rdl"), "carga do stiff não muda");
ok(!e1.state.decisoes.some((d) => d.exercicio_id === "stiff_rdl" || d.exercicio_id === "hip_thrust"), "sem progressão para os não feitos");
ok(JSON.stringify(dest.prescricoes.map((p) => p.series)) === JSON.stringify(lowerB.prescricoes.map((p) => p.series)), "base do Lower B não muda");

// —— Aplica no início do Lower B ——
const ap = aplicarReposicoes({ prescricoes: dest.prescricoes, reposicoes: dest.reposicoes_pendentes, exercicios: C, hoje: "2026-12-12" });
const por = (ex: string) => ap.prescricoes.find((p) => p.exercicio_id === ex)!;
ok(por("cadeira_flexora_sentada").series === 7 && por("cadeira_flexora_sentada").series_reposicao === 4, "flexora do Lower B: +4 (isquiotibiais)");
ok(por("hip_thrust_maquina").series === 7 && por("hip_thrust_maquina").series_reposicao === 4, "hip thrust máquina: +4 (glúteos)");
ok(por("leg_press").series === 4 && !por("leg_press").series_reposicao, "leg press não muda");
ok(ap.prescricoes.length === dest.prescricoes.length, "nenhum exercício novo entra");
ok(semReposicao(ap.prescricoes).every((p) => !p.series_reposicao), "semReposicao tira a marca");

// Teto 10/sessão e distribuição entre exercícios do músculo.
const cheio = dest.prescricoes.map((p) => (p.exercicio_id === "cadeira_flexora_sentada" ? { ...p, series: 8 } : p));
const ap2 = aplicarReposicoes({ prescricoes: cheio, reposicoes: dest.reposicoes_pendentes, exercicios: C, hoje: HOJE });
ok(ap2.prescricoes.find((p) => p.exercicio_id === "cadeira_flexora_sentada")!.series === MAX_SERIES_SESSAO_GRUPO, "teto: isquiotibiais param em 10");
const dois = [...dest.prescricoes, presc(lowerB.id, "mesa_flexora", 3, 9)].filter((p) => C.some((e) => e.id === p.exercicio_id));
if (dois.length > dest.prescricoes.length) {
  const ap3 = aplicarReposicoes({ prescricoes: dois, reposicoes: dest.reposicoes_pendentes, exercicios: C, hoje: HOJE });
  const add = ap3.prescricoes.filter((p) => grupo(p.exercicio_id) === "isquiotibiais").map((p) => p.series_reposicao ?? 0);
  ok(add.every((n) => n === 2), `duas de isquiotibiais: divide +2/+2 (${add.join("/")})`);
}
// Deload e validade.
ok(aplicarReposicoes({ prescricoes: dest.prescricoes, reposicoes: dest.reposicoes_pendentes, exercicios: C, hoje: HOJE, deload: true }).aplicadas.length === 0, "semana de deload: não repõe");
ok(reposicoesValidas(dest.reposicoes_pendentes, "2026-12-17").length === 2, "vale até 7 dias");
ok(reposicoesValidas(dest.reposicoes_pendentes, "2026-12-18").length === 0, "expira depois de 7 dias");

// —— Troca por exercício do mesmo músculo: nada falta ——
const peitoA = upperA.prescricoes.find((p) => grupo(p.exercicio_id) === "peito")!;
const outroPeito = C.find((e) => e.grupo_primario === "peito" && e.id !== peitoA.exercicio_id && e.composto)!;
const feitosUpper: [string, number][] = upperA.prescricoes.map((p) => [p.id === peitoA.id ? outroPeito.id : p.exercicio_id, p.series]);
const sU = emAndamento(base, upperA.id, regs(upperA.id, feitosUpper));
const fU = volumeQueFaltou(sU, sU.sessoes.find((x) => x.id === upperA.id)!);
ok(!fU.some((x) => x.grupo === "peito"), `${peitoA.exercicio_id} → ${outroPeito.id}: peito não falta (${JSON.stringify(fU)})`);

// —— Treino sem série: nada ——
const s0 = emAndamento(base, lowerA.id, []);
ok(volumeQueFaltou(s0, s0.sessoes.find((x) => x.id === lowerA.id)!).length === 0, "treino sem série: não repõe");

// —— Recomeçar ——
const rec = recomecarTreinoHoje(e1.state, lowerA.id, HOJE);
ok(rec.ok && !rec.state.sessoes.some((x) => x.reposicoes_pendentes?.some((r) => r.de_sessao_id === lowerA.id)), "recomeçar: o que ele mandou sai");
const comAplicada: AppState = { ...s1, sessoes: s1.sessoes.map((x) => (x.id === lowerA.id ? { ...x, reposicoes_aplicadas: dest.reposicoes_pendentes } : x)) };
const rec2 = recomecarTreinoHoje(comAplicada, lowerA.id, HOJE);
ok(rec2.ok && rec2.state.sessoes.find((x) => x.id === lowerA.id)?.reposicoes_pendentes?.length === 2, "recomeçar: o que entrou nele volta a esperar");

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nOK smoke-reposicao");
