"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { VariacaoInfo } from "@/components/VariacaoInfo";
import { Button, Card } from "@/components/ui";
import { CATALOG_EXERCICIOS } from "@/lib/catalog/exercicios";
import { agruparPorGrupo } from "@/lib/catalog/ordenar";
import { rotuloCarga } from "@/lib/catalog/tipo-carga";
import {
  APARELHOS_DAS_FOTOS,
  alternarAparelho,
  aparelhosDoCatalogo,
  marcarVarios,
} from "@/lib/catalog/academia";

const sem = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Minha academia: marca os aparelhos que existem lá. Só ordena e marca sugestões; não muda o plano. */
export default function AcademiaPage() {
  const { state, ready, updatePerfil } = useApp();
  const [busca, setBusca] = useState("");
  const [soMarcadas, setSoMarcadas] = useState(false);

  const catalog = state.exercicios.length ? state.exercicios : CATALOG_EXERCICIOS;
  const marcadas = useMemo(() => new Set(state.perfil?.maquinas_academia ?? []), [state.perfil?.maquinas_academia]);
  const aparelhos = useMemo(() => aparelhosDoCatalogo(catalog), [catalog]);
  const grupos = useMemo(() => {
    const q = sem(busca.trim());
    const lista = aparelhos.filter((e) => (!soMarcadas || marcadas.has(e.id)) && (!q || sem(e.nome).includes(q)));
    return agruparPorGrupo(lista, (e) => e);
  }, [aparelhos, busca, soMarcadas, marcadas]);
  const dasFotos = APARELHOS_DAS_FOTOS.filter((id) => catalog.some((e) => e.id === id));
  const faltamDasFotos = dasFotos.filter((id) => !marcadas.has(id));

  if (!ready || !state.perfil) {
    return (
      <main className="p-5 pt-10">
        <p className="text-muted">Carregando…</p>
      </main>
    );
  }
  const atual = state.perfil.maquinas_academia;

  return (
    <main className="p-5 pb-32 pt-6">
      <Link href="/perfil" className="mb-3 inline-block text-sm text-muted">
        ‹ Seus dados
      </Link>
      <h1 className="mb-1 text-2xl font-bold">Minha academia</h1>
      <p className="mb-4 text-sm text-muted">
        Marque os aparelhos que tem lá. Nas trocas e nas reposições, eles sobem na lista com o selo “tem na sua academia”.
        Seu plano não muda. Cada máquina guarda a própria carga, então dá pra alternar por estímulo e seguir a progressão de cada uma.
      </p>

      {faltamDasFotos.length ? (
        <Card className="mb-4">
          <p className="text-sm font-semibold text-bone-50">Das fotos que você mandou</p>
          <p className="mt-1 text-xs text-muted">
            {dasFotos
              .map((id) => catalog.find((e) => e.id === id)?.nome)
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Button
            variant="ghost"
            className="mt-3"
            data-testid="academia-marcar-fotos"
            onClick={() => updatePerfil({ maquinas_academia: marcarVarios(atual, dasFotos) })}
          >
            Marcar {faltamDasFotos.length === dasFotos.length ? "todas" : `as ${faltamDasFotos.length} que faltam`}
          </Button>
        </Card>
      ) : null}

      <div className="mb-3 flex items-center gap-2">
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar aparelho"
          className="min-h-11 flex-1 rounded-xl border border-border bg-ink-900 px-3 text-sm text-bone-50"
          data-testid="academia-busca"
        />
        <button
          type="button"
          onClick={() => setSoMarcadas((v) => !v)}
          className={`chip-motion ${soMarcadas ? "on" : ""}`}
          data-testid="academia-so-marcadas"
        >
          Marcadas ({marcadas.size})
        </button>
      </div>

      {grupos.length === 0 ? (
        <p className="rounded-2xl border border-border bg-ink-900 p-4 text-sm text-muted">Nada por aqui com esse filtro.</p>
      ) : (
        grupos.map((g) => (
          <section key={g.grupo} className="mb-4">
            <p className="mb-2 text-xs uppercase tracking-wide text-accent">{g.titulo}</p>
            <div className="space-y-2">
              {g.itens.map((e) => {
                const on = marcadas.has(e.id);
                return (
                  <button
                    key={e.id}
                    type="button"
                    data-testid={`academia-${e.id}`}
                    aria-pressed={on}
                    onClick={() => updatePerfil({ maquinas_academia: alternarAparelho(atual, e.id) })}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left ${
                      on ? "border-go/60 bg-go/10" : "border-border bg-ink-900"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-bone-50">{e.nome}</span>
                      <VariacaoInfo ex={e} state={state} />
                      <span className="block text-[11px] text-muted">carga {rotuloCarga(e)}</span>
                    </span>
                    <span className={`shrink-0 text-lg ${on ? "text-go" : "text-faint"}`} aria-hidden>
                      {on ? "✓" : "+"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}
    </main>
  );
}
