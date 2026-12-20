/**
 * smoke:avaliacao-bloco — o bloco conta TREINOS FEITOS (faltas ficam por fazer) e, ao fechar as
 * 6 semanas de treino, a avaliação mede adesão, força, execução, recuperação, nível e próximos passos.
 */
import { gerarPlanoFromPerfil } from "../src/lib/plan/gerar-plano";
import { CATALOG_EXERCICIOS as C } from "../src/lib/catalog/exercicios";
import { AppStateSchema, type AppState, type Perfil, type RegistroSerie } from "../src/lib/domain";
import { avaliarBloco } from "../src/lib/inteligencia/avaliacao-bloco";
import { progressoDoBloco } from "../src/lib/plan/mesociclo";

let fail = 0;
const ok = (c: boolean, m: string) => { if (c) console.log("PASS", m); else { fail++; console.log("FAIL", m); } };
const addDias = (iso: string, n: number) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

const INICIO = "2026-09-28"; // segunda
const perfilBase: Perfil = {
  id: "smoke", peso_kg: 80, altura_cm: 178, sexo: "masculino", experiencia: "iniciante", dias_por_semana: 4, minutos_por_sessao: 70,
  cardio_min_semana: 0, equipamentos: ["barra", "halteres", "maquina", "cabo", "banco", "rack"], restricoes: [], objetivo: "hipertrofia",
  onboarding_concluido: true, parq_liberado: true, parq_respondido_em: "2026-08-01T00:00:00Z", parq_respostas: [false, false, false, false, false, false, false],
  criado_em: "2026-08-01T00:00:00Z", tempo_treino_meses: 24,
};

type Cfg = {
  perfil?: Partial<Perfil>;
  /** Dias (offset do início) em que treinou; o treino do plano vai em sequência. */
  dias: number[];
  /** Ganho semanal da carga (fração). */
  ganho?: number;
  /** RIR fixo das séries (padrão: alvo ±1). */
  rir?: number;
  /** Exercícios que ficam parados (mesma carga e reps). */
  parados?: string[];
};

function montar(c: Cfg): AppState {
  const perfil = { ...perfilBase, ...c.perfil };
  const g = gerarPlanoFromPerfil(perfil, C);
  const plano = { ...g.plano, mesociclo: { ...g.plano.mesociclo, data_inicio: INICIO } };
  const ex = new Map(C.map((e) => [e.id, e]));
  const razao = (id: string) => {
    const p = ex.get(id)?.padrao;
    return p === "empurrar_horizontal" ? 1.3 : p === "agachamento" ? 1.7 : p === "dobradica_quadril" ? 1.6 : 0.5;
  };
  const registros: RegistroSerie[] = [];
  c.dias.forEach((d, i) => {
    const dia = addDias(INICIO, d);
    const tpl = g.sessoes[i % g.sessoes.length]!;
    const semanas = d / 7;
    for (const p of tpl.prescricoes) {
      const parado = c.parados?.includes(p.exercicio_id);
      const fator = parado ? 1 : Math.pow(1 + (c.ganho ?? 0.012), semanas);
      const reps = p.faixa_reps[1] - 1;
      const carga = Math.round(((razao(p.exercicio_id) * perfil.peso_kg * fator) / (1 + reps / 30)) * 2) / 2;
      for (let n = 1; n <= p.series; n++) {
        registros.push({
          id: `${i}-${p.id}-${n}`, sessao_id: tpl.id, prescricao_id: p.id, exercicio_id: p.exercicio_id, numero: n,
          tipo_serie: "trabalho", carga_kg: carga, reps, rir_percebido: c.rir ?? Math.max(0, p.rir_alvo + ((n + i) % 3) - 1), dor: false,
          executado_em: `${dia}T15:00:00Z`,
        });
      }
    }
  });
  return AppStateSchema.parse({ perfil, exercicios: C, plano, sessoes: g.sessoes, estados: g.estados, registros });
}

/** 4 treinos por semana (seg, ter, qui, sex) nas semanas dadas. */
const semanasDe = (ws: number[]) => ws.flatMap((w) => [0, 1, 3, 4].map((k) => w * 7 + k));

// 1) Bloco completo em dia: fecha, adesão ótima, sobe de nível (iniciante forte e consistente).
{
  const s = montar({ dias: semanasDe([0, 1, 2, 3, 4, 5]) });
  const hoje = addDias(INICIO, 42);
  ok(avaliarBloco(s, addDias(INICIO, 17)) === null, "meio do bloco: sem avaliação");
  const pr = progressoDoBloco(s, hoje)!;
  ok(pr.feitos === 24 && pr.faltaram === 0 && pr.restantes === 0, `24 de 24 feitos (${pr.feitos}, faltaram ${pr.faltaram})`);
  const a = avaliarBloco(s, hoje)!;
  ok(!!a && a.fase === "terminou", "6 semanas de treino feitas: bloco terminou");
  ok(a.adesao.nota === "otima" && a.adesao.feitos === 24, `adesão ótima: ${a.adesao.texto}`);
  ok((a.performance.mediana_pct ?? 0) > 3, `força subiu: ${a.performance.texto}`);
  ok(a.performance.subidas_de_carga > 0, "conta as subidas reais de carga");
  ok(a.nivel.sugestao?.direcao === "subir" && a.nivel.sugestao.para === "intermediario", `nível: ${a.nivel.texto}`);
  ok(a.proximos_passos.some((p) => /Subir para intermediário/.test(p)), "próximo passo: subir de nível");
  // A avaliação vale mesmo com "Agora não" no cartão do dia.
  const sil = { ...s, perfil: { ...s.perfil!, nivel_silenciado_ate: addDias(INICIO, 90) + "T00:00:00Z" } };
  ok(avaliarBloco(sil, hoje)!.nivel.sugestao?.para === "intermediario", "fim do bloco ignora o 'Agora não'");
  // Mudou de nível há pouco: não sugere de novo.
  const rec = { ...s, perfil: { ...s.perfil!, nivel_mudado_em: addDias(INICIO, 30) + "T12:00:00Z" } };
  ok(avaliarBloco(rec, hoje)!.nivel.sugestao === null && /mudou de nível há pouco/.test(avaliarBloco(rec, hoje)!.nivel.texto), "mudou há pouco → reavalia no próximo bloco");
  const tudo = [a.adesao.texto, a.performance.texto, a.execucao?.texto ?? "", a.recuperacao.texto, a.nivel.texto, ...a.proximos_passos];
  ok(tudo.every((t) => !/\bmotor\b|\bR\d{1,2}\b|undefined|NaN/.test(t)), "textos sem código, 'motor', undefined ou NaN");
}

