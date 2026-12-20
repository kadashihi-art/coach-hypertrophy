/**
 * Qualidade prática do exercício para hipertrofia, além da evidência específica (MERITO):
 *
 * - Estabilidade: quanto o corpo fica apoiado e a trajetória guiada. Com menos equilíbrio e técnica
 *   limitando, a série termina pelo músculo-alvo e dá pra ir perto da falha com segurança.
 *   Máquina e peso livre dão hipertrofia parecida (Haugen et al., 2023): estabilidade não "faz crescer
 *   mais" sozinha, mas facilita treinar perto da falha e repetir a execução igual semana a semana.
 * - Progressão de carga: o tamanho do salto de carga possível. Máquina de anilha e barra sobem de
 *   1–2,5 kg; pilha de pino costuma pular 5–7 kg; halter pula 2 kg por mão (enorme num isolador leve);
 *   peso do corpo e elástico quase não deixam medir a progressão.
 *
 * O ranking (gerador do plano, troca, sugestões) soma: evidência (MERITO, 0–12) + 2 × esta nota
 * (cerca de −8 a +11) + academia + histórico. Assim a evidência continua mandando, e entre opções
 * parecidas ganha a mais estável e mais fácil de progredir. Vale para todos os níveis; no iniciante
 * a estabilidade pesa 1,5×.
 */
import type { Exercicio, Experiencia } from "@/lib/domain";
import { tipoCarga } from "@/lib/catalog/tipo-carga";

/** Peso livre feito com o corpo apoiado (banco, encosto, apoio de braço). */
const APOIADO = new Set([
  "supino_reto_convencional", "supino_halteres", "supino_inclinado_halteres", "supino_inclinado_barra", "supino_fechado",
  "crucifixo_halteres", "remada_halteres", "rosca_inclinada", "rosca_scott", "rosca_scott_halter", "rosca_concentrada",
  "triceps_testa", "hip_thrust", "hip_thrust_halter", "flexora_halter", "desenvolvimento_halteres", "desenvolvimento_arnold",
  "ponte_gluteo", "ponte_gluteo_unilateral",
]);

/** Peso livre em pé que exige equilíbrio/coluna estabilizando (técnica limita antes do músculo). */
const EXIGE_EQUILIBRIO = new Set([
  "agachamento_barra", "agachamento_frontal", "stiff_rdl", "remada_curvada", "remada_curvada_supinada", "remada_cavalinho",
  "bom_dia", "afundo_bulgaro", "passada_caminhando", "step_up", "rdl_unilateral", "rdl_halteres", "desenvolvimento_barra",
  "agachamento_sumo", "afundo_peso_corporal",
]);

/** Peso do corpo que aceita carga extra (cinto/colete): dá pra progredir, com saltos maiores. */
const CORPORAL_COM_CARGA = new Set(["barra_fixixa", "mergulho_paralelas", "flexora_nordica"]);

export type ParteQualidade = {
  criterio: "estabilidade" | "progressao";
  pontos: number;
  texto: string;
  /** Como falar disso quando é a vantagem sobre outro exercício (só progressão). */
  vantagem?: string;
};

export function estabilidade(ex: Pick<Exercicio, "id" | "equipamento">, nivel?: Experiencia): ParteQualidade {
  let p: number;
  let texto: string;
  if (ex.id.includes("smith")) {
    p = 2;
    texto = "trajetória guiada no Smith";
  } else if (ex.equipamento === "maquina") {
    p = 3;
    texto = "trajetória guiada e corpo apoiado";
  } else if (ex.equipamento === "cabo") {
    p = 2;
    texto = "cabo guia o movimento e mantém tensão";
  } else if (APOIADO.has(ex.id)) {
    p = 1;
    texto = "corpo apoiado no banco";
  } else if (EXIGE_EQUILIBRIO.has(ex.id)) {
    p = -1;
    texto = "exige equilíbrio e técnica: a série pode acabar antes do músculo";
  } else if (ex.equipamento === "elastico") {
    p = -1;
    texto = "tensão irregular do elástico";
  } else {
    p = 0;
    texto = "peso livre";
  }
  if (nivel === "iniciante" && p > 0) p = Math.round(p * 1.5 * 2) / 2;
  return { criterio: "estabilidade", pontos: p, texto };
}

