/** Smoke: máquinas da academia (variações novas) + inventário "Minha academia" nas trocas e reposições. */
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { tipoCarga } from "../src/lib/catalog/tipo-carga";
import { APARELHOS_DAS_FOTOS, alternarAparelho, aparelhosDoCatalogo, marcarVarios } from "../src/lib/catalog/academia";
import { listarAlternativasTroca } from "../src/lib/plan/trocar-exercicio";
import { exercicioParaBloco } from "../src/lib/treino/compensar";
import { MERITO, ESTUDOS } from "../src/lib/plan/evidencia-exercicio";
import { PerfilSchema, type AppState, type Perfil } from "../src/lib/domain";

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fail++; };
const C = CATALOG_EXERCICIOS;
const ex = (id: string) => C.find((e) => e.id === id);

// 1) Variações novas existem e herdam padrão/músculos da base
const novas: [string, string, string][] = [
  ["supino_multi_press", "supino_maquina", "peito"],
  ["supino_inclinado_multi_press", "supino_inclinado_maquina", "peito"],
  ["supino_inclinado_articulado", "supino_inclinado_maquina", "peito"],
  ["supino_declinado_articulado", "supino_maquina", "peito"],
  ["puxada_articulada_unilateral", "puxada_articulada", "costas"],
  ["desenvolvimento_multi_press", "desenvolvimento_maquina", "ombros"],
  ["crucifixo_inverso_maquina", "crucifixo_inverso", "ombros"],
  ["remada_vertical_neutra", "remada_maquina", "costas"],
  ["remada_vertical_aberta", "remada_maquina", "costas"],
  ["remada_apoiada_articulada", "remada_apoiada_peito", "costas"],
  ["remada_apoiada_articulada_unilateral", "remada_apoiada_peito", "costas"],
  ["remada_baixa_articulada", "remada_cabo", "costas"],
  ["mergulho_sentado_articulado", "mergulho_paralelas", "triceps"],
  ["rosca_scott_halter", "rosca_scott", "biceps"],
  ["rosca_scott_maquina", "rosca_scott", "biceps"],
];
for (const [id, base, grupo] of novas) {
  const v = ex(id);
  const b = ex(base)!;
  ok(!!v && v.base_id === base && v.grupo_primario === grupo && v.padrao === b.padrao, `${id}: variação de ${base} (${grupo})`);
}
ok(ex("remada_baixa_articulada")!.equipamento === "maquina", "remada baixa articulada é máquina (não cabo)");
ok(ex("mergulho_sentado_articulado")!.equipamento === "maquina" && ex("mergulho_sentado_articulado")!.composto, "paralela sentada: máquina, composto (tríceps + peito/ombro no volume)");
ok(ex("remada_apoiada_articulada_unilateral")!.unilateral === true && ex("rosca_scott_halter")!.unilateral === true, "unilaterais marcadas");
ok(new Set(C.map((e) => e.id)).size === C.length, "ids únicos no catálogo");

// 2) Tipo de carga: anilha = total; pino = pilha
for (const id of ["supino_reto_articulado", "supino_inclinado_articulado", "supino_declinado_articulado", "puxada_articulada_unilateral", "remada_apoiada_articulada", "remada_baixa_articulada", "mergulho_sentado_articulado", "rosca_scott_maquina"]) {
  ok(tipoCarga(ex(id)!) === "anilhas_total", `${id}: carga total de anilhas`);
}
for (const id of ["supino_multi_press", "remada_vertical_neutra", "crucifixo_inverso_maquina"]) {
  ok(tipoCarga(ex(id)!) === "pilha", `${id}: carga na pilha`);
}

// 3) Evidência só com estudos registrados
for (const id of novas.map((n) => n[0])) {
  const m = MERITO[id];
  if (m?.estudo) ok(!!ESTUDOS[m.estudo], `${id}: estudo registrado (${m.estudo})`);
}
ok(MERITO.supino_inclinado_multi_press?.estudo === "chaves_inclinado" && MERITO.supino_inclinado_articulado?.estudo === "chaves_inclinado", "inclinados (multi press e articulado) citam Chaves (parte de cima do peito)");
ok(tipoCarga(ex("supino_inclinado_smith")!) === "smith_total", "supino inclinado no Smith: total no Smith");

// 4) Lista da academia e atalho das fotos
const aparelhos = new Set(aparelhosDoCatalogo(C).map((e) => e.id));
ok(APARELHOS_DAS_FOTOS.every((id) => !!ex(id)), "todos os aparelhos das fotos existem no catálogo");
ok(APARELHOS_DAS_FOTOS.every((id) => aparelhos.has(id)), "todos os aparelhos das fotos aparecem na lista da academia");
ok(!aparelhos.has("supino_halteres") && aparelhos.has("rosca_scott"), "lista: sem halteres soltos, com banco Scott");
ok(JSON.stringify(alternarAparelho(["a"], "b")) === '["a","b"]' && JSON.stringify(alternarAparelho(["a", "b"], "a")) === '["b"]', "alternar liga/desliga");
ok(JSON.stringify(marcarVarios(["a"], ["a", "b"])) === '["a","b"]', "marcar vários sem repetir");

