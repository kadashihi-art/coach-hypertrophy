/**
 * smoke:planos-niveis — planos de iniciante, intermediário e avançado em vários perfis:
 * cada treino cabe no tempo escolhido (+10%), tem pelo menos 3 exercícios e não repete exercício;
 * nenhum músculo principal fica zerado na semana; o catálogo tem exercício direto pra todo músculo
 * em academia, em casa com halteres e só com peso do corpo/elástico.
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS as C } from "../src/lib/catalog/exercicios";
import { GRUPOS_PRINCIPAIS, volumeSemanalDasSessoes } from "../src/lib/plan/equilibrar-volume";
import { GrupoMuscularSchema, type Equipamento, type Perfil } from "../src/lib/domain";

let fail = 0;
const ok = (c: boolean, m: string) => { if (c) console.log("PASS", m); else { fail++; console.log("FAIL", m); } };
const base = {
  id: "n", peso_kg: 80, altura_cm: 178, cardio_min_semana: 0, restricoes: [], objetivo: "hipertrofia", onboarding_concluido: false,
  parq_liberado: true, parq_respondido_em: "2026-11-04T00:00:00Z", parq_respostas: [false, false, false, false, false, false, false], criado_em: "2026-11-04T00:00:00Z",
};
const EQ: Record<string, Equipamento[]> = {
  academia: ["barra", "halteres", "maquina", "cabo", "banco", "rack", "peso_corporal"],
  casa_halteres: ["halteres", "banco", "peso_corporal"],
  peso_corporal: ["peso_corporal", "elastico"],
};
const problemas: string[] = [];
let n = 0;
for (const experiencia of ["iniciante", "intermediario", "avancado"] as const)
  for (const dias of [2, 3, 4, 5, 6])
    for (const minutos of [45, 60, 90])
      for (const [eq, equipamentos] of Object.entries(EQ)) {
        const tag = `${experiencia} ${dias}d ${minutos}min ${eq}`;
        const g = gerarPlanoFromPerfil({ ...base, experiencia, dias_por_semana: dias, minutos_por_sessao: minutos, equipamentos } as Perfil, C);
        n++;
        for (const s of g.sessoes) {
          if (s.duracao_estimada_min > Math.round(minutos * 1.1)) problemas.push(`${tag} ${s.nome}: ${s.duracao_estimada_min} min > ${minutos}`);
          if (s.prescricoes.length < 3) problemas.push(`${tag} ${s.nome}: ${s.prescricoes.length} exercícios`);
          const ids = s.prescricoes.map((p) => p.exercicio_id);
          if (new Set(ids).size !== ids.length) problemas.push(`${tag} ${s.nome}: exercício repetido`);
        }
        const v = volumeSemanalDasSessoes(g.sessoes, C);
        const zerados = GRUPOS_PRINCIPAIS.filter((gr) => (v.get(gr)?.efetivo ?? 0) === 0);
        if (zerados.length) problemas.push(`${tag}: sem nenhum treino de ${zerados.join(", ")}`);
      }
ok(problemas.length === 0, `${n} planos: tempo, ≥3 exercícios, sem repetição e sem músculo zerado${problemas.length ? `\n  ${problemas.slice(0, 10).join("\n  ")}` : ""}`);

for (const [eq, equipamentos] of Object.entries(EQ)) {
  const faltam = GRUPOS_PRINCIPAIS.filter((gr) => !C.some((e) => !e.base_id && e.grupo_primario === gr && (equipamentos as string[]).includes(e.equipamento)));
  ok(faltam.length === 0, `catálogo ${eq}: exercício direto pra todo músculo principal (${faltam.join(", ") || "ok"})`);
}
const semNenhum = GrupoMuscularSchema.options.filter((gr) => !C.some((e) => e.grupo_primario === gr));
ok(semNenhum.length === 0, `todo músculo tem exercício no catálogo (${semNenhum.join(", ") || "ok"})`);

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nsmoke:planos-niveis OK");
