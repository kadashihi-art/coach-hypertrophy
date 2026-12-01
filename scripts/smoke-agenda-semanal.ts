/**
 * smoke:agenda-semanal — calendário, faixa e Hoje saem da mesma agenda.
 * Simula 6 semanas de um Upper/Lower 5x (início num domingo, folga dom e qua), com dias treinados,
 * dias perdidos, troca do treino de hoje e treino parcial, e checa todo dia:
 *  - treino só em dia de treino do microciclo (folga continua folga);
 *  - semana sem falta tem os 5 treinos; treino perdido não some (vira pendente no próximo dia de treino);
 *  - o treino sugerido no Hoje é o mesmo que o calendário mostra;
 *  - parcial aparece como feito.
 */
import { CATALOG_EXERCICIOS as C } from "../src/lib/catalog/exercicios";
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { agendarSessoes, derivarDias, registrarFeitoNoDia } from "../src/lib/plan/calendario";
import { agendaEfetiva } from "../src/lib/plan/pendente";
import { projetarOcorrencias } from "../src/lib/plan/projecao";
import { proximaSessao } from "../src/lib/plan/proxima-sessao";
import { arquivarConclusao } from "../src/lib/plan/repetir";
import { diasDoMicrociclo, ehDiaDeTreino, montarAgendaSemanal, treinosNaSemana } from "../src/lib/plan/agenda-semanal";
import { trocarTreinoHoje } from "../src/lib/plan/trocar-hoje";
import { seedState } from "../src/lib/seed";
import type { AppState, Perfil } from "../src/lib/domain";

let fail = 0;
const ok = (c: boolean, m: string) => { if (c) console.log("PASS", m); else { fail++; console.log("FAIL", m); } };
const add = (iso: string, n: number) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const dow = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay(); // 0 = domingo

const perfil = {
  ...seedState.perfil!, id: "agenda", peso_kg: 80, altura_cm: 178, experiencia: "intermediario", dias_por_semana: 5, minutos_por_sessao: 90,
  equipamentos: ["barra", "halteres", "maquina", "cabo"], restricoes: [], objetivo: "recomposicao", estilo_split: "upper_lower",
  dias_descanso_fixos: [0, 3], onboarding_concluido: true, parq_liberado: true, parq_respostas: [false, false, false, false, false, false, false], parq_respondido_em: "2026-10-01T00:00:00Z",
} as Perfil;
const INI = "2026-11-01"; // domingo
const g = gerarPlanoFromPerfil(perfil, C);
const plano = { ...g.plano, mesociclo: { ...g.plano.mesociclo, data_inicio: INI } };
const inicial: AppState = { ...structuredClone(seedState), perfil, plano, sessoes: agendarSessoes(g.sessoes, plano, INI), estados: g.estados, registros: [], active_sessao_id: null, dias_limpos: [] };
const folgas = new Set([0, 3]); // dom, qua
ok([...Array(7).keys()].every((i) => ehDiaDeTreino(plano, add(INI, i)) === !folgas.has(dow(add(INI, i)))), "microciclo: seg, ter, qui, sex, sáb (folga dom e qua)");

// Faz o treino do dia (como o app: repetir guarda a execução anterior no dia dela).
function treinar(st: AppState, id: string, dia: string, status: "concluida" | "parcial" = "concluida"): AppState {
  let s = st;
  const t = s.sessoes.find((x) => x.id === id)!;
  if ((t.status === "concluida" || t.status === "parcial") && t.data && t.data !== dia) s = arquivarConclusao(s, id);
  return { ...s, sessoes: s.sessoes.map((x) => (x.id === id ? { ...x, status, data: dia, data_manual: undefined, finalizada_em: `${dia}T20:00:00Z` } : x)) };
}

