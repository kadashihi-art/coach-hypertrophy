/**
 * Reposição do volume que faltou na SEMANA (determinístico).
 *
 * A conta é por músculo e pela semana (seg–dom, dia de São Paulo), não por treino. Ao começar,
 * cada treino guarda o previsto (`plano_do_dia`: exercício e séries). A cada momento, para os
 * treinos feitos na semana (concluídos ou parciais, com ao menos uma série de trabalho), soma o
 * volume previsto de cada músculo e compara com o feito (séries de trabalho registradas), no
 * mesmo critério do volume semanal: série direta = 1 no músculo principal, 0,5 em cada secundário.
 *
 * - Trocar por outro exercício do mesmo músculo (supino com halteres → supino reto ou inclinado)
 *   não deixa nada faltando: o músculo recebeu o volume.
 * - Exercício que ajuda por tabela também conta: cadeira abdutora no lugar do hip thrust cobre
 *   meia série de glúteo por série feita.
 * - Fazer a mais em outro dia da semana compensa o que faltou. Séries de reposição feitas entram
 *   no feito (não no previsto), então zeram a falta: nada é reposto duas vezes.
 * - Falta = o menor entre (a) séries diretas previstas − feitas do músculo e (b) volume efetivo
 *   previsto − feito, arredondado para baixo. Músculo só trabalhado por tabela não gera reposição.
 * - Treino sem nenhuma série (pulado, marcado à mão) não entra: quem cuida dele é a agenda (pendente).
 * - Virada de semana: o que a semana passada terminou devendo (só a falta dela mesma) passa UMA vez
 *   para esta semana, somado ao previsto. Se não for feito aqui, não passa adiante: a falta que vai
 *   para a próxima semana é só a desta. Assim nunca vira dívida eterna. Semana passada de deload
 *   não passa nada. Não há dívida guardada; tudo é recalculado a partir das séries registradas.
 *
 * Ao começar um treino da semana que tem exercício do músculo, a falta entra só naquele dia, nos
 * exercícios do músculo que já estão lá: primeiro o mesmo exercício que ficou de fora, depois o
 * composto, uma série de cada vez. Teto: 10 séries diretas do músculo na sessão; o que não couber
 * fica para o próximo treino. Não entra em semana de deload. Cargas não mudam.
 *
 * Como compensar (escolha por músculo e semana em `compensacoes`, ver src/lib/treino/compensar.ts):
 * - `proximos_treinos` (padrão): como acima. Se ainda há outro treino do músculo na semana, hoje
 *   entra só metade (arredondada para cima): espalhar rende mais que concentrar numa sessão.
 * - `bloco_extra`: um isolador do músculo entra no fim de outro treino escolhido (só naquele dia,
 *   `reposicao_extra`); os outros treinos não repõem esse músculo.
 * - `deixar`: a falta do músculo sai da conta da semana (e não passa para a seguinte).
 */
import type { AppState, Compensacao, EstadoExercicio, Exercicio, GrupoMuscular, Prescricao, Sessao } from "@/lib/domain";
import { ehSeriePreparatoria } from "@/lib/domain/enums";
import { volumeExtraDoRegistro } from "@/lib/engine/tecnicas";
import { MAX_SERIES_SESSAO_GRUPO } from "@/lib/plan/equilibrar-volume";
import { agendaEfetiva } from "@/lib/plan/pendente";
import { inicioDaSemana, fimDaSemana, somarDias } from "@/lib/cardio";
import { ehSemanaDeload, mesocicloEfetivo } from "@/lib/plan/mesociclo";
import { labelGrupo } from "@/lib/labels";
import { novaPrescricao } from "@/lib/plan/editar-treino";

/**
 * Tira a reposição de um treino anterior: o bloco extra sai e a marca das séries a mais some
 * (as séries voltam pela base em `voltarParaBase`).
 */
