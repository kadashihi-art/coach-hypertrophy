/**
 * Minha academia: o inventário de aparelhos que o usuário tem à mão (ids do catálogo).
 *
 * Só ordena e marca sugestões (troca de exercício, bloco de reposição): o que tem na academia
 * sobe na lista com o selo "tem na sua academia". Não filtra nada, não mexe no plano salvo,
 * nem em kg/reps/RIR/séries. Inventário vazio = tudo igual a antes.
 */
import type { Exercicio, Perfil } from "@/lib/domain";

/** Pontos a mais no ranking de alternativas quando o aparelho está na academia do usuário. */
export const BONUS_ACADEMIA = 5;

export function inventarioAcademia(perfil: Pick<Perfil, "maquinas_academia"> | null | undefined): Set<string> {
  return new Set(perfil?.maquinas_academia ?? []);
}

export function temInventario(perfil: Pick<Perfil, "maquinas_academia"> | null | undefined): boolean {
  return (perfil?.maquinas_academia?.length ?? 0) > 0;
}

export function naAcademia(perfil: Pick<Perfil, "maquinas_academia"> | null | undefined, id: string): boolean {
  return !!perfil?.maquinas_academia?.includes(id);
}

/** Bancos/suportes que não são "máquina" no catálogo, mas a pessoa marca como aparelho da academia. */
const APARELHOS_EXTRA = new Set(["rosca_scott", "rosca_scott_halter", "mergulho_paralelas", "barra_fixixa"]);

/** O que aparece na lista "Minha academia": máquinas, polias e alguns bancos/estações. */
export function ehAparelho(ex: Pick<Exercicio, "id" | "equipamento">): boolean {
  return ex.equipamento === "maquina" || ex.equipamento === "cabo" || APARELHOS_EXTRA.has(ex.id);
}

export function aparelhosDoCatalogo(catalog: Exercicio[]): Exercicio[] {
  return catalog.filter(ehAparelho);
}

/** Liga/desliga um aparelho no inventário (sem repetir, mantendo a ordem). */
export function alternarAparelho(atual: string[] | undefined, id: string): string[] {
  const lista = atual ?? [];
  return lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id];
}

/**
 * Aparelhos que o usuário mostrou nas fotos da academia (dez/2026): Multi Press, Peck Deck,
 * crossover, supino sentado articulado, supino declinado articulado, supino inclinado articulado, supino guiado (Smith) com
 * banco regulável, Vertical Row, remadas articuladas, paralela sentada, banco Scott e rosca Scott
 * articulada, puxada articulada (e unilateral), elevação lateral na máquina. Só um atalho de "marcar todos": nada é marcado sozinho.
 */
export const APARELHOS_DAS_FOTOS: string[] = [
  "supino_multi_press",
  "supino_inclinado_multi_press",
  "desenvolvimento_multi_press",
  "supino_reto_articulado",
  "supino_inclinado_articulado",
  "supino_declinado_articulado",
  "supino_reto_smith",
  "supino_inclinado_smith",
  "pec_deck",
  "crucifixo_inverso_maquina",
  "crucifixo_cabo",
  "crossover_polia_alta",
  "crossover_polia_baixa",
  "remada_vertical_neutra",
  "remada_vertical_aberta",
  "remada_apoiada_articulada",
  "remada_apoiada_articulada_unilateral",
  "remada_baixa_articulada",
  "puxada_articulada",
  "puxada_articulada_unilateral",
  "elevacao_lateral_maquina",
  "mergulho_sentado_articulado",
  "rosca_scott",
  "rosca_scott_halter",
  "rosca_scott_maquina",
];

/** Junta ids ao inventário sem repetir. */
export function marcarVarios(atual: string[] | undefined, ids: string[]): string[] {
  const lista = [...(atual ?? [])];
  for (const id of ids) if (!lista.includes(id)) lista.push(id);
  return lista;
}
