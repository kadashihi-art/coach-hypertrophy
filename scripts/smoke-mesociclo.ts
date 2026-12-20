/**
 * Semana do mesociclo calculada pelos TREINOS FEITOS (a salva no plano fica sempre em 1),
 * nunca à frente do calendário. Treino que faltou não conta e continua por fazer.
 * - Semana vem de data_inicio; sem ela, do 1º treino registrado desde a criação do plano.
 * - Deload programado (R6) só na ÚLTIMA semana; nenhum deload depois do fim do bloco.
 * - R6 não derruba a base a cada treino da semana de deload.
 * - RIR do dia aperta ao longo do bloco e solta na semana de deload.
 */
import type { EstadoExercicio, Plano, RegistroSerie } from "../src/lib/domain";
import { avaliarCheckinDeload } from "../src/lib/engine/checkin-deload";
import { aplicarDecisao, decidirProgressao } from "../src/lib/engine/progression";
import { rirAlvoDoDia } from "../src/lib/engine/proximidade-falha";
import { emDeload } from "../src/lib/engine/tecnicas";
import { ehSemanaDeload, focoDoDia, inicioDoBloco, mesocicloEfetivo, progressoDoBloco, semanaDoBloco } from "../src/lib/plan/mesociclo";

let falhas = 0;
function ok(cond: boolean, msg: string) {
  console.log(cond ? "✓" : "✗", msg);
  if (!cond) falhas++;
}

const plano = (data_inicio: string | null, criado_em = "2026-09-01T12:00:00.000Z") =>
  ({ criado_em, mesociclo: { total_semanas: 6, semana_atual: 1, foco: "acumulo", data_inicio } }) as unknown as Plano;
const reg = (executado_em: string, sessao_id = "sess-a") =>
  ({ executado_em, sessao_id, tipo_serie: "trabalho", reps: 10, carga_kg: 50 }) as RegistroSerie;
const somaDias = (iso: string, n: number) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

// 1) Plano de 1 treino por semana, feito toda semana (seg 07/09/2026): semana acompanha o calendário.
const P = plano("2026-09-07");
const semanal = Array.from({ length: 8 }, (_, i) => reg(somaDias("2026-09-07", 7 * i) + "T12:00:00.000Z"));
const F = { plano: P, registros: semanal };
ok(semanaDoBloco(F, "2026-09-07") === 1, "dia do início = semana 1");
ok(semanaDoBloco(F, "2026-09-13") === 1, "6 dias depois ainda semana 1");
ok(semanaDoBloco(F, "2026-09-14") === 2, "7 dias depois = semana 2");
ok(semanaDoBloco(F, "2026-10-12") === 6, "5 semanas depois = semana 6");
ok(semanaDoBloco(F, "2026-10-19") === 7, "depois do bloco = semana 7");
ok(semanaDoBloco(F, "2026-09-01") === 1, "antes do início não fica < 1");

// 1b) Faltas não contam: o bloco espera os treinos que faltaram.
{
  const so4 = { plano: P, registros: semanal.slice(0, 4) };
  ok(semanaDoBloco(so4, "2026-10-19") === 5, `4 treinos feitos na semana 7 do calendário = semana 5 do bloco (got ${semanaDoBloco(so4, "2026-10-19")})`);
  ok(!ehSemanaDeload(mesocicloEfetivo(so4, "2026-10-12")), "faltou treino: a semana 6 do calendário não vira deload");
  const pr = progressoDoBloco(so4, "2026-10-19")!;
  ok(pr.feitos === 4 && pr.restantes === 2 && pr.faltaram === 2 && pr.semana_calendario === 7, `progresso: 4 feitos, 2 por fazer, 2 faltaram (got ${JSON.stringify(pr)})`);
  ok(semanaDoBloco({ plano: P, registros: [] }, "2026-10-19") === 1, "nenhum treino feito: continua na semana 1");
  // Treinar 2× na mesma semana não adianta o bloco além do calendário.
  const dobrado = { plano: P, registros: [reg("2026-09-07T10:00:00.000Z"), reg("2026-09-08T10:00:00.000Z", "sess-b"), reg("2026-09-09T10:00:00.000Z", "sess-c")] };
  ok(semanaDoBloco(dobrado, "2026-09-10") === 1, "treinos extras não passam do calendário");
  // Plano de 3×/semana: 2 de 3 na semana 1 → ainda semana 1 no dia 8.
  const P3 = { ...P, dias_por_semana: 3 } as Plano;
  const doisDeTres = { plano: P3, registros: [reg("2026-09-07T10:00:00.000Z"), reg("2026-09-09T10:00:00.000Z", "sess-b")] };
  ok(semanaDoBloco(doisDeTres, "2026-09-15") === 1, "3×/semana com 2 feitos: a semana 1 só fecha com o 3º");
  // Mesmo treino com várias séries no mesmo dia conta uma vez; aquecimento não conta.
  const aq = { ...reg("2026-09-10T10:00:00.000Z", "sess-c"), tipo_serie: "aquecimento" } as RegistroSerie;
  const repetido = { plano: P3, registros: [...doisDeTres.registros, reg("2026-09-07T11:00:00.000Z"), aq] };
  ok(progressoDoBloco(repetido, "2026-09-15")!.feitos === 2, "várias séries do mesmo treino = 1 treino; aquecimento sozinho não conta");
  // Marcado como feito no calendário (sem séries) conta.
  const marcado = { plano: P3, registros: doisDeTres.registros, sessoes: [{ id: "sess-c", status: "concluida", data: "2026-09-11" }] as never };
  ok(semanaDoBloco(marcado, "2026-09-15") === 2, "treino marcado como feito no calendário conta");
}