export function semReposicao(ps: Prescricao[]): Prescricao[] {
  if (!ps.some((p) => p.series_reposicao || p.reposicao_extra)) return ps;
  return ps.filter((p) => !p.reposicao_extra).map((p) => {
    if (!p.series_reposicao) return p;
    const { series_reposicao: _r, ...rest } = p;
    void _r;
    return rest;
  });
}

const exDe = (exercicios: Exercicio[], id: string) => exercicios.find((e) => e.id === id);

type Vol = Map<GrupoMuscular, { efetivo: number; diretas: number }>;
function somar(vol: Vol, ex: Exercicio | undefined, diretas: number) {
  if (!ex || diretas <= 0) return;
  const p = vol.get(ex.grupo_primario) ?? { efetivo: 0, diretas: 0 };
  p.efetivo += diretas;
  p.diretas += diretas;
  vol.set(ex.grupo_primario, p);
  for (const g of ex.grupos_secundarios) {
    const s = vol.get(g) ?? { efetivo: 0, diretas: 0 };
    s.efetivo += diretas * 0.5;
    vol.set(g, s);
  }
}

/** Previsto do treino: o que foi guardado ao começar, sem as séries de reposição. */
function previstoDoTreino(sess: Sessao): { exercicio_id: string; series: number }[] {
  return (
    sess.plano_do_dia ??
    sess.prescricoes.filter((p) => !p.pulado_hoje).map((p) => ({ exercicio_id: p.exercicio_id, series: p.series - (p.series_reposicao ?? 0) }))
  );
}

export type Faltou = {
  grupo: GrupoMuscular;
  series: number;
  nao_feitos: string[];
  /** Quanto disso veio da semana passada (passa só uma vez). */
  da_semana_passada?: number;
};

type FonteFalta = Pick<AppState, "registros" | "exercicios" | "sessoes"> & Partial<Pick<AppState, "plano" | "compensacoes">>;

/** Escolha de como compensar o músculo na semana de `dia` (null = padrão: próximos treinos). */
export function compensacaoDe(
  state: Partial<Pick<AppState, "compensacoes">>,
  dia: string,
  grupo: GrupoMuscular,
): Compensacao | null {
  const semana = inicioDaSemana(dia);
  return (state.compensacoes ?? []).find((c) => c.semana === semana && c.grupo === grupo) ?? null;
}

const deixados = (state: FonteFalta, dia: string) =>
  new Set((state.compensacoes ?? []).filter((c) => c.semana === inicioDaSemana(dia) && c.modo === "deixar").map((c) => c.grupo));

/** Previsto e feito por músculo nos treinos feitos entre `ini` e `fim`. */
function balanco(state: FonteFalta, ini: string, fim: string, incluir?: string) {
  const trabalho = (state.registros ?? []).filter((r) => !ehSeriePreparatoria(r.tipo_serie));
  const porSessao = new Map<string, typeof trabalho>();
  for (const r of trabalho) porSessao.set(r.sessao_id, [...(porSessao.get(r.sessao_id) ?? []), r]);
  const prev: Vol = new Map();
  const feito: Vol = new Map();
  const naoFeitos = new Map<GrupoMuscular, string[]>();
  for (const s of state.sessoes) {
    const feita = s.status === "concluida" || s.status === "parcial" || s.id === incluir;
    if (!feita || !s.data || s.data < ini || s.data > fim) continue;
    const regs = porSessao.get(s.id);
    if (!regs?.length) continue;
    const previsto = previstoDoTreino(s);
    for (const p of previsto) somar(prev, exDe(state.exercicios, p.exercicio_id), p.series);
    for (const r of regs) somar(feito, exDe(state.exercicios, r.exercicio_id), 1 + volumeExtraDoRegistro(r));
    const comSerie = new Set(regs.map((r) => r.exercicio_id));
    for (const p of previsto) {
      const g = exDe(state.exercicios, p.exercicio_id)?.grupo_primario;
      if (!g || p.series <= 0 || comSerie.has(p.exercicio_id)) continue;
      const l = naoFeitos.get(g) ?? [];
      if (!l.includes(p.exercicio_id)) naoFeitos.set(g, [...l, p.exercicio_id]);
    }
  }
  return { prev, feito, naoFeitos };
}