function checarDia(st: AppState, hoje: string, tag: string) {
  const ag = agendaEfetiva(st, hoje);
  const proj = projetarOcorrencias(st, hoje, ag);
  const futuras = proj.filter((s) => s.data && s.data >= hoje && s.status === "planejada");
  ok(futuras.every((s) => ehDiaDeTreino(plano, s.data!) || !!st.sessoes.find((x) => x.id === s.id)?.data_manual), `${tag}: nenhum treino em dia de folga`);
  ok(new Set(futuras.map((s) => s.data)).size === futuras.length, `${tag}: no máximo um treino planejado por dia`);
  const prox = proximaSessao(st, hoje);
  const primeiro = futuras.sort((a, b) => a.data!.localeCompare(b.data!))[0];
  ok(!!prox && !!primeiro && prox.id === primeiro.id.split("#")[0], `${tag}: o Hoje sugere o mesmo treino que o calendário (${prox?.nome} × ${primeiro?.nome} em ${primeiro?.data})`);
  return { ag, proj, futuras };
}

// 1) Semanas sem falta: todo dia de treino tem treino e cada semana tem os 5.
{
  let st = inicial;
  for (let i = 0; i < 21; i++) {
    const hoje = add(INI, i);
    const { futuras } = checarDia(st, hoje, `sem falta ${hoje}`);
    const deHoje = futuras.find((s) => s.data === hoje);
    ok(!!deHoje === ehDiaDeTreino(plano, hoje), `sem falta ${hoje}: ${ehDiaDeTreino(plano, hoje) ? "dia de treino com treino" : "folga sem treino"}`);
    if (deHoje) st = treinar(st, deHoje.id.split("#")[0]!, hoje);
  }
  const proj = projetarOcorrencias(st, add(INI, 21), agendaEfetiva(st, add(INI, 21)));
  for (let w = 0; w < 3; w++) {
    const ini = add(INI, w * 7), fim = add(ini, 6);
    const n = proj.filter((s) => s.data && s.data >= ini && s.data <= fim && (s.status === "concluida" || s.status === "parcial")).length;
    ok(n === 5, `semana ${w + 1}: 5 treinos feitos e no calendário (${n})`);
  }
  const futuras = proj.filter((s) => s.data && s.data >= add(INI, 21) && s.data <= add(INI, 27) && s.status === "planejada");
  ok(futuras.length === 5, `semana 4 (futura): 5 treinos previstos (${futuras.length})`);
}

// 2) Perdeu a terça: o treino não some, vai pro próximo dia de treino (quinta, não a quarta de folga).
{
  let st = inicial;
  const seg = add(INI, 8), ter = add(INI, 9), qua = add(INI, 10), qui = add(INI, 11);
  for (let i = 0; i < 8; i++) {
    const hoje = add(INI, i);
    const d = projetarOcorrencias(st, hoje).find((s) => s.data === hoje && s.status === "planejada");
    if (d) st = treinar(st, d.id.split("#")[0]!, hoje);
  }
  const segTreino = projetarOcorrencias(st, seg).find((s) => s.data === seg && s.status === "planejada")!;
  st = treinar(st, segTreino.id.split("#")[0]!, seg);
  const terPrevisto = projetarOcorrencias(st, ter).find((s) => s.data === ter && s.status === "planejada")!;
  // não treinou terça
  const { futuras, ag } = checarDia(st, qua, "perdeu terça, hoje quarta");
  ok(!futuras.some((s) => s.data === qua), "quarta (folga) continua sem treino");
  const naQuinta = futuras.find((s) => s.data === qui);
  ok(naQuinta?.id.split("#")[0] === terPrevisto.id.split("#")[0], `o treino de terça (${terPrevisto.nome}) vai pra quinta`);
  ok(ag.pendentes.some((p) => p.sessao_id === terPrevisto.id.split("#")[0]), "ele aparece como pendente (aviso no Hoje)");
  const semana = futuras.filter((s) => s.data! <= add(INI, 13));
  ok(semana.length === 3, `quinta, sexta e sábado continuam com treino (${semana.length})`);
  const terca = derivarDias(projetarOcorrencias(st, qua, ag), [ter])[0]!;
  ok(terca.status === "planejado" && terca.nome === terPrevisto.nome, `a terça perdida aparece como pendente com ${terPrevisto.nome} (não como folga)`);

  // "Treinei na terça, só não registrei": registrar no dia tira o pendente e a quinta volta ao normal.
  const reg = registrarFeitoNoDia(st, ag.sessoes, ter, terca.sessao_id, terPrevisto.id.split("#")[0]!, qua);
  const ag2 = agendaEfetiva(reg, qua);
  ok(ag2.pendentes.length === 0, "registrado na terça: nada pendente");
  const qui2 = projetarOcorrencias(reg, qua, ag2).find((s) => s.data === qui && s.status === "planejada");
  ok(!!qui2 && qui2.id.split("#")[0] !== terPrevisto.id.split("#")[0], `registrado na terça: quinta segue o plano (${qui2?.nome})`);
}

