/**
 * Smoke: subida de carga mais esperta (12/2026).
 * - Pela força (e1RM com RIR, média das séries): sobe quando o degrau de cima cabe na faixa
 *   com o RIR alvo e 1 rep de folga, sem esperar o topo numa faixa larga.
 * - Topo da faixa com RIR abaixo do alvo: sobe 1 degrau (antes travava).
 * - Volume baixo (R10) não trava a carga.
 * - Texto de "manter" diz quantas reps liberam a subida.
 */
import { decidirProgressao, repsParaSubir, subidaPelaForca } from "../src/lib/engine/progression";
import type { EstadoExercicio, GrupoMuscular, RegistroSerie, VolumeSemanal } from "../src/lib/domain";

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };

const serie = (carga: number, reps: number, rir: number, numero: number, tipo: RegistroSerie["tipo_serie"] = "trabalho"): RegistroSerie => ({
  id: `r${numero}`, sessao_id: "s", prescricao_id: "p", exercicio_id: "x", numero, tipo_serie: tipo, carga_kg: carga, reps,
  rir_percebido: rir, dor: false, executado_em: "2026-12-01T10:00:00.000Z",
});
const estado = (carga: number, faixa: [number, number], rir = 2): EstadoExercicio => ({
  exercicio_id: "x", carga_atual_kg: carga, faixa_reps: faixa, rir_alvo: rir,
  alvo_proxima_sessao: { carga_kg: carga, faixa_reps: faixa, rir_alvo: rir }, sessoes_sem_progresso: 0, ultima_progressao_em: null,
  e1rm_estimado_kg: null, pr_carga_kg: null, pr_reps: null, origem_carga: "historico", primeira_sessao: false, ultimo_top_kg: null,
  ultimo_back_off_kg: null, ultimo_rir: null, ultima_sessao_em: null, atualizado_em: "2026-12-01",
}) as unknown as EstadoExercicio;
const decidir = (e: EstadoExercicio, ss: RegistroSerie[], grupo: GrupoMuscular = "quadriceps", extra: { tecnica?: string; volume_semanal_grupo?: VolumeSemanal[] } = {}) =>
  decidirProgressao({ exercicio_id: "x", sessao_id: "s", grupo_primario: grupo, series: ss, estado: e, ...extra });

