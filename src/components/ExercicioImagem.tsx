"use client";

import { useState } from "react";
import { useAppOpcional } from "@/components/AppProvider";
import {
  FOTO_ACADEMIA,
  FOTO_ACADEMIA_CREDITO,
  IMAGEM_CREDITO,
  SEM_FOTO_MAQUINA,
  imagemDoExercicio,
  opcoesFotoMaquina,
} from "@/lib/catalog/imagens";
import type { Exercicio } from "@/lib/domain";

type Ref = string | Pick<Exercicio, "id" | "nome" | "base_id">;

/** Aparelhos marcados em "Minha academia" e máquina escolhida por exercício (vazio fora do app). */
function useAcademia() {
  const app = useAppOpcional();
  const perfil = app?.state.perfil;
  return {
    academia: perfil?.maquinas_academia ?? [],
    escolhas: perfil?.foto_maquina ?? {},
    escolher: app
      ? (exId: string, chave: string) => app.updatePerfil({ foto_maquina: { ...(perfil?.foto_maquina ?? {}), [exId]: chave } })
      : null,
  };
}

const idDe = (ex: Ref) => (typeof ex === "string" ? ex : ex.id);

function Placeholder({ size, nome }: { size: number; nome?: string }) {
  return (
    <span
      role="img"
      aria-label={nome ? `Sem imagem de ${nome} por enquanto` : "Sem imagem por enquanto"}
      data-testid="ex-img-placeholder"
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-xl border border-border bg-ink-900 text-faint"
    >
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M6 9v6M18 9v6M3 11v2M21 11v2M6 12h12" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** Miniatura só visual (para dentro de botões de lista). */
export function ExercicioThumb({ ex, size = 52, className = "" }: { ex: Ref; size?: number; className?: string }) {
  const { academia, escolhas } = useAcademia();
  const img = imagemDoExercicio(ex, undefined, academia, escolhas);
  const nome = typeof ex === "string" ? undefined : ex.nome;
  return (
    <span className={className} style={{ display: "inline-block" }}>
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img.src} alt={img.alt} loading="lazy" data-testid="ex-img" data-origem={img.origem} style={{ height: size, width: size * 1.6 }} className="shrink-0 rounded-xl bg-white object-cover" />
      ) : (
        <Placeholder size={size} nome={nome} />
      )}
    </span>
  );
}

/** "Qual máquina você usa?": fotos da academia do mesmo movimento, mais a opção de ficar com a ilustração. */
function EscolherMaquina({ exId, atual, onEscolher }: { exId: string; atual: string | null; onEscolher: (chave: string) => void }) {
  const opcoes = opcoesFotoMaquina(exId);
  if (!opcoes.length) return null;
  const item = (chave: string, rotulo: string, src: string | null) => {
    const ativo = atual === chave;
    return (
      <button
        key={chave}
        type="button"
        data-testid="escolher-maquina"
        data-chave={chave}
        aria-pressed={ativo}
        onClick={(e) => {
          e.stopPropagation();
          onEscolher(chave);
        }}
        className={`flex w-24 shrink-0 flex-col items-center gap-1 rounded-xl border p-1 text-[10px] leading-tight ${ativo ? "border-accent text-accent" : "border-border text-muted"}`}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="h-16 w-full rounded-lg object-cover" />
        ) : (
          <span className="flex h-16 w-full items-center justify-center rounded-lg bg-ink-900">Ilustração</span>
        )}
        <span className="line-clamp-2 text-center">{rotulo}</span>
      </button>
    );
  };
  return (
    <div className="mt-4 w-full max-w-[480px]" onClick={(e) => e.stopPropagation()}>
      <p className="mb-2 text-xs text-bone-50">Qual máquina da sua academia você usa aqui?</p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {opcoes.map((o) => item(o.chave, o.rotulo, o.src))}
        {item(SEM_FOTO_MAQUINA, "Nenhuma dessas", null)}
      </div>
    </div>
  );
}

/** Miniatura que amplia ao tocar (logger e guia). Ampliada, deixa escolher a máquina da academia. */
export function ExercicioImagem({ ex, size = 64 }: { ex: Ref; size?: number }) {
  const [aberta, setAberta] = useState(false);
  const { academia, escolhas, escolher } = useAcademia();
  const exId = idDe(ex);
  const img = imagemDoExercicio(ex, undefined, academia, escolhas);
  // Com a foto da academia, a ampliação mostra também como fazer o movimento.
  const ilustracao = img?.origem === "academia" ? imagemDoExercicio(ex) : null;
  const nome = typeof ex === "string" ? undefined : ex.nome;
  const podeEscolher = !!escolher && opcoesFotoMaquina(exId).length > 0;
  if (!img && !podeEscolher) return <Placeholder size={size} nome={nome} />;
  // Destaque na escolha: a máquina escolhida ou, sem escolha, a do aparelho marcado em Minha academia.
  const atual = escolhas[exId] ?? (img?.origem === "academia" ? FOTO_ACADEMIA[exId] ?? null : null);
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} aria-label={`Ampliar imagem: ${nome ?? "exercício"}`} className="shrink-0 rounded-xl">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img.src} alt={img.alt} data-testid="ex-img" data-origem={img.origem} style={{ height: size, width: size * 1.6 }} className="rounded-xl bg-white object-cover" />
        ) : (
          <Placeholder size={size} nome={nome} />
        )}
      </button>
      {aberta ? (
        <div role="dialog" aria-modal="true" aria-label={img?.alt ?? nome ?? "Exercício"} onClick={() => setAberta(false)} className="fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-y-auto bg-black/95 p-4">
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={img.src} alt={img.alt} className={`${ilustracao || podeEscolher ? "max-h-[42dvh]" : "max-h-[70dvh]"} w-full max-w-[480px] rounded-2xl bg-white object-contain`} />
          ) : null}
          {ilustracao ? (
            <>
              <p className="mt-1 text-[10px] text-muted">{FOTO_ACADEMIA_CREDITO}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ilustracao.src} alt={ilustracao.alt} data-testid="ex-img-movimento" className="mt-3 max-h-[18dvh] w-full max-w-[480px] rounded-2xl bg-white object-contain" />
            </>
          ) : null}
          <p className="mt-3 text-center text-sm text-bone-50">{nome}</p>
          {img ? (
            <p className="mt-1 text-[10px] text-muted">{img.origem === "academia" ? (ilustracao ? `Movimento: ${IMAGEM_CREDITO.replace("Imagem: ", "")}` : FOTO_ACADEMIA_CREDITO) : IMAGEM_CREDITO}</p>
          ) : null}
          {podeEscolher && escolher ? <EscolherMaquina exId={exId} atual={atual} onEscolher={(c) => escolher(exId, c)} /> : null}
          <button type="button" className="mt-4 min-h-11 rounded-[14px] border border-border px-5 text-sm text-bone-50">Fechar</button>
        </div>
      ) : null}
    </>
  );
}