// 3) Trocar o treino de hoje: o escolhido fica hoje e a fila segue sem treino em folga.
{
  let st = inicial;
  const seg = add(INI, 8);
  const r = trocarTreinoHoje(st, st.sessoes.find((s) => s.nome === "Lower B")!.id, seg);
  ok(r.ok, "troca de hoje aceita");
  if (r.ok) {
    st = r.state;
    const { futuras } = checarDia(st, seg, "depois da troca");
    ok(futuras.find((s) => s.data === seg)?.nome === "Lower B", "hoje mostra o escolhido no calendário");
  }
}

// 4) Parcial aparece como feito; treino feito na semana passada aparece de novo nesta (sem dizer "descanso").
{
  let st = inicial;
  const seg1 = add(INI, 1);
  const t = projetarOcorrencias(st, seg1).find((s) => s.data === seg1 && s.status === "planejada")!;
  st = treinar(st, t.id.split("#")[0]!, seg1, "parcial");
  const dia = derivarDias(projetarOcorrencias(st, add(INI, 2)), [seg1])[0]!;
  ok(dia.status === "feito", "treino parcial aparece como feito no calendário");
  const seg2 = add(INI, 8);
  const proj = projetarOcorrencias(st, seg2);
  ok(proj.some((s) => s.data === seg2 && s.status === "planejada"), "segunda da semana 2 tem treino (não é descanso)");
}

// 6) Dias da semana escolhidos: plano começando numa quarta, você treina seg, ter, qui, sex, sáb.
{
  const INI2 = "2026-11-04"; // quarta
  const plano2 = { ...g.plano, mesociclo: { ...g.plano.mesociclo, data_inicio: INI2 } };
  const base: AppState = { ...inicial, plano: plano2, sessoes: agendarSessoes(g.sessoes, plano2, INI2) };
  // Sem escolher os dias, as folgas do microciclo contam da quarta: caem na quarta e no sábado,
  // e o domingo vira dia de treino (era assim que o calendário saía da sua rotina).
  ok(!ehDiaDeTreino(plano2, "2026-11-07") && ehDiaDeTreino(plano2, "2026-11-08"), "sem dias escolhidos: sábado folga e domingo treino (fora da rotina)");
  ok(treinosNaSemana(plano2, INI2) === 5 && diasDoMicrociclo(plano2, INI2).length === 5, "plano tem 5 treinos por semana e a sugestão inicial tem 5 dias");
  const DIAS = [1, 2, 4, 5, 6];
  let st: AppState = { ...base, perfil: { ...perfil, dias_treino_semana: DIAS } };
  const escolhidos = new Set(DIAS);
  const ordemMicro = [...plano2.estrutura!.fases[0]!.microciclo].filter((d) => d.sessao_id).sort((a, b) => a.dia - b.dia).map((d) => d.sessao_id);
  const primeiras = montarAgendaSemanal(st, INI2)!.ocorrencias.slice(0, 5);
  ok(JSON.stringify(primeiras.map((o) => o.sessao_id)) === JSON.stringify(ordemMicro), "dias escolhidos: os treinos seguem a ordem do plano");
  ok(primeiras[0]!.data === "2026-11-05", `dias escolhidos: o primeiro treino cai na quinta, não na quarta (${primeiras[0]!.data})`);
  for (let i = 0; i < 21; i++) {
    const hoje = add(INI2, i);
    const ag = agendaEfetiva(st, hoje);
    const futuras = projetarOcorrencias(st, hoje, ag).filter((s) => s.data && s.data >= hoje && s.status === "planejada");
    ok(futuras.every((s) => escolhidos.has(dow(s.data!))), `dias escolhidos ${hoje}: nenhum treino na quarta nem no domingo`);
    const prox = proximaSessao(st, hoje);
    const primeiro = futuras.sort((a, b) => a.data!.localeCompare(b.data!))[0];
    ok(!!prox && !!primeiro && prox.id === primeiro.id.split("#")[0], `dias escolhidos ${hoje}: Hoje = calendário`);
    const deHoje = futuras.find((s) => s.data === hoje);
    ok(!!deHoje === escolhidos.has(dow(hoje)), `dias escolhidos ${hoje}: ${escolhidos.has(dow(hoje)) ? "dia de treino com treino" : "folga sem treino"}`);
    if (deHoje) st = treinar(st, deHoje.id.split("#")[0]!, hoje);
  }
  const proj = projetarOcorrencias(st, add(INI2, 21), agendaEfetiva(st, add(INI2, 21)));
  for (let w = 0; w < 3; w++) {
    const ini = add(INI2, w * 7), fim = add(ini, 6);
    const n = proj.filter((s) => s.data && s.data >= ini && s.data <= fim && s.status === "concluida").length;
    ok(n === 5, `dias escolhidos, semana ${w + 1}: 5 treinos feitos (${n})`);
  }
  // Perdeu a sexta: vai pro sábado; o de sábado anda pra segunda (nunca pro domingo).
  let st2: AppState = { ...base, perfil: { ...perfil, dias_treino_semana: DIAS } };
  for (const dia of ["2026-11-05"]) {
    const t = projetarOcorrencias(st2, dia).find((s) => s.data === dia && s.status === "planejada")!;
    st2 = treinar(st2, t.id.split("#")[0]!, dia);
  }
  const sab = "2026-11-07";
  const ag2 = montarAgendaSemanal(st2, sab)!;
  ok(ag2.ocorrencias[0]!.data === sab && ag2.ocorrencias[0]!.pendente_de === "2026-11-06", "perdeu a sexta: o treino de sexta vai pro sábado (pendente)");
  ok(ag2.ocorrencias[1]!.data === "2026-11-09", `o de sábado anda pra segunda, não pro domingo (${ag2.ocorrencias[1]!.data})`);
}

