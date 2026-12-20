"use client";

import { useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Card } from "@/components/ui";
import { CATALOG_EXERCICIOS } from "@/lib/catalog/exercicios";
import { avaliarBloco } from "@/lib/inteligencia/avaliacao-bloco";
import { previaProximoBloco } from "@/lib/inteligencia/fechamento-bloco";
import { labelGrupo } from "@/lib/labels";
import { parqBloqueiaPrescricao } from "@/lib/plan/parq";

const COR: Record<string, string> = {
  respondeu: "text-go",
  pouco_progresso: "text-accent",
  excesso: "text-warn",
  faltou_volume: "text-warn",
  no_teto: "text-warn",
  sem_dados: "text-muted",
};

/**
 * Fim do bloco (6 semanas de treinos feitos): avaliação completa (adesão, força, execução,
 * recuperação, nível e próximos passos), como cada músculo respondeu e a proposta do próximo bloco.
 * O plano só muda em "Confirmar e começar o novo bloco": o gerador remonta e o bloco recomeça hoje
 * (com a mudança de nível, se a pessoa deixar marcada).
 */
export function FechamentoBlocoCard({ hojeIso }: { hojeIso: string }) {
  const { state, updatePerfilAndRemount, setDataInicio } = useApp();
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mudarNivel, setMudarNivel] = useState(true);
  const perfil = state.perfil;
  const aval = useMemo(() => avaliarBloco(state, hojeIso), [state, hojeIso]);
  const fech = aval?.fechamento ?? null;
  const sugNivel = aval?.nivel.sugestao ?? null;
  const catalog = state.exercicios.length ? state.exercicios : CATALOG_EXERCICIOS;
  const previa = useMemo(() => {
    if (!fech || !perfil) return null;
    try {
      const p = sugNivel && mudarNivel ? { ...perfil, experiencia: sugNivel.para } : perfil;
      return previaProximoBloco(state, p, fech.ajuste_volume_musculo, catalog, hojeIso);
    } catch {
      return null;
    }
  }, [fech, perfil, state, catalog, hojeIso, sugNivel, mudarNivel]);
  if (!aval || !fech || !perfil) return null;
  const bloqueado = parqBloqueiaPrescricao(perfil);

  async function confirmar() {
    if (!fech) return;
    setBusy(true);
    setErro(null);
    try {
      // Sem a etapa de texto do coach: o plano que entra é exatamente o da prévia.
      const nivel = sugNivel && mudarNivel
        ? { experiencia: sugNivel.para, nivel_mudado_em: new Date().toISOString(), nivel_silenciado_ate: null }
        : {};
      const res = await updatePerfilAndRemount({ ajuste_volume_musculo: fech.ajuste_volume_musculo, ...nivel }, { skipLlm: true });
      if (!res.ok) {
        setErro(res.error ?? "Não deu pra montar o novo bloco. Seu plano continua igual.");
        return;
      }
      setDataInicio(hojeIso);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="fechamento-bloco" aria-label="Fechamento do bloco">
      <Card className="mb-4 space-y-3 border border-accent/40">
        <div>
          <p className="text-xs uppercase tracking-wide text-accent">
            {fech.fase === "ultima_semana"
              ? `Última semana do bloco · ${aval.progresso.feitos} de ${aval.progresso.total} treinos`
              : `Bloco concluído · ${aval.adesao.feitos} de ${aval.adesao.total} treinos`}
          </p>
          <p className="font-semibold">{fech.fase === "ultima_semana" ? "Prévia da avaliação do bloco" : "Avaliação do bloco"}</p>
          <p className="mt-1 text-xs text-muted">
            {fech.fase === "ultima_semana"
              ? `Faltam ${aval.progresso.restantes} ${aval.progresso.restantes === 1 ? "treino" : "treinos"} (a semana leve). A avaliação fecha quando eles forem feitos.`
              : "Como foram as 6 semanas e o que muda no próximo bloco."}
          </p>
        </div>

        <div className="space-y-2 text-sm" data-testid="avaliacao-bloco">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Frequência</p>
            <p className={aval.adesao.nota === "baixa" ? "text-warn" : ""}>{aval.adesao.texto}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Força</p>
            <p>{aval.performance.texto}</p>
            {aval.performance.destaques.length ? (
              <p className="text-xs text-go">
                Mais evoluíram: {aval.performance.destaques.map((d) => `${d.nome} (+${d.forca_pct.toLocaleString("pt-BR")}%)`).join(", ")}.
              </p>
            ) : null}
            {aval.performance.parados.length ? (
              <p className="text-xs text-warn">
                Parados: {aval.performance.parados.map((d) => d.nome).join(", ")}.
              </p>
            ) : null}
          </div>
          {aval.execucao ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Execução</p>
              <p>{aval.execucao.texto}</p>
            </div>
          ) : null}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Recuperação</p>
            <p>{aval.recuperacao.texto}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Nível</p>
            <p>{aval.nivel.texto}</p>
            {sugNivel ? (
              <label className="mt-1 flex items-center gap-2 text-xs" data-testid="avaliacao-mudar-nivel">
                <input type="checkbox" checked={mudarNivel} onChange={(e) => setMudarNivel(e.target.checked)} />
                Mudar para {sugNivel.para === "intermediario" ? "intermediário" : sugNivel.para === "avancado" ? "avançado" : "iniciante"} no próximo bloco
              </label>
            ) : null}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Próximos passos</p>
            <ol className="ml-4 list-decimal space-y-1" data-testid="avaliacao-passos">
              {aval.proximos_passos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
          </div>
        </div>

        <p className="text-sm text-muted">Volume: {fech.resumo.charAt(0).toUpperCase() + fech.resumo.slice(1)}</p>

        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-semibold text-accent">Ver músculo por músculo</summary>
          <ul className="mt-2 space-y-2">
            {fech.musculos.map((m) => (
              <li key={m.grupo}>
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{labelGrupo(m.grupo)}</span>
                  <span className={`text-xs font-semibold ${COR[m.veredito]}`}>
                    {m.delta > 0 ? `+${m.delta} séries/sem` : m.delta < 0 ? `−${Math.abs(m.delta)} séries/sem` : "mantém"}
                  </span>
                </p>
                <p className="text-xs text-muted">{m.texto}</p>
              </li>
            ))}
          </ul>
        </details>

        {previa && (previa.volume.length > 0 || previa.saem.length > 0 || previa.entram.length > 0) ? (
          <div className="rounded-xl border border-border p-3 text-sm">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Próximo bloco</p>
            {previa.volume.length > 0 ? (
              <ul className="space-y-0.5">
                {previa.volume.map((l) => (
                  <li key={l.grupo} className="flex justify-between gap-2">
                    <span className="text-muted">{labelGrupo(l.grupo)}</span>
                    <span className="tabular-nums">
                      {l.antes} → <span className="font-semibold">{l.depois}</span> séries/sem
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {previa.saem.length > 0 ? <p className="mt-2 text-xs text-muted">Sai: {previa.saem.join(", ")}.</p> : null}
            {previa.entram.length > 0 ? <p className="text-xs text-muted">Entra: {previa.entram.join(", ")}.</p> : null}
          </div>
        ) : (
          <p className="text-xs text-muted">O próximo bloco mantém os mesmos treinos e o mesmo volume. As cargas continuam de onde você parou.</p>
        )}


        {erro ? <p className="text-sm text-danger">{erro}</p> : null}
        {fech.fase === "terminou" ? (
          <>
            <Button disabled={busy || bloqueado} onClick={() => void confirmar()}>
              {busy ? "Montando…" : "Confirmar e começar o novo bloco"}
            </Button>
            <p className="text-center text-[11px] text-muted">
              O novo bloco de {fech.total} semanas começa hoje{sugNivel && mudarNivel ? ", já no nível novo" : ""}. Histórico e cargas continuam. Nada muda se você não confirmar.
            </p>
          </>
        ) : (
          <p className="text-[11px] text-muted">
            Termine os treinos da semana leve. Depois deles, o botão de começar o novo bloco aparece aqui.
          </p>
        )}
      </Card>
    </section>
  );
}
