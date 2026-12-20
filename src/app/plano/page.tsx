"use client";

import { labelSplit, humanizarSplits } from "@/lib/plan/split-label";
import { acentuar, labelEquipamento, labelFoco, labelGrupo, labelObjetivo, rotuloSemanaBloco } from "@/lib/labels";
import { VolumeBar } from "@/components/VolumeBar";
import { semCodigoRegra } from "@/lib/llm/tom";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { PlanoTabs } from "@/components/PlanoTabs";
import {
  Badge,
  Button,
  Card,
  EvidenciaBadge,
  SectionTitle,
} from "@/components/ui";
import { hojeIsoSaoPaulo, proximaSessao } from "@/lib/plan/proxima-sessao";
import { focoDoDia, mesocicloEfetivo, progressoDoBloco } from "@/lib/plan/mesociclo";
import { useClientValue } from "@/lib/use-client-value";
import { faixaVolume, VOLUME_MAX } from "@/lib/domain";
import { narrarCargaPrescricao } from "@/lib/llm/coach";
import { TrocarExercicioSheet } from "@/components/TrocarExercicioSheet";
import { TrocasSugeridas } from "@/components/TrocasSugeridas";
import { EditarTreinoSheet } from "@/components/EditarTreinoSheet";
import { edicaoDa, podeDesfazer, podeVoltarAoCoach, sessaoEditavel } from "@/lib/plan/editar-treino";
import { podeDesfazerCorrecao, sessaoCorrigivel } from "@/lib/plan/corrigir-concluida";
import { preparacaoDaSessao, rotuloOrdemSeries, textoPreparacao } from "@/lib/treino/estrutura-series";
import { textoCarga } from "@/lib/catalog/tipo-carga";
import { useModoCarga } from "@/lib/use-modo-carga";
import { feitoNaSemana } from "@/lib/plan/repetir";
import { porqueEspecifico } from "@/lib/plan/evidencia-exercicio";
import type { Sessao } from "@/lib/domain";

