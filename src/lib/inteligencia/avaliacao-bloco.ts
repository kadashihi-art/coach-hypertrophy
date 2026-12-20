/**
 * Avaliação do bloco (6 semanas de TREINOS FEITOS). Determinística e só leitura.
 *
 * Junta, no fim do bloco, o que importa pra decidir o próximo:
 *  1. Adesão: treinos feitos × planejados, quantas semanas de calendário levou, quantos faltaram.
 *  2. Performance: força estimada (e1RM com RIR) do início ao fim em cada exercício do plano,
 *     ritmo semanal, destaques, exercícios parados e quantas vezes a carga subiu.
 *  3. Execução: quão perto da falha (RIR) as séries terminaram.
 *  4. Recuperação: séries com dor e músculos que chegaram doloridos (fecharBloco).
 *  5. Nível: reavaliação (reavaliacao.ts), mesmo se o cartão do dia estiver silenciado.
 *  6. Próximos passos: estratégias em ordem de impacto, sem códigos.
 *
 * Nada muda sozinho: o card mostra e só remonta o plano em "Confirmar e começar o novo bloco".
 */
import type { AppState, Experiencia } from "@/lib/domain";
import { ehSeriePreparatoria } from "@/lib/domain";
import { e1rmEpley } from "@/lib/engine/e1rm";
import { fecharBloco, type FechamentoBloco } from "@/lib/inteligencia/fechamento-bloco";
import { GRUPO_LABEL } from "@/lib/labels";
import { avaliarNivel, type Sugestao } from "@/lib/nivel/reavaliacao";
import { progressoDoBloco, type ProgressoBloco } from "@/lib/plan/mesociclo";
import { treinosFeitos } from "@/lib/plan/treinos-feitos";
import { diaSP } from "@/lib/inicio";

export type DesempenhoExercicio = {
  exercicio_id: string;
  nome: string;
  sessoes: number;
  carga_inicio_kg: number;
  carga_fim_kg: number;
  /** Variação % do e1RM com RIR (média das 2 primeiras × 2 últimas sessões). */
  forca_pct: number;
  /** Sessões em que a carga usada foi maior que na anterior. */
  subidas: number;
};

export type AvaliacaoBloco = {
  fase: FechamentoBloco["fase"];
  progresso: ProgressoBloco;
  adesao: {
    feitos: number;
    total: number;
    /** Semanas de calendário que o bloco levou até aqui. */
    semanas: number;
    media_por_semana: number;
    faltaram: number;
    nota: "otima" | "boa" | "baixa";
    texto: string;
  };
  performance: {
    exercicios: DesempenhoExercicio[];
    /** Mediana da variação de força entre os exercícios medidos. */
    mediana_pct: number | null;
    /** Mediana por semana de calendário. */
    ritmo_semana_pct: number | null;
    destaques: DesempenhoExercicio[];
    parados: DesempenhoExercicio[];
    subidas_de_carga: number;
    texto: string;
  };
  execucao: { series: number; falha_pct: number; folga_pct: number; texto: string } | null;
  recuperacao: { series_com_dor: number; excesso: string[]; texto: string };
  nivel: {
    declarado: Experiencia | null;
    sugestao: Sugestao | null;
    texto: string;
  };
  proximos_passos: string[];
  fechamento: FechamentoBloco;
};

const fmt = (n: number, casas = 1) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
const nomeG = (g: string) => (GRUPO_LABEL[g] ?? g).toLowerCase();
const mediana = (v: number[]) => {
  if (!v.length) return null;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
};
/** Variação de e1RM entre 2 treinos seguidos acima disso = reajuste de carga, não ganho de força. */
const SALTO_REAJUSTE = 0.25;
const NOME_NIVEL: Record<Experiencia, string> = { iniciante: "iniciante", intermediario: "intermediário", avancado: "avançado" };