// 1) Faixa larga, carga alta: 140 × 10 @ RIR 2 (6–12) já pede 145.
{
  const d = decidir(estado(140, [6, 12]), [serie(140, 10, 2, 1), serie(140, 10, 2, 2)]);
  ok(d.acao === "subir_carga" && d.nova_carga_kg === 145, `leg press 140×10/10 @2 sobe pra 145 (got ${d.regra} ${d.acao} ${d.nova_carga_kg})`);
  ok(/força subiu/.test(d.motivo) && /~\d+ reps/.test(d.motivo), `explica pela força (${d.motivo.slice(0, 90)}…)`);
}
// 2) Meio da faixa com RIR abaixo do alvo: mantém e diz o que falta.
{
  const d = decidir(estado(45, [6, 12]), [serie(45, 8, 1, 1)], "costas");
  ok(d.acao !== "subir_carga", `puxada 45×8 @1 mantém (got ${d.regra} ${d.acao})`);
  ok(/Sobe pra 47,5 kg quando fizer \d+ reps com RIR 2/.test(d.motivo), `diz quando sobe (${d.motivo})`);
}
// 3) Topo com RIR 0: sobe um degrau só.
{
  const d = decidir(estado(30, [8, 12]), [serie(30, 12, 0, 1)], "ombros");
  ok(d.acao === "subir_carga" && d.nova_carga_kg === 32.5, `elevação 30×12 @0 sobe 1 degrau (got ${d.acao} ${d.nova_carga_kg})`);
  const d2 = decidir(estado(30, [8, 12]), [serie(30, 12, 0, 1), serie(30, 12, 1, 2)], "ombros");
  ok(d2.nova_carga_kg === 32.5, `nunca 2 degraus com RIR baixo (got ${d2.nova_carga_kg})`);
}
// 4) Fadiga entre séries: as últimas têm que caber na carga nova.
{
  const d = decidir(estado(60, [8, 12]), [serie(60, 12, 2, 1), serie(60, 11, 2, 2), serie(60, 10, 1, 3)], "peito");
  ok(d.acao !== "subir_carga", `12/11/10 com fadiga não sobe (got ${d.regra} ${d.acao})`);
  const d2 = decidir(estado(60, [8, 12]), [serie(60, 12, 2, 1), serie(60, 11, 2, 2), serie(60, 11, 1, 3)], "peito");
  ok(d2.acao === "subir_carga", `12/11/11 sobe (got ${d2.regra} ${d2.acao})`);
}
// 5) Carga leve e degrau grande: não pula 40%.
{
  const d = decidir(estado(6, [8, 12]), [serie(6, 12, 0, 1)], "ombros");
  ok(d.acao !== "subir_carga", `6 kg × 12 @0: +2,5 kg é salto grande, segura (got ${d.acao} ${d.nova_carga_kg})`);
  ok(/salto grande em 6 kg: sobe quando passar de 15 reps/.test(d.motivo), `diz que espera mais reps (${d.motivo})`);
}
// 6) Volume baixo (R10) não trava a carga.
{
  const vols = [{ grupo: "quadriceps", series_efetivas: 4 }, { grupo: "quadriceps", series_efetivas: 4 }] as unknown as VolumeSemanal[];
  const d = decidir(estado(140, [6, 12]), [serie(140, 10, 2, 1)], "quadriceps", { volume_semanal_grupo: vols });
  ok(d.acao === "subir_carga" && /Volume efetivo do grupo/.test(d.motivo), `volume baixo + força: sobe e avisa do volume (got ${d.regra} ${d.acao})`);
  const d2 = decidir(estado(140, [6, 12]), [serie(140, 7, 1, 1)], "quadriceps", { volume_semanal_grupo: vols });
  ok(d2.regra === "R10" && d2.acao === "manter_carga", `volume baixo sem força pra subir: R10 continua (got ${d2.regra})`);
}
// 7) Top set / back-off também sobe pela força.
{
  const d = decidir(estado(100, [6, 10]), [serie(100, 9, 2, 1, "top_set"), serie(87.5, 10, 2, 2, "back_off")], "quadriceps", { tecnica: "top_set_backoff" });
  ok(d.acao === "subir_carga" && d.nova_carga_kg === 105, `top set 100×9 @2 sobe pra 105 (got ${d.regra} ${d.acao} ${d.nova_carga_kg})`);
}
// 8) Sem carga externa: nada pela força.
{
  ok(subidaPelaForca({ cargaKg: 0, incKg: 2.5, series: [serie(0, 12, 2, 1)], faixaReps: [8, 12], rirAlvo: 2 }) === null, "peso do corpo: sem subida pela força");
}
// 9) "Sobe quando": quanto mais pesado (degrau relativo menor), menos reps pedem.
{
  const leve = repsParaSubir(20, 2.5, [6, 12], 2)!;
  const pesado = repsParaSubir(140, 2.5, [6, 12], 2)!;
  ok(pesado <= leve && pesado >= 6 && leve <= 12, `reps pra subir: 140 kg → ${pesado}, 20 kg → ${leve}`);
  ok(repsParaSubir(6, 2.5, [8, 12], 2) === null, "degrau grande: nenhuma rep da faixa libera (null)");
}
// 10) Dor continua mandando (R7 antes de tudo).
{
  const ss = [serie(140, 10, 2, 1), serie(140, 10, 2, 2)].map((s) => ({ ...s, dor: true }));
  ok(decidir(estado(140, [6, 12]), ss).regra === "R7", "dor: R7 antes da subida");
}

console.log(fail ? `\nsmoke:progressao-forca FALHOU (${fail})` : "\nsmoke:progressao-forca OK");
process.exit(fail ? 1 : 0);