function faltas(
  b: ReturnType<typeof balanco>,
  vinda: Map<GrupoMuscular, Faltou> = new Map(),
  deixar: Set<GrupoMuscular> = new Set(),
): Faltou[] {
  const out: Faltou[] = [];
  const grupos = new Set<GrupoMuscular>([...b.prev.keys(), ...vinda.keys()]);
  for (const grupo of grupos) {
    if (deixar.has(grupo)) continue;
    const v = b.prev.get(grupo) ?? { efetivo: 0, diretas: 0 };
    const c = vinda.get(grupo)?.series ?? 0;
    if (v.diretas + c <= 0) continue;
    const f = b.feito.get(grupo);
    const falta = Math.floor(Math.min(v.diretas + c - (f?.diretas ?? 0), v.efetivo + c - (f?.efetivo ?? 0)) + 1e-9);
    if (falta <= 0) continue;
    const nf = [...(b.naoFeitos.get(grupo) ?? [])];
    for (const id of vinda.get(grupo)?.nao_feitos ?? []) if (!nf.includes(id)) nf.push(id);
    out.push({ grupo, series: falta, nao_feitos: nf, ...(c > 0 ? { da_semana_passada: Math.min(c, falta) } : {}) });
  }
  return out;
}

/**
 * O que falta na semana de `hoje`, por músculo (ver regras no topo), já com o que a semana
 * passada terminou devendo. `incluir`: treino em andamento que conta como feito (o que está
 * sendo encerrado).
 */
export function faltaDaSemana(state: FonteFalta, hoje: string, opts: { incluir?: string } = {}): Faltou[] {
  const ini = inicioDaSemana(hoje);
  const fimPassada = somarDias(ini, -1);
  // Só a falta da própria semana passada (sem o que veio de antes): passa uma vez e acaba.
  const deloadPassada = !!state.plano && ehSemanaDeload(mesocicloEfetivo({ plano: state.plano, registros: state.registros }, fimPassada));
  const vinda = deloadPassada
    ? new Map<GrupoMuscular, Faltou>()
    : new Map(
        faltas(balanco(state, inicioDaSemana(fimPassada), fimPassada, opts.incluir), undefined, deixados(state, fimPassada)).map((f) => [f.grupo, f]),
      );
  return faltas(balanco(state, ini, fimDaSemana(hoje), opts.incluir), vinda, deixados(state, hoje));
}

/** A falta da própria semana (sem o que veio da anterior): é o que pode passar para a próxima. */
function faltaPropriaDaSemana(state: FonteFalta, hoje: string, incluir?: string): Map<GrupoMuscular, number> {
  return new Map(
    faltas(balanco(state, inicioDaSemana(hoje), fimDaSemana(hoje), incluir), undefined, deixados(state, hoje)).map((f) => [f.grupo, f.series]),
  );
}

const seriesDoGrupo = (ps: Prescricao[], exercicios: Exercicio[], grupo: GrupoMuscular) =>
  ps.filter((p) => !p.pulado_hoje && exDe(exercicios, p.exercicio_id)?.grupo_primario === grupo).reduce((n, p) => n + p.series, 0);

export type ReposicaoAplicada = {
  grupo: GrupoMuscular;
  series: number;
  por_exercicio: { exercicio_id: string; series: number }[];
  /** Parte veio do que a semana passada terminou devendo. */
  da_semana_passada?: boolean;
  /** Bloco curto de um isolador que entrou só hoje no fim do treino. */
  extra?: boolean;
};

/**
 * Põe as séries que faltam na semana nos exercícios do músculo que estão no treino de hoje.
 * Ordem: o mesmo exercício que ficou de fora, depois composto, depois a ordem do treino; uma
 * série de cada vez. Teto 10/sessão. Sem deload.
 */