/** T8 — Split visual + mesociclo · plano gerado do perfil */
export default function PlanoPage() {
  const { state, startSession, desfazerEdicaoSessao, voltarSessaoAoCoach, desfazerCorrecaoSessao } = useApp();
  const { alternado } = useModoCarga();
  const [editar, setEditar] = useState<string | null>(null);
  const [confirmaCoach, setConfirmaCoach] = useState<string | null>(null);
  const router = useRouter();
  const plano = state.plano;
  const next = proximaSessao(state);
  // Semana real do bloco (a salva no plano fica em 1). Data só no cliente, com o estado pronto.
  const hojePlano = useClientValue(() => hojeIsoSaoPaulo(), "");
  const meso = mesocicloEfetivo(state, hojePlano || null) ?? plano?.mesociclo;
  const progresso = hojePlano ? progressoDoBloco(state, hojePlano) : null;
  const [banner, setBanner] = useState(false);
  const [barsOn, setBarsOn] = useState(false);
  const [trocar, setTrocar] = useState<string | null>(null);
  const [trocarPara, setTrocarPara] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Treinos fechados: abre um por vez ao tocar (null = só o próximo aberto).
  const [abertos, setAbertos] = useState<string[] | null>(null);
  const [porqueAberto, setPorqueAberto] = useState(false);

  useEffect(() => {
    if (!plano) return;
    const key = `coach-hypertrophy:plano-visto:${plano.id}`;
    try {
      if (!sessionStorage.getItem(key)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- banner de primeira visita depende do sessionStorage, só existe no cliente
        setBanner(true);
        sessionStorage.setItem(key, "1");
      }
    } catch {
      setBanner(true);
    }
    const t = requestAnimationFrame(() => setBarsOn(true));
    return () => cancelAnimationFrame(t);
  }, [plano]);

  const volumeRows = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of state.volumes_semanais) {
      map.set(v.grupo, (map.get(v.grupo) ?? 0) + v.series_efetivas);
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([grupo, sets]) => ({ grupo, sets }));
  }, [state.volumes_semanais]);

  if (!plano) {
    return (
      <main className="p-5 pt-10">
        <p className="text-muted">Nenhum plano. Conclua o onboarding.</p>
      </main>
    );
  }

  const sessoes = plano.sessoes
    .map((id) => state.sessoes.find((s) => s.id === id))
    .filter(Boolean);

  const perfil = state.perfil;

  // Situação na semana (seg–dom): treino feito na semana passada volta a ser "a fazer".
  const situacao = (s: Sessao): "feito" | "andamento" | "afazer" =>
    s.status === "em_andamento" ? "andamento" : hojePlano && feitoNaSemana(s, hojePlano) ? "feito" : "afazer";

  function iniciar(id: string) {
    startSession(id);
    router.push("/treino");
  }

  return (
    <main className="motion-fade-up px-5 pb-8 pt-8">
      <PlanoTabs />
      {aviso ? (
        <div role="status" className="motion-swap mb-4 rounded-2xl border border-go/40 bg-go/10 px-4 py-3 text-sm text-bone-50">
          {aviso}
        </div>
      ) : null}
      {trocar ? (
        <TrocarExercicioSheet
          key={`${trocar}>${trocarPara ?? ""}`}
          deId={trocar}
          paraId={trocarPara}
          onClose={() => {
            setTrocar(null);
            setTrocarPara(null);
          }}
          onTrocado={setAviso}
        />
      ) : null}
      {editar ? (
        <EditarTreinoSheet sessaoId={editar} onClose={() => setEditar(null)} onSalvo={setAviso} />
      ) : null}
      {banner ? (
        <div className="motion-swap mb-4 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-bone-50">
          <p className="font-bold text-accent">Plano gerado</p>
          <p className="text-xs text-muted">
            Montado a partir do seu perfil — revise o split e a justificativa.
          </p>
        </div>
      ) : null}

      <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-accent">
        Seu plano
      </p>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-bold capitalize">
          {labelSplit(plano.divisao)}
        </h1>
      </div>
      <p className="mb-2 text-sm text-muted">
        {plano.dias_por_semana} treinos por semana · {plano.minutos_por_sessao} min · {labelObjetivo(plano.objetivo).toLowerCase()}
        {plano.mesociclo.data_inicio
          ? ` · começou ${plano.mesociclo.data_inicio.slice(8, 10)}/${plano.mesociclo.data_inicio.slice(5, 7)}`
          : ""}
      </p>

      {perfil ? (
        <div className="mb-4 text-xs text-muted" data-testid="contexto-plano">
          <p>
            <span className="text-faint">Equipamento: </span>
            {perfil.equipamentos.map((e) => labelEquipamento(e).toLowerCase()).join(", ") || "—"}
          </p>
          {perfil.restricoes.length ? (
            <p className="mt-1 text-warn">
              <span className="text-faint">Cuidados: </span>
              {perfil.restricoes.map((r) => acentuar(r.replace(/_/g, " "))).join(" · ")}
            </p>
          ) : null}
        </div>
      ) : null}

      <Card className="mb-4 card-motion">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted">Bloco de {plano.mesociclo.total_semanas} semanas</p>
            <p className="font-semibold">
              {rotuloSemanaBloco(meso ?? plano.mesociclo)}
            </p>
          </div>
          <Badge tone="accent">{labelFoco(focoDoDia(meso ?? plano.mesociclo))}</Badge>
        </div>
        {progresso ? (
          <p className="mt-2 text-xs text-muted" data-testid="progresso-bloco">
            {progresso.feitos >= progresso.total
              ? `${progresso.total} de ${progresso.total} treinos feitos.`
              : `${progresso.feitos} de ${progresso.total} treinos feitos · faltam ${progresso.restantes}.`}
            {progresso.faltaram > 0
              ? ` ${progresso.faltaram} ${progresso.faltaram === 1 ? "treino faltou e continua" : "treinos faltaram e continuam"} no bloco: a semana só avança com treino feito.`
              : ""}
          </p>
        ) : null}
        <div className="mt-3 flex gap-1">
          {Array.from({ length: plano.mesociclo.total_semanas }).map((_, i) => (
            <div
              key={i}
              className={`h-2 flex-1 rounded-full ${
                i + 1 < (meso ?? plano.mesociclo).semana_atual
                  ? "bg-accent/40"
                  : i + 1 === (meso ?? plano.mesociclo).semana_atual
                    ? "bg-accent"
                    : "bg-ink-700"
              }`}
            />
          ))}
        </div>
      </Card>

      <Card className="mb-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Por que esse plano</p>
          <EvidenciaBadge evidencia={plano.justificativa.evidencia} />
        </div>
        {(() => {
          const t = acentuar(humanizarSplits(semCodigoRegra(plano.justificativa.texto)));
          const txt = t.charAt(0).toUpperCase() + t.slice(1);
          return (
            <p data-testid="porque-plano" className={`text-sm leading-relaxed text-muted ${porqueAberto ? "" : "line-clamp-3"}`}>
              {txt}
            </p>
          );
        })()}
        <button type="button" className="mt-1 text-xs font-semibold text-accent" onClick={() => setPorqueAberto((v) => !v)} data-testid="porque-plano-toggle">
          {porqueAberto ? "Ver menos" : "Ver mais"}
        </button>
        {porqueAberto && next?.prescricoes[0] ? (
          <p className="mt-3 text-xs leading-relaxed text-muted">
            <span className="font-semibold text-accent">Coach · </span>
            {narrarCargaPrescricao({
              exercicio_nome:
                state.exercicios.find(
                  (e) => e.id === next.prescricoes[0].exercicio_id,
                )?.nome,
              presc: next.prescricoes[0],
              estado:
                state.estados.find(
                  (e) => e.exercicio_id === next.prescricoes[0].exercicio_id,
                ) ?? null,
            })}
          </p>
        ) : null}
        {plano.bloqueado && (
          <p className="mt-3 text-sm text-danger">⛔ Plano pausado por segurança. Procure liberação profissional antes de treinar com progressão.</p>
        )}

      </Card>

      {volumeRows.length > 0 ? (
        <div className="vol-chart mb-4 motion-stagger">
          <div className="vol-head">
            <span className="vol-title">Volume / semana</span>
            <span className="vol-hint">séries efetivas · alvo 10–20</span>
          </div>
          {volumeRows.map(({ grupo, sets }, gi) => {
            return (
              <div key={grupo} className="vol-row">
                <span className="vol-label">{labelGrupo(grupo)}</span>
                <div className="flex-1">
                  {barsOn ? (
                    <VolumeBar label={labelGrupo(grupo)} valor={Math.round(sets)} max={VOLUME_MAX + 4} faixa={[faixaVolume(grupo).min, faixaVolume(grupo).max]} index={gi} cabecalho={false} fina />
                  ) : (
                    <div className="vb-track mt-1 h-1.5" aria-hidden />
                  )}
                </div>
                <span className="vol-num">{Math.round(sets)}</span>
              </div>
            );
          })}
        </div>
      ) : null}

      <TrocasSugeridas
        hojeIso={hojePlano}
        onVer={(de, para) => {
          setTrocar(de);
          setTrocarPara(para);
        }}
      />

      <SectionTitle title={`Treinos · ${sessoes.length} por semana`} />
      <div className="motion-stagger space-y-3">
        {sessoes.map((s) => {
          const aberto = abertos ? abertos.includes(s!.id) : next?.id === s!.id;
          const alternar = () => {
            const base = abertos ?? (next ? [next.id] : []);
            setAbertos(base.includes(s!.id) ? base.filter((x) => x !== s!.id) : [...base, s!.id]);
          };
          return (
          <Card key={s!.id} className="card-motion">
            <button
              type="button"
              onClick={alternar}
              aria-expanded={aberto}
              data-testid="treino-acordeao"
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <div className="min-w-0">
                <p className="font-semibold">
                  {s!.ordem}. {s!.nome}
                  {next?.id === s!.id ? (
                    <span className="ml-2 text-[10px] font-bold uppercase text-accent">
                      próximo
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted">
                  {s!.grupos.map((g) => labelGrupo(g).toLowerCase()).join(" · ") || "—"} · ~{s!.duracao_estimada_min} min ·{" "}
                  {s!.prescricoes.length} ex.
                </p>
              </div>
              <Badge
                tone={
                  situacao(s!) === "feito"
                    ? "go"
                    : situacao(s!) === "andamento"
                      ? "accent"
                      : "muted"
                }
              >
                {situacao(s!) === "feito" ? "feito na semana" : situacao(s!) === "andamento" ? "em andamento" : s!.status === "pulada" ? "pulada" : "a fazer"}
              </Badge>
              <span aria-hidden className={`shrink-0 text-muted transition-transform ${aberto ? "rotate-90" : ""}`}>›</span>
            </button>
            {aberto ? (<>
            {s!.prescricoes.length > 0 && (
              <ul className="mt-3 space-y-2.5 border-t border-border pt-3 text-xs text-muted">
                {s!.prescricoes.map((p, i) => {
                  const ex = state.exercicios.find((e) => e.id === p.exercicio_id);
                  const est = state.estados.find(
                    (e) => e.exercicio_id === p.exercicio_id,
                  );
                  const carga =
                    est?.alvo_proxima_sessao.carga_kg ?? p.carga.trabalho_kg;
                  return (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-bone-50">{ex?.nome}</span>
                        <span className="load-num">{p.series}×{p.faixa_reps[0]}–{p.faixa_reps[1]}</span> · {textoCarga(carga, ex, alternado(ex?.id))}
                        {rotuloOrdemSeries(p) ? ` · ${rotuloOrdemSeries(p)}` : ""}
                        {textoPreparacao(preparacaoDaSessao(s!.prescricoes, state.exercicios)[i]) ? (
                          <span className="text-accent"> · {textoPreparacao(preparacaoDaSessao(s!.prescricoes, state.exercicios)[i])}</span>
                        ) : null}
                        {porqueEspecifico(p.exercicio_id) ? (
                          <span className="mt-0.5 block text-[11px] leading-snug text-faint" data-testid="porque-exercicio">
                            Por quê: {porqueEspecifico(p.exercicio_id)}
                          </span>
                        ) : null}
                      </span>
                      {s!.status !== "em_andamento" ? (
                        <button
                          type="button"
                          aria-label={`Trocar ${ex?.nome ?? "exercício"}`}
                          onClick={() => setTrocar(p.exercicio_id)}
                          className="shrink-0 rounded-full border border-border bg-ink-900 px-2.5 py-1 text-[10px] font-semibold text-accent"
                        >
                          Trocar
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {edicaoDa(state, s!.id) ? (
              <div data-testid="editado" className="mt-3 rounded-2xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
                <p className="font-semibold text-accent">Editado por você</p>
                {confirmaCoach === s!.id ? (
                  <div className="mt-2">
                    <p className="mb-2 text-bone-50">Voltar este treino ao plano do Coach? Suas edições nele somem; o histórico continua.</p>
                    <div className="flex gap-2">
                      <button type="button" className="min-h-9 flex-1 rounded-full bg-accent px-3 font-semibold text-ink-950" onClick={() => { const r = voltarSessaoAoCoach(s!.id); setAviso(r.ok ? "Pronto: o treino voltou ao plano do Coach." : (r.erro ?? "Não deu agora.")); setConfirmaCoach(null); }}>Sim, voltar</button>
                      <button type="button" className="min-h-9 flex-1 rounded-full border border-border px-3 text-muted" onClick={() => setConfirmaCoach(null)}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {podeDesfazer(state, s!.id) ? (
                      <button type="button" className="min-h-9 rounded-full border border-border px-3 font-semibold text-bone-50" onClick={() => { const r = desfazerEdicaoSessao(s!.id); setAviso(r.ok ? "Desfeito: voltei a versão anterior do treino." : (r.erro ?? "Não deu agora.")); }}>Desfazer última edição</button>
                    ) : null}
                    {podeVoltarAoCoach(state, s!.id) ? (
                      <button type="button" className="min-h-9 rounded-full border border-border px-3 font-semibold text-accent" onClick={() => setConfirmaCoach(s!.id)}>Voltar ao plano do Coach</button>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}
            {sessaoEditavel(state, s!.id) ? (
              <button
                type="button"
                data-testid="editar-treino"
                onClick={() => setEditar(s!.id)}
                className="motion-press mt-3 min-h-11 w-full rounded-2xl border border-accent/40 text-sm font-semibold text-accent"
              >
                Editar treino
              </button>
            ) : null}
            {sessaoCorrigivel(state, s!.id) ? (
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  data-testid="corrigir-registro"
                  onClick={() => setEditar(s!.id)}
                  className="motion-press min-h-11 w-full rounded-2xl border border-accent/40 text-sm font-semibold text-accent"
                >
                  Corrigir registro
                </button>
                {podeDesfazerCorrecao(state, s!.id) ? (
                  <button
                    type="button"
                    data-testid="desfazer-correcao"
                    className="min-h-9 rounded-full border border-border px-3 text-xs font-semibold text-bone-50"
                    onClick={() => { const r = desfazerCorrecaoSessao(s!.id); setAviso(r.ok ? "Desfeito: o registro voltou como era antes da correção." : (r.erro ?? "Não deu agora.")); }}
                  >
                    Desfazer correção
                  </button>
                ) : null}
              </div>
            ) : null}
            <Button
              className="motion-press mt-3 min-h-11 text-sm"
              variant={next?.id === s!.id ? "primary" : "ghost"}
              disabled={s!.prescricoes.length === 0 || !!plano.bloqueado}
              onClick={() => iniciar(s!.id)}
            >
              {situacao(s!) === "andamento"
                ? "Continuar"
                : situacao(s!) === "feito"
                  ? "Treinar de novo"
                  : "Iniciar"}
            </Button>
            </>) : null}
          </Card>
          );
        })}
      </div>
    </main>
  );
}
