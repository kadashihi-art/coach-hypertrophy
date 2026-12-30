/** Smoke: agenda dos avisos do descanso e preferências de som (puros; o áudio em si é checado no navegador). */
import { avisosDoDescanso, VIBRACAO } from "../src/lib/som/agenda";
import { GANHO_VOLUME, lerPrefSom, PREF_SOM_PADRAO } from "../src/lib/som/preferencias";

let fail = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) fail++;
};
const desc = (l: ReturnType<typeof avisosDoDescanso>) => l.map((a) => `${a.tipo}${a.n ?? ""}@${a.emMs}`).join(" ");

// Descanso de 90 s cheio: aviso aos 10 s, 3-2-1 e fim, nessa ordem e no ms certo.
const a90 = avisosDoDescanso(90_000, 90, { contagem: true });
ok(desc(a90) === "aviso@80000 tick3@87000 tick2@88000 tick1@89000 fim@90000", `90 s: ${desc(a90)}`);
ok(a90.every((a, i) => i === 0 || a.emMs > a90[i - 1]!.emMs), "em ordem crescente");

// Sem contagem: só o fim.
ok(desc(avisosDoDescanso(90_000, 90, { contagem: false })) === "fim@90000", "contagem desligada: só o sino do fim");

// Descanso curto (20 s): sem aviso dos 10 s (seria quase no começo), com 3-2-1.
ok(desc(avisosDoDescanso(20_000, 20, { contagem: true })) === "tick3@17000 tick2@18000 tick1@19000 fim@20000", "20 s: sem aviso dos 10 s");

// Retomado no meio (faltam 2,5 s): só o que ainda não passou.
ok(desc(avisosDoDescanso(2_500, 90, { contagem: true })) === "tick2@500 tick1@1500 fim@2500", "faltando 2,5 s: só 2, 1 e fim");

// Faltando 10,1 s: aviso não sai em cima do agendamento (margem de 300 ms).
ok(!avisosDoDescanso(10_100, 90, { contagem: true }).some((a) => a.tipo === "aviso"), "faltando 10,1 s: sem aviso atrasado");
ok(avisosDoDescanso(10_400, 90, { contagem: true }).some((a) => a.tipo === "aviso"), "faltando 10,4 s: aviso sai");

// Acabou: nada.
ok(avisosDoDescanso(0, 90, { contagem: true }).length === 0 && avisosDoDescanso(-500, 90, { contagem: true }).length === 0, "acabou: nada pra tocar");

// Vibração: fim é o padrão mais forte.
const total = (p: number[]) => p.filter((_, i) => i % 2 === 0).reduce((s, x) => s + x, 0);
ok(total(VIBRACAO.fim) > total(VIBRACAO.tick) && total(VIBRACAO.fim) > total(VIBRACAO.aviso), "vibração do fim é a mais forte");

// Preferências
ok(JSON.stringify(lerPrefSom(null)) === JSON.stringify(PREF_SOM_PADRAO), "sem nada salvo: padrão (ligado, alto, com contagem)");
ok(lerPrefSom("{lixo").ativo === true, "JSON quebrado: padrão");
const p = lerPrefSom(JSON.stringify({ ativo: false, volume: "baixo", contagem: false, vibrar: "sim", extra: 1 }));
ok(!p.ativo && p.volume === "baixo" && !p.contagem && p.vibrar === true && p.sons_treino === true, "lê o salvo e ignora valor inválido");
ok(lerPrefSom(JSON.stringify({ volume: "estourado" })).volume === "alto", "volume inválido: alto");
ok(GANHO_VOLUME.baixo < GANHO_VOLUME.medio && GANHO_VOLUME.medio < GANHO_VOLUME.alto && GANHO_VOLUME.alto <= 1, "volumes em ordem, sem passar de 1");

console.log(fail ? `FAIL ${fail}` : "ALL PASS");
process.exit(fail ? 1 : 0);