// 5) Perfil: campo opcional (perfil antigo continua válido)
const perfil: Perfil = {
  id: "smoke-academia", peso_kg: 80, altura_cm: 178, experiencia: "intermediario",
  dias_por_semana: 4, minutos_por_sessao: 60, cardio_min_semana: 0,
  equipamentos: ["barra", "halteres", "maquina", "cabo"], restricoes: [], objetivo: "hipertrofia",
  onboarding_concluido: true, parq_liberado: true, parq_respondido_em: "2026-12-01T10:00:00Z",
  parq_respostas: [false, false, false, false, false, false, false], criado_em: "2026-12-01T10:00:00Z",
};
ok(PerfilSchema.safeParse(perfil).success, "perfil sem inventário continua válido");
const comAcad: Perfil = { ...perfil, maquinas_academia: ["remada_baixa_articulada", "mergulho_sentado_articulado"] };
ok(PerfilSchema.safeParse(comAcad).success, "perfil com inventário é válido");

// 6) Troca: sem inventário igual a antes; com inventário o aparelho sobe e ganha o selo
const semInv = listarAlternativasTroca({ exercicioId: "remada_cabo", catalog: C, perfil });
const comInv = listarAlternativasTroca({ exercicioId: "remada_cabo", catalog: C, perfil: comAcad });
ok(semInv.every((a) => !a.na_academia), "sem inventário: nenhum selo de academia");
ok(comInv[0]?.exercicio.id === "remada_baixa_articulada" && comInv[0].na_academia === true, `com inventário: remada baixa articulada no topo (${comInv[0]?.exercicio.id})`);
ok(comInv[0]?.recomendado === true && /academia/.test(comInv[0]?.motivo_recomendacao ?? ""), "recomendada por ter na academia (sem histórico)");
ok(comInv.length === semInv.length, "inventário não filtra: mesma quantidade de opções");
const posSem = semInv.findIndex((a) => a.exercicio.id === "mergulho_sentado_articulado");
const tri = listarAlternativasTroca({ exercicioId: "triceps_pulley", catalog: C, perfil });
const triAcad = listarAlternativasTroca({ exercicioId: "triceps_pulley", catalog: C, perfil: comAcad });
const p0 = tri.findIndex((a) => a.exercicio.id === "mergulho_sentado_articulado");
const p1 = triAcad.findIndex((a) => a.exercicio.id === "mergulho_sentado_articulado");
ok(posSem === -1 && (p0 === -1 || p1 <= p0), `paralela sentada não vira opção de remada; no tríceps sobe com inventário (${p0} → ${p1})`);
// Histórico ainda manda: exercício já feito e evoluindo segue recomendado
const hist = {
  registros: [1, 2, 3].map((i) => ({
    id: `r${i}`, sessao_id: `s${i}`, exercicio_id: "remada_unilateral_cabo", serie_num: 1, tipo_serie: "trabalho",
    carga_kg: 40 + i * 2.5, reps: 10, rir: 2, executado_em: `2026-12-0${i * 2}T10:00:00Z`,
  })),
  estados: [], hojeIso: "2026-12-10T12:00:00Z",
} as never;
const comHist = listarAlternativasTroca({ exercicioId: "remada_cabo", catalog: C, perfil: comAcad, historico: hist });
const rec = comHist.find((a) => a.recomendado);
ok(!!rec, `com histórico e inventário, tem uma recomendada (${rec?.exercicio.id}: ${rec?.motivo_recomendacao})`);

// 7) Bloco de reposição: família na academia ganha ponto
const st = (p: Perfil) => ({ perfil: p, exercicios: C, registros: [], estados: [], sessoes: [] }) as unknown as AppState;
const blocoSem = exercicioParaBloco(st(perfil), "ombros", [], "2026-12-10");
const blocoCom = exercicioParaBloco(st({ ...perfil, maquinas_academia: ["crucifixo_inverso_maquina"] }), "ombros", [], "2026-12-10");
console.log(`  bloco ombros: sem inventário ${blocoSem?.id}, com crucifixo inverso no peck deck ${blocoCom?.id}`);
ok(blocoCom?.id === "crucifixo_inverso_maquina", "bloco de ombros usa o crucifixo inverso no peck deck quando ele está na academia");
const blocoBase = exercicioParaBloco(st({ ...perfil, maquinas_academia: ["crucifixo_inverso", "crucifixo_inverso_maquina"] }), "ombros", [], "2026-12-10");
// Com as duas marcadas, fica a mais estável e fácil de progredir (peck deck), não a de halter.
ok(blocoBase?.id === "crucifixo_inverso_maquina", "com a base marcada também, fica a versão de máquina (mais estável)");

// Peito: inventário com articulado faz ele subir na troca do inclinado
const incl = listarAlternativasTroca({ exercicioId: "supino_inclinado_halteres", catalog: C, perfil: { ...perfil, maquinas_academia: ["supino_inclinado_articulado"] } });
ok(incl.find((a) => a.exercicio.id === "supino_inclinado_articulado")?.na_academia === true, "troca do inclinado: articulado com selo da academia");

console.log(fail ? `\n${fail} FALHA(S)` : "\nOK");
process.exit(fail ? 1 : 0);