export function aplicarReposicoes(input: {
  prescricoes: Prescricao[];
  faltas: Faltou[];
  exercicios: Exercicio[];
  deload?: boolean;
}): { prescricoes: Prescricao[]; aplicadas: ReposicaoAplicada[] } {
  const ps = input.prescricoes.map((p) => ({ ...p }));
  const aplicadas: ReposicaoAplicada[] = [];
  if (input.deload) return { prescricoes: ps, aplicadas };
  for (const r of input.faltas) {
    const alvo = ps
      .map((p, i) => ({ p, i, ex: exDe(input.exercicios, p.exercicio_id) }))
      .filter((x) => !x.p.pulado_hoje && x.ex?.grupo_primario === r.grupo)
      .sort((a, b) => {
        const na = r.nao_feitos.includes(a.p.exercicio_id) ? 0 : 1;
        const nb = r.nao_feitos.includes(b.p.exercicio_id) ? 0 : 1;
        if (na !== nb) return na - nb;
        const ca = a.ex?.composto ? 0 : 1;
        const cb = b.ex?.composto ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return a.i - b.i;
      });
    if (!alvo.length) continue;
    const n = Math.min(r.series, MAX_SERIES_SESSAO_GRUPO - seriesDoGrupo(ps, input.exercicios, r.grupo));
    if (n <= 0) continue;
    const porEx = new Map<string, number>();
    for (let k = 0; k < n; k++) {
      const { i } = alvo[k % alvo.length]!;
      const p = ps[i]!;
      ps[i] = { ...p, series: p.series + 1, series_reposicao: (p.series_reposicao ?? 0) + 1 };
      porEx.set(p.exercicio_id, (porEx.get(p.exercicio_id) ?? 0) + 1);
    }
    aplicadas.push({
      grupo: r.grupo,
      series: n,
      por_exercicio: [...porEx].map(([exercicio_id, series]) => ({ exercicio_id, series })),
      ...(r.da_semana_passada ? { da_semana_passada: true } : {}),
    });
  }
  return { prescricoes: ps, aplicadas };
}

/** Treinos planejados que ainda vêm nesta semana, depois de hoje, com exercício do músculo. */
export function outrosTreinosDoGrupo(state: AppState, hoje: string, grupo: GrupoMuscular, excluir?: string | null): Sessao[] {
  const fim = fimDaSemana(hoje);
  return agendaEfetiva(state, hoje).sessoes.filter(
    (x) =>
      x.status === "planejada" &&
      x.id !== excluir &&
      !x.id.includes("#") &&
      !!x.data &&
      x.data > hoje &&
      x.data <= fim &&
      semReposicao(x.prescricoes).some((p) => !p.pulado_hoje && exDe(state.exercicios, p.exercicio_id)?.grupo_primario === grupo),
  );
}

/**
 * Reposição do treino que vai começar hoje (no início e na prévia do Hoje), seguindo a forma de
 * compensar escolhida para cada músculo. Treino em andamento não conta como feito; o recomeçado
 * já voltou a planejado e sem séries; o repetido na semana conta a execução anterior.
 */
