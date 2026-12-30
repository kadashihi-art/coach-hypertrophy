"use client";
/**
 * Motor de som do app: tudo sintetizado com Web Audio (sem arquivos, sem licença, funciona offline).
 *
 * - Um AudioContext só, liberado no primeiro toque na tela (iOS exige um gesto).
 * - Cadeia: vozes → volume mestre → compressor → saída. O compressor deixa o "alto" forte
 *   sem distorcer quando várias notas se somam.
 * - Os avisos do descanso são agendados na linha do tempo do áudio (precisão de ms), não num
 *   setInterval: a contagem 3-2-1 sai no ritmo certo e continua tocando se o navegador
 *   desacelerar os timers da página.
 */
import { avisosDoDescanso, VIBRACAO, type TipoAviso } from "./agenda";
import { GANHO_VOLUME, lerPrefSom, PREF_SOM_PADRAO, SOM_STORAGE_KEY, type PrefSom } from "./preferencias";

type AC = AudioContext;
let ctx: AC | null = null;
let mestre: GainNode | null = null;
let ruido: AudioBuffer | null = null;

export const EVENTO_PREF_SOM = "coach-som-pref";

export function prefSomAtual(): PrefSom {
  if (typeof localStorage === "undefined") return { ...PREF_SOM_PADRAO };
  return lerPrefSom(localStorage.getItem(SOM_STORAGE_KEY));
}

export function salvarPrefSom(p: PrefSom) {
  localStorage.setItem(SOM_STORAGE_KEY, JSON.stringify(p));
  if (mestre && ctx) mestre.gain.setTargetAtTime(GANHO_VOLUME[p.volume], ctx.currentTime, 0.02);
  window.dispatchEvent(new Event(EVENTO_PREF_SOM));
}

function criarContexto(): AC | null {
  if (ctx) return ctx;
  try {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 8;
    comp.ratio.value = 6;
    comp.attack.value = 0.002;
    comp.release.value = 0.2;
    mestre = ctx.createGain();
    mestre.gain.value = GANHO_VOLUME[prefSomAtual().volume];
    mestre.connect(comp).connect(ctx.destination);
    return ctx;
  } catch {
    return null;
  }
}

/** Chamar dentro de um gesto (toque, clique): cria/retoma o áudio. */
export function destravarAudio() {
  const c = criarContexto();
  if (c && c.state !== "running") void c.resume().catch(() => {});
}

let instalado = false;
/** Libera o áudio no primeiro gesto em qualquer tela e de novo se o sistema suspender. */
export function instalarDestravarAudio() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  const h = () => {
    if (!ctx || ctx.state !== "running") destravarAudio();
  };
  window.addEventListener("pointerdown", h, { passive: true });
  window.addEventListener("keydown", h);
}

function pronto(): AC | null {
  if (!ctx || !mestre) return null;
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

/** Nós agendados de um grupo (ex.: o descanso atual), pra cancelar se o tempo mudar. */
type Grupo = Set<AudioScheduledSourceNode>;

function registrar(grupo: Grupo | undefined, n: AudioScheduledSourceNode) {
  if (!grupo) return;
  grupo.add(n);
  n.onended = () => grupo.delete(n);
}

function env(c: AC, t: number, pico: number, ataque: number, queda: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(pico, t + ataque);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ataque + queda);
  return g;
}

function tom(c: AC, t: number, freq: number, tipo: OscillatorType, pico: number, ataque: number, queda: number, grupo?: Grupo, glideAte?: number) {
  const o = c.createOscillator();
  o.type = tipo;
  o.frequency.setValueAtTime(freq, t);
  if (glideAte) o.frequency.exponentialRampToValueAtTime(glideAte, t + ataque + queda * 0.6);
  const g = env(c, t, pico, ataque, queda);
  o.connect(g).connect(mestre!);
  o.start(t);
  o.stop(t + ataque + queda + 0.05);
  registrar(grupo, o);
}

/** Sino: parciais inarmônicas (como um sino de verdade), com brilho que corta o barulho da academia. */
function sino(c: AC, t: number, freq: number, pico: number, dur: number, grupo?: Grupo) {
  const parciais: Array<[number, number]> = [
    [1, 1],
    [2, 0.45],
    [2.76, 0.32],
    [4.07, 0.16],
    [5.4, 0.1],
  ];
  for (const [m, a] of parciais) tom(c, t, freq * m, "sine", pico * a, 0.004, dur / Math.sqrt(m), grupo);
}