// 2) Faltou a semana 3 inteira: no fim da 6ª semana do calendário o bloco NÃO fechou;
//    os 4 treinos que faltaram ficam por fazer e o bloco fecha uma semana depois.
{
  const ws = [0, 1, 3, 4, 5, 6]; // pulou a semana 2 (0-based)
  const s = montar({ dias: semanasDe(ws) });
  const fimCal = addDias(INICIO, 42); // calendário: semana 7
  const ateFimCal = montar({ dias: semanasDe(ws).filter((d) => d < 42) });
  const pr = progressoDoBloco(ateFimCal, fimCal)!;
  ok(pr.feitos === 20 && pr.faltaram === 4 && pr.restantes === 4, `faltas não contam: ${pr.feitos} feitos, ${pr.faltaram} faltaram, ${pr.restantes} por fazer`);
  ok(pr.semana === 6 && pr.semana_calendario === 7, `semana do bloco 6 (calendário 7)`);
  ok(avaliarBloco(ateFimCal, fimCal)?.fase === "ultima_semana", "ainda na última semana (a leve), não terminou");
  const a = avaliarBloco(s, addDias(INICIO, 49))!;
  ok(a.fase === "terminou" && a.adesao.feitos === 24, "repôs as faltas: bloco fecha com 24 treinos");
  ok(a.adesao.semanas >= 6.5 && /em vez de 6/.test(a.adesao.texto), `adesão conta o atraso: ${a.adesao.texto}`);
  ok(a.adesao.nota !== "otima", `nota ${a.adesao.nota} (levou mais que 6 semanas)`);
}

// 3) Frequência baixa: 2 por semana num plano de 4 → limita, sugere menos dias.
{
  const dias = Array.from({ length: 12 }, (_, w) => [w * 7 + 1, w * 7 + 4]).flat();
  const s = montar({ dias });
  const a = avaliarBloco(s, addDias(INICIO, 7 * 12))!;
  ok(!!a && a.adesao.nota === "baixa", `adesão baixa: ${a?.adesao.texto}`);
  ok(/Frequência foi o que mais limitou/.test(a.proximos_passos[0] ?? ""), `1º passo é a frequência: ${a.proximos_passos[0]}`);
  ok(/plano de 2 dias/.test(a.proximos_passos[0] ?? ""), "sugere um plano que caiba (2 dias)");
}

// 4) Exercício parado e séries até a falha.
{
  const base = montar({ dias: semanasDe([0, 1, 2, 3, 4, 5]) });
  const alvo = base.sessoes[0]!.prescricoes[0]!.exercicio_id;
  const s = montar({ dias: semanasDe([0, 1, 2, 3, 4, 5]), parados: [alvo], rir: 0 });
  const a = avaliarBloco(s, addDias(INICIO, 42))!;
  const nome = C.find((e) => e.id === alvo)!.nome;
  ok(a.performance.parados.some((p) => p.exercicio_id === alvo), `parado detectado: ${nome}`);
  ok(a.proximos_passos.some((p) => p.includes("Trocar o que parou") && p.includes(nome)), "passo: trocar o que parou");
  ok((a.execucao?.falha_pct ?? 0) >= 30, `falha medida: ${a.execucao?.texto}`);
  ok(a.proximos_passos.some((p) => /1–2 reps antes da falha/.test(p)), "passo: parar 1–2 reps antes da falha");
}

// 4b) Salto de carga (carga descoberta ou máquina trocada) não vira "ganho de força".
{
  const s = montar({ dias: semanasDe([0, 1, 2, 3, 4, 5]) });
  const alvo = s.sessoes[1]!.prescricoes[0]!.exercicio_id;
  const corte = addDias(INICIO, 14);
  const comSalto = { ...s, registros: s.registros.map((r) => (r.exercicio_id === alvo && r.executado_em.slice(0, 10) >= corte ? { ...r, carga_kg: r.carga_kg * 1.6 } : r)) };
  const e = avaliarBloco(comSalto, addDias(INICIO, 42))!.performance.exercicios.find((x) => x.exercicio_id === alvo);
  ok(!!e && e.forca_pct < 15, `salto de 60% na carga não conta como força (${e?.forca_pct}%)`);
}

// 5) Só leitura: avaliar não muda o estado.
{
  const s = montar({ dias: semanasDe([0, 1, 2, 3, 4, 5]) });
  const antes = JSON.stringify(s);
  avaliarBloco(s, addDias(INICIO, 42));
  ok(JSON.stringify(s) === antes, "avaliar não altera o estado");
}

console.log(fail ? `\n${fail} falha(s)` : "\nsmoke:avaliacao-bloco OK");
process.exit(fail ? 1 : 0);