// 5) Treino feito no dia da própria ocorrência não vira pendente só porque a mesma sessão
//    voltou na semana anterior (o dia em que você treinou continua como feito).
{
  const INI3 = "2026-11-22"; // domingo
  const plano3 = { ...g.plano, mesociclo: { ...g.plano.mesociclo, data_inicio: INI3 } };
  let st3: AppState = { ...inicial, plano: plano3, sessoes: agendarSessoes(g.sessoes, plano3, INI3) };
  // Faz os outros treinos da semana 1 e deixa o Upper A (segunda) para depois.
  for (const nome of ["Lower A", "Upper B", "Lower B"]) {
    const s = st3.sessoes.find((x) => x.nome === nome)!;
    st3 = treinar(st3, s.id, s.data!);
  }
  // Treina o Upper A na segunda da semana 2, que também é o dia dele no microciclo.
  const upperA = st3.sessoes.find((x) => x.nome === "Upper A")!;
  st3 = treinar(st3, upperA.id, "2026-11-30");
  const ag3 = agendaEfetiva(st3, "2026-12-01");
  ok(!ag3.pendentes.some((p) => p.data_original === "2026-11-30"), "Upper A treinado em 30/11 não aparece como pendente de 30/11");
  const dia = derivarDias(projetarOcorrencias(st3, "2026-12-01", ag3), ["2026-11-30"])[0]!;
  ok(dia.status === "feito" && dia.nome === "Upper A", "30/11 aparece como feito (Upper A)");
}

// 6) Agenda é só leitura e determinística.
{
  const antes = JSON.stringify(inicial);
  const a = JSON.stringify(montarAgendaSemanal(inicial, add(INI, 3)));
  ok(JSON.stringify(inicial) === antes && a === JSON.stringify(montarAgendaSemanal(inicial, add(INI, 3))), "não grava nada e dá sempre o mesmo resultado");
}

if (fail) { console.error(`\n${fail} falha(s)`); process.exit(1); }
console.log("\nsmoke:agenda-semanal OK");