/** Clique curto de "madeira" (ruído filtrado) pra dar ataque aos bipes da contagem. */
function clique(c: AC, t: number, freq: number, pico: number, grupo?: Grupo) {
  ruido ??= (() => {
    const b = c.createBuffer(1, Math.floor(c.sampleRate * 0.05), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  })();
  const s = c.createBufferSource();
  s.buffer = ruido;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = 6;
  const g = env(c, t, pico, 0.001, 0.035);
  s.connect(f).connect(g).connect(mestre!);
  s.start(t);
  s.stop(t + 0.05);
  registrar(grupo, s);
}

// ——— Timbres ———

const VOZ: Record<TipoAviso, (c: AC, t: number, n: number | undefined, g?: Grupo) => void> = {
  /** 10 s: dois toques suaves, "vai se posicionando". */
  aviso: (c, t, _n, g) => {
    tom(c, t, 784, "sine", 0.22, 0.01, 0.22, g);
    tom(c, t + 0.16, 1047, "sine", 0.22, 0.01, 0.3, g);
  },
  /** 3, 2, 1: bipe com ataque de madeira, subindo de tom; o 1 é o mais forte. */
  tick: (c, t, n = 1, g) => {
    const f = n === 3 ? 880 : n === 2 ? 988 : 1175;
    const pico = n === 1 ? 0.42 : 0.32;
    clique(c, t, f * 2, pico * 0.8, g);
    tom(c, t, f, "triangle", pico, 0.003, 0.13, g);
    tom(c, t, f * 2, "sine", pico * 0.25, 0.003, 0.08, g);
  },
  /** Fim: arpejo de sino (dó-mi-sol-dó) duas vezes, a segunda mais longa. */
  fim: (c, t, _n, g) => {
    const notas = [1047, 1319, 1568, 2093];
    notas.forEach((f, i) => sino(c, t + i * 0.09, f, 0.34, 0.7, g));
    const t2 = t + 0.62;
    notas.forEach((f, i) => sino(c, t2 + i * 0.09, f, 0.38, i === notas.length - 1 ? 1.8 : 0.9, g));
  },
};

export type SomAvulso = "serie" | "meta" | "treino" | "teste_fim" | "teste_contagem";

/** Toca um som avulso agora (respeita as preferências). */
export function tocar(s: SomAvulso) {
  const pref = prefSomAtual();
  const ehTreino = s === "serie" || s === "meta" || s === "treino";
  if (pref.vibrar && ehTreino) vibrar(VIBRACAO[s === "meta" ? "serie" : s]);
  if (!pref.ativo || (ehTreino && !pref.sons_treino)) return;
  const c = pronto();
  if (!c) return;
  const t = c.currentTime + 0.01;
  try {
    switch (s) {
      case "serie":
        // "pop" de confirmação, curto e grave pra não cansar.
        tom(c, t, 520, "sine", 0.28, 0.004, 0.12, undefined, 780);
        break;
      case "meta":
        // Série dentro da meta: dois tons brilhantes.
        tom(c, t, 660, "sine", 0.26, 0.004, 0.12, undefined, 880);
        tom(c, t + 0.09, 1320, "triangle", 0.2, 0.004, 0.22);
        break;
      case "treino":
        // Fim do treino: acorde subindo e um sino final.
        [523, 659, 784, 1047].forEach((f, i) => tom(c, t + i * 0.11, f, "triangle", 0.26, 0.01, 0.5));
        sino(c, t + 0.5, 1568, 0.32, 1.6);
        break;
      case "teste_fim":
        VOZ.fim(c, t, undefined);
        break;
      case "teste_contagem":
        VOZ.aviso(c, t, undefined);
        [3, 2, 1].forEach((n, i) => VOZ.tick(c, t + 0.9 + i, n));
        VOZ.fim(c, t + 3.9, undefined);
        break;
    }
  } catch {
    /* sem áudio */
  }
}

export function vibrar(padrao: number[]) {
  try {
    navigator.vibrate?.(padrao);
  } catch {
    /* ignore */
  }
}

// ——— Descanso agendado ———

const descanso: Grupo = new Set();
let vibracoes: number[] = [];
let tokenDescanso = 0;

export function cancelarDescanso() {
  tokenDescanso++;
  for (const n of descanso) {
    try {
      n.onended = null;
      n.stop();
      n.disconnect();
    } catch {
      /* já parou */
    }
  }
  descanso.clear();
  vibracoes.forEach((id) => window.clearTimeout(id));
  vibracoes = [];
}

/**
 * Agenda aviso dos 10 s, contagem 3-2-1 e o sino do fim pro descanso que termina em `endAt`.
 * Devolve true se o som ficou agendado no áudio (senão quem chama toca o fim na hora).
 */
export function agendarDescanso(endAt: number, totalSeg: number): boolean {
  cancelarDescanso();
  const pref = prefSomAtual();
  const restante = endAt - Date.now();
  const avisos = avisosDoDescanso(restante, totalSeg, pref);
  if (pref.vibrar) {
    for (const a of avisos) vibracoes.push(window.setTimeout(() => vibrar(VIBRACAO[a.tipo]), a.emMs));
  }
  // Só vibração: já está agendada, quem chama não precisa tocar o fim de novo.
  if (!pref.ativo) return vibracoes.length > 0;
  const c = pronto();
  if (!c) return false;
  const meu = ++tokenDescanso;
  const agendar = () => {
    if (meu !== tokenDescanso) return;
    // Recalcula a partir de agora: o áudio pode ter levado alguns ms pra retomar.
    const base = c.currentTime;
    const agora = avisosDoDescanso(endAt - Date.now(), totalSeg, pref);
    try {
      for (const a of agora) VOZ[a.tipo](c, base + a.emMs / 1000, a.n, descanso);
    } catch {
      /* sem áudio */
    }
  };
  if (c.state === "running") agendar();
  else c.resume().then(agendar, () => {});
  return true;
}

/** Fim do descanso tocado na hora (quando não deu pra agendar, ex.: áudio ainda travado). */
export function tocarFimAgora() {
  const pref = prefSomAtual();
  if (pref.vibrar) vibrar(VIBRACAO.fim);
  if (!pref.ativo) return;
  const c = pronto();
  if (!c) return;
  try {
    VOZ.fim(c, c.currentTime + 0.02, undefined);
  } catch {
    /* sem áudio */
  }
}