export function reposicaoDoDia(input: {
  state: AppState;
  /** Treino que vai começar (para o bloco extra e para dividir com o próximo treino do músculo). */
  sessaoId?: string | null;
  prescricoes: Prescricao[];
  hoje: string;
  deload?: boolean;
}): { prescricoes: Prescricao[]; aplicadas: ReposicaoAplicada[]; estadosNovos: EstadoExercicio[] } {
  const vazio = { prescricoes: input.prescricoes, aplicadas: [], estadosNovos: [] };
  if (input.deload) return vazio;
  const { state, hoje, sessaoId } = input;
  const fs = faltaDaSemana(state, hoje);
  if (!fs.length) return vazio;

  const normais: Faltou[] = [];
  const blocos: { f: Faltou; c: Compensacao }[] = [];
  for (const f of fs) {
    const c = compensacaoDe(state, hoje, f.grupo);
    if (c?.modo === "bloco_extra" && c.sessao_id && c.exercicio_id) {
      if (c.sessao_id === sessaoId) blocos.push({ f, c });
      continue; // os outros treinos não repõem: o bloco está marcado em outro
    }
    // Outro treino do músculo ainda vem nesta semana: hoje só metade (espalhar rende mais).
    const outro = outrosTreinosDoGrupo(state, hoje, f.grupo, sessaoId).length > 0;
    normais.push(outro && f.series > 1 ? { ...f, series: Math.ceil(f.series / 2) } : f);
  }
  const r = aplicarReposicoes({ prescricoes: input.prescricoes, faltas: normais, exercicios: state.exercicios });

  const sess = sessaoId ? state.sessoes.find((x) => x.id === sessaoId) : undefined;
  const estadosNovos: EstadoExercicio[] = [];
  let ps = r.prescricoes;
  const aplicadas = [...r.aplicadas];
  for (const { f, c } of blocos) {
    const ex = exDe(state.exercicios, c.exercicio_id!);
    if (!sess || !ex || ps.some((p) => p.exercicio_id === ex.id && !p.pulado_hoje)) continue;
    const n = Math.min(f.series, c.series ?? 4, MAX_SERIES_SESSAO_GRUPO - seriesDoGrupo(ps, state.exercicios, f.grupo));
    if (n <= 0) continue;
    const isolador = ps.find((p) => !exDe(state.exercicios, p.exercicio_id)?.composto);
    const nova = novaPrescricao(state, { ...sess, prescricoes: ps }, ex, {
      id: `${sess.id}-repo-${ex.id}`,
      ordem: Math.max(0, ...ps.map((p) => p.ordem)) + 1,
      series: n,
      faixa: isolador?.faixa_reps ?? [10, 15],
      rir: isolador?.rir_alvo ?? 1,
      excluirIds: ps.map((p) => p.exercicio_id),
    });
    ps = [...ps, { ...nova.prescricao, series_reposicao: n, reposicao_extra: true }];
    if (nova.estadoNovo && !state.estados.some((e) => e.exercicio_id === ex.id)) estadosNovos.push(nova.estadoNovo);
    aplicadas.push({
      grupo: f.grupo,
      series: n,
      por_exercicio: [{ exercicio_id: ex.id, series: n }],
      extra: true,
      ...(f.da_semana_passada ? { da_semana_passada: true } : {}),
    });
  }
  return { prescricoes: ps, aplicadas, estadosNovos };
}

export type ReposicaoGerada = NonNullable<Sessao["reposicoes_geradas"]>[number];

/**
 * Ao encerrar `sessaoId`: o que ainda falta por músculo e em quais treinos entra (dentro do teto
 * de 10 por sessão): primeiro os que ainda vêm nesta semana; o que for desta semana e não couber
 * vai para o primeiro treino desse músculo na semana seguinte. Em deload, nada.
 */
