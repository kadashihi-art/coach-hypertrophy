/**
 * Smoke: reposição pelo volume da SEMANA, por músculo (seg–dom).
 * - Perna (quinta): sem Stiff e sem Hip thrust, com cadeira abdutora no lugar → faltam isquiotibiais
 *   e glúteos; o que a abdutora fez por tabela desconta; entra no Lower B da mesma semana.
 * - Feita a reposição, a falta zera (não repõe duas vezes). Séries a mais em outro dia compensam.
 * - Virada de semana: o que a semana terminou devendo passa UMA vez para a seguinte (não vira
 *   dívida eterna); semana passada de deload não passa nada.
 * - Troca por exercício do mesmo músculo não deixa falta.
 * - Treino sem série, músculo só por tabela, teto 10/sessão, deload, recomeçar.
 * - Carga do exercício não feito não muda; base do plano não muda.
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { AppStateSchema, type AppState, type Perfil, type Prescricao, type RegistroSerie, type Sessao } from "../src/lib/domain";
import { concluirSessao } from "../src/lib/engine/concluir-sessao";
import { aplicarReposicoes, faltaAoEncerrar, faltaDaSemana, reposicaoDoDia, semReposicao } from "../src/lib/treino/reposicao";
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

function regs(sid: string, feitos: [string, number][], dia = HOJE): RegistroSerie[] {
  const sess = [lowerA, lowerB, upperA].find((x) => x.id === sid)!;
  return feitos.flatMap(([ex, n]) => Array.from({ length: n }, (_, k) => ({
    id: `${sid}-${dia}-${ex}-${k}`, sessao_id: sid, prescricao_id: sess.prescricoes.find((p) => p.exercicio_id === ex)?.id ?? `${sid}-extra-${ex}`, exercicio_id: ex, numero: k + 1,
    tipo_serie: "trabalho" as const, carga_kg: 40, reps: 10, rir_percebido: 2, dor: false, executado_em: `${dia}T13:00:00.000Z`,
  })));
}
function emAndamento(s: AppState, sid: string, rs: RegistroSerie[], dia = HOJE): AppState {
  return {
    ...s,
    active_sessao_id: sid,
    registros: [...s.registros, ...rs],
    sessoes: s.sessoes.map((x) =>
      x.id === sid
        ? { ...x, status: "em_andamento" as const, data: dia, plano_do_dia: x.prescricoes.map((p) => ({ exercicio_id: p.exercicio_id, series: p.series - (p.series_reposicao ?? 0) })) }
        : x,
    ),
  };
}
function encerrar(s: AppState, dia = HOJE): AppState {
  return concluirSessao(s, { gravarSnapshot: true, agora: `${dia}T14:00:00.000Z` }).state;
}
const carga = (s: AppState, ex: string) => s.estados.find((e) => e.exercicio_id === ex)?.alvo_proxima_sessao.carga_kg;

const SAB = "2026-12-12"; // HOJE é quinta (semana 07–13/12)
const TER = "2026-12-08";
const SEG_SEGUINTE = "2026-12-14";
const falta = (s: AppState, dia = HOJE, incluir?: string) => faltaDaSemana(s, dia, { incluir });
const de = (fs: ReturnType<typeof faltaDaSemana>, gr: string) => fs.find((x) => x.grupo === gr);

// —— Exemplo da perna (quinta) ——
const feitosPerna: [string, number][] = [["agachamento_barra", 4], ["cadeira_extensora", 3], ["cadeira_flexora_sentada", 3], ["cadeira_abdutora", 3]];
const s1 = emAndamento(base, lowerA.id, regs(lowerA.id, feitosPerna));
const f1 = falta(s1, HOJE, lowerA.id);
console.log("falta:", JSON.stringify(f1));
ok(de(f1, "isquiotibiais")?.series === 4, `isquiotibiais: faltam 4 (stiff) → ${de(f1, "isquiotibiais")?.series}`);
ok(de(f1, "gluteos")?.series === 4, `glúteos: faltam 4 (hip thrust; abdutora desconta 1,5 por tabela) → ${de(f1, "gluteos")?.series}`);
ok(!de(f1, "quadriceps"), "quadríceps: nada falta");
ok(!de(f1, "abdutores"), "abdutores (fora do previsto): não gera reposição");
ok(!de(f1, "costas"), "costas (só por tabela no stiff): não gera reposição");
ok(JSON.stringify(de(f1, "isquiotibiais")?.nao_feitos) === JSON.stringify(["stiff_rdl"]), "isquiotibiais: stiff sem série");
ok(falta(s1, HOJE).length === 0, "treino em andamento só conta quando é o que está sendo encerrado");

const sMais = emAndamento(base, lowerA.id, regs(lowerA.id, [["agachamento_barra", 4], ["cadeira_extensora", 3], ["cadeira_flexora_sentada", 3], ["cadeira_abdutora", 6]]));
ok(de(falta(sMais, HOJE, lowerA.id), "gluteos")?.series === 3, "abdutora 6 séries: glúteos faltam 3");

const e1 = encerrar(s1);
ok(de(falta(e1), "isquiotibiais")?.series === 4 && de(falta(e1), "gluteos")?.series === 4, "concluído: a falta continua na semana");
ok(carga(e1, "stiff_rdl") === carga(base, "stiff_rdl"), "carga do stiff não muda");
ok(!e1.decisoes.some((d) => d.exercicio_id === "stiff_rdl" || d.exercicio_id === "hip_thrust"), "sem progressão para os não feitos");

// Fim do treino: o Lower B da mesma semana (sábado) recebe.
const comAgenda: AppState = { ...e1, sessoes: e1.sessoes.map((x) => (x.id === lowerB.id ? { ...x, data: SAB, data_manual: true } : x)) };
const ger = faltaAoEncerrar(comAgenda, lowerA.id, HOJE);
console.log("ao encerrar:", JSON.stringify(ger));
const gIsq = ger.find((x) => x.grupo === "isquiotibiais");
ok(gIsq?.faltou === 4 && gIsq.destinos[0]?.sessao_id === lowerB.id && gIsq.destinos[0]?.series === 4, `isquiotibiais: entram no ${gIsq?.destinos[0]?.nome} (+${gIsq?.destinos[0]?.series})`);
ok(faltaAoEncerrar(comAgenda, lowerA.id, HOJE, true).length === 0, "deload: nada ao encerrar");
const semOutro: AppState = { ...e1, sessoes: e1.sessoes.map((x) => (x.id === lowerB.id ? { ...x, data: "2026-12-15", data_manual: true } : x)) };
const dSeg = faltaAoEncerrar(semOutro, lowerA.id, HOJE).find((x) => x.grupo === "isquiotibiais")?.destinos ?? [];
ok(dSeg.length === 1 && dSeg[0]!.sessao_id === lowerB.id && dSeg[0]!.semana_seguinte === true && dSeg[0]!.series === 4, `sem outro treino na semana: vai para o ${dSeg[0]?.nome} da semana que vem (+${dSeg[0]?.series})`);
const longe: AppState = { ...e1, sessoes: e1.sessoes.map((x) => (x.id === lowerB.id ? { ...x, data: "2026-12-22", data_manual: true } : x)) };
ok((faltaAoEncerrar(longe, lowerA.id, HOJE).find((x) => x.grupo === "isquiotibiais")?.destinos.length ?? -1) === 0, "nem nesta nem na seguinte: sem destino");

// —— Início do Lower B no sábado ——
const lb = e1.sessoes.find((x) => x.id === lowerB.id)!;
ok(JSON.stringify(lb.prescricoes.map((p) => p.series)) === JSON.stringify(lowerB.prescricoes.map((p) => p.series)), "base do Lower B não muda");
const ap = reposicaoDoDia({ state: e1, prescricoes: lb.prescricoes, hoje: SAB });
const por = (ex: string) => ap.prescricoes.find((p) => p.exercicio_id === ex)!;
ok(por("cadeira_flexora_sentada").series === 7 && por("cadeira_flexora_sentada").series_reposicao === 4, "flexora do Lower B: +4 (isquiotibiais)");
ok(por("hip_thrust_maquina").series === 7 && por("hip_thrust_maquina").series_reposicao === 4, "hip thrust máquina: +4 (glúteos)");
ok(por("leg_press").series === 4 && !por("leg_press").series_reposicao, "leg press não muda");
ok(ap.prescricoes.length === lb.prescricoes.length, "nenhum exercício novo entra");
ok(semReposicao(ap.prescricoes).every((p) => !p.series_reposicao), "semReposicao tira a marca");
ok(reposicaoDoDia({ state: e1, prescricoes: lb.prescricoes, hoje: SAB, deload: true }).aplicadas.length === 0, "semana de deload: não repõe");
// —— Virada de semana: passa uma vez ——
const apSeg = reposicaoDoDia({ state: e1, prescricoes: lb.prescricoes, hoje: SEG_SEGUINTE });
const porSeg = (ex: string) => apSeg.prescricoes.find((p) => p.exercicio_id === ex)!;
ok(porSeg("cadeira_flexora_sentada").series_reposicao === 4 && porSeg("hip_thrust_maquina").series_reposicao === 4, "segunda seguinte: o que faltou na semana passada entra (+4/+4)");
ok(apSeg.aplicadas.every((a) => a.da_semana_passada), "marcado como da semana passada");
ok(de(falta(e1, SEG_SEGUINTE), "isquiotibiais")?.da_semana_passada === 4, "falta da semana seguinte traz 4 da passada");
ok(falta(e1, "2026-12-21").length === 0, "duas semanas depois: não passa de novo");
// Lower B na segunda seguinte sem a reposição: a falta segue nessa semana, mas não vai para a outra.
const lbSeg = encerrar(emAndamento(e1, lowerB.id, regs(lowerB.id, lb.prescricoes.map((p) => [p.exercicio_id, p.series]), SEG_SEGUINTE), SEG_SEGUINTE), SEG_SEGUINTE);
ok(de(falta(lbSeg, "2026-12-15"), "isquiotibiais")?.series === 4, "não repôs na segunda: ainda falta nessa semana");
ok(falta(lbSeg, "2026-12-21").length === 0, "e não passa para a semana depois (sem dívida eterna)");
// Lower B na segunda com a reposição feita: zera.
const lbSegOk = encerrar(emAndamento({ ...e1, sessoes: e1.sessoes.map((x) => (x.id === lowerB.id ? { ...x, prescricoes: apSeg.prescricoes } : x)) }, lowerB.id, regs(lowerB.id, apSeg.prescricoes.map((p) => [p.exercicio_id, p.series]), SEG_SEGUINTE), SEG_SEGUINTE), SEG_SEGUINTE);
ok(falta(lbSegOk, "2026-12-15").length === 0, "repôs na segunda: nada falta");
// Semana passada de deload: não passa nada.
const total = e1.plano!.mesociclo.total_semanas;
const inicioDeload = new Date(Date.parse("2026-12-07T12:00:00Z") - 7 * (total - 1) * 86400_000).toISOString().slice(0, 10);
// O bloco conta treinos feitos: as 5 semanas antes do deload foram treinadas (N treinos por semana).
const porSemana = e1.plano!.dias_por_semana;
const historicoBloco = Array.from({ length: 5 * porSemana }, (_, i) => ({
  id: `hist${i}`, sessao_id: `hist-${i}`, prescricao_id: "p", exercicio_id: "rosca_direta", numero: 1, tipo_serie: "trabalho",
  carga_kg: 10, reps: 10, rir_percebido: 2, dor: false,
  executado_em: new Date(Date.parse(inicioDeload + "T12:00:00Z") + (Math.floor(i / porSemana) * 7 + (i % porSemana)) * 86400_000).toISOString(),
})) as AppState["registros"];
const comDeload: AppState = { ...e1, registros: [...historicoBloco, ...e1.registros], plano: { ...e1.plano!, mesociclo: { ...e1.plano!.mesociclo, data_inicio: inicioDeload, foco: "acumulo" } } };
ok(falta(comDeload, HOJE).length > 0 && falta(comDeload, SEG_SEGUINTE).length === 0, `semana passada de deload (bloco de ${total} semanas): não passa nada`);

// Feita a reposição no Lower B, a falta da semana zera (não repõe duas vezes).
const sB = { ...e1, sessoes: e1.sessoes.map((x) => (x.id === lowerB.id ? { ...x, prescricoes: ap.prescricoes } : x)) };
const feitosB: [string, number][] = ap.prescricoes.map((p) => [p.exercicio_id, p.series]);
const e2 = encerrar(emAndamento(sB, lowerB.id, regs(lowerB.id, feitosB, SAB), SAB), SAB);
ok(e2.sessoes.find((x) => x.id === lowerB.id)?.plano_do_dia?.find((p) => p.exercicio_id === "cadeira_flexora_sentada")?.series === 3, "previsto do Lower B sem a reposição");
ok(falta(e2, SAB).length === 0, `reposição feita: nada falta na semana (${JSON.stringify(falta(e2, SAB))})`);
// Reposição feita só em parte: o resto continua.
const feitosParcial: [string, number][] = ap.prescricoes.map((p) => [p.exercicio_id, p.exercicio_id === "cadeira_flexora_sentada" ? 5 : p.series]);
const e3 = encerrar(emAndamento(sB, lowerB.id, regs(lowerB.id, feitosParcial, SAB), SAB), SAB);
ok(de(falta(e3, SAB), "isquiotibiais")?.series === 2 && !de(falta(e3, SAB), "gluteos"), "reposição feita em parte: faltam 2 de isquiotibiais");

// Séries a mais em outro dia da semana compensam (terça: Upper A + 4 de flexora fora do plano).
const feitosUpTer: [string, number][] = [...upperA.prescricoes.map((p): [string, number] => [p.exercicio_id, p.series]), ["cadeira_flexora_sentada", 4]];
const eTer = encerrar(emAndamento(base, upperA.id, regs(upperA.id, feitosUpTer, TER), TER), TER);
const sComp = emAndamento(eTer, lowerA.id, regs(lowerA.id, feitosPerna));
const fComp = falta(sComp, HOJE, lowerA.id);
ok(!de(fComp, "isquiotibiais"), `flexora a mais na terça: isquiotibiais compensados (${JSON.stringify(fComp)})`);
ok(de(fComp, "gluteos")?.series === 4, "glúteos continuam faltando 4");
// Semana passada não compensa nem deixa dívida.
const eAntes = encerrar(emAndamento(base, upperA.id, regs(upperA.id, feitosUpTer, "2026-12-04"), "2026-12-04"), "2026-12-04");
ok(de(falta(emAndamento(eAntes, lowerA.id, regs(lowerA.id, feitosPerna)), HOJE, lowerA.id), "isquiotibiais")?.series === 4, "extra da semana passada não compensa esta");

// Teto 10/sessão e distribuição entre exercícios do músculo.
const faltasA = falta(e1);
const cheio = lb.prescricoes.map((p) => (p.exercicio_id === "cadeira_flexora_sentada" ? { ...p, series: 8 } : p));
const ap2 = aplicarReposicoes({ prescricoes: cheio, faltas: faltasA, exercicios: C });
ok(ap2.prescricoes.find((p) => p.exercicio_id === "cadeira_flexora_sentada")!.series === MAX_SERIES_SESSAO_GRUPO, "teto: isquiotibiais param em 10");
const dois = [...lb.prescricoes, presc(lowerB.id, "mesa_flexora", 3, 9)].filter((p) => C.some((e) => e.id === p.exercicio_id));
if (dois.length > lb.prescricoes.length) {
  const ap3 = aplicarReposicoes({ prescricoes: dois, faltas: faltasA, exercicios: C });
  const add = ap3.prescricoes.filter((p) => grupo(p.exercicio_id) === "isquiotibiais").map((p) => p.series_reposicao ?? 0);
  ok(add.every((n) => n === 2), `duas de isquiotibiais: divide +2/+2 (${add.join("/")})`);
}

// —— Troca por exercício do mesmo músculo: nada falta ——
const peitoA = upperA.prescricoes.find((p) => grupo(p.exercicio_id) === "peito")!;
const outroPeito = C.find((e) => e.grupo_primario === "peito" && e.id !== peitoA.exercicio_id && e.composto)!;
const feitosUpper: [string, number][] = upperA.prescricoes.map((p) => [p.id === peitoA.id ? outroPeito.id : p.exercicio_id, p.series]);
const fU = falta(emAndamento(base, upperA.id, regs(upperA.id, feitosUpper)), HOJE, upperA.id);
ok(!fU.some((x) => x.grupo === "peito"), `${peitoA.exercicio_id} → ${outroPeito.id}: peito não falta (${JSON.stringify(fU)})`);

// —— Treino sem série: não entra ——
ok(falta(encerrar(emAndamento(base, lowerA.id, [])), HOJE).length === 0, "treino sem série: não repõe");

// —— Recomeçar: o treino volta a planejado e sai da conta ——
const rec = recomecarTreinoHoje(e1, lowerA.id, HOJE);
ok(rec.ok && falta(rec.state, HOJE).length === 0, "recomeçar: a falta dele sai da semana");
const recB = recomecarTreinoHoje({ ...e1, sessoes: e1.sessoes.map((x) => (x.id === lowerA.id ? { ...x, prescricoes: ap.prescricoes.map((p) => ({ ...p, sessao_id: lowerA.id })) } : x)) }, lowerA.id, HOJE);
ok(recB.ok && recB.state.sessoes.find((x) => x.id === lowerA.id)!.prescricoes.every((p) => !p.series_reposicao), "recomeçar: as séries de reposição saem");
ok(recB.ok && recB.state.sessoes.find((x) => x.id === lowerA.id)?.plano_do_dia === undefined, "recomeçar: limpa o previsto");

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nOK smoke-reposicao");
