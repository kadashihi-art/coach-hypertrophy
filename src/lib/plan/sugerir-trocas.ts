/**
 * "Trocas que eu sugiro": para cada exercício do plano, a melhor alternativa do mesmo movimento e
 * mesmo músculo quando ela ganha com folga em evidência + qualidade prática (estabilidade e
 * progressão de carga) + academia. Só sugere; nada muda sem o usuário confirmar na prévia da troca.
 *
 * Não sugere trocar:
 *  - exercício que vem evoluindo (tendência ≥ 2% com 3+ sessões): o que está funcionando fica;
 *  - para exercício com dor recente;
 *  - exercício cuja sugestão o usuário dispensou ("Agora não" → state.trocas_dispensadas):
 *    ele quer ficar com esse, então não aparece outra opção no lugar.
 */
import type { AppState, Exercicio, Experiencia } from "@/lib/domain";
import { BONUS_ACADEMIA, inventarioAcademia } from "@/lib/catalog/academia";
import { bonusHipertrofia, porqueEspecifico } from "@/lib/plan/evidencia-exercicio";
import { pontosQualidade, vantagemPratica } from "@/lib/plan/qualidade-exercicio";
import { sinalDoExercicio, type FonteHistorico } from "@/lib/plan/sugestao-exercicio";
import { exerciciosDoPlano, idsNasSessoesDe, mesmaFamilia, permitido, sessoesDoPlano } from "@/lib/plan/trocar-exercicio";

export type SugestaoTroca = {
  de: Exercicio;
  para: Exercicio;
  /** Diferença de pontos (evidência + 2×qualidade + academia). */
  ganho: number;
  /** Por que vale a troca (texto curto, humano). */
  porque: string;
  na_academia: boolean;
};

/** Ganho mínimo pra sugerir: ~1 nível de qualidade inteiro, ou evidência clara. */
export const GANHO_MINIMO_SUGESTAO = 4;
/** Evolução que segura o exercício atual no plano. */
const TENDENCIA_SEGURA_PCT = 2;

export function chaveDispensa(deId: string, paraId: string): string {
  return `${deId}>${paraId}`;
}

function pontos(ex: Exercicio, nivel: Experiencia | undefined, inv: Set<string>): number {
  return bonusHipertrofia(ex.id) + pontosQualidade(ex, nivel) + (inv.has(ex.id) ? BONUS_ACADEMIA : 0);
}

const tipoDaSessao = (id: string) => ["push", "pull", "legs", "upper", "lower"].find((t) => id.includes(`-${t}`)) ?? "full";
const varianteDaSessao = (id: string) => id.replace(/\d+$/, "");

/** Exercícios das variantes irmãs (mesmo tipo, outra letra) dos treinos onde `deId` está. */
function idsNasIrmasDe(state: AppState, deId: string): string[] {
  const sess = sessoesDoPlano(state);
  const com = sess.filter((s) => s.prescricoes.some((p) => p.exercicio_id === deId));
  return sess
    .filter((o) => com.some((s) => tipoDaSessao(o.id) === tipoDaSessao(s.id) && varianteDaSessao(o.id) !== varianteDaSessao(s.id)))
    .flatMap((o) => o.prescricoes.map((p) => p.exercicio_id));
}

export function sugerirTrocas(state: AppState, hojeIso: string | null, max = 4): SugestaoTroca[] {
  const perfil = state.perfil;
  if (!perfil || !state.plano) return [];
  const nivel = perfil.experiencia;
  const inv = inventarioAcademia(perfil);
  const fonte: FonteHistorico = { registros: state.registros, estados: state.estados, hojeIso };
  const dispensados = new Set((state.trocas_dispensadas ?? []).map((k) => k.split(">")[0]));
  const usadosComoDestino = new Set<string>();
  const out: SugestaoTroca[] = [];

  for (const de of exerciciosDoPlano(state)) {
    if (dispensados.has(de.id)) continue;
    const sinalDe = sinalDoExercicio(de, fonte);
    const m = sinalDe.memoria;
    if (m && m.sessoes >= 3 && m.tendencia_pct != null && m.tendencia_pct >= TENDENCIA_SEGURA_PCT) continue;

    // Nem o que já está no treino irmão (Lower A ao sugerir pro Lower B): A e B variam de propósito.
    const excluir = new Set([de.id, ...idsNasSessoesDe(state, de.id), ...idsNasIrmasDe(state, de.id)]);
    const ptsDe = pontos(de, nivel, inv);
    let melhor: { ex: Exercicio; pts: number } | null = null;
    for (const ex of state.exercicios) {
      if (excluir.has(ex.id) || usadosComoDestino.has(ex.id)) continue;
      if (ex.padrao !== de.padrao || ex.grupo_primario !== de.grupo_primario) continue;
      // Variação de outra família só se estiver na academia (mesma regra do gerador); da mesma família, não sugere.
      if (mesmaFamilia(de, ex)) continue;
      if (ex.base_id && !inv.has(ex.id)) continue;
      if (!permitido(ex, perfil)) continue;
      if (sinalDoExercicio(ex, fonte).dor_em) continue;
      const p = pontos(ex, nivel, inv);
      if (!melhor || p > melhor.pts) melhor = { ex, pts: p };
    }
    if (!melhor) continue;
    const ganho = melhor.pts - ptsDe;
    if (ganho < GANHO_MINIMO_SUGESTAO) continue;

    const para = melhor.ex;
    const partes: string[] = [];
    const naAcad = inv.has(para.id);
    if (naAcad) partes.push("Tem na sua academia.");
    const vant = vantagemPratica(de, para, nivel);
    if (vant) partes.push(vant);
    if (bonusHipertrofia(para.id) > bonusHipertrofia(de.id)) {
      const ciencia = porqueEspecifico(para.id);
      if (ciencia) partes.push(ciencia);
    }
    if (!partes.length) continue;
    usadosComoDestino.add(para.id);
    out.push({ de, para, ganho, porque: partes.join(" "), na_academia: naAcad });
  }
  return out.sort((a, b) => b.ganho - a.ganho).slice(0, max);
}

/** "Agora não": guarda o par para não sugerir de novo (o usuário ainda pode trocar pelo menu). */
export function dispensarTroca(state: AppState, deId: string, paraId: string): AppState {
  const atual = state.trocas_dispensadas ?? [];
  const k = chaveDispensa(deId, paraId);
  if (atual.includes(k)) return state;
  return { ...state, trocas_dispensadas: [...atual, k].slice(-300) };
}