// 2) Sem data_inicio: 1º treino registrado depois de o plano ser criado; registros antigos não contam.
const P2 = plano(null, "2026-09-01T12:00:00.000Z");
const regs = [reg("2026-08-10T10:00:00.000Z"), reg("2026-09-03T10:00:00.000Z"), reg("2026-09-10T10:00:00.000Z"), reg("2026-09-17T10:00:00.000Z"), reg("2026-09-20T10:00:00.000Z")];
ok(inicioDoBloco({ plano: P2, registros: regs }) === "2026-09-03", "início = 1º treino desde a criação do plano");
ok(semanaDoBloco({ plano: P2, registros: regs }, "2026-09-17") === 3, "semana 3 contada a partir do 1º treino");
ok(semanaDoBloco({ plano: P2, registros: [] }, "2026-10-30") === 1, "sem início nem treino: fica a semana salva");

// 3) Deload só na última semana.
const m = (sem: number) => mesocicloEfetivo(F, ["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19"][sem - 1]!)!;
ok(m(5).semana_atual === 5 && !ehSemanaDeload(m(5)), "semana 5 é de treino (antes era deload)");
ok(ehSemanaDeload(m(6)), "semana 6 = deload programado");
ok(!ehSemanaDeload(m(7)), "depois do fim do bloco não fica em deload pra sempre");
ok(focoDoDia(m(6)) === "deload" && focoDoDia(m(4)) === "acumulo", "foco do dia vira deload só na semana 6");

// 4) R6 no motor: base guardada, não cai a cada treino da semana de deload.
const estado: EstadoExercicio = {
  exercicio_id: "supino", carga_atual_kg: 60, faixa_reps: [8, 12], rir_alvo: 2,
  alvo_proxima_sessao: { carga_kg: 60, faixa_reps: [8, 12], rir_alvo: 2 },
  sessoes_sem_progresso: 0, ultima_progressao_em: null, e1rm_estimado_kg: 80, pr_carga_kg: 60, pr_reps: 10,
  origem_carga: "historico", primeira_sessao: false, ultimo_top_kg: 60, ultimo_back_off_kg: 52.5, ultimo_rir: 2,
  ultima_sessao_em: null, ultimo_desempenho: { carga_kg: 60, reps_na_carga: [10, 10, 10], e1rm_kg: 80 },
  atualizado_em: "2026-10-01T00:00:00.000Z",
};
const series = (kg: number, i: number): RegistroSerie[] =>
  [1, 2].map((n) => ({ id: `r${i}${n}`, sessao_id: `s${i}`, prescricao_id: "p1", exercicio_id: "supino", numero: n,
    tipo_serie: "trabalho", carga_kg: kg, reps: 10, rir_percebido: 3, dor: false, executado_em: "2026-10-12T10:00:00.000Z" }));
let e = estado;
for (let i = 0; i < 3; i++) {
  const d = decidirProgressao({ exercicio_id: "supino", sessao_id: `s${i}`, grupo_primario: "peito", series: series(55, i), estado: e, mesociclo: m(6) });
  ok(d.regra === "R6" && d.acao === "deload", `treino ${i + 1} da semana 6: R6 (got ${d.regra})`);
  e = aplicarDecisao(e, d, series(55, i));
}
ok(e.carga_atual_kg === 60, `base fica em 60 kg depois da semana de deload (got ${e.carga_atual_kg})`);
const d5 = decidirProgressao({ exercicio_id: "supino", sessao_id: "x", grupo_primario: "peito", series: series(60, 9), estado, mesociclo: m(5) });
ok(d5.regra !== "R6", `semana 5 progride normalmente (got ${d5.regra})`);

// 5) Ajuste do dia: −10% só na semana 6.
const presc = [{ id: "p1", exercicio_id: "supino", ordem: 1, series: 3, carga: { trabalho_kg: 60, top_set_kg: null, origem: "historico" } } as never];
const exs = [{ id: "supino", grupo_primario: "peito", composto: true } as never];
ok(avaliarCheckinDeload({ mesociclo: m(6), prescricoes: presc, exercicios: exs }).regras.includes("R6"), "check-in da semana 6 aplica deload");
ok(!avaliarCheckinDeload({ mesociclo: m(5), prescricoes: presc, exercicios: exs }).regras.includes("R6"), "check-in da semana 5 não aplica");

// 6) RIR do dia acompanha o bloco.
const ex = { composto: false, equipamento: "maquina" } as never;
const rir = (sem: number) => rirAlvoDoDia({ exercicio: ex, foco: focoDoDia(m(sem)), semana_atual: m(sem).semana_atual, total_semanas: 6 }).alvo;
ok(rir(1) > rir(5), `RIR aperta do início (${rir(1)}) ao fim do bloco (${rir(5)})`);
ok(rir(6) === 3, `semana de deload: RIR 3 (got ${rir(6)})`);

// 7) Técnicas desligadas na semana de deload.
ok(emDeload(F, "2026-10-12") && !emDeload(F, "2026-10-05"), "técnicas desligadas só na semana 6");

if (falhas > 0) {
  console.error(`smoke:mesociclo FALHOU (${falhas})`);
  process.exit(1);
}
console.log("smoke:mesociclo OK");
