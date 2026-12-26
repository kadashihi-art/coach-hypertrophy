/**
 * Smoke: escolha de exercício por qualidade (estabilidade + progressão de carga + evidência),
 * em todos os níveis, no gerador, na troca e nas "Trocas que eu sugiro".
 */
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { estabilidade, progressaoCarga, qualidadeExercicio, vantagemPratica } from "../src/lib/plan/qualidade-exercicio";
import { listarAlternativasTroca } from "../src/lib/plan/trocar-exercicio";
import { dispensarTroca, sugerirTrocas } from "../src/lib/plan/sugerir-trocas";
import type { AppState, Perfil } from "../src/lib/domain";

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const C = CATALOG_EXERCICIOS;
const ex = (id: string) => C.find((e) => e.id === id)!;

// 1) Notas: máquina > cabo > peso livre apoiado > livre > exige equilíbrio; passos de carga.
const est = (id: string) => estabilidade(ex(id)).pontos;
ok(est("supino_maquina") > est("crucifixo_cabo") && est("crucifixo_cabo") > est("supino_halteres"), "estabilidade: máquina > cabo > apoiado");
ok(est("supino_halteres") > est("elevacao_lateral") && est("elevacao_lateral") > est("agachamento_barra"), "estabilidade: apoiado > livre > exige equilíbrio");
ok(estabilidade(ex("supino_maquina"), "iniciante").pontos > est("supino_maquina"), "iniciante: estabilidade pesa mais");
ok(progressaoCarga(ex("leg_press")).pontos > progressaoCarga(ex("cadeira_extensora")).pontos, "progressão: anilhas > pilha num isolador");
ok(progressaoCarga(ex("elevacao_lateral")).pontos < 0, "progressão: halter leve num isolador é salto grande");
ok(qualidadeExercicio(ex("elevacao_lateral_elastico")).nota < qualidadeExercicio(ex("elevacao_lateral")).nota, "elástico fica abaixo do halter");
ok(!!vantagemPratica(ex("elevacao_lateral"), ex("elevacao_lateral_maquina")), `halter → máquina tem vantagem (${vantagemPratica(ex("elevacao_lateral"), ex("elevacao_lateral_maquina"))})`);
ok(vantagemPratica(ex("elevacao_lateral_maquina"), ex("elevacao_lateral")) === null, "máquina → halter: sem vantagem prática");
ok(!/pesam|salto grande/.test(vantagemPratica(ex("triceps_halteres"), ex("triceps_overhead_cabo")) ?? ""), "vantagem nunca fala de um ponto fraco");

