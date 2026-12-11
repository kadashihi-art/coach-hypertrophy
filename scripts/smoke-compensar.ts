/**
 * Smoke: formas de compensar a falta da semana (src/lib/treino/compensar.ts).
 * - Treino do músculo ainda na semana → repor nos próximos (recomendada); dois treinos → divide.
 * - Sem treino do músculo na semana → bloco curto (isolador) em outro treino a 48 h+ do músculo.
 * - Feedback de dor articular/recuperação ruim → deixar pra lá.
 * - Escolha gravada: bloco entra só no treino escolhido; deixar tira da conta (e não passa adiante).
 * - Automática ao encerrar; a do usuário fica. Estudos citados estão cadastrados.
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { AppStateSchema, type AppState, type Perfil, type Prescricao, type RegistroSerie, type Sessao } from "../src/lib/domain";
import { concluirSessao } from "../src/lib/engine/concluir-sessao";
import { faltaAoEncerrar, faltaDaSemana, reposicaoDoDia, semReposicao, compensacaoDe } from "../src/lib/treino/reposicao";
import {
  comCompensacao, compensacaoDaOpcao, escolherAutomaticamente, opcoesCompensacao, semAutomaticas, dicaTecnica,
} from "../src/lib/treino/compensar";
import { ESTUDOS } from "../src/lib/plan/evidencia-exercicio";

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
const upperB0 = g.sessoes.find((s) => s.nome === "Upper B")!;
const comDatas = (s: AppState, datas: Record<string, string | null>): AppState => ({
  ...s,
  sessoes: s.sessoes.map((x) => (x.id in datas ? { ...x, data: datas[x.id] ?? null, data_manual: true } : x)),
});
const AGORA = `${HOJE}T15:00:00.000Z`;
const estudosOk = (os: { estudo: unknown }[]) => os.every((o) => !o.estudo || Object.values(ESTUDOS).includes(o.estudo as never));

// Quinta: perna sem stiff e sem hip thrust.
const feitosPerna: [string, number][] = [["agachamento_barra", 4], ["cadeira_extensora", 3], ["cadeira_flexora_sentada", 3], ["cadeira_abdutora", 3]];
const e1 = encerrar(emAndamento(base, lowerA.id, regs(lowerA.id, feitosPerna)));

// —— 1) Lower B no sábado: repor nos próximos é a recomendada ——
const s1 = comDatas(e1, { [lowerB.id]: "2026-12-12", [upperA.id]: "2026-12-11", [upperB0.id]: "2026-12-13" });
const g1 = faltaAoEncerrar(s1, lowerA.id, HOJE);
const isq1 = g1.find((x) => x.grupo === "isquiotibiais")!;
const o1 = opcoesCompensacao(s1, isq1, HOJE, lowerA.id);
console.log("opções 1:", o1.map((o) => `${o.modo}${o.recomendada ? "*" : ""}: ${o.detalhe}`).join(" | "));
ok(o1.find((o) => o.recomendada)?.modo === "proximos_treinos", "treino do músculo ainda na semana: repor nos próximos (recomendada)");
ok(!o1.some((o) => o.modo === "bloco_extra"), "sem treino a 48 h+ dos treinos de perna: sem bloco curto");
ok(o1.some((o) => o.modo === "deixar"), "deixar pra lá sempre aparece");
ok(o1.every((o) => o.porque.length > 20), "toda opção explica o porquê");
ok(estudosOk(o1), "estudos citados estão cadastrados");

// —— 2) Sem treino de perna na semana (Lower B só na terça seguinte) → bloco curto no Upper B de domingo ——
const s2 = comDatas(e1, { [lowerB.id]: "2026-12-15", [upperA.id]: "2026-12-11", [upperB0.id]: "2026-12-13" });
const isq2 = faltaAoEncerrar(s2, lowerA.id, HOJE).find((x) => x.grupo === "isquiotibiais")!;
const o2 = opcoesCompensacao(s2, isq2, HOJE, lowerA.id);
console.log("opções 2:", o2.map((o) => `${o.modo}${o.recomendada ? "*" : ""}: ${o.titulo} — ${o.detalhe}`).join(" | "));
const bloco = o2.find((o) => o.modo === "bloco_extra");
ok(bloco?.recomendada === true, "sem treino do músculo na semana: bloco curto é a recomendada");
ok(bloco?.sessao_id === upperB0.id, `bloco no treino a 48 h+ da perna (Upper B de domingo, não o Upper A de sexta) → ${bloco?.titulo}`);
ok(bloco?.exercicio_id === "cadeira_flexora_sentada", `isolador com melhor evidência: flexora sentada → ${bloco?.exercicio_id}`);
ok(bloco?.series === 4 && /Maeo/.test(bloco?.estudo?.ref ?? ""), "4 séries, citando o estudo da flexora sentada");
const glu2 = opcoesCompensacao(s2, faltaAoEncerrar(s2, lowerA.id, HOJE).find((x) => x.grupo === "gluteos")!, HOJE, lowerA.id).find((o) => o.modo === "bloco_extra");
ok(!!glu2 && !C.find((e) => e.id === glu2.exercicio_id)!.composto, `glúteos: isolador no bloco (${glu2?.exercicio_id})`);
ok(o2.find((o) => o.modo === "proximos_treinos")?.detalhe.includes("semana que vem") === true, "alternativa: passar para a semana que vem");

// —— 3) Dor articular no posterior → deixar ——
const s3: AppState = {
  ...s1,
  feedbacks_musculo: [{ id: "fb1", grupo: "isquiotibiais", data: HOJE, momento: "pos", sessao_id: lowerA.id, estimulo: 1, articulacao: true, registrado_em: AGORA }],
};
const o3 = opcoesCompensacao(s3, isq1, HOJE, lowerA.id);
ok(o3.find((o) => o.recomendada)?.modo === "deixar", "articulação incomodou: deixar pra lá é a recomendada");
ok(/articula/.test(o3.find((o) => o.modo === "deixar")!.porque), "o porquê cita o feedback");

// —— 4) Dois treinos de perna na semana: divide ——
const s4: AppState = comDatas(
  { ...e1, sessoes: e1.sessoes.map((x) => (x.id === upperB0.id ? { ...x, prescricoes: [...x.prescricoes, presc(upperB0.id, "cadeira_flexora_sentada", 3, 20)] } : x)) },
  { [lowerB.id]: "2026-12-12", [upperA.id]: "2026-12-11", [upperB0.id]: "2026-12-13" },
);
const isq4 = faltaAoEncerrar(s4, lowerA.id, HOJE).find((x) => x.grupo === "isquiotibiais")!;
ok(JSON.stringify(isq4.destinos.map((d) => d.series)) === "[2,2]", `dois treinos do músculo: divide +2/+2 (${isq4.destinos.map((d) => d.series).join("/")})`);
ok(/Remmert/.test(opcoesCompensacao(s4, isq4, HOJE, lowerA.id)[0]!.estudo?.ref ?? ""), "porquê do dividir cita o volume por sessão");
const lb4 = s4.sessoes.find((x) => x.id === lowerB.id)!;
const ap4 = reposicaoDoDia({ state: s4, sessaoId: lowerB.id, prescricoes: lb4.prescricoes, hoje: "2026-12-12" });
ok(ap4.prescricoes.find((p) => p.exercicio_id === "cadeira_flexora_sentada")?.series_reposicao === 2, "no sábado entra só metade (+2); o resto fica pro domingo");

// —— 5) Bloco escolhido: entra só no Upper B ——
const s5 = comCompensacao(s2, compensacaoDaOpcao(bloco!, "isquiotibiais", HOJE, false, AGORA));
const ub = s5.sessoes.find((x) => x.id === upperB0.id)!;
const ap5 = reposicaoDoDia({ state: s5, sessaoId: upperB0.id, prescricoes: ub.prescricoes, hoje: "2026-12-13" });
const extra = ap5.prescricoes.find((p) => p.reposicao_extra);
ok(extra?.exercicio_id === "cadeira_flexora_sentada" && extra.series === 4 && extra.series_reposicao === 4, "Upper B: +4 de flexora sentada no fim, só hoje");
ok(extra!.ordem > Math.max(...ub.prescricoes.map((p) => p.ordem)), "o bloco vai no fim do treino");
ok((extra?.carga.trabalho_kg ?? 0) > 0, `carga vem da memória de carga (${extra?.carga.trabalho_kg} kg)`);
ok(semReposicao(ap5.prescricoes).length === ub.prescricoes.length, "semReposicao tira o bloco");
ok(ap5.aplicadas.some((a) => a.extra && a.grupo === "isquiotibiais"), "aplicada marcada como bloco");
const ap5b = reposicaoDoDia({ state: comDatas(s5, { [lowerB.id]: "2026-12-12" }), sessaoId: lowerB.id, prescricoes: lowerB.prescricoes, hoje: "2026-12-12" });
ok(!ap5b.aplicadas.some((a) => a.grupo === "isquiotibiais"), "com bloco escolhido, o Lower B não repõe posterior");
ok(faltaAoEncerrar(s5, lowerA.id, HOJE).find((x) => x.grupo === "isquiotibiais")?.destinos[0]?.sessao_id === upperB0.id, "fim do treino mostra o bloco como destino");
// Bloco feito: zera.
const s5f = encerrar(
  emAndamento({ ...s5, sessoes: s5.sessoes.map((x) => (x.id === upperB0.id ? { ...x, prescricoes: ap5.prescricoes } : x)) }, upperB0.id,
    ap5.prescricoes.flatMap((p) => Array.from({ length: p.series }, (_, k) => ({
      id: `ub-${p.exercicio_id}-${k}`, sessao_id: upperB0.id, prescricao_id: p.id, exercicio_id: p.exercicio_id, numero: k + 1,
      tipo_serie: "trabalho" as const, carga_kg: 30, reps: 10, rir_percebido: 2, dor: false, executado_em: "2026-12-13T13:00:00.000Z",
    }))), "2026-12-13"),
  "2026-12-13",
);
ok(!faltaDaSemana(s5f, "2026-12-13").some((x) => x.grupo === "isquiotibiais"), "bloco feito: posterior não falta mais");

// —— 6) Deixar pra lá ——
const deixar = o2.find((o) => o.modo === "deixar")!;
const s6 = comCompensacao(s2, compensacaoDaOpcao(deixar, "isquiotibiais", HOJE, false, AGORA));
ok(!faltaDaSemana(s6, HOJE).some((x) => x.grupo === "isquiotibiais"), "deixar: sai da conta da semana");
ok(faltaDaSemana(s6, HOJE).some((x) => x.grupo === "gluteos"), "os outros músculos continuam");
ok(!faltaDaSemana(s6, "2026-12-14").some((x) => x.grupo === "isquiotibiais"), "deixar: não passa para a semana seguinte");

// —— 7) Automática ao encerrar; a do usuário fica ——
const gs = faltaAoEncerrar(s2, lowerA.id, HOJE, false, { semBloco: true });
const a7 = escolherAutomaticamente(s2, gs, HOJE, lowerA.id, AGORA);
ok(compensacaoDe(a7, HOJE, "isquiotibiais")?.modo === "bloco_extra" && compensacaoDe(a7, HOJE, "isquiotibiais")?.auto === true, "ao encerrar, grava a recomendada como automática");
const u7 = comCompensacao(a7, compensacaoDaOpcao(deixar, "isquiotibiais", HOJE, false, AGORA));
const r7 = escolherAutomaticamente(semAutomaticas(u7, HOJE), gs, HOJE, lowerA.id, AGORA);
ok(compensacaoDe(r7, HOJE, "isquiotibiais")?.modo === "deixar", "escolha do usuário fica ao encerrar outro treino");
ok(compensacaoDe(r7, HOJE, "gluteos")?.auto === true, "a automática é refeita");

// —— 7b) Dois blocos no mesmo treino: no máximo 6 séries somadas ——
const ord = a7.compensacoes!.filter((c) => c.modo === "bloco_extra" && c.sessao_id === upperB0.id);
ok(ord.length === 2 && ord.reduce((n, c) => n + (c.series ?? 0), 0) <= 6, `blocos no Upper B somam no máximo 6 (${ord.map((c) => `${c.grupo} ${c.series}`).join(", ")})`);

// —— 8) Dica de técnica pra pouco tempo (falta pequena) ——
const isqPeq = { ...isq1, faltou: 2, destinos: [{ sessao_id: lowerB.id, nome: "Lower B", series: 2 }] };
ok(/Myo-reps/.test(dicaTecnica(s1, isqPeq) ?? ""), "falta pequena: sugere técnica na última série de um isolador");
ok(dicaTecnica(s1, { ...isqPeq, faltou: 4 }) === null, "falta grande: sem dica de técnica");

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nOK smoke-compensar");