export function progressaoCarga(ex: Pick<Exercicio, "id" | "equipamento" | "composto">): ParteQualidade {
  const t = tipoCarga(ex);
  switch (t) {
    case "anilhas_total":
      return { criterio: "progressao", pontos: 2, texto: "carga sobe em passos pequenos (anilhas)" };
    case "smith_total":
    case "barra_total":
      return { criterio: "progressao", pontos: 2, texto: "barra aceita anilhas pequenas: dá pra subir de pouco em pouco" };
    case "pilha":
      return ex.composto
        ? { criterio: "progressao", pontos: 1, texto: "pilha de pino: saltos de 5–7 kg, ok num exercício pesado" }
        : { criterio: "progressao", pontos: 0, texto: "pilha de pino: saltos de 5–7 kg pesam num isolador", vantagem: "dá pra subir carga de placa em placa, sem depender do próximo halter" };
    case "por_halter":
      return ex.composto
        ? { criterio: "progressao", pontos: 1, texto: "halteres sobem de 2 em 2 kg por mão" }
        : { criterio: "progressao", pontos: -1, texto: "halter leve: 2 kg a mais é um salto grande", vantagem: "dá pra subir carga de halter em halter" };
    case "por_kettlebell":
      return { criterio: "progressao", pontos: -2, texto: "kettlebell pula de 4 em 4 kg" };
    case "corporal":
      return CORPORAL_COM_CARGA.has(ex.id)
        ? { criterio: "progressao", pontos: -1, texto: "peso do corpo: progride com carga extra (cinto/colete)" }
        : { criterio: "progressao", pontos: -2, texto: "peso do corpo: difícil medir e subir a carga" };
    case "elastico":
      return { criterio: "progressao", pontos: -3, texto: "elástico: quase não dá pra medir a progressão" };
  }
}

export type Qualidade = { nota: number; partes: ParteQualidade[] };

/** Nota de qualidade prática (estabilidade + progressão de carga). Faixa ≈ −4…+5,5. */
export function qualidadeExercicio(ex: Pick<Exercicio, "id" | "equipamento" | "composto">, nivel?: Experiencia): Qualidade {
  const partes = [estabilidade(ex, nivel), progressaoCarga(ex)];
  return { nota: partes.reduce((s, p) => s + p.pontos, 0), partes };
}

/** Peso da qualidade no ranking (mesmo valor no gerador, na troca e nas sugestões). */
export const PESO_QUALIDADE = 2;

export function pontosQualidade(ex: Pick<Exercicio, "id" | "equipamento" | "composto">, nivel?: Experiencia): number {
  return PESO_QUALIDADE * qualidadeExercicio(ex, nivel).nota;
}

/**
 * O que o exercício `para` tem de melhor que `de` em estabilidade/progressão (texto curto), ou null.
 * Ex.: "mais estável (trajetória guiada e corpo apoiado) e carga sobe em passos pequenos (anilhas)".
 */
export function vantagemPratica(
  de: Pick<Exercicio, "id" | "equipamento" | "composto">,
  para: Pick<Exercicio, "id" | "equipamento" | "composto">,
  nivel?: Experiencia,
): string | null {
  const a = qualidadeExercicio(de, nivel).partes;
  const b = qualidadeExercicio(para, nivel).partes;
  const out: string[] = [];
  if (b[0].pontos > a[0].pontos) out.push(`mais estável (${b[0].texto})`);
  if (b[1].pontos > a[1].pontos) out.push(b[1].vantagem ?? b[1].texto);
  if (!out.length) return null;
  const t = out.join(" e ");
  return t.charAt(0).toUpperCase() + t.slice(1) + ".";
}
