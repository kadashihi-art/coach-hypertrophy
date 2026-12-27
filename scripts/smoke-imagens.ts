/** Smoke lote 6: todo exercício do catálogo tem imagem própria, da base ou placeholder declarado; arquivos existem; alt em português. */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { CATALOG_EXERCICIOS } from "../src/lib/catalog/exercicios";
import { FOTO_ACADEMIA, IMAGEM_ORIGEM, SEM_FOTO_MAQUINA, arquivoFotoAcademia, opcoesFotoMaquina, arquivoImagem, imagemDoExercicio } from "../src/lib/catalog/imagens";

let fail = 0;
const ok = (c: boolean, m: string) => { if (!c) { console.log("FAIL " + m); fail++; } };
/** Exercícios que ainda não têm imagem fiel: mostram placeholder neutro (lista explícita, para nada ficar sem nada por acidente). */
const PLACEHOLDER = new Set(["hip_thrust_maquina", "puxada_articulada", "puxada_articulada_unilateral", "elevacao_lateral_maquina", "rdl_unilateral",
  // abdutores/adutores sem foto fiel no Free Exercise DB
  "abducao_quadril_polia", "abducao_deitado_lado", "fire_hydrant", "abducao_sentado_miniband", "copenhagen_plank", "aducao_deitado_lado",
  // casa/peso do corpo sem foto fiel no Free Exercise DB (a versão com barra ou aparelho mostraria outra coisa)
  "hip_thrust_halter", "flexora_halter", "flexao_pike", "panturrilha_peso_corporal", "rosca_elastico", "remada_elastico"]);
const ids = new Set(CATALOG_EXERCICIOS.map((e) => e.id));
let propria = 0, base = 0, ph = 0;
for (const k of Object.keys(IMAGEM_ORIGEM)) {
  ok(ids.has(k), `imagem mapeada para exercício inexistente: ${k}`);
  const f = join(process.cwd(), "public", arquivoImagem(k));
  ok(existsSync(f), `arquivo não existe: ${f}`);
  if (existsSync(f)) ok(statSync(f).size < 80_000, `arquivo grande demais: ${f}`);
}
for (const e of CATALOG_EXERCICIOS) {
  const img = imagemDoExercicio(e);
  if (!img) {
    ph++;
    ok(PLACEHOLDER.has(e.id), `${e.nome}: sem imagem nem fallback`);
    continue;
  }
  ok(existsSync(join(process.cwd(), "public", img.src)), `${e.nome}: arquivo referenciado não existe (${img.src})`);
  ok(img.alt.includes(e.nome) && !/_/.test(img.alt), `${e.nome}: alt em português, sem id`);
  if (img.origem === "propria") propria++; else base++;
}
ok(imagemDoExercicio("leg_press_45")?.src === arquivoImagem("leg_press"), "variação sem imagem própria usa a da base");
ok(imagemDoExercicio("id_que_nao_existe") === null, "id desconhecido cai no placeholder");
// Fotos da academia do usuário: exercício existe, arquivo existe e é leve, só aparece com o aparelho marcado.
for (const id of Object.keys(FOTO_ACADEMIA)) {
  ok(ids.has(id), `foto da academia para exercício inexistente: ${id}`);
  const f = join(process.cwd(), "public", arquivoFotoAcademia(id)!);
  ok(existsSync(f), `foto da academia não existe: ${f}`);
  if (existsSync(f)) ok(statSync(f).size < 80_000, `foto da academia grande demais: ${f}`);
  const com = imagemDoExercicio(id, undefined, [id]);
  ok(com?.origem === "academia" && com.src === arquivoFotoAcademia(id), `${id}: com o aparelho marcado, mostra a foto da academia`);
  ok(imagemDoExercicio(id)?.origem !== "academia", `${id}: sem marcar, não mostra a foto da academia`);
  ok(imagemDoExercicio(id, undefined, ["outro"])?.origem !== "academia", `${id}: marcar outro aparelho não mostra a foto`);
}
ok(imagemDoExercicio("puxada_articulada", undefined, ["puxada_articulada"])?.alt.includes("sua academia") ?? false, "alt diz que é a máquina da academia");
// "Qual máquina você usa?": exercício genérico pode usar a foto de uma máquina do mesmo movimento.
{
  const op = opcoesFotoMaquina("remada_maquina").map((o) => o.chave).sort();
  ok(JSON.stringify(op) === JSON.stringify(["remada-apoiada-articulada", "remada-baixa-articulada", "remada-vertical"]), `remada máquina → 3 remadas da academia (${op.join(", ")})`);
  ok(opcoesFotoMaquina("supino_maquina").some((o) => o.chave === "supino-reto-articulado"), "supino na máquina → supino sentado da academia");
  ok(opcoesFotoMaquina("puxada_frontal").some((o) => o.chave === "puxada-articulada"), "puxada frontal → puxada articulada");
  ok(opcoesFotoMaquina("puxada_frontal").some((o) => o.chave === "pullover-maquina"), "puxada frontal → pullover (mesmo movimento: costas, puxar de cima)");
  ok(opcoesFotoMaquina("elevacao_lateral_maquina").length === 0, "elevação lateral: nenhuma foto de máquina de costas");
  ok(opcoesFotoMaquina("hack_squat").length === 0, "hack: sem foto da academia");
  const esc = imagemDoExercicio("remada_maquina", undefined, [], { remada_maquina: "remada-baixa-articulada" });
  ok(esc?.origem === "academia" && esc.src === "/academia/remada-baixa-articulada.webp", "escolha do usuário mostra a foto escolhida");
  ok(imagemDoExercicio("remada_maquina")?.origem === "propria", "sem escolha: ilustração");
  ok(imagemDoExercicio("remada_maquina", undefined, [], { remada_maquina: "nao-existe" })?.origem === "propria", "escolha inválida: ilustração");
  ok(imagemDoExercicio("puxada_articulada", undefined, ["puxada_articulada"], { puxada_articulada: SEM_FOTO_MAQUINA })?.origem !== "academia", "'Nenhuma dessas' tira a foto mesmo com o aparelho marcado");
}
console.log(`Imagem própria: ${propria} · da base: ${base} · placeholder: ${ph} · total: ${CATALOG_EXERCICIOS.length}`);
console.log(fail ? `FALHOU (${fail})` : "OK smoke:imagens");
process.exit(fail ? 1 : 0);