/** Força (e1RM com RIR) e carga por sessão, do início ao fim do bloco, por exercício do plano. */
function desempenho(state: Pick<AppState, "registros" | "exercicios" | "sessoes">, desde: string, ate: string): DesempenhoExercicio[] {
  const doPlano = new Set(state.sessoes.flatMap((s) => s.prescricoes.map((p) => p.exercicio_id)));
  const por = new Map<string, Map<string, { e1: number; kg: number }>>();
  for (const r of state.registros) {
    if (ehSeriePreparatoria(r.tipo_serie) || r.tipo_serie === "back_off" || r.carga_kg <= 0 || r.reps <= 0 || r.reps > 15 || r.tecnica) continue;
    const dia = diaSP(r.executado_em);
    if (!dia || dia < desde || dia > ate) continue;
    const m = por.get(r.exercicio_id) ?? new Map();
    const e1 = e1rmEpley(r.carga_kg, r.reps + Math.min(3, Math.max(0, r.rir_percebido)));
    const cur = m.get(dia);
    if (!cur || e1 > cur.e1) m.set(dia, { e1, kg: r.carga_kg });
    por.set(r.exercicio_id, m);
  }
  const out: DesempenhoExercicio[] = [];
  for (const [id, m] of por) {
    if (!doPlano.has(id)) continue;
    const todos = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v);
    // A 1ª sessão é de calibração (carga estimada): com 4+ sessões ela sai da conta.
    let pts = todos.length >= 4 ? todos.slice(1) : todos;
    // Salto de mais de 25% de um treino pro outro é carga sendo descoberta (ou máquina trocada),
    // não força ganha em dias: a medida recomeça a partir do último salto.
    let ultimoSalto = 0;
    pts.forEach((p, i) => { if (i > 0 && p.e1 > pts[i - 1]!.e1 * (1 + SALTO_REAJUSTE)) ultimoSalto = i; });
    pts = pts.slice(ultimoSalto);
    if (pts.length < 3) continue;
    const n = pts.length >= 4 ? 2 : 1;
    const ini = pts.slice(0, n).reduce((a, p) => a + p.e1, 0) / n;
    const fim = pts.slice(-n).reduce((a, p) => a + p.e1, 0) / n;
    if (!(ini > 0)) continue;
    out.push({
      exercicio_id: id,
      nome: state.exercicios.find((e) => e.id === id)?.nome ?? id,
      sessoes: pts.length,
      carga_inicio_kg: pts[0]!.kg,
      carga_fim_kg: pts[pts.length - 1]!.kg,
      forca_pct: Math.round((fim / ini - 1) * 1000) / 10,
      subidas: todos.slice(1).filter((p, i) => p.kg > todos[i]!.kg + 0.01).length,
    });
  }
  return out.sort((a, b) => b.forca_pct - a.forca_pct);
}

