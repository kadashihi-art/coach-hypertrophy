/**
 * Motor determinístico de geração de plano a partir do Perfil (P1).
 * Números vêm daqui; IA só explica. Brief T1/F1 · volume 10–20.
 * research-brief: volume semanal norte (Schoenfeld 10+); split = meio.
 * research-jayme C1/C5: ~8–14→10–20; padrões H/V + joelho/quadril.
 */
import type {
  Divisao,
  Equipamento,
  EstadoExercicio,
  Exercicio,
  Experiencia,
  GrupoMuscular,
  Objetivo,
  Padrao,
  Perfil,
  Plano,
  Prescricao,
  Sessao,
  VolumeSemanal,
  TipoDia,
  FasePlano,
} from "@/lib/domain";
import { posicionarDescanso, microcicloTexto } from "./estrutura";
import { dividirSemanasDoPlano, SEMANAS_MESOCICLO } from "./semanas";
import { derivarRacional } from "./racional";
import { findAlt } from "./alternativa";
import { garantirCobertura } from "./cobertura-exercicios";
import { bonusHipertrofia, ESTUDOS, MERITO, refCurta, REGRAS_COBERTURA } from "./evidencia-exercicio";
import { pontosQualidade, qualidadeExercicio } from "./qualidade-exercicio";
import { BONUS_ACADEMIA } from "@/lib/catalog/academia";
import { GRUPOS_OPCIONAIS, faixaVolume, incrementoCargaKg, type GrupoOpcional } from "@/lib/domain";
import { GRUPO_LABEL } from "@/lib/labels";
import { PARQ_BLOQUEIO_MSG, parqBloqueiaPrescricao } from "./parq";
import { alvoSemanalGrupo, alvosComAjustePessoal, GRUPOS_PRINCIPAIS, equilibrarVolume, ordenarPorPrioridade, volumeSemanalDasSessoes, type SessaoParaEquilibrar } from "./equilibrar-volume";
import {
  exerciseAllowed,
  parseRestricoes,
  patternBlocked,
  type RestricaoKey,
} from "./restricoes";

// Reexporta a régua de restrições para quem já importava daqui.
export { BAN_IDS, exerciseAllowed, parseRestricoes, patternBlocked } from "./restricoes";
export type { RestricaoKey } from "./restricoes";

export type PlanoGerado = {
  plano: Plano;
  sessoes: Sessao[];
  estados: EstadoExercicio[];
  volumes_semanais: VolumeSemanal[];
};

type Slot = {
  padrao: Padrao;
  composto?: boolean;
  /** Prefer these ids when available & allowed */
  prefer?: string[];
  /** Soft priority: higher first among same padrao */
  preferEquip?: Equipamento[];
};

type SessaoTemplate = {
  id: string;
  nome: string;
  slots: Slot[];
};

type ObjetivoParams = {
  setsMajor: number; // weekly target for major groups
  setsMinor: number;
  faixaComp: [number, number];
  faixaIso: [number, number];
  rir: number;
  descansoComp: number;
  descansoIso: number;
};

function objetivoParams(obj: Objetivo): ObjetivoParams {
  switch (obj) {
    case "forca":
      return {
        setsMajor: 10,
        setsMinor: 8,
        faixaComp: [3, 6],
        faixaIso: [6, 10],
        rir: 1,
        descansoComp: 180,
        descansoIso: 120,
      };
    case "recomposicao":
      return {
        setsMajor: 12,
        setsMinor: 10,
        faixaComp: [6, 12],
        faixaIso: [8, 12],
        rir: 2,
        descansoComp: 150,
        descansoIso: 90,
      };
    case "saude":
      return {
        setsMajor: 10,
        setsMinor: 8,
        faixaComp: [8, 15],
        faixaIso: [10, 15],
        rir: 3,
        descansoComp: 120,
        descansoIso: 75,
      };
    case "hipertrofia":
    default:
      return {
        setsMajor: 14,
        setsMinor: 12,
        faixaComp: [8, 12],
        faixaIso: [10, 15],
        rir: 2,
        descansoComp: 150,
        descansoIso: 90,
      };
  }
}

function escolherDivisao(dias: number): { divisao: Divisao; templates: SessaoTemplate[]; why: string } {
  if (dias <= 2) {
    return {
      divisao: "full_body",
      why: "2 dias → Full Body (A/B) para frequências altas com pouco tempo de semana",
      templates: [
        { id: "sess-fb-a", nome: "Full Body A", slots: fbSlots("a") },
        { id: "sess-fb-b", nome: "Full Body B", slots: fbSlots("b") },
      ],
    };
  }
  if (dias === 3) {
    return {
      divisao: "full_body",
      why: "3 dias → Full Body (A/B/C) para ~2–3× frequência por grupo",
      templates: [
        { id: "sess-fb-a", nome: "Full Body A", slots: fbSlots("a") },
        { id: "sess-fb-b", nome: "Full Body B", slots: fbSlots("b") },
        { id: "sess-fb-c", nome: "Full Body C", slots: fbSlots("c") },
      ],
    };
  }
  if (dias === 4) {
    return {
      divisao: "upper_lower",
      why: "4 dias → Upper/Lower (Upper A/Lower A/Upper B/Lower B) com frequência 2×",
      templates: [
        { id: "sess-upper-a", nome: "Upper A", slots: upperSlots("a") },
        { id: "sess-lower-a", nome: "Lower A", slots: lowerSlots("a") },
        { id: "sess-upper-b", nome: "Upper B", slots: upperSlots("b") },
        { id: "sess-lower-b", nome: "Lower B", slots: lowerSlots("b") },
      ],
    };
  }
  if (dias === 5) {
    // Upper/Lower em 5 dias: cada grupo 2–3×/semana. O PPL de 5 dias deixava pernas 1×/semana,
    // abaixo do piso de séries (ex.: glúteo com 4 séries no intermediário).
    return {
      divisao: "upper_lower",
      why: "5 dias → Upper/Lower (Upper A/Lower A/Upper B/Lower B/Upper A2): todo grupo treina pelo menos 2×/semana",
      templates: seq(["upper", "lower", "upper", "lower", "upper"]),
    };
  }
  return {
    divisao: "ppl",
    why: "6 dias → Push/Pull/Legs ×2 para frequência alta e volume distribuído",
    templates: [
      { id: "sess-push-a", nome: "Push A", slots: pushSlots("a") },
      { id: "sess-pull-a", nome: "Pull A", slots: pullSlots("a") },
      { id: "sess-legs-a", nome: "Legs A", slots: legsSlots("a") },
      { id: "sess-push-b", nome: "Push B", slots: pushSlots("b") },
      { id: "sess-pull-b", nome: "Pull B", slots: pullSlots("b") },
      { id: "sess-legs-b", nome: "Legs B", slots: legsSlots("b") },
    ],
  };
}


export type EstiloSplit = "auto" | "full_body" | "upper_lower" | "ppl" | "hibrido_ppl_ul" | "hibrido_fb_ul";

export const NOME_ESTILO: Record<EstiloSplit, string> = {
  auto: "Coach escolhe",
  full_body: "Full Body",
  upper_lower: "Upper/Lower",
  ppl: "Push/Pull/Legs",
  hibrido_ppl_ul: "Híbrido PPL + Upper/Lower",
  hibrido_fb_ul: "Híbrido Full Body + Upper/Lower",
};

function tipoDoTemplate(id: string): TipoDia {
  if (id.includes("-push")) return "push";
  if (id.includes("-pull")) return "pull";
  if (id.includes("-legs")) return "legs";
  if (id.includes("-upper")) return "upper";
  if (id.includes("-lower")) return "lower";
  return "full";
}

function mkTpl(kind: "fb" | "upper" | "lower" | "push" | "pull" | "legs", n: number): SessaoTemplate {
  const v = (["a", "b", "c"] as const)[kind === "fb" ? n % 3 : n % 2];
  const rep = kind === "fb" ? Math.floor(n / 3) : Math.floor(n / 2);
  const suffix = rep > 0 ? String(rep + 1) : "";
  const label = { fb: "Full Body", upper: "Upper", lower: "Lower", push: "Push", pull: "Pull", legs: "Legs" }[kind];
  const slots =
    kind === "fb" ? fbSlots(v) :
    kind === "upper" ? upperSlots(v as "a" | "b") :
    kind === "lower" ? lowerSlots(v as "a" | "b") :
    kind === "push" ? pushSlots(v as "a" | "b") :
    kind === "pull" ? pullSlots(v as "a" | "b") : legsSlots(v as "a" | "b");
  return { id: `sess-${kind}-${v}${suffix}`, nome: `${label} ${v.toUpperCase()}${suffix}`, slots };
}

function seq(kinds: Array<"fb" | "upper" | "lower" | "push" | "pull" | "legs">): SessaoTemplate[] {
  const count: Record<string, number> = {};
  return kinds.map((k) => {
    const n = count[k] ?? 0;
    count[k] = n + 1;
    return mkTpl(k, n);
  });
}