export function faltaAoEncerrar(
  state: AppState,
  sessaoId: string,
  hoje: string,
  deload?: boolean,
  opts: { semBloco?: boolean } = {},
): ReposicaoGerada[] {
  if (deload) return [];
  const fs = faltaDaSemana(state, hoje, { incluir: sessaoId });
  if (!fs.length) return [];
  const propria = faltaPropriaDaSemana(state, hoje, sessaoId);
  const fim = fimDaSemana(hoje);
  const fimSeguinte = somarDias(fim, 7);
  const deloadSeguinte = ehSemanaDeload(mesocicloEfetivo(state, somarDias(fim, 1)));
  const planejadas = agendaEfetiva(state, hoje)
    .sessoes.filter((x) => x.status === "planejada" && x.id !== sessaoId && !x.id.includes("#") && x.prescricoes.length > 0)
    .sort((a, b) => (a.data ?? "9999").localeCompare(b.data ?? "9999") || (a.ordem ?? 0) - (b.ordem ?? 0));
  // Sem data na agenda (plano sem início marcado): pode ser nesta semana, entra depois dos datados.
  const nestaSemana = planejadas.filter((x) => !x.data || (x.data >= hoje && x.data <= fim));
  const naSeguinte = deloadSeguinte ? [] : planejadas.filter((x) => !!x.data && x.data > fim && x.data <= fimSeguinte);
  const temGrupo = (d: Sessao, g: GrupoMuscular) =>
    semReposicao(d.prescricoes).some((p) => !p.pulado_hoje && exDe(state.exercicios, p.exercicio_id)?.grupo_primario === g);
  const cabeEm = (d: Sessao, g: GrupoMuscular) =>
    MAX_SERIES_SESSAO_GRUPO - seriesDoGrupo(semReposicao(d.prescricoes).filter((p) => !p.pulado_hoje), state.exercicios, g);
  return fs.map((f) => {
    let resta = f.series;
    const destinos: ReposicaoGerada["destinos"] = [];
    const c = compensacaoDe(state, hoje, f.grupo);
    const bloco = c?.modo === "bloco_extra" && !opts.semBloco ? nestaSemana.find((d) => d.id === c.sessao_id) : undefined;
    if (bloco) {
      const n = Math.min(resta, c!.series ?? 4);
      return { grupo: f.grupo, faltou: f.series, nao_feitos: f.nao_feitos, destinos: [{ sessao_id: bloco.id, nome: bloco.nome, series: n, ...(bloco.data ? { data: bloco.data } : {}) }] };
    }
    const comGrupo = nestaSemana.filter((d) => temGrupo(d, f.grupo));
    for (const d of comGrupo) {
      if (resta <= 0) break;
      // Dois treinos do músculo ainda nesta semana: divide (o primeiro leva a metade, para cima).
      const parte = d === comGrupo[0] && !!comGrupo[1]?.data && resta > 1 ? Math.ceil(resta / 2) : resta;
      const n = Math.min(parte, cabeEm(d, f.grupo));
      if (n <= 0) continue;
      destinos.push({ sessao_id: d.id, nome: d.nome, series: n, ...(d.data ? { data: d.data } : {}) });
      resta -= n;
    }
    // Só a falta desta semana passa para a seguinte (a que veio da semana passada acaba aqui).
    const passa = Math.min(resta, propria.get(f.grupo) ?? 0);
    const prox = passa > 0 ? naSeguinte.find((d) => temGrupo(d, f.grupo) && cabeEm(d, f.grupo) > 0) : undefined;
    if (prox) destinos.push({ sessao_id: prox.id, nome: prox.nome, series: Math.min(passa, cabeEm(prox, f.grupo)), data: prox.data!, semana_seguinte: true });
    return { grupo: f.grupo, faltou: f.series, nao_feitos: f.nao_feitos, destinos };
  });
}

/** Frase da mensagem do Hoje: de onde veio a falta. */
export function origemReposicoes(aplicadas: ReposicaoAplicada[]): string {
  const passada = aplicadas.filter((a) => a.da_semana_passada).length;
  if (passada === 0) return "Ficaram faltando séries nesta semana";
  if (passada === aplicadas.length) return "A semana passada terminou com séries faltando";
  return "Ficaram faltando séries (parte da semana passada)";
}

/** "+4 de glúteos (Hip thrust +4) e +4 de isquiotibiais (Cadeira flexora +4)". */
export function textoReposicoes(aplicadas: ReposicaoAplicada[], exercicios: Exercicio[]): string {
  const nome = (id: string) => exDe(exercicios, id)?.nome ?? "Exercício";
  const xs = aplicadas.map((a) =>
    a.extra
      ? `${a.series} ${a.series === 1 ? "série" : "séries"} de ${nome(a.por_exercicio[0]!.exercicio_id)} no fim, para ${labelGrupo(a.grupo).toLowerCase()}`
      : `+${a.series} de ${labelGrupo(a.grupo).toLowerCase()} (${a.por_exercicio.map((x) => `${nome(x.exercicio_id)} +${x.series}`).join(", ")})`,
  );
  return xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}` : (xs[0] ?? "");
}