export function avaliarBloco(
  state: Pick<AppState, "perfil" | "plano" | "sessoes" | "registros" | "exercicios" | "volumes_semanais" | "feedbacks_musculo">,
  hojeIso: string,
  agoraMs = Date.parse(`${hojeIso}T15:00:00-03:00`),
): AvaliacaoBloco | null {
  const fechamento = fecharBloco(state, hojeIso);
  const progresso = progressoDoBloco(state, hojeIso);
  if (!fechamento || !progresso || !state.perfil) return null;
  const inicio = progresso.inicio;

  // 1) Adesão
  const feitosLista = treinosFeitos(state, { desde: inicio, ate: hojeIso });
  const feitos = Math.min(progresso.total, feitosLista.length);
  // Tempo que o bloco levou: até o último treino que conta (bloco completo) ou até hoje.
  const fimRef = feitosLista.length >= progresso.total ? feitosLista[progresso.total - 1]!.dia : hojeIso.slice(0, 10);
  const dias = Math.round((Date.parse(`${fimRef}T12:00:00Z`) - Date.parse(`${inicio}T12:00:00Z`)) / 86400000) + 1;
  // Bloco completo: semanas de calendário que ele ocupou (6 se foi em dia). Em andamento: semanas corridas até hoje.
  const completo = feitosLista.length >= progresso.total;
  const semanas = completo ? Math.floor((dias - 1) / 7) + 1 : Math.max(1, Math.round((dias / 7) * 10) / 10);
  const media = Math.round((feitos / semanas) * 10) / 10;
  const proporcao = media / progresso.por_semana;
  const notaAdesao = proporcao >= 0.9 ? "otima" : proporcao >= 0.75 ? "boa" : "baixa";
  const semanasPlano = Math.round(progresso.total / progresso.por_semana);
  const textoAdesao =
    progresso.faltaram > 0
      ? `${feitos} de ${progresso.total} treinos do bloco em ${fmt(semanas)} semanas: média de ${fmt(media)} por semana, de ${progresso.por_semana} planejados. ${progresso.faltaram} ${progresso.faltaram === 1 ? "treino faltou e ficou" : "treinos faltaram e ficaram"} pra frente, sem contar no bloco.`
      : notaAdesao === "otima"
        ? `${feitos} de ${progresso.total} treinos do bloco em ${fmt(semanas)} semanas: ${fmt(media)} por semana, praticamente sem faltas.`
        : `${feitos} de ${progresso.total} treinos, mas em ${fmt(semanas)} semanas em vez de ${semanasPlano}: média de ${fmt(media)} por semana, de ${progresso.por_semana} planejados. As faltas foram repostas, nenhum treino foi pulado.`;

  // 2) Performance
  const exs = desempenho(state, inicio, hojeIso);
  const med = mediana(exs.map((e) => e.forca_pct));
  const ritmo = med != null ? Math.round((med / semanas) * 100) / 100 : null;
  const destaques = exs.filter((e) => e.forca_pct >= 3).slice(0, 3);
  const parados = exs.filter((e) => e.forca_pct <= 0.5 && e.sessoes >= 4);
  // Carga que você usou de fato subindo de uma sessão pra outra (sugerida pelo app ou por conta própria).
  const subidas = exs.reduce((a, e) => a + e.subidas, 0);
  const textoPerf =
    med == null
      ? "Poucos treinos com carga registrada pra medir a força."
      : `Força estimada: ${med >= 0 ? "+" : ""}${fmt(med)}% na mediana dos ${exs.length} exercícios medidos (${ritmo != null && ritmo >= 0 ? "+" : ""}${fmt(ritmo ?? 0, 2)}% por semana). A carga usada subiu ${subidas} ${subidas === 1 ? "vez" : "vezes"} de um treino pro outro.`;

  // 3) Execução: RIR das séries que valem.
  const trabalho = state.registros.filter((r) => {
    const d = diaSP(r.executado_em);
    return !!d && d >= inicio && d <= hojeIso && !ehSeriePreparatoria(r.tipo_serie) && r.reps > 0 && !r.tecnica;
  });
  let execucao: AvaliacaoBloco["execucao"] = null;
  if (trabalho.length >= 20) {
    const falha = trabalho.filter((r) => r.rir_percebido <= 0).length / trabalho.length;
    const folga = trabalho.filter((r) => r.rir_percebido >= 4).length / trabalho.length;
    const t =
      falha >= 0.3
        ? `${Math.round(falha * 100)}% das séries foram até a falha. Perto dela (1–2 reps na reserva) o estímulo é parecido e a recuperação melhor.`
        : folga >= 0.3
          ? `${Math.round(folga * 100)}% das séries terminaram com 4+ reps sobrando: longe demais da falha pra render bem.`
          : "As séries terminaram perto da falha na medida certa (a maioria com 1–3 reps na reserva).";
    execucao = { series: trabalho.length, falha_pct: Math.round(falha * 100), folga_pct: Math.round(folga * 100), texto: t };
  }

  // 4) Recuperação
  const comDor = trabalho.filter((r) => r.dor).length;
  const excesso = fechamento.musculos.filter((m) => m.veredito === "excesso").map((m) => nomeG(m.grupo));
  const textoRec =
    comDor === 0 && !excesso.length
      ? "Sem dor nas séries e sem sinais de excesso nos músculos."
      : [
          comDor ? `${comDor} ${comDor === 1 ? "série com dor" : "séries com dor"}` : null,
          excesso.length ? `chegou dolorido com frequência em ${excesso.join(", ")}` : null,
        ]
          .filter(Boolean)
          .join("; ") + ".";

  // 5) Nível (no fim do bloco o "Agora não" do cartão do dia não vale).
  const nivelAval = avaliarNivel({ ...state, perfil: { ...state.perfil, nivel_silenciado_ate: null } }, agoraMs);
  const declarado = state.perfil.experiencia;
  const sugestao = nivelAval.sugestao;
  const textoNivel = sugestao
    ? `${sugestao.titulo}. ${sugestao.motivos.join(" ")}`
    : nivelAval.pronto
      ? `Seu nível segue ${NOME_NIVEL[declarado]}: os sinais (força, ritmo de progressão, regularidade e RIR) não pedem mudança.`
      : nivelAval.bloqueio === "mudou_recente"
        ? `Você mudou de nível há pouco: segue ${NOME_NIVEL[declarado]} e eu reavalio no fim do próximo bloco.`
        : `Ainda faltam dados pra mudar de nível com segurança: segue ${NOME_NIVEL[declarado]}.`;

  // 6) Próximos passos, em ordem de impacto.
  const passos: string[] = [];
  if (notaAdesao === "baixa") {
    const cabe = Math.max(2, Math.round(media));
    passos.push(
      `Frequência foi o que mais limitou: ${fmt(media)} treinos por semana de ${progresso.por_semana}. ${cabe < progresso.por_semana ? `Se a rotina comporta ${cabe}, um plano de ${cabe} dias feito inteiro rende mais que um de ${progresso.por_semana} com faltas (dá pra mudar em Perfil).` : "Vale proteger os dias de treino na agenda."}`,
    );
  }
  if (sugestao) {
    passos.push(
      sugestao.direcao === "subir"
        ? `Subir para ${NOME_NIVEL[sugestao.para]}: mais volume e exercícios por treino, e progressão de carga semana a semana em vez de treino a treino.`
        : `Voltar para ${NOME_NIVEL[sugestao.para]}: plano mais simples, que dá pra cumprir e progredir de forma consistente.`,
    );
  }
  const sobe = fechamento.musculos.filter((m) => m.delta > 0).map((m) => nomeG(m.grupo));
  const desce = fechamento.musculos.filter((m) => m.delta < 0).map((m) => nomeG(m.grupo));
  if (sobe.length || desce.length) {
    passos.push(
      [sobe.length ? `+2 séries por semana em ${sobe.join(", ")} (progrediram pouco com o volume cumprido)` : null, desce.length ? `−2 em ${desce.join(", ")} (sinais de excesso)` : null]
        .filter(Boolean)
        .join("; ") + ".",
    );
  }
  if (parados.length) {
    passos.push(`Trocar o que parou (${parados.slice(0, 4).map((p) => p.nome).join(", ")}): uma variação nova do mesmo movimento reinicia a progressão.`);
  }
  if (execucao && execucao.falha_pct >= 30) passos.push("Parar 1–2 reps antes da falha na maioria das séries: mesmo estímulo, menos fadiga acumulada.");
  else if (execucao && execucao.folga_pct >= 30) passos.push("Chegar mais perto da falha: termine as séries com 1–3 reps na reserva.");
  if (med != null && notaAdesao !== "baixa") {
    if (med >= 5) passos.push("A força respondeu bem: o próximo bloco mantém a estrutura e segue subindo carga quando a conta mostrar que cabe.");
    else if (med < 1 && !sobe.length) passos.push("Força quase parada com boa frequência: além dos ajustes acima, confira sono e proteína, que limitam a recuperação.");
  }
  if (!passos.length) passos.push("Manter o que está funcionando: mesmo plano, cargas de onde você parou.");

  return {
    fase: fechamento.fase,
    progresso,
    adesao: { feitos, total: progresso.total, semanas, media_por_semana: media, faltaram: progresso.faltaram, nota: notaAdesao, texto: textoAdesao },
    performance: { exercicios: exs, mediana_pct: med, ritmo_semana_pct: ritmo, destaques, parados, subidas_de_carga: subidas, texto: textoPerf },
    execucao,
    recuperacao: { series_com_dor: comDor, excesso, texto: textoRec },
    nivel: { declarado, sugestao, texto: textoNivel },
    proximos_passos: passos,
    fechamento,
  };
}