/** Templates por estilo escolhido (auto = escolherDivisao legado). Determinístico. */
export function templatesPorEstilo(
  estilo: EstiloSplit,
  diasPerfil: number,
): { divisao: Divisao; templates: SessaoTemplate[]; why: string; estilo: EstiloSplit } {
  const dias = Math.min(6, Math.max(2, diasPerfil));
  if (estilo === "auto") {
    const r = escolherDivisao(dias);
    const e: EstiloSplit = r.divisao === "full_body" ? "full_body" : r.divisao === "upper_lower" ? "upper_lower" : "ppl";
    return { ...r, estilo: e };
  }
  if (estilo === "full_body") {
    const k = Array.from({ length: dias }, () => "fb" as const);
    return { divisao: "full_body", estilo, templates: seq(k), why: `escolha do usuário: Full Body em ${dias} dias (cada grupo ~${dias}×/semana, volume diluído por sessão)` };
  }
  if (estilo === "upper_lower") {
    const k = Array.from({ length: dias }, (_, i) => (i % 2 === 0 ? "upper" : "lower") as "upper" | "lower");
    return { divisao: "upper_lower", estilo, templates: seq(k), why: `escolha do usuário: Upper/Lower em ${dias} dias (cada grupo ~${Math.floor(dias / 2)}–${Math.ceil(dias / 2)}×/semana)` };
  }
  if (estilo === "ppl") {
    const n = Math.max(3, dias);
    const base = ["push", "pull", "legs"] as const;
    const k = Array.from({ length: n }, (_, i) => base[i % 3]);
    return { divisao: "ppl", estilo, templates: seq([...k]), why: `escolha do usuário: PPL em ${n} dias${n < 6 ? " (alguns grupos só 1×/semana — PPL rende mais com 6 dias)" : " (PPL ×2 = cada grupo 2×/semana)"}` };
  }
  if (estilo === "hibrido_ppl_ul") {
    const k: Array<"fb" | "upper" | "lower" | "push" | "pull" | "legs"> = ["push", "pull", "legs", "upper", "lower"];
    if (dias >= 6) k.push("fb");
    return {
      divisao: "ppl_upper_lower",
      estilo,
      templates: seq(k),
      why: `escolha do usuário: híbrido PPL (3 dias) + Upper/Lower (2 dias)${dias >= 6 ? " + Full Body" : ""} — cada grande grupo ~2×/semana com sessões curtas e foco em PPL no início da semana${dias < 5 ? ` (precisa de ${k.length} treinos; perfil tinha ${dias} dias)` : ""}`,
    };
  }
  // hibrido_fb_ul
  const k = (["fb", "upper", "lower", "fb", "upper", "lower"] as const).slice(0, Math.max(3, dias));
  return {
    divisao: "hibrido",
    estilo,
    templates: seq([...k]),
    why: `escolha do usuário: híbrido Full Body + Upper/Lower em ${k.length} dias — frequência ~2×/semana por grupo com variação de estímulo`,
  };
}

