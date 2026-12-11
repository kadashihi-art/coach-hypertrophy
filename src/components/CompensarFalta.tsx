"use client";

import type { Sessao } from "@/lib/domain";
import { useApp } from "@/components/AppProvider";
import { Badge, Card } from "@/components/ui";
import { labelGrupo } from "@/lib/labels";
import { refCurta } from "@/lib/plan/evidencia-exercicio";
import { dicaTecnica, opcoesCompensacao, type OpcaoCompensacao } from "@/lib/treino/compensar";
import { compensacaoDe } from "@/lib/treino/reposicao";

type Gerada = NonNullable<Sessao["reposicoes_geradas"]>[number];

/** Fim do treino: o que falta na semana por músculo e as formas de compensar (com o porquê). */
export function CompensarFalta({ geradas, sessaoId, hoje }: { geradas: Gerada[]; sessaoId: string; hoje: string }) {
  const { state, escolherCompensacao } = useApp();
  const nomeEx = (id: string) => state.exercicios.find((e) => e.id === id)?.nome ?? id;

  return (
    <section data-testid="reposicoes" aria-label="Volume que falta na semana">
      <Card className="mb-4">
        <p className="mb-1 text-sm font-semibold">Falta na semana</p>
        <p className="mb-3 text-xs text-muted">
          Contei o volume da semana por músculo: o que você fez no lugar ou a mais, do mesmo músculo, já desconta. Escolhi a forma
          que mais rende de compensar; dá pra trocar. Vale só no dia e a carga não muda.
        </p>
        <ul className="space-y-4 text-sm">
          {geradas.map((r) => {
            const opcoes = opcoesCompensacao(state, r, hoje, sessaoId);
            const atual = compensacaoDe(state, hoje, r.grupo);
            const escolhida =
              opcoes.find((o) => o.modo === atual?.modo && (o.modo !== "bloco_extra" || o.sessao_id === atual?.sessao_id)) ??
              opcoes.find((o) => o.recomendada) ??
              opcoes[0]!;
            const outras = opcoes.filter((o) => o !== escolhida);
            const dica = escolhida.modo === "proximos_treinos" ? dicaTecnica(state, r) : null;
            return (
              <li key={r.grupo} data-testid={`compensar-${r.grupo}`}>
                <p>
                  <span className="font-medium">
                    {labelGrupo(r.grupo)}: {r.faltou === 1 ? "1 série" : `${r.faltou} séries`}
                  </span>
                  {r.nao_feitos.length ? <span className="text-muted"> (sem série: {r.nao_feitos.map(nomeEx).join(", ")})</span> : null}
                </p>
                <Opcao o={escolhida} ativa />
                {dica ? <p className="mt-1 text-xs text-muted">{dica}</p> : null}
                {outras.length ? (
                  <div className="mt-2 space-y-1">
                    <p className="text-xs text-muted">Outras formas:</p>
                    {outras.map((o) => (
                      <button
                        key={`${o.modo}-${o.sessao_id ?? ""}`}
                        type="button"
                        data-testid={`compensar-${r.grupo}-${o.modo}`}
                        onClick={() => escolherCompensacao(r.grupo, o)}
                        className="motion-press block w-full rounded-xl border border-white/10 px-3 py-2 text-left text-xs"
                      >
                        <span className="font-semibold">{o.titulo}</span>
                        {o.recomendada ? <span className="ml-1 text-accent">(recomendada)</span> : null}
                        <span className="block text-muted">{o.detalhe}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

function Opcao({ o, ativa }: { o: OpcaoCompensacao; ativa?: boolean }) {
  return (
    <div className={`mt-2 rounded-xl px-3 py-2 ${ativa ? "border border-accent/40 bg-accent/5" : ""}`} data-testid="compensacao-escolhida">
      <p className="flex items-center gap-2 text-sm font-semibold">
        {o.titulo}
        {o.recomendada ? <Badge tone="accent">recomendada</Badge> : null}
      </p>
      <p className="text-xs">{o.detalhe}</p>
      <p className="mt-1 text-xs text-muted">
        Por quê: {o.porque}
        {o.estudo ? ` (${refCurta(o.estudo)})` : ""}
      </p>
    </div>
  );
}