// 2) Gerador: academia completa, todos os níveis, sai o "convencional", entra o estável.
const base: Perfil = {
  id: "q", peso_kg: 80, altura_cm: 178, experiencia: "intermediario", dias_por_semana: 4, minutos_por_sessao: 60, cardio_min_semana: 0,
  equipamentos: ["barra", "halteres", "maquina", "cabo", "banco", "rack"], restricoes: [], objetivo: "hipertrofia", onboarding_concluido: true,
  parq_liberado: true, parq_respondido_em: "2026-12-01", parq_respostas: [false, false, false, false, false, false, false], criado_em: "2026-12-01",
} as Perfil;
const ids = (p: Partial<Perfil>) => {
  const g = gerarPlanoFromPerfil({ ...base, ...p }, C);
  const sess = g.sessoes.filter((s) => g.plano.sessoes.includes(s.id));
  return { g, sess, todos: sess.flatMap((s) => s.prescricoes.map((x) => x.exercicio_id)) };
};
const INSTAVEIS = ["remada_curvada", "agachamento_barra", "elevacao_lateral", "rosca_martelo", "agachamento_goblet"];
for (const [nivel, dias, min] of [["iniciante", 3, 60], ["intermediario", 4, 60], ["avancado", 5, 90]] as const) {
  const { todos, sess, g } = ids({ experiencia: nivel, dias_por_semana: dias, minutos_por_sessao: min });
  const ruins = todos.filter((id) => INSTAVEIS.includes(id));
  ok(ruins.length === 0, `${nivel}: nenhum exercício instável/de salto grande no plano (${ruins.join(", ") || "—"})`);
  const estaveis = todos.filter((id) => ["maquina", "cabo"].includes(ex(id).equipamento)).length;
  ok(estaveis / todos.length >= 0.6, `${nivel}: maioria máquina/cabo (${estaveis}/${todos.length})`);
  // Iniciante 3×/semana não tem tríceps isolado (só compostos); quando tem, é o acima da cabeça.
  const triceps = todos.filter((id) => ex(id).padrao === "extensao_cotovelo");
  ok((triceps.length === 0 || triceps.includes("triceps_overhead_cabo")) && todos.includes("cadeira_flexora_sentada"), `${nivel}: evidência continua mandando (tríceps acima da cabeça, flexora sentada)`);
  ok(/pelo que mais rende/.test(g.plano.justificativa.texto) && /Haugen et al\., 2023/.test(g.plano.justificativa.texto), `${nivel}: justificativa explica o critério com estudo`);
  // Variedade: o mesmo exercício não domina todos os treinos de tipos diferentes.
  const contagem = new Map<string, number>();
  for (const s of sess) for (const p of new Set(s.prescricoes.map((x) => x.exercicio_id))) contagem.set(p, (contagem.get(p) ?? 0) + 1);
  const maxRep = Math.max(...contagem.values());
  ok(maxRep <= (dias === 3 ? 2 : 3), `${nivel}: exercício repete no máximo ${dias === 3 ? 2 : 3}× na semana (máx ${maxRep})`);
}
{
  // Upper A2 repete o Upper A (repetir ajuda a progredir carga).
  const { sess } = ids({ experiencia: "avancado", dias_por_semana: 5, minutos_por_sessao: 90 });
  const ua = sess.find((s) => s.nome === "Upper A")!.prescricoes.map((p) => p.exercicio_id);
  const ua2 = sess.find((s) => s.nome === "Upper A2")!.prescricoes.map((p) => p.exercicio_id);
  const comum = ua2.filter((id) => ua.includes(id)).length;
  ok(comum >= ua2.length - 1, `Upper A2 repete o Upper A (${comum}/${ua2.length})`);
  // Fase 2 / lower: panturrilha varia de ângulo entre os dois lowers.
  const lowers = sess.filter((s) => s.nome.startsWith("Lower")).map((s) => s.prescricoes.map((p) => p.exercicio_id).filter((id) => ex(id).grupo_primario === "panturrilhas"));
  ok(new Set(lowers.flat()).size >= 2, `panturrilha com mais de um ângulo na semana (${lowers.map((l) => l.join("+")).join(" / ")})`);
}
{
  // Casa (só halteres): continua montando, sem máquina.
  const { todos } = ids({ equipamentos: ["halteres", "banco"] });
  ok(todos.length > 10 && todos.every((id) => ["halteres", "peso_corporal", "banco"].includes(ex(id).equipamento)), "só halteres: plano só com o que tem");
}
{
  // Ombro com dor: evidência não força braço acima da cabeça.
  const { todos } = ids({ restricoes: ["ombro"] });
  ok(!todos.includes("triceps_overhead_cabo"), "dor no ombro: sem tríceps acima da cabeça");
}
{
  // Determinístico.
  ok(JSON.stringify(ids({}).todos) === JSON.stringify(ids({}).todos), "mesmo perfil, mesmo plano");
}

// 3) Troca: qualidade entra no ranking e explica a vantagem.
{
  const alts = listarAlternativasTroca({ exercicioId: "elevacao_lateral", catalog: C, perfil: base });
  const top = alts[0];
  ok(["elevacao_lateral_maquina", "elevacao_lateral_cabo"].includes(top?.exercicio.id), `troca da elevação com halter: topo estável (${top?.exercicio.id})`);
  ok(!!top?.recomendado && /estável/i.test(top.motivo_recomendacao ?? ""), `recomendada pela qualidade (${top?.motivo_recomendacao})`);
  const elast = alts.findIndex((a) => a.exercicio.equipamento === "elastico");
  ok(elast === -1 || elast > alts.findIndex((a) => a.exercicio.id === "elevacao_lateral_maquina"), "elástico abaixo da máquina");
  const volta = listarAlternativasTroca({ exercicioId: "elevacao_lateral_maquina", catalog: C, perfil: base });
  ok(!volta.some((a) => a.recomendado && /estável/i.test(a.motivo_recomendacao ?? "")), "da máquina pro halter: nada recomendado pela qualidade");
}

// 4) "Trocas que eu sugiro".
{
  // Plano feito pra casa (halteres), pessoa agora treina em academia completa.
  const g = gerarPlanoFromPerfil({ ...base, equipamentos: ["halteres", "banco"] }, C);
  const st = (extra: Partial<AppState> = {}) => ({
    perfil: base, exercicios: C, plano: g.plano, sessoes: g.sessoes, registros: [], estados: [], checkins: [], alertas: [],
    decisoes: [], volumes_semanais: [], guias: [], active_sessao_id: null, logger_prescricao_id: null, ...extra,
  }) as AppState;
  const s1 = sugerirTrocas(st(), "2026-12-20");
  ok(s1.length > 0 && s1.length <= 4, `sugere até 4 trocas (${s1.map((s) => `${s.de.id}→${s.para.id}`).join(", ")})`);
  ok(s1.every((s) => s.de.padrao === s.para.padrao && s.de.grupo_primario === s.para.grupo_primario), "mesmo movimento e mesmo músculo");
  ok(s1.every((s) => s.porque.length > 10 && !/pesam|salto grande/.test(s.porque)), "cada uma com o porquê");
  ok(s1.every((s) => !s.para.base_id), "sem inventário, não sugere variação de aparelho");
  const primeira = s1[0];
  const dispensado = dispensarTroca(st(), primeira.de.id, primeira.para.id);
  ok(!sugerirTrocas(dispensado, "2026-12-20").some((s) => s.de.id === primeira.de.id), "\"Agora não\" some com a sugestão e não oferece outra pro mesmo exercício");

  // Exercício que vem evoluindo não é sugerido pra troca.
  const alvo = primeira.de;
  const regs = Array.from({ length: 4 }, (_, i) => ({
    id: `r${i}`, sessao_id: `s${i}`, prescricao_id: "p", exercicio_id: alvo.id, numero: 1, tipo_serie: "trabalho", carga_kg: 20 + i * 2, reps: 10, rir_percebido: 2,
    dor: false, executado_em: `2026-12-${String(1 + i * 4).padStart(2, "0")}T10:00:00.000Z`,
  }));
  const s2 = sugerirTrocas(st({ registros: regs as unknown as AppState["registros"] }), "2026-12-20");
  ok(!s2.some((s) => s.de.id === alvo.id), `quem vem evoluindo fica (${alvo.id})`);

  // Dor recente no destino: não sugere.
  const dor = [{ ...regs[0], id: "d", exercicio_id: primeira.para.id, dor: true, executado_em: "2026-12-15T10:00:00.000Z" }];
  const s3 = sugerirTrocas(st({ registros: dor as unknown as AppState["registros"] }), "2026-12-20");
  ok(!s3.some((s) => s.para.id === primeira.para.id), "não sugere exercício com dor recente");

  // Plano que já é o melhor: nada a sugerir.
  const gBom = gerarPlanoFromPerfil(base, C);
  const sBom = sugerirTrocas({ ...st(), plano: gBom.plano, sessoes: gBom.sessoes } as AppState, "2026-12-20");
  ok(sBom.length === 0, `plano novo da academia não pede troca (${sBom.map((s) => `${s.de.id}→${s.para.id}`).join(", ") || "—"})`);
}

// 6) A × B variam: o B não repete o A quando há alternativa tão estável; o A2 repete o A de propósito.
for (const nivel of ["intermediario", "avancado"] as const) {
  for (const dias of [4, 5] as const) {
    for (const minutos of [60, 90]) {
      const { sess } = ids({ experiencia: nivel, dias_por_semana: dias, minutos_por_sessao: minutos });
      const de = (id: string) => new Set(sess.find((s) => s.id === id)?.prescricoes.map((p) => p.exercicio_id) ?? []);
      for (const t of ["lower", "upper"]) {
        const a = de(`sess-${t}-a`), b = de(`sess-${t}-b`);
        const comuns = [...a].filter((x) => b.has(x));
        ok(a.size > 0 && comuns.length <= 1, `${nivel} ${dias}d ${minutos}min: ${t} A × B repetem no máx. 1 (${comuns.join(", ") || "nenhum"})`);
      }
      if (dias === 5) ok(JSON.stringify([...de("sess-upper-a2")]) === JSON.stringify([...de("sess-upper-a")]), `${nivel} ${minutos}min: Upper A2 repete o Upper A`);
    }
  }
}
console.log(fail ? `\nsmoke:qualidade-exercicio FALHOU (${fail})` : "\nsmoke:qualidade-exercicio OK");
process.exit(fail ? 1 : 0);