function fbSlots(variant: "a" | "b" | "c"): Slot[] {
  if (variant === "a") {
    return [
      { padrao: "agachamento", composto: true, prefer: ["agachamento_barra", "hack_squat", "leg_press", "agachamento_goblet", "afundo_bulgaro", "step_up", "agachamento_sumo"] },
      { padrao: "empurrar_horizontal", composto: true, prefer: ["supino_reto_convencional", "supino_halteres", "supino_maquina"] },
      { padrao: "puxar_horizontal", composto: true, prefer: ["remada_curvada", "remada_maquina", "remada_halteres", "remada_cabo", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
      { padrao: "dobradica_quadril", composto: true, prefer: ["stiff_rdl", "rdl_halteres", "hip_thrust", "hip_thrust_maquina", "mesa_flexora", "rdl_unilateral", "bom_dia"] },
      { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "face_pull", "elevacao_lateral_maquina", "crucifixo_inverso"] },
      { padrao: "flexao_cotovelo", prefer: ["rosca_direta", "rosca_martelo", "rosca_cabo", "rosca_inclinada", "rosca_scott", "rosca_concentrada"] },
      { padrao: "extensao_cotovelo", prefer: ["triceps_corda", "triceps_maquina", "triceps_halteres", "triceps_testa", "triceps_pulley", "triceps_overhead_cabo"] },
    ];
  }
  if (variant === "b") {
    return [
      { padrao: "agachamento", composto: true, prefer: ["hack_squat", "leg_press", "agachamento_goblet", "afundo_bulgaro", "agachamento_barra", "step_up", "agachamento_sumo"] },
      { padrao: "puxar_vertical", composto: true, prefer: ["puxada_frontal", "puxada_neutra", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
      { padrao: "empurrar_inclinado", composto: true, prefer: ["supino_inclinado_halteres", "supino_halteres", "supino_inclinado_maquina", "supino_inclinado_barra"] },
      { padrao: "dobradica_quadril", composto: true, prefer: ["hip_thrust", "hip_thrust_maquina", "rdl_halteres", "stiff_rdl", "ponte_gluteo", "mesa_flexora", "rdl_unilateral", "bom_dia"] },
      { padrao: "empurrar_vertical", composto: true, prefer: ["desenvolvimento_maquina", "desenvolvimento_halteres", "desenvolvimento_arnold", "desenvolvimento_barra"] },
      { padrao: "flexao_joelho", prefer: ["mesa_flexora", "cadeira_flexora_sentada"] },
      { padrao: "flexao_plantar", prefer: ["panturrilha_pe", "panturrilha_sentado", "panturrilha_leg_press"] },
    ];
  }
  return [
    { padrao: "agachamento", composto: true, prefer: ["agachamento_goblet", "afundo_bulgaro", "hack_squat", "leg_press", "agachamento_barra", "passada_caminhando", "step_up"] },
    { padrao: "empurrar_horizontal", composto: true, prefer: ["supino_halteres", "supino_maquina", "supino_reto_convencional", "flexao_solo"] },
    { padrao: "puxar_horizontal", composto: true, prefer: ["remada_maquina", "remada_halteres", "remada_cabo", "remada_curvada", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
    { padrao: "extensao_joelho", prefer: ["cadeira_extensora"] },
    { padrao: "puxar_vertical", composto: true, prefer: ["puxada_neutra", "puxada_frontal", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
    { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "face_pull", "elevacao_lateral_maquina", "crucifixo_inverso"] },
    { padrao: "extensao_cotovelo", prefer: ["triceps_halteres", "triceps_maquina", "triceps_testa", "triceps_corda", "triceps_pulley", "triceps_overhead_cabo"] },
  ];
}

function upperSlots(variant: "a" | "b"): Slot[] {
  if (variant === "a") {
    return [
      { padrao: "empurrar_horizontal", composto: true, prefer: ["supino_reto_convencional", "supino_halteres", "supino_maquina"] },
      { padrao: "puxar_horizontal", composto: true, prefer: ["remada_curvada", "remada_maquina", "remada_halteres", "remada_cabo", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
      { padrao: "puxar_vertical", composto: true, prefer: ["puxada_frontal", "puxada_neutra", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
      { padrao: "empurrar_horizontal", prefer: ["crucifixo_cabo", "pec_deck", "supino_halteres", "crucifixo_halteres"] },
      { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "face_pull", "elevacao_lateral_maquina", "crucifixo_inverso"] },
      { padrao: "extensao_cotovelo", prefer: ["triceps_corda", "triceps_maquina", "triceps_halteres", "triceps_testa", "triceps_pulley", "triceps_overhead_cabo"] },
      { padrao: "flexao_cotovelo", prefer: ["rosca_direta", "rosca_martelo", "rosca_cabo", "rosca_inclinada", "rosca_scott", "rosca_concentrada"] },
    ];
  }
  return [
    { padrao: "empurrar_inclinado", composto: true, prefer: ["supino_inclinado_halteres", "supino_halteres", "supino_inclinado_maquina", "supino_inclinado_barra"] },
    { padrao: "puxar_vertical", composto: true, prefer: ["puxada_neutra", "puxada_frontal", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
    { padrao: "puxar_horizontal", composto: true, prefer: ["remada_maquina", "remada_halteres", "remada_cabo", "remada_curvada", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
    { padrao: "empurrar_vertical", composto: true, prefer: ["desenvolvimento_maquina", "desenvolvimento_halteres", "desenvolvimento_arnold", "desenvolvimento_barra"] },
    { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "face_pull", "elevacao_lateral_maquina", "crucifixo_inverso"] },
    { padrao: "flexao_cotovelo", prefer: ["rosca_martelo", "rosca_cabo", "rosca_direta", "rosca_inclinada", "rosca_scott", "rosca_concentrada"] },
    { padrao: "extensao_cotovelo", prefer: ["triceps_halteres", "triceps_maquina", "triceps_testa", "triceps_corda", "triceps_pulley", "triceps_overhead_cabo"] },
  ];
}

function lowerSlots(variant: "a" | "b"): Slot[] {
  if (variant === "a") {
    return [
      { padrao: "agachamento", composto: true, prefer: ["agachamento_barra", "hack_squat", "leg_press", "agachamento_goblet", "afundo_bulgaro", "step_up", "agachamento_sumo"] },
      { padrao: "dobradica_quadril", composto: true, prefer: ["stiff_rdl", "rdl_halteres", "hip_thrust", "hip_thrust_maquina", "mesa_flexora", "rdl_unilateral", "bom_dia"] },
      { padrao: "extensao_joelho", prefer: ["cadeira_extensora"] },
      { padrao: "flexao_joelho", prefer: ["mesa_flexora", "cadeira_flexora_sentada"] },
      { padrao: "flexao_plantar", prefer: ["panturrilha_pe", "panturrilha_sentado", "panturrilha_leg_press"] },
    ];
  }
  return [
    { padrao: "agachamento", composto: true, prefer: ["hack_squat", "leg_press", "agachamento_goblet", "afundo_bulgaro", "agachamento_barra", "step_up", "agachamento_sumo"] },
    { padrao: "dobradica_quadril", composto: true, prefer: ["hip_thrust", "hip_thrust_maquina", "rdl_halteres", "stiff_rdl", "ponte_gluteo", "mesa_flexora", "rdl_unilateral", "bom_dia"] },
    { padrao: "agachamento", composto: true, prefer: ["leg_press", "hack_squat", "agachamento_goblet", "afundo_bulgaro"] },
    { padrao: "flexao_joelho", prefer: ["mesa_flexora", "cadeira_flexora_sentada"] },
    { padrao: "flexao_plantar", prefer: ["panturrilha_sentado", "panturrilha_pe", "panturrilha_leg_press"] },
  ];
}

function pushSlots(variant: "a" | "b"): Slot[] {
  if (variant === "a") {
    return [
      { padrao: "empurrar_horizontal", composto: true, prefer: ["supino_reto_convencional", "supino_halteres", "supino_maquina"] },
      { padrao: "empurrar_inclinado", composto: true, prefer: ["supino_inclinado_halteres", "supino_inclinado_maquina", "supino_inclinado_barra", "supino_halteres"] },
      { padrao: "empurrar_vertical", composto: true, prefer: ["desenvolvimento_maquina", "desenvolvimento_halteres", "desenvolvimento_arnold", "desenvolvimento_barra"] },
      { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "face_pull", "elevacao_lateral_maquina", "crucifixo_inverso"] },
      { padrao: "extensao_cotovelo", prefer: ["triceps_corda", "triceps_maquina", "triceps_halteres", "triceps_testa", "triceps_pulley", "triceps_overhead_cabo"] },
      { padrao: "empurrar_horizontal", prefer: ["crucifixo_cabo", "pec_deck", "supino_halteres", "crucifixo_halteres"] },
    ];
  }
  return [
    { padrao: "empurrar_inclinado", composto: true, prefer: ["supino_inclinado_halteres", "supino_halteres", "supino_inclinado_maquina", "supino_inclinado_barra"] },
    { padrao: "empurrar_horizontal", composto: true, prefer: ["supino_halteres", "supino_maquina", "supino_reto_convencional", "flexao_solo"] },
    { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "face_pull", "elevacao_lateral_maquina", "crucifixo_inverso"] },
    { padrao: "extensao_cotovelo", prefer: ["triceps_halteres", "triceps_maquina", "triceps_testa", "triceps_corda", "triceps_pulley", "triceps_overhead_cabo"] },
    { padrao: "empurrar_vertical", composto: true, prefer: ["desenvolvimento_maquina", "desenvolvimento_halteres", "desenvolvimento_arnold", "desenvolvimento_barra"] },
  ];
}

function pullSlots(variant: "a" | "b"): Slot[] {
  if (variant === "a") {
    return [
      { padrao: "puxar_vertical", composto: true, prefer: ["puxada_frontal", "puxada_neutra", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
      { padrao: "puxar_horizontal", composto: true, prefer: ["remada_curvada", "remada_maquina", "remada_halteres", "remada_cabo", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
      { padrao: "puxar_horizontal", composto: true, prefer: ["remada_maquina", "remada_halteres", "remada_cabo", "remada_curvada", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
      { padrao: "flexao_cotovelo", prefer: ["rosca_direta", "rosca_martelo", "rosca_cabo", "rosca_inclinada", "rosca_scott", "rosca_concentrada"] },
      { padrao: "flexao_cotovelo", prefer: ["rosca_martelo", "rosca_cabo", "rosca_direta", "rosca_inclinada", "rosca_scott", "rosca_concentrada"] },
    ];
  }
  return [
    { padrao: "puxar_horizontal", composto: true, prefer: ["remada_maquina", "remada_halteres", "remada_cabo", "remada_curvada", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_invertida"] },
    { padrao: "puxar_vertical", composto: true, prefer: ["puxada_neutra", "puxada_frontal", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
    { padrao: "puxar_vertical", composto: true, prefer: ["puxada_frontal", "puxada_neutra", "barra_fixixa", "puxada_articulada", "pullover_cabo"] },
    { padrao: "flexao_cotovelo", prefer: ["rosca_martelo", "rosca_cabo", "rosca_direta", "rosca_inclinada", "rosca_scott", "rosca_concentrada"] },
  ];
}

function legsSlots(variant: "a" | "b"): Slot[] {
  if (variant === "a") {
    return [
      { padrao: "agachamento", composto: true, prefer: ["agachamento_barra", "hack_squat", "leg_press", "agachamento_goblet", "afundo_bulgaro", "step_up", "agachamento_sumo"] },
      { padrao: "dobradica_quadril", composto: true, prefer: ["stiff_rdl", "rdl_halteres", "hip_thrust", "hip_thrust_maquina", "mesa_flexora", "rdl_unilateral", "bom_dia"] },
      { padrao: "extensao_joelho", prefer: ["cadeira_extensora"] },
      { padrao: "flexao_joelho", prefer: ["mesa_flexora", "cadeira_flexora_sentada"] },
      { padrao: "flexao_plantar", prefer: ["panturrilha_pe", "panturrilha_sentado", "panturrilha_leg_press"] },
    ];
  }
  return [
    { padrao: "agachamento", composto: true, prefer: ["hack_squat", "leg_press", "agachamento_goblet", "afundo_bulgaro", "passada_caminhando", "step_up", "agachamento_sumo"] },
    { padrao: "dobradica_quadril", composto: true, prefer: ["hip_thrust", "hip_thrust_maquina", "rdl_halteres", "stiff_rdl", "ponte_gluteo", "mesa_flexora", "rdl_unilateral", "bom_dia"] },
    { padrao: "agachamento", prefer: ["agachamento_goblet", "afundo_bulgaro", "leg_press", "agachamento_sumo", "step_up"] },
    { padrao: "flexao_plantar", prefer: ["panturrilha_sentado", "panturrilha_pe", "panturrilha_leg_press"] },
  ];
}

/** Slot pra reforçar um grupo abaixo do piso semanal (isolador primeiro: pouca fadiga extra). */
const SLOT_REFORCO: Partial<Record<GrupoMuscular, Slot>> = {
  peito: { padrao: "empurrar_horizontal", composto: false, prefer: ["crucifixo_cabo", "pec_deck", "crucifixo_halteres", "supino_maquina"] },
  costas: { padrao: "puxar_horizontal", composto: true, prefer: ["remada_cabo", "remada_maquina", "remada_apoiada_peito", "remada_unilateral_cabo", "remada_halteres"] },
  ombros: { padrao: "abducao_ombro", prefer: ["elevacao_lateral", "elevacao_lateral_cabo", "elevacao_lateral_maquina", "crucifixo_inverso", "face_pull"] },
  biceps: { padrao: "flexao_cotovelo", prefer: ["rosca_cabo", "rosca_martelo", "rosca_direta", "rosca_inclinada", "rosca_scott"] },
  triceps: { padrao: "extensao_cotovelo", prefer: ["triceps_corda", "triceps_maquina", "triceps_pulley", "triceps_overhead_cabo", "triceps_halteres"] },
  quadriceps: { padrao: "extensao_joelho", prefer: ["cadeira_extensora"] },
  isquiotibiais: { padrao: "flexao_joelho", prefer: ["mesa_flexora", "cadeira_flexora_sentada", "flexora_halter", "flexora_nordica"] },
  gluteos: { padrao: "dobradica_quadril", composto: true, prefer: ["hip_thrust", "hip_thrust_maquina", "hip_thrust_halter", "ponte_gluteo", "ponte_gluteo_unilateral"] },
  panturrilhas: { padrao: "flexao_plantar", prefer: ["panturrilha_pe", "panturrilha_sentado", "panturrilha_leg_press", "panturrilha_halter", "panturrilha_peso_corporal"] },
};

/** Reserva quando o exercício do slot principal já está no treino (ex.: extensora já usada → leg press). */
const SLOT_REFORCO_2: Partial<Record<GrupoMuscular, Slot>> = {
  quadriceps: { padrao: "agachamento", prefer: ["leg_press", "hack_squat", "agachamento_goblet", "agachamento_peso_corporal", "afundo_peso_corporal"] },
  peito: { padrao: "empurrar_horizontal", composto: true, prefer: ["supino_maquina", "supino_halteres"] },
  isquiotibiais: { padrao: "dobradica_quadril", prefer: ["rdl_halteres", "stiff_rdl"] },
  panturrilhas: { padrao: "flexao_plantar", prefer: ["panturrilha_sentado", "panturrilha_leg_press"] },
};

/** Slots dos grupos opcionais (abdômen, antebraço, abdutores e adutores). */
const SLOT_OPCIONAL: Record<GrupoOpcional, Slot> = {
  abdomen: { padrao: "core_antiextensao", prefer: ["abdominal_cabo", "crunch_maquina", "elevacao_pernas", "prancha"] },
  antebracos: { padrao: "antebraco_pegada", prefer: ["rosca_punho", "rosca_punho_invertida", "rosca_inversa", "rosca_punho_cabo", "farmer_walk"] },
  abdutores: { padrao: "abducao_quadril", prefer: ["cadeira_abdutora", "abducao_quadril_polia", "abducao_deitado_lado", "monster_walk"] },
  adutores: { padrao: "aducao_quadril", prefer: ["cadeira_adutora", "aducao_quadril_polia", "agachamento_sumo_adutores", "copenhagen_plank"] },
  trapezio: { padrao: "encolhimento", prefer: ["encolhimento_halteres", "encolhimento_barra", "encolhimento_maquina"] },
};

function faseDoTemplate(id: string): string {
  return id.startsWith("f2-") ? "f2" : "f1";
}

/**
 * Abdômen e antebraço, quando a pessoa pede, são treinados pra crescer, não só manter: ~8–9 séries
 * por semana (6 no iniciante), divididas entre os treinos que aceitam o grupo, no fim do treino.
 * Abdutores, adutores e trapézio seguem como extra leve: 2 séries, 1×/semana por fase.
 */
const SERIES_SEMANA_OPCIONAL: Partial<Record<GrupoOpcional, Record<Experiencia, number>>> = {
  abdomen: { iniciante: 6, intermediario: 9, avancado: 9 },
  antebracos: { iniciante: 6, intermediario: 8, avancado: 8 },
};
const MAX_SERIES_OPCIONAL_SESSAO = 4;

/**
 * Onde cada grupo opcional entra. Com treinos de Upper na fase, abdômen e antebraço vão pro Upper:
 * o Lower já é longo e cansa o tronco (agachamento, stiff), e o antebraço no fim do Upper não tira
 * a pegada das remadas e puxadas, que vêm antes. Sem Upper: abdômen no dia de pernas/full body,
 * antebraço no dia de puxar/full body.
 */
function aceitaOpcional(g: GrupoOpcional, tipo: TipoDia, faseTemUpper: boolean): boolean {
  if ((g === "abdomen" || g === "antebracos") && faseTemUpper) return tipo === "upper";
  if (g === "antebracos") return tipo === "pull" || tipo === "upper" || tipo === "full";
  return tipo === "lower" || tipo === "legs" || tipo === "full";
}

/**
 * Séries de cada grupo opcional em cada treino da fase (id do template → grupo → séries).
 * Divide o total da semana entre os treinos compatíveis, no máximo 4 por treino e no mínimo 2.
 */
export function distribuirOpcionais(
  perfil: Pick<Perfil, "grupos_opcionais" | "experiencia">,
  templateIds: string[],
): Map<string, Map<GrupoOpcional, number>> {
  const out = new Map<string, Map<GrupoOpcional, number>>();
  const pedidos = perfil.grupos_opcionais ?? [];
  if (!pedidos.length) return out;
  const fases = new Map<string, string[]>();
  for (const id of templateIds) {
    const f = faseDoTemplate(id);
    fases.set(f, [...(fases.get(f) ?? []), id]);
  }
  for (const ids of fases.values()) {
    const temUpper = ids.some((id) => tipoDoTemplate(id) === "upper");
    for (const g of pedidos) {
      const aceitos = ids.filter((id) => aceitaOpcional(g, tipoDoTemplate(id), temUpper));
      if (!aceitos.length) continue;
      const total = SERIES_SEMANA_OPCIONAL[g]?.[perfil.experiencia];
      let series: number[];
      if (!total) {
        series = [2];
      } else {
        const n = Math.min(aceitos.length, Math.max(1, Math.floor(total / 2)));
        const alvo = Math.min(total, n * MAX_SERIES_OPCIONAL_SESSAO);
        series = Array.from({ length: n }, (_, i) => Math.floor(alvo / n) + (i < alvo % n ? 1 : 0));
      }
      series.forEach((sr, i) => {
        const id = aceitos[i];
        if (!out.has(id)) out.set(id, new Map());
        out.get(id)!.set(g, sr);
      });
    }
  }
  return out;
}

/** Contexto de escolha: histórico (ao refazer), nível (pesa a estabilidade) e aparelhos da academia. */
export type ContextoEscolha = {
  historico?: Map<string, number>;
  nivel?: Experiencia;
  /** Minha academia (perfil.maquinas_academia): sobe no ranking e libera as variações marcadas. */
  academia?: Set<string>;
  /** Quantas vezes cada exercício já entrou nesta fase do plano: −2 por vez, pra variar entre opções parecidas. */
  jaNoPlano?: Map<string, number>;
  /** Exercícios da variante irmã do mesmo tipo de treino (Lower A ao montar o Lower B). */
  naVarianteIrma?: Set<string>;
};

/** Penalidade por repetir o mesmo exercício em outros treinos da fase (só desempata opções parecidas). */
const PENALIDADE_REPETICAO = 2;
/**
 * Penalidade por repetir no B o que já está no A do mesmo tipo (Lower A × Lower B, Upper A × Upper B).
 * Variar o exercício entre os treinos da semana distribui o estímulo por regiões diferentes do músculo
 * (Zabaleta-Korta 2021: agachamento e extensora crescem o quadríceps em regiões diferentes) sem perder
 * a progressão, que segue em cada exercício. Grande o bastante pra vencer a diferença de qualidade entre
 * opções de qualidade parecida (máquina × máquina); se a alternativa for bem pior (instável, salto
 * grande de carga), o mesmo exercício estável continua nos dois.
 * Iniciante varia menos: repetir o movimento ajuda a aprender a técnica.
 */
const PENALIDADE_VARIANTE_IRMA: Record<Experiencia, number> = { iniciante: 4, intermediario: 10, avancado: 12 };
/** Variar não vale trocar por algo bem menos estável/progressível: diferença máxima de qualidade aceita. */
const PERDA_MAX_QUALIDADE_AO_VARIAR = 2;

/** Bônus da posição na lista `prefer` do slot: só desempate (0–3), não decide mais sozinho. */
function bonusPrefer(slot: Slot, id: string): number {
  const idx = slot.prefer?.indexOf(id) ?? -1;
  return idx >= 0 ? Math.max(0, 3 - idx * 0.5) : 0;
}

/**
 * Nota do exercício para o slot. Desde 12/2026 quem decide é a qualidade, não a lista fixa:
 * evidência de hipertrofia (MERITO) + 2 × qualidade prática (estabilidade + progressão de carga,
 * ver qualidade-exercicio.ts) + academia + histórico. A lista `prefer` do slot só define o alvo
 * (músculo e composto/isolador do primeiro item) e desempata.
 */
function scoreExercise(
  ex: Exercicio,
  slot: Slot,
  catalog: Exercicio[],
  equips: Set<string>,
  restr: Set<RestricaoKey>,
  used: Set<string>,
  ctx: ContextoEscolha = {},
): number {
  if (used.has(ex.id)) return -1000;
  if (!exerciseAllowed(ex, equips, restr)) return -1000;
  if (ex.padrao !== slot.padrao) return -1000;
  if (patternBlocked(ex.padrao, restr)) return -1000;

  let score = 30;
  score += bonusPrefer(slot, ex.id);
  // Alvo do slot: músculo e tipo (composto/isolador) do primeiro preferido. Outro músculo só como reserva.
  const alvo = slot.prefer?.map((id) => catalog.find((e) => e.id === id)).find(Boolean) ?? null;
  if (alvo && ex.grupo_primario !== alvo.grupo_primario) score -= 15;
  const composto = slot.composto ?? alvo?.composto;
  if (composto != null) score += ex.composto === composto ? 5 : -8;
  if (slot.preferEquip) {
    const ei = slot.preferEquip.indexOf(ex.equipamento);
    if (ei >= 0) score += slot.preferEquip.length - ei;
  }
  if (restr.has("punho")) {
    // prefer máquina/cabo over barra
    if (ex.equipamento === "maquina" || ex.equipamento === "cabo") score += 15;
    if (ex.equipamento === "barra") score -= 20;
  }
  if (restr.has("ombro") && ex.padrao === "abducao_ombro") {
    score -= 5; // keep but not prioritize volume
  }
  if (restr.has("lombar") && ex.id === "hip_thrust") score += 20;
  if (restr.has("lombar") && ex.id === "leg_press") score += 15;
  if (restr.has("joelho") && (ex.id === "leg_press" || ex.id === "cadeira_extensora")) score += 20;

  // Evidência de hipertrofia (ex.: músculo treinado alongado). Ver evidencia-exercicio.ts.
  // Com restrição que a regra evita (ex.: braço acima da cabeça com dor no ombro), a vantagem não vale e o exercício desce.
  const evitadoPelaRestricao = REGRAS_COBERTURA.some((r) => r.naoCom?.some((k) => restr.has(k)) && r.cumpre(ex));
  score += evitadoPelaRestricao ? -20 : bonusHipertrofia(ex.id);
  // Estável e fácil de progredir carga sobe; instável/saltos grandes desce. Ver qualidade-exercicio.ts.
  score += pontosQualidade(ex, ctx.nivel);
  // Tem na academia do usuário.
  if (ctx.academia?.has(ex.id)) score += BONUS_ACADEMIA;

  // Já está em outro treino da fase: desce um pouco (variar ângulo quando a qualidade é parecida).
  score -= PENALIDADE_REPETICAO * (ctx.jaNoPlano?.get(ex.id) ?? 0);
  if (ctx.naVarianteIrma?.has(ex.id)) score -= PENALIDADE_VARIANTE_IRMA[ctx.nivel ?? "intermediario"];

  // Histórico (só ao refazer o plano): já fez e evolui sobe; travado desce; dor recente afunda.
  score += ctx.historico?.get(ex.id) ?? 0;

  return score;
}

const FALLBACK_PADROES: Partial<Record<Padrao, Padrao[]>> = {
  dobradica_quadril: ["flexao_joelho"],
  agachamento: ["extensao_joelho"],
  empurrar_vertical: ["abducao_ombro"],
  puxar_vertical: ["puxar_horizontal"],
  empurrar_inclinado: ["empurrar_horizontal"],
  extensao_cotovelo: [],
  flexao_cotovelo: [],
};

function pickForSlot(
  slot: Slot,
  catalog: Exercicio[],
  equips: Set<string>,
  restr: Set<RestricaoKey>,
  used: Set<string>,
  ctx: ContextoEscolha = {},
): Exercicio | null {
  const variando = melhorParaSlot(slot, catalog, equips, restr, used, ctx);
  if (!ctx.naVarianteIrma?.size) return variando;
  // Variar entre A e B só quando a alternativa é quase tão estável e progressível quanto o que já
  // está no treino irmão. Senão o mesmo exercício bom fica nos dois.
  const semVariar = melhorParaSlot(slot, catalog, equips, restr, used, { ...ctx, naVarianteIrma: undefined });
  if (!variando || !semVariar || variando.id === semVariar.id) return variando ?? semVariar;
  const q = (e: Exercicio) => qualidadeExercicio(e, ctx.nivel).nota;
  return q(variando) >= q(semVariar) - PERDA_MAX_QUALIDADE_AO_VARIAR ? variando : semVariar;
}

function melhorParaSlot(
  slot: Slot,
  catalog: Exercicio[],
  equips: Set<string>,
  restr: Set<RestricaoKey>,
  used: Set<string>,
  ctx: ContextoEscolha,
): Exercicio | null {
  // Família já no treino (base ou variação) não entra de novo com outro nome.
  const familia = (e: Pick<Exercicio, "id" | "base_id">) => e.base_id ?? e.id;
  const famUsadas = new Set([...used].map((id) => {
    const e = catalog.find((x) => x.id === id);
    return e ? familia(e) : id;
  }));
  const tryPadroes: Padrao[] = [slot.padrao, ...(FALLBACK_PADROES[slot.padrao] ?? [])];
  for (const padrao of tryPadroes) {
    if (patternBlocked(padrao, restr)) continue;
    const trySlot: Slot = { ...slot, padrao };
    let best: Exercicio | null = null;
    let bestScore = 0;
    for (const ex of catalog) {
      // variações só entram por escolha do usuário: marcadas em "Minha academia"
      if (ex.base_id && !ctx.academia?.has(ex.id)) continue;
      if (famUsadas.has(familia(ex))) continue;
      const s = scoreExercise(ex, trySlot, catalog, equips, restr, used, ctx);
      if (s > bestScore) {
        bestScore = s;
        best = ex;
      }
    }
    if (best) return best;
  }
  return null;
}

function targetExercisesPerSession(minutos: number, experiencia: Perfil["experiencia"]): number {
  let n: number;
  if (minutos <= 40) n = 5;
  else if (minutos <= 50) n = 6;
  else if (minutos <= 70) n = 7;
  else n = 8;
  if (experiencia === "iniciante") n = Math.max(4, n - 1);
  if (experiencia === "avancado" && minutos >= 75) n = Math.min(9, n + 1);
  return n;
}

function setsPerExercise(
  obj: ObjetivoParams,
  composto: boolean,
  dias: number,
  experiencia: Perfil["experiencia"],
  cardioHigh: boolean,
): number {
  // Aim for weekly major ~obj.setsMajor across frequency
  const freq = Math.max(1, Math.round(dias / (dias <= 3 ? 1 : 2))); // rough
  const weekly = composto ? obj.setsMajor : obj.setsMinor;
  let per = Math.round(weekly / Math.max(2, Math.min(freq + 1, dias)));
  per = Math.max(2, Math.min(4, per));
  if (experiencia === "iniciante") per = Math.max(2, per - (composto ? 0 : 1));
  if (cardioHigh) per = Math.max(2, per - (composto ? 0 : 1));
  if (obj.setsMajor <= 10 && composto) per = Math.min(per, 3);
  return per;
}

/** R12-ish conservative load from bodyweight × pattern × experience */
export function estimarCargaKg(
  peso_kg: number,
  experiencia: Perfil["experiencia"],
  padrao: Padrao,
  composto: boolean,
  equipamento: Equipamento,
  opts: {
    sexo?: Perfil["sexo"];
    idade?: number;
    /** Grupo primário define o incremento (superiores 2,5 / inferiores 5). */
    grupo?: GrupoMuscular;
  } = {},
): number {
  // Peso corporal e core não têm carga externa: o motor prescreve 0 kg.
  if (
    equipamento === "peso_corporal" ||
    padrao === "core_antiextensao" ||
    padrao === "core_antirotacao"
  ) {
    return 0;
  }

  const expMul =
    experiencia === "iniciante" ? 0.55 : experiencia === "avancado" ? 0.85 : 0.7;

  // Opcionais e conservadores: ausência mantém exatamente o cálculo anterior.
  const sexoMul = opts.sexo === "feminino" ? 0.7 : 1;
  const idade = opts.idade ?? 0;
  const idadeMul = idade >= 60 ? 0.85 : idade >= 45 ? 0.93 : 1;

  const patternFactor: Partial<Record<Padrao, number>> = {
    agachamento: 0.9,
    dobradica_quadril: 0.75,
    empurrar_horizontal: 0.55,
    empurrar_inclinado: 0.45,
    empurrar_vertical: 0.35,
    puxar_horizontal: 0.55,
    puxar_vertical: 0.5,
    extensao_joelho: 0.4,
    flexao_joelho: 0.35,
    flexao_plantar: 0.55,
    abducao_ombro: 0.12,
    flexao_cotovelo: 0.22,
    extensao_cotovelo: 0.2,
    antebraco_pegada: 0.12,
    abducao_quadril: 0.3,
    aducao_quadril: 0.3,
  };

  let f = patternFactor[padrao] ?? (composto ? 0.4 : 0.2);
  if (equipamento === "halteres" && composto) f *= 0.45; // per dumbbell approx
  if (equipamento === "maquina" && padrao === "agachamento") f *= 1.6; // leg press stack
  if (equipamento === "cabo" && !composto) f *= 0.9;

  let kg = peso_kg * f * expMul * sexoMul * idadeMul;
  const step = opts.grupo ? incrementoCargaKg(opts.grupo) : 2.5;
  kg = Math.round(kg / step) * step;
  return Math.max(step, kg);
}


/**
 * Minutos estimados da sessão.
 * Unilateral conta o outro lado: ~35 s extras por série de trabalho além dos
 * 45 s de execução bilateral — o descanso continua igual.
 */
export function estimateDurationMin(
  prescs: Prescricao[],
  catalog: Exercicio[] = [],
): number {
  const porId = new Map(catalog.map((e) => [e.id, e]));
  let sec = 0;
  for (const p of prescs) {
    const execucao = porId.get(p.exercicio_id)?.unilateral ? 80 : 45;
    sec += p.series * (p.descanso_seg + execucao);
  }
  return Math.max(20, Math.round(sec / 60));
}

function buildJustificativa(args: {
  whyDiv: string;
  divisao: Divisao;
  dias: number;
  objetivo: Objetivo;
  params: ObjetivoParams;
  equips: string[];
  restr: Set<RestricaoKey>;
  omitted: string[];
  cardio: number;
  experiencia: string;
  notasVolume?: string[];
  prioridades?: string[];
  pisoSemanal?: number;
  /** Ids escolhidos (para citar a evidência da escolha). */
  escolhidos?: string[];
}): string {
  const parts: string[] = [];
  parts.push(
    `${args.divisao.replace(/_/g, " ")} em ${args.dias} dias: ${args.whyDiv}.`,
  );
  parts.push(
    `Objetivo ${args.objetivo}: pelo menos ${args.pisoSemanal ?? args.params.setsMajor} séries que valem por semana em cada grupo principal (teto 20; no máximo 10 do mesmo músculo por treino), reps ${args.params.faixaComp[0]}–${args.params.faixaComp[1]} (compostos) / ${args.params.faixaIso[0]}–${args.params.faixaIso[1]} (isolamentos), RIR ${args.params.rir}.`,
  );
  parts.push(
    `Equipamentos filtrados: ${args.equips.length ? args.equips.join(", ") : "nenhum marcado"} — só exercícios compatíveis.`,
  );
  if (args.restr.size) {
    const r = [...args.restr].join(", ");
    parts.push(
      `Restrições (${r}): padrões/exercícios omitidos ou substituídos${
        args.omitted.length ? ` (${args.omitted.slice(0, 6).join(", ")}${args.omitted.length > 6 ? "…" : ""})` : ""
      }.`,
    );
  } else {
    parts.push("Sem restrições articulares marcadas.");
  }
  if (args.cardio > 120) {
    parts.push(
      `Cardio ${args.cardio} min/semana (>120): volume de força levemente reduzido para caber recuperação.`,
    );
  }
  parts.push(
    `Experiência ${args.experiencia}: cargas iniciais conservadoras (estimativa), e a primeira sessão serve para calibrar.`,
  );
  if (args.prioridades?.length) {
    parts.push(
      `Prioridade (${args.prioridades.map((g) => (GRUPO_LABEL[g] ?? g).toLowerCase()).join(", ")}): até +4 séries que valem por semana (teto 20), e o composto delas vem primeiro no treino.`,
    );
  }
  const nota = notaEscolha(args.escolhidos ?? []);
  if (nota) parts.push(nota);
  for (const n of args.notasVolume ?? []) parts.push(n);
  return parts.join(" ");
}

/** Como os exercícios foram escolhidos, citando os estudos das escolhas com vantagem clara. */
function notaEscolha(ids: string[]): string | null {
  if (!ids.length) return null;
  const cit: string[] = [];
  const vistos = new Set<string>();
  for (const id of [...new Set(ids)].sort((a, b) => bonusHipertrofia(b) - bonusHipertrofia(a))) {
    const m = MERITO[id];
    if (!m?.estudo || m.bonus < 6 || vistos.has(m.estudo)) continue;
    vistos.add(m.estudo);
    cit.push(`${m.vantagem.replace(/[.:].*$/, "").toLowerCase()} (${refCurta(ESTUDOS[m.estudo])})`);
    if (cit.length >= 3) break;
  }
  const evid = cit.length ? ` Onde há estudo, vai a opção que rende mais: ${cit.join("; ")}.` : "";
  return `Exercícios escolhidos pelo que mais rende, não pelo mais conhecido.${evid} Entre opções parecidas, vai a mais estável e com carga que sobe em passos pequenos: máquina e peso livre dão hipertrofia parecida (${refCurta(ESTUDOS.haugen_2023_maquina)}), mas com trajetória guiada fica mais fácil ir perto da falha e progredir semana a semana.`;
}

/**
 * Gera plano + sessões + estados + volumes projetados a partir do perfil.
 * Determinístico para o mesmo perfil+catálogo (exceto id do plano com Date.now).
 */
export function gerarPlanoFromPerfil(
  perfil: Perfil,
  catalog: Exercicio[],
  opts: {
    /** Pontos por exercício vindos do histórico (pontosHistoricoPorExercicio). Ausente = plano novo, sem viés. */
    historico?: Map<string, number>;
  } = {},
): PlanoGerado {
  if (parqBloqueiaPrescricao(perfil)) {
    throw new Error(PARQ_BLOQUEIO_MSG);
  }
  const agora = new Date().toISOString();
  const diasPerfil = Math.min(6, Math.max(2, perfil.dias_por_semana));
  const estilo1: EstiloSplit = perfil.estilo_split ?? "auto";
  const fase1 = templatesPorEstilo(estilo1, diasPerfil);
  const fase2 = perfil.fase2_estilo ? templatesPorEstilo(perfil.fase2_estilo, diasPerfil) : null;
  const { fase1: sem1, fase2: sem2 } = dividirSemanasDoPlano({
    fase1: perfil.fase1_semanas,
    fase2: perfil.fase2_semanas,
    temFase2: !!fase2,
  });
  const { divisao, templates: templates1, why } = fase1;
  const dias = templates1.length;
  const faseDefs = [
    { id: "fase-1", prefix: "", nomePrefix: "", def: fase1, semana_inicio: 1, semanas: sem1 },
    ...(fase2 ? [{ id: "fase-2", prefix: "f2-", nomePrefix: "F2 · ", def: fase2, semana_inicio: sem1 + 1, semanas: sem2 }] : []),
  ];
  const templates: Array<SessaoTemplate & { diasFase: number }> = faseDefs.flatMap((f) =>
    f.def.templates.map((t) => ({ ...t, id: `${f.prefix}${t.id}`, nome: `${f.nomePrefix}${t.nome}`, diasFase: f.def.templates.length })),
  );
  const params = objetivoParams(perfil.objetivo);
  const restr = parseRestricoes(perfil.restricoes ?? []);
  const equipsArr = [...(perfil.equipamentos ?? [])];
  // Always allow peso_corporal soft? No — stick to listed. If empty, fall back to common gym.
  const equips = new Set<string>(
    equipsArr.length
      ? equipsArr
      : ["halteres", "maquina", "cabo", "barra", "peso_corporal"],
  );
  const ctxEscolha: ContextoEscolha = {
    historico: opts.historico,
    nivel: perfil.experiencia,
    academia: perfil.maquinas_academia?.length ? new Set(perfil.maquinas_academia) : undefined,
  };
  const cardioHigh = (perfil.cardio_min_semana ?? 0) > 120;
  const targetN = targetExercisesPerSession(
    perfil.minutos_por_sessao,
    perfil.experiencia,
  );

  // RIR bump for beginners
  let rir = params.rir;
  if (perfil.experiencia === "iniciante") rir = Math.min(4, rir + 1);

  const omittedNotes: string[] = [];
  if (restr.has("ombro")) omittedNotes.push("press vertical / militar, mergulho nas paralelas");
  if (restr.has("lombar")) omittedNotes.push("remada_curvada, bom dia, rdl unilateral, stiff, agachamento_barra");
  if (restr.has("joelho")) omittedNotes.push("agachamento_barra, afundo_bulgaro, passada, step-up");
  if (!equips.has("barra")) omittedNotes.push("qualquer exercício de barra");

  const planoId = `plano-${Date.now()}`;
  const sessoes: Sessao[] = [];
  const estadosMap = new Map<string, EstadoExercicio>();
  const weeklyDirect = new Map<GrupoMuscular, number>();
  const weeklyIndirect = new Map<GrupoMuscular, number>();

  /** Prescrição + estado inicial pra um exercício que o equilíbrio de volume acrescenta. */
  const novaPrescricao = (ex: Exercicio, sessaoId: string, series: number, ordem: number, used: Set<string>): Prescricao => {
    const faixa = ex.composto ? params.faixaComp : params.faixaIso;
    const carga = estimarCargaKg(perfil.peso_kg, perfil.experiencia, ex.padrao, ex.composto, ex.equipamento, {
      sexo: perfil.sexo,
      idade: perfil.idade,
      grupo: ex.grupo_primario,
    });
    if (!estadosMap.has(ex.id)) {
      estadosMap.set(ex.id, {
        exercicio_id: ex.id,
        carga_atual_kg: carga,
        faixa_reps: faixa,
        rir_alvo: rir,
        alvo_proxima_sessao: { carga_kg: carga, faixa_reps: faixa, rir_alvo: rir },
        sessoes_sem_progresso: 0,
        ultima_progressao_em: null,
        e1rm_estimado_kg: 0,
        pr_carga_kg: 0,
        pr_reps: 0,
        origem_carga: "estimativa_conservadora",
        primeira_sessao: true,
        ultimo_top_kg: null,
        ultimo_back_off_kg: null,
        ultimo_rir: null,
        ultima_sessao_em: null,
        atualizado_em: agora,
      });
    }
    return {
      id: `presc-${sessaoId}-${ex.id}`,
      sessao_id: sessaoId,
      exercicio_id: ex.id,
      padrao: ex.padrao,
      ordem,
      series,
      faixa_reps: faixa,
      rir_alvo: rir,
      descanso_seg: ex.composto ? params.descansoComp : params.descansoIso,
      cadencia: "2-0-1-0",
      tecnica: ex.composto && perfil.objetivo === "forca" ? "top_set_backoff" : "padrao",
      carga: { trabalho_kg: carga, top_set_kg: null, origem: "estimativa_conservadora" },
      alternativa_equipamento_ocupado: findAlt(catalog, ex.padrao, equips, ex.id, { restr, excludeIds: used, grupo: ex.grupo_primario }),
      guia_id: ex.guia_id ?? null,
      evidencia: ex.composto ? "forte" : "moderado",
    };
  };

  const opcionaisPorTreino = distribuirOpcionais(perfil, templates.map((t) => t.id));
  // Exercícios opcionais já usados na fase (por grupo): cada treino pega um diferente, pra variar o estímulo.
  const opcionaisUsados = new Map<string, Set<string>>();
  // Uso de cada exercício por variante de treino (Upper A, Upper B…), por fase. A repetição de uma
  // variante (Upper A2) não é penalizada pelo Upper A: repetir o mesmo exercício ajuda a progredir carga.
  const usoPorVariante = new Map<string, Map<string, number>>();
  templates.forEach((tpl, idx) => {
    const used = new Set<string>();
    const fase = faseDoTemplate(tpl.id);
    const variante = `${fase}:${tpl.id.replace(/\d+$/, "")}`;
    if (!usoPorVariante.has(variante)) usoPorVariante.set(variante, new Map());
    const usoDaVariante = usoPorVariante.get(variante)!;
    const jaNoPlano = new Map<string, number>();
    const naVarianteIrma = new Set<string>();
    const tipo = tipoDoTemplate(tpl.id);
    for (const [v, uso] of usoPorVariante) {
      if (v === variante || !v.startsWith(`${fase}:`)) continue;
      const irma = tipoDoTemplate(v.slice(fase.length + 1)) === tipo;
      for (const [id, n] of uso) {
        jaNoPlano.set(id, (jaNoPlano.get(id) ?? 0) + n);
        if (irma) naVarianteIrma.add(id);
      }
    }
    const ctxTreino: ContextoEscolha = { ...ctxEscolha, jaNoPlano, naVarianteIrma };
    const prescricoes: Prescricao[] = [];
    let ordem = 1;

    for (const slot of tpl.slots) {
      if (prescricoes.length >= targetN) break;
      const ex = pickForSlot(slot, catalog, equips, restr, used, ctxTreino);
      if (!ex) {
        if (slot.prefer?.[0]) omittedNotes.push(`sem sub para ${slot.prefer[0]}`);
        continue;
      }
      used.add(ex.id);
      usoDaVariante.set(ex.id, (usoDaVariante.get(ex.id) ?? 0) + 1);

      const series = setsPerExercise(
        params,
        ex.composto,
        tpl.diasFase,
        perfil.experiencia,
        cardioHigh,
      );
      const faixa = ex.composto ? params.faixaComp : params.faixaIso;
      const descanso = ex.composto ? params.descansoComp : params.descansoIso;
      const carga = estimarCargaKg(
        perfil.peso_kg,
        perfil.experiencia,
        ex.padrao,
        ex.composto,
        ex.equipamento,
        {
          sexo: perfil.sexo,
          idade: perfil.idade,
          grupo: ex.grupo_primario,
        },
      );
      const alt = findAlt(catalog, ex.padrao, equips, ex.id, {
        restr,
        excludeIds: used,
        grupo: ex.grupo_primario,
      });

      const pid = `presc-${tpl.id}-${ex.id}`;
      prescricoes.push({
        id: pid,
        sessao_id: tpl.id,
        exercicio_id: ex.id,
        padrao: ex.padrao,
        ordem: ordem++,
        series,
        faixa_reps: faixa,
        rir_alvo: rir,
        descanso_seg: descanso,
        cadencia: "2-0-1-0",
        tecnica: ex.composto && perfil.objetivo === "forca" ? "top_set_backoff" : "padrao",
        carga: {
          trabalho_kg: carga,
          top_set_kg: null,
          origem: "estimativa_conservadora",
        },
        alternativa_equipamento_ocupado: alt,
        guia_id: ex.guia_id ?? null,
        evidencia: ex.composto ? "forte" : "moderado",
      });

      if (!estadosMap.has(ex.id)) {
        estadosMap.set(ex.id, {
          exercicio_id: ex.id,
          carga_atual_kg: carga,
          faixa_reps: faixa,
          rir_alvo: rir,
          alvo_proxima_sessao: {
            carga_kg: carga,
            faixa_reps: faixa,
            rir_alvo: rir,
          },
          sessoes_sem_progresso: 0,
          ultima_progressao_em: null,
          e1rm_estimado_kg: 0, // sem dados até o 1º treino real
          pr_carga_kg: 0,
          pr_reps: 0,
          origem_carga: "estimativa_conservadora",
          primeira_sessao: true,
          ultimo_top_kg: null,
          ultimo_back_off_kg: null,
          ultimo_rir: null,
          ultima_sessao_em: null,
          atualizado_em: agora,
        });
      }

      weeklyDirect.set(
        ex.grupo_primario,
        (weeklyDirect.get(ex.grupo_primario) ?? 0) + series,
      );
      for (const g of ex.grupos_secundarios) {
        weeklyIndirect.set(g, (weeklyIndirect.get(g) ?? 0) + series);
      }
    }

    // Grupos opcionais (abdômen, antebraço…): só se a pessoa pediu, no fim do treino, com as séries
    // de distribuirOpcionais. Nada muda pra quem não pediu.
    for (const [g, seriesOpc] of opcionaisPorTreino.get(tpl.id) ?? []) {
      const slot = SLOT_OPCIONAL[g];
      const chaveUso = `${fase}:${g}`;
      const jaUsados = opcionaisUsados.get(chaveUso) ?? new Set<string>();
      const ex =
        pickForSlot(slot, catalog, equips, restr, new Set([...used, ...jaUsados]), ctxTreino) ??
        pickForSlot(slot, catalog, equips, restr, used, ctxTreino);
      if (!ex) continue;
      used.add(ex.id);
      opcionaisUsados.set(chaveUso, new Set([...jaUsados, ex.id]));
      const carga = estimarCargaKg(perfil.peso_kg, perfil.experiencia, ex.padrao, ex.composto, ex.equipamento, {
        sexo: perfil.sexo,
        idade: perfil.idade,
        grupo: ex.grupo_primario,
      });
      prescricoes.push({
        id: `presc-${tpl.id}-${ex.id}`,
        sessao_id: tpl.id,
        exercicio_id: ex.id,
        padrao: ex.padrao,
        ordem: ordem++,
        series: seriesOpc,
        faixa_reps: params.faixaIso,
        rir_alvo: rir,
        descanso_seg: params.descansoIso,
        cadencia: "2-0-1-0",
        tecnica: "padrao",
        carga: { trabalho_kg: carga, top_set_kg: null, origem: "estimativa_conservadora" },
        alternativa_equipamento_ocupado: findAlt(catalog, ex.padrao, equips, ex.id, { restr, excludeIds: used, grupo: ex.grupo_primario }),
        guia_id: ex.guia_id ?? null,
        evidencia: "pratica",
      });
      if (!estadosMap.has(ex.id)) {
        estadosMap.set(ex.id, {
          exercicio_id: ex.id,
          carga_atual_kg: carga,
          faixa_reps: params.faixaIso,
          rir_alvo: rir,
          alvo_proxima_sessao: { carga_kg: carga, faixa_reps: params.faixaIso, rir_alvo: rir },
          sessoes_sem_progresso: 0,
          ultima_progressao_em: null,
          e1rm_estimado_kg: 0,
          pr_carga_kg: 0,
          pr_reps: 0,
          origem_carga: "estimativa_conservadora",
          primeira_sessao: true,
          ultimo_top_kg: null,
          ultimo_back_off_kg: null,
          ultimo_rir: null,
          ultima_sessao_em: null,
          atualizado_em: agora,
        });
      }
    }

    sessoes.push({
      id: tpl.id,
      plano_id: planoId,
      nome: tpl.nome,
      ordem: idx + 1,
      data: null,
      status: "planejada",
      grupos: [],
      prescricoes,
      volume_por_grupo: [],
      duracao_estimada_min: 0,
      duracao_real_min: null,
    });
  });

  // Equilíbrio de volume por fase (cada sessão = 1×/semana): teto 20/semana e 10/sessão por músculo,
  // piso por nível (e +4 nos prioritários), dentro do tempo do perfil. Ver docs/series-validas.md.
  const prioridades = perfil.prioridades_musculares ?? [];
  const notasVolume: string[] = [];
  const notasCobertura: string[] = [];
  const grupoDoEx = new Map(catalog.map((e) => [e.id, e.grupo_primario]));
  const ehOpcional = (id: string) => (GRUPOS_OPCIONAIS as string[]).includes(grupoDoEx.get(id) ?? "");
  for (const f of faseDefs) {
    const daFase = sessoes.filter((x) => faseDoTemplate(x.id) === (f.prefix ? "f2" : "f1"));
    const paraEquilibrar: SessaoParaEquilibrar[] = daFase.map((x) => ({ id: x.id, tipo: tipoDoTemplate(x.id), prescricoes: x.prescricoes }));
    const ctxVolume = {
      catalog,
      perfil: { ...perfil, prioridades_musculares: prioridades },
      // Opcionais (abdômen, antebraço…) são extras leves: não roubam tempo do equilíbrio dos principais.
      duracao: (ps: Prescricao[]) => estimateDurationMin(ps.filter((x) => !ehOpcional(x.exercicio_id)), catalog),
      criarPrescricao: (grupo: GrupoMuscular, sess: SessaoParaEquilibrar, series: number) => {
        const used = new Set(sess.prescricoes.map((x) => x.exercicio_id));
        // O reforço também evita repetir o que já está na variante irmã (Lower A ao reforçar o Lower B).
        const naVarianteIrma = new Set(
          paraEquilibrar
            .filter((o) => o.tipo === sess.tipo && o.id.replace(/\d+$/, "") !== sess.id.replace(/\d+$/, ""))
            .flatMap((o) => o.prescricoes.map((x) => x.exercicio_id)),
        );
        // Tenta o slot principal do grupo e, se o exercício dele já está no treino, o reserva.
        for (const slot of [SLOT_REFORCO[grupo], SLOT_REFORCO_2[grupo]]) {
          if (!slot) continue;
          const ex = pickForSlot(slot, catalog, equips, restr, used, { ...ctxEscolha, naVarianteIrma });
          if (ex && ex.grupo_primario === grupo) return novaPrescricao(ex, sess.id, series, sess.prescricoes.length + 1, used);
        }
        return null;
      },
    };
    // Cobertura por músculo (tríceps acima da cabeça, extensora, flexora, inclinado, rosca alongada),
    // antes do volume: o equilíbrio já conta o que entrou. Ver docs/selecao-exercicios.md.
    const cob = garantirCobertura(paraEquilibrar, {
      catalog,
      equips,
      restr,
      criarPrescricao: (ex, sess, series, ordem, used) => novaPrescricao(ex, sess.id, series, ordem, used),
      duracao: ctxVolume.duracao,
      limiteMin: Math.round(perfil.minutos_por_sessao * 1.1),
      seriesNovo: perfil.experiencia === "iniciante" ? 2 : 3,
      historico: opts.historico,
    });
    notasCobertura.push(...cob.notas.map((n) => (faseDefs.length > 1 ? `${f.prefix ? "Fase 2" : "Fase 1"}: ${n}` : n)));
    let r = equilibrarVolume(paraEquilibrar, ctxVolume);
    // Ajuste pessoal por músculo (aprendido no fechamento do bloco): parte do volume já equilibrado.
    const alvos = alvosComAjustePessoal(volumeSemanalDasSessoes(paraEquilibrar, catalog), perfil.ajuste_volume_musculo, ctxVolume.perfil);
    if (alvos.size) r = equilibrarVolume(paraEquilibrar, { ...ctxVolume, alvos });
    notasVolume.push(...r.notas.map((n) => (faseDefs.length > 1 ? `${f.prefix ? "Fase 2" : "Fase 1"}: ${n}` : n)));
    // Nenhum músculo principal fica zerado na semana (ex.: panturrilha no Full Body curto): entra com
    // 2 séries no treino mais curto que aceite o exercício.
    {
      const volAgora = volumeSemanalDasSessoes(paraEquilibrar, catalog);
      for (const gr of GRUPOS_PRINCIPAIS) {
        if ((volAgora.get(gr)?.efetivo ?? 0) > 0) continue;
        const ordem = [...paraEquilibrar].sort((a, b) => ctxVolume.duracao(a.prescricoes) - ctxVolume.duracao(b.prescricoes));
        for (const sessAlvo of ordem) {
          if (sessAlvo.tipo === "upper" || sessAlvo.tipo === "push" || sessAlvo.tipo === "pull") {
            if (["quadriceps", "isquiotibiais", "gluteos", "panturrilhas"].includes(gr)) continue;
          }
          if (sessAlvo.tipo === "lower" || sessAlvo.tipo === "legs") {
            if (!["quadriceps", "isquiotibiais", "gluteos", "panturrilhas"].includes(gr)) continue;
          }
          const nova = ctxVolume.criarPrescricao(gr, sessAlvo, 2);
          if (nova) {
            sessAlvo.prescricoes.push(nova);
            notasVolume.push(`${GRUPO_LABEL[gr] ?? gr} entrou com 2 séries pra não ficar sem treino direto na semana.`);
            break;
          }
        }
      }
    }
    // Abdômen/antebraço dentro da faixa do app (efetivas = diretas + 0,5×indiretas): o antebraço já
    // recebe indireto das roscas, então as séries diretas cedem antes de passar do máximo.
    for (const g of perfil.grupos_opcionais ?? []) {
      const max = faixaVolume(g).max;
      for (;;) {
        const efetivo = volumeSemanalDasSessoes(paraEquilibrar, catalog).get(g)?.efetivo ?? 0;
        if (efetivo <= max) break;
        const opc = paraEquilibrar
          .flatMap((x) => x.prescricoes)
          .filter((x) => grupoDoEx.get(x.exercicio_id) === g && x.series > 2)
          .sort((a, b) => b.series - a.series)[0];
        if (!opc) break;
        opc.series -= 1;
      }
    }
  }
  // Abdômen/antebraço não entram no equilíbrio de tempo dos principais; se o treino passar do tempo
  // do perfil (+10%), eles perdem séries primeiro, até 2 por exercício.
  {
    const limite = Math.round(perfil.minutos_por_sessao * 1.1);
    for (const sess of sessoes) {
      while (estimateDurationMin(sess.prescricoes, catalog) > limite) {
        const opc = sess.prescricoes.filter((x) => ehOpcional(x.exercicio_id) && x.series > 2).sort((a, b) => b.series - a.series)[0];
        if (!opc) break;
        opc.series -= 1;
      }
    }
  }
  for (const sess of sessoes) {
    sess.prescricoes = ordenarPorPrioridade(sess.prescricoes, catalog, prioridades).map((p, i) => ({ ...p, ordem: i + 1 }));
    const volMap = new Map<GrupoMuscular, number>();
    for (const p of sess.prescricoes) {
      const ex = catalog.find((e) => e.id === p.exercicio_id);
      if (!ex) continue;
      volMap.set(ex.grupo_primario, (volMap.get(ex.grupo_primario) ?? 0) + p.series);
    }
    sess.grupos = [...volMap.keys()];
    sess.volume_por_grupo = [...volMap.entries()].map(([grupo, planejado]) => ({ grupo, planejado, realizado: 0 }));
    sess.duracao_estimada_min = estimateDurationMin(sess.prescricoes, catalog);
  }

  const uniqueOmitted = [...new Set(omittedNotes)];
  const justificativaTexto = buildJustificativa({
    whyDiv: why,
    divisao,
    dias,
    objetivo: perfil.objetivo,
    params,
    equips: equipsArr,
    restr,
    omitted: uniqueOmitted,
    cardio: perfil.cardio_min_semana ?? 0,
    experiencia: perfil.experiencia,
    notasVolume: [...notasCobertura, ...notasVolume],
    prioridades,
    pisoSemanal: alvoSemanalGrupo("peito", { ...perfil, prioridades_musculares: [] }).min,
    escolhidos: sessoes.flatMap((x) => x.prescricoes.map((p) => p.exercicio_id)),
  });

  const plano: Plano = {
    id: planoId,
    perfil_id: perfil.id,
    objetivo: perfil.objetivo,
    divisao,
    dias_por_semana: dias,
    minutos_por_sessao: perfil.minutos_por_sessao,
    mesociclo: {
      // Regra do bloco: sempre 6 semanas no total (fase 2 inclusa).
      total_semanas: SEMANAS_MESOCICLO,
      semana_atual: 1,
      foco: "acumulo",
      data_inicio: null,
    },
    justificativa: {
      texto: justificativaTexto,
      evidencia: "moderado",
    },
    sessoes: sessoes.map((s) => s.id),
    bloqueado: false,
    criado_em: agora,
    schema_version: "1.1.0",
  };

  // Estrutura por fase: microciclo 7 dias com descanso inteligente (determinístico)
  const fases: FasePlano[] = faseDefs.map((f) => {
    const ids = f.def.templates.map((t) => `${f.prefix}${t.id}`);
    const tipos = f.def.templates.map((t) => tipoDoTemplate(t.id));
    const { dias: micro, porque } = posicionarDescanso(tipos, perfil.dias_descanso_fixos ?? []);
    let k = 0;
    return {
      id: f.id,
      nome: faseDefs.length > 1 ? `Fase ${f.id.slice(-1)} · ${NOME_ESTILO[f.def.estilo]}` : NOME_ESTILO[f.def.estilo],
      estilo: f.def.estilo,
      semana_inicio: f.semana_inicio,
      semanas: f.semanas,
      microciclo: micro.map((tipo, dia) => ({ dia, tipo, sessao_id: tipo === "descanso" ? null : ids[k++] ?? null })),
      sessao_ids: ids,
      descanso_porque: [...porque, `Microciclo: ${microcicloTexto(micro)}.`],
    };
  });
  plano.estrutura = { fases };
  plano.racional = derivarRacional({ plano, sessoes, perfil, catalog, whyPorFase: faseDefs.map((f) => f.def.why), fonte: "motor" });

  // Progresso só sobe com registros reais (acumularVolumeSemanal no finishSession).
  void weeklyDirect;
  void weeklyIndirect;

  return {
    plano,
    sessoes,
    // Só estados de exercícios que ficaram no plano (a cobertura pode ter trocado algum).
    estados: [...estadosMap.values()].filter((e) => sessoes.some((s) => s.prescricoes.some((p) => p.exercicio_id === e.exercicio_id))),
    volumes_semanais: [],
  };
}