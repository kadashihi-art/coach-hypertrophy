"use client";

import { aplicarEdicaoAoVivo, desfazerEdicaoAoVivo, type RascunhoAoVivo } from "@/lib/treino/editar-durante-treino";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AppState,
  FeedbackMusculo,
  GrupoMuscular,
  Checkin,
  Perfil,
  RegistroSerie,
  DecisaoProgressao,
  IntensidadeCardio,
  TipoCardio,
} from "@/lib/domain";
import {
  adicionarCardio as adicionarCardioNoEstado,
  removerCardio as removerCardioDoEstado,
} from "@/lib/cardio";
import {
  loadState,
  saveState,
  resetState,
  loadSyncedAt,
  saveSyncedAt,
  marcarPendente,
  limparPendente,
  temPendente,
  isSeedLike,
} from "@/lib/storage";
import { seedState } from "@/lib/seed";
import { useSession } from "next-auth/react";
import { aplicarEstadoNaPrescricao } from "@/lib/engine/progression";
import { hojeIsoSaoPaulo, proximaSessao, sessoesDoPlano } from "@/lib/plan/proxima-sessao";
import { corrigirDataDoTreinoNoturno, liberarParaHoje, treinoAbertoAntigo } from "@/lib/treino/sessao-aberta";
import { comVolumeRecalculado } from "@/lib/engine/volume";
import { recomecarTreinoHoje } from "@/lib/treino/recomecar";
import { faltaAoEncerrar, reposicaoDoDia, semReposicao } from "@/lib/treino/reposicao";
import {
  comCompensacao,
  compensacaoDaOpcao,
  escolherAutomaticamente,
  semAutomaticas,
  type OpcaoCompensacao,
} from "@/lib/treino/compensar";
import { trocarTreinoHoje } from "@/lib/plan/trocar-hoje";
import { estimateDurationMin, gerarPlanoFromPerfil } from "@/lib/plan/gerar-plano";
import {
  agendarSessoes,
  desfazerLimpeza,
  desmarcarFeito,
  limparDia,
  marcarDia,
  registrarFeitoNoDia,
  type AcaoDia,
} from "@/lib/plan/calendario";
import { agendaEfetiva } from "@/lib/plan/pendente";
import { remountPlano } from "@/lib/plan/remount-plano";
import {
  PARQ_BLOQUEIO_MSG,
  parqBloqueiaPrescricao,
} from "@/lib/plan/parq";
import { CATALOG_EXERCICIOS } from "@/lib/catalog/exercicios";
import { ancorarCargaDeAquecimento } from "@/lib/engine/ancorar-carga";
import { concluirSessao } from "@/lib/engine/concluir-sessao";
import {
  aplicarCorrecao,
  desfazerCorrecao,
  type RascunhoCorrecao,
} from "@/lib/plan/corrigir-concluida";
import {
  adaptarAposSerie,
  aplicarAdaptacaoNaPrescricao,
  type AdaptacaoAoVivo,
} from "@/lib/engine/adaptacao-ao-vivo";
import { aplicarTroca } from "@/lib/plan/trocar-exercicio";
import { dispensarTroca } from "@/lib/plan/sugerir-trocas";
import {
  aplicarEdicao,
  desfazerEdicao,
  voltarAoCoach,
  type Rascunho,
} from "@/lib/plan/editar-treino";
import { avaliarCheckinDeload } from "@/lib/engine/checkin-deload";
import { ehSemanaDeload, mesocicloEfetivo } from "@/lib/plan/mesociclo";
import { aplicarRampaVolume, marcarAjusteDoDia, voltarParaBase } from "@/lib/engine/rampa-volume";
import { aplicarVolumeAutorregulado } from "@/lib/inteligencia/volume-autorregulado";
import type { LeituraDoDia } from "@/lib/inteligencia/leitura-dia";
import { ativos, encurtarTreino, limparPulos } from "@/lib/inteligencia/tempo-curto";
import { incrementoCargaKg } from "@/lib/domain";

type Ctx = {
  state: AppState;
  ready: boolean;
  updatePerfil: (partial: Partial<Perfil>) => void;
  finishOnboarding: () => void;
  /** Merge perfil + gera plano determinístico e marca onboarding concluído */
  completeOnboarding: (partial: Partial<Perfil>) => void;
  saveCheckin: (ck: Omit<Checkin, "id">) => void;
  /** Feedback por músculo (pós-treino ou recuperação antes do treino). Substitui o do mesmo grupo/momento/sessão-dia. */
  registrarFeedbackMusculo: (fb: Omit<FeedbackMusculo, "id" | "registrado_em">) => void;
  /** Leitura do dia: aplica (ou não) a proposta de séries pro resto do treino e guarda a resposta. */
  responderLeituraDia: (sessaoId: string, leitura: LeituraDoDia, aplicar: boolean) => void;
  /** Cardio avulso: minutos contam contra o ideal semanal do perfil. */
  addCardio: (entrada: {
    minutos: number;
    tipo: TipoCardio;
    data?: string | null;
    distancia_km?: number | null;
    calorias_kcal?: number | null;
    intensidade?: IntensidadeCardio | null;
  }) => void;
  removeCardio: (id: string) => void;
  /** `minutos`: modo de tempo curto, encurta só o treino de hoje pra caber. */
  startSession: (sessaoId?: string, opts?: { minutos?: number }) => void;
  setLoggerPrescricao: (prescricaoId: string) => void;
  logSerie: (
    serie: Omit<RegistroSerie, "id" | "executado_em">,
    opts?: { ancorar?: boolean },
  ) => {
    cargas_atualizadas: boolean;
    trabalho_kg?: number;
    back_off_kg?: number | null;
    adaptacao?: AdaptacaoAoVivo;
  };
  startRest: (seconds: number) => void;
  tickRest: (seconds: number) => void;
  skipRest: () => void;
  addRest: (seconds: number) => void;
  finishSession: () => DecisaoProgressao[];
  resetApp: () => void;
  /** Troca os dados deste aparelho pela cópia importada (a tela confirma antes). */
  importarDados: (novo: AppState) => void;
  /** Patch perfil + remount plan (motor; LLM via API when authenticated) */
  updatePerfilAndRemount: (
    partial: Partial<Perfil>,
    opts?: { skipLlm?: boolean },
  ) => Promise<{ fonte: "motor" | "motor+llm"; ok: boolean; error?: string }>;
  /** Set mesociclo.data_inicio and schedule session dates */
  setDataInicio: (isoDate: string) => void;
  /** Mark session pulada / restore planejada / sync feito */
  /** Último erro ao salvar no servidor (null = salvo). As mudanças continuam neste aparelho. */
  syncErro: string | null;
  /** Trocar o treino de hoje (só após "Confirmar mudança"). Fecha treino aberto sem série. */
  /** `descartar`: treinos de hoje cujas séries o usuário confirmou apagar antes de trocar. */
  trocarTreinoDeHoje: (
    paraId: string,
    opts?: { descartar?: string[] },
  ) => { ok: boolean; motivo?: "com_series" | "invalido" | "treino_depois"; saiu?: string | null; desmarcados?: string[]; feitosHoje?: string[]; seriesApagadas?: number };
  /** Recomeçar o treino de hoje do zero (apaga as séries de hoje dele; só após confirmar). */
  recomecarTreino: (sessaoId: string) => { ok: boolean; motivo?: "invalido" | "outro_dia" | "treino_depois"; seriesApagadas?: number };
  /** Escolhe como compensar a falta de um músculo nesta semana (fim do treino). */
  escolherCompensacao: (grupo: GrupoMuscular, opcao: OpcaoCompensacao) => void;
  markCalendario: (
    sessaoId: string | null,
    action: AcaoDia,
    /** Dia tocado (data salva ou da agenda calculada): a ação fixa o treino nesse dia. */
    dataDia: string,
    /** Treino escolhido no painel (trocar, ou pular/feito em dia vazio). */
    escolhido?: string | null,
  ) => void;
  /** Limpar dia no calendário (só após o usuário confirmar). */
  limparDiaCalendario: (data: string, sessaoId: string | null) => { ok: boolean; motivo?: "feito" | "em_andamento" | "projetado"; tirado?: string | null };
  desfazerLimpezaDia: (data: string) => void;
  /** Dia que já passou: registra qual treino foi feito (só após o toque do usuário). */
  registrarFeitoDia: (data: string, sessaoIdDoDia: string | null, escolhido: string) => void;
  /** Desmarca um "feito" marcado à mão sem séries registradas. */
  desmarcarFeitoDia: (sessaoId: string) => void;
  /** Troca permanente de exercício no plano (só após "Confirmar troca"). */
  trocarExercicio: (deId: string, paraId: string) => boolean;
  /** "Agora não" numa troca sugerida: não sugere esse par de novo. */
  dispensarTrocaSugerida: (deId: string, paraId: string) => void;
  /** Editar treino: só após "Confirmar". */
  editarSessao: (r: Rascunho) => { ok: boolean; erro?: string };
  desfazerEdicaoSessao: (sessaoId: string) => { ok: boolean; erro?: string };
  corrigirSessaoConcluida: (r: RascunhoCorrecao) => { ok: boolean; erro?: string; avisos?: string[] };
  desfazerCorrecaoSessao: (sessaoId: string) => { ok: boolean; erro?: string };
  voltarSessaoAoCoach: (sessaoId: string) => { ok: boolean; erro?: string };
  editarAoVivo: (r: RascunhoAoVivo) => { ok: true; removidas: string[]; linhas: string[] } | { ok: false; erro: string };
  desfazerAoVivo: () => { ok: true } | { ok: false; erro: string };
};

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(seedState);
  const [ready, setReady] = useState(false);
  const [syncErro, setSyncErro] = useState<string | null>(null);
  // Último estado que o servidor confirmou (não reenvia igual) e gatilho pra tentar de novo após erro.
  const ultimoSalvo = useRef<string | null>(null);
  const [tentarDeNovo, setTentarDeNovo] = useState(0);
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const authenticated = status === "authenticated" && Boolean(userId);

  // Hydrate: localStorage first; if logged in, merge with Blob via /api/state
  useEffect(() => {
    if (status === "loading") return;
    let cancelled = false;

    async function hydrate() {
      const local = comVolumeRecalculado(corrigirDataDoTreinoNoturno(loadState()));
      if (!authenticated || !userId) {
        if (!cancelled) {
          setState(local);
          setReady(true);
        }
        return;
      }

      try {
        const res = await fetch("/api/state");
        if (res.status === 404) {
          // Push local if it has real data
          if (!isSeedLike(local)) {
            const put = await fetch("/api/state", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(local),
            });
            if (put.ok) {
              const body = (await put.json()) as { updated_at: string };
              saveSyncedAt(body.updated_at);
            }
          }
          if (!cancelled) {
            setState(local);
            setReady(true);
          }
          return;
        }
        if (!res.ok) {
          // Sem ler o servidor, este aparelho mostra só o que tem guardado nele (outro aparelho pode ter mais).
          let det = "";
          try {
            const j = (await res.json()) as { error?: string; details?: unknown };
            det = [j.error, typeof j.details === "string" ? j.details : ""].filter(Boolean).join(": ");
          } catch { /* sem corpo */ }
          if (!cancelled) {
            setSyncErro(`leitura ${res.status}${det ? ` · ${det}` : ""}`);
            setState(local);
            setReady(true);
          }
          return;
        }
        const body = (await res.json()) as {
          updated_at: string;
          state: AppState;
        };
        const localSynced = loadSyncedAt();
        // Com mudança local que não chegou ao servidor, a local ganha da mesma versão do servidor
        // (só perde se o servidor tiver uma versão mais nova, de outro aparelho).
        const pendente = temPendente();
        const preferServer =
          isSeedLike(local) ||
          !localSynced ||
          (pendente ? body.updated_at > localSynced : body.updated_at >= localSynced);
        const next = preferServer ? comVolumeRecalculado(corrigirDataDoTreinoNoturno(body.state)) : local;
        // Veio do servidor: não reenvia a mesma coisa ao abrir o app.
        if (preferServer) ultimoSalvo.current = JSON.stringify(body.state);
        saveState(next);
        saveSyncedAt(body.updated_at);
        if (!preferServer) {
          // Local newer — push
          void fetch("/api/state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          }).then(async (r) => {
            if (r.ok) {
              const b = (await r.json()) as { updated_at: string };
              saveSyncedAt(b.updated_at);
              limparPendente(Date.now());
            }
          });
        }
        if (!cancelled) {
          setState(next);
          setReady(true);
        }
      } catch {
        if (!cancelled) {
          setState(local);
          setReady(true);
        }
      }
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect -- marca o estado como não pronto antes de hidratar do armazenamento remoto
    setReady(false);
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [authenticated, userId, status]);

  // Persist local always; debounce server sync when authenticated
  useEffect(() => {
    if (!ready) return;
    saveState(state);
    if (!authenticated) return;
    // Até o servidor confirmar, a mudança fica marcada como pendente (não some ao reabrir o app).
    const corpo = JSON.stringify(state);
    // Igual ao que o servidor já tem: nada a enviar (cada gravação gasta a cota do armazenamento).
    if (corpo === ultimoSalvo.current) return;
    marcarPendente();
    let retry: number | undefined;
    const t = window.setTimeout(() => {
      const enviadoEm = Date.now();
      void fetch("/api/state", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: corpo,
      })
        .then(async (r) => {
          if (!r.ok) {
            // Mostra o motivo (antes era engolido e a mudança "voltava" ao reabrir o app).
            let det = "";
            try {
              const j = (await r.json()) as { error?: string; details?: unknown };
              det = [j.error, typeof j.details === "string" ? j.details : j.details ? JSON.stringify(j.details).slice(0, 160) : ""].filter(Boolean).join(": ");
            } catch { /* sem corpo */ }
            setSyncErro(`${r.status}${det ? ` · ${det}` : ""}`);
            // Erro do servidor: tenta de novo sozinho em 1 min (dado inválido, 4xx, não adianta repetir).
            if (r.status >= 500) retry = window.setTimeout(() => setTentarDeNovo((n) => n + 1), 60_000);
            return;
          }
          const body = (await r.json()) as { updated_at: string };
          ultimoSalvo.current = corpo;
          saveSyncedAt(body.updated_at);
          limparPendente(enviadoEm);
          setSyncErro(null);
        })
        .catch(() => {
          /* offline — local cache keeps working; tenta de novo na próxima mudança */
        });
    }, 4000);
    // Saiu do app (trocou de aba, bloqueou a tela): envia já, sem esperar.
    const aoSair = () => {
      if (document.visibilityState === "hidden") {
        window.clearTimeout(t);
        void fetch("/api/state", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: corpo })
          .then(async (r) => {
            if (!r.ok) return;
            const body = (await r.json()) as { updated_at: string };
            ultimoSalvo.current = corpo;
            saveSyncedAt(body.updated_at);
            limparPendente(Date.now());
          })
          .catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", aoSair);
    return () => {
      window.clearTimeout(t);
      if (retry) window.clearTimeout(retry);
      document.removeEventListener("visibilitychange", aoSair);
    };
  }, [state, ready, authenticated, tentarDeNovo]);

  const updatePerfil = useCallback((partial: Partial<Perfil>) => {
    setState((s) => {
      const base = s.perfil ?? seedState.perfil!;
      return { ...s, perfil: { ...base, ...partial } };
    });
  }, []);

  const completeOnboarding = useCallback((partial: Partial<Perfil>) => {
    setState((s) => {
      const base = s.perfil ?? seedState.perfil!;
      const perfil: Perfil = {
        ...base,
        ...partial,
        onboarding_concluido: true,
      };
      // PAR-Q+ gate: qualquer SIM / pendente → não gera plano
      if (parqBloqueiaPrescricao(perfil)) {
        const agora = new Date().toISOString().slice(0, 10);
        const alerta = {
          id: `alerta-parq-${Date.now()}`,
          nivel: "N2" as const,
          motivo: PARQ_BLOQUEIO_MSG,
          recomendacao:
            "Procure avaliação profissional (ePARmed-X+) antes de qualquer plano progressivo.",
          data: agora,
          origem_sessao_id: null,
          resolvido: false,
        };
        return {
          ...s,
          perfil: { ...perfil, onboarding_concluido: false, parq_liberado: false },
          plano: null,
          sessoes: [],
          alertas: [
            ...s.alertas.filter((a) => !a.motivo.startsWith("PAR-Q+")),
            alerta,
          ],
          active_sessao_id: null,
          logger_prescricao_id: null,
        };
      }
      const catalog =
        s.exercicios.length > 0 ? s.exercicios : CATALOG_EXERCICIOS;
      const gerado = gerarPlanoFromPerfil(perfil, catalog);
      return {
        ...s,
        perfil,
        plano: gerado.plano,
        sessoes: gerado.sessoes,
        estados: gerado.estados,
        volumes_semanais: gerado.volumes_semanais,
        registros: [],
        active_sessao_id: null,
        logger_prescricao_id: null,
        checkins: [],
        alertas: s.alertas.filter((a) => !a.motivo.startsWith("PAR-Q+")),
        decisoes: [],
        exercicios: catalog,
      };
    });
  }, []);

  const finishOnboarding = useCallback(() => {
    completeOnboarding({});
  }, [completeOnboarding]);

  const registrarFeedbackMusculo = useCallback((fb: Omit<FeedbackMusculo, "id" | "registrado_em">) => {
    setState((s) => {
      const lista = s.feedbacks_musculo ?? [];
      const mesmo = (x: FeedbackMusculo) =>
        x.grupo === fb.grupo && x.momento === fb.momento && (fb.momento === "pos" ? x.sessao_id === fb.sessao_id : x.data === fb.data);
      const ant = lista.find(mesmo);
      const novo: FeedbackMusculo = {
        ...ant,
        ...fb,
        id: ant?.id ?? `fbm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        // Mantém a posição no tempo de quem já existia (o pareamento pós → recuperação usa isso).
        registrado_em: ant?.registrado_em ?? new Date().toISOString(),
      };
      // Guarda só o necessário: ~6 meses de feedback.
      const resto = lista.filter((x) => !mesmo(x)).slice(-400);
      return { ...s, feedbacks_musculo: [...resto, novo] };
    });
  }, []);

  const responderLeituraDia = useCallback((sessaoId: string, leitura: LeituraDoDia, aplicar: boolean) => {
    setState((s) => ({
      ...s,
      sessoes: s.sessoes.map((x) => {
        if (x.id !== sessaoId || x.leitura_dia) return x;
        const mud = new Map(leitura.mudancas.map((m) => [m.prescricao_id, m.para]));
        const prescricoes = aplicar
          ? x.prescricoes.map((p) => {
              const para = mud.get(p.id);
              if (para == null || para === p.series) return p;
              // O ajuste do dia acompanha a mudança (a base do plano não muda).
              const ajuste = (p.ajuste_series_dia ?? 0) + (para - p.series);
              const { ajuste_series_dia: _a, ...rest } = p;
              void _a;
              return ajuste ? { ...rest, series: para, ajuste_series_dia: ajuste } : { ...rest, series: para };
            })
          : x.prescricoes;
        return {
          ...x,
          prescricoes,
          leitura_dia: { tipo: leitura.tipo, razao: Math.round(leitura.razao * 1000) / 1000, resposta: aplicar ? ("aplicada" as const) : ("mantida" as const), em: new Date().toISOString() },
        };
      }),
    }));
  }, []);

  const saveCheckin = useCallback((ck: Omit<Checkin, "id">) => {
    setState((s) => {
      const id = `ck-${Date.now()}`;
      const filtered = s.checkins.filter((c) => c.data !== ck.data);
      const prev = s.checkins.find((c) => c.data === ck.data);
      const prevR9 = !!(
        prev &&
        (prev.prontidao <= 2 || prev.sono_h < 6)
      );
      // Avalia alertas (R9 / água); R5/R6 entram no startSession
      const preview = avaliarCheckinDeload({
        checkin: { ...ck, id: "preview" },
        mesociclo: null,
        estados: [],
        prescricoes: [],
        exercicios: s.exercicios,
        data: ck.data,
      });

      const alertas = s.alertas.filter(
        (a) =>
          !(
            a.data === ck.data &&
            !a.resolvido &&
            (a.motivo.startsWith("Check-in:") ||
              a.motivo.startsWith("Hidratação baixa:"))
          ),
      );
      for (const a of preview.alertas) {
        alertas.push({
          ...a,
          id: `alerta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          origem_sessao_id: null,
          resolvido: false,
        });
      }

      let sessoes = s.sessoes;
      const sid = s.active_sessao_id;
      const active = sid ? s.sessoes.find((x) => x.id === sid) : null;
      if (
        active &&
        active.status === "em_andamento" &&
        (active.data === ck.data || !active.data)
      ) {
        const seriesJaFeitas: Record<string, number> = {};
        for (const p of active.prescricoes) {
          seriesJaFeitas[p.id] = s.registros.filter(
            (r) => r.sessao_id === active.id && r.prescricao_id === p.id,
          ).length;
        }

        // Desfaz corte R9 anterior nas séries p/ reaplicar limpo
        const basePresc = active.prescricoes.map((p) => {
          if (!prevR9) return p;
          const compostos = active.prescricoes.filter((pp) => {
            const e = s.exercicios.find((ee) => ee.id === pp.exercicio_id);
            return e?.composto === true;
          });
          const principais =
            compostos.length > 0
              ? new Set(compostos.map((pp) => pp.id))
              : new Set(
                  [...active.prescricoes]
                    .sort((a, b) => a.ordem - b.ordem)
                    .slice(
                      0,
                      Math.max(1, Math.ceil(active.prescricoes.length / 2)),
                    )
                    .map((pp) => pp.id),
                );
          if (!principais.has(p.id)) return p;
          return { ...p, series: p.series + 1 };
        });

        const deload = avaliarCheckinDeload({
          checkin: { ...ck, id },
          mesociclo: null, // R5/R6 já no start; check-in mid só R9/água
          estados: [],
          prescricoes: basePresc,
          exercicios: s.exercicios,
          seriesJaFeitas,
          data: ck.data,
        });

        // Se R9 sumiu, basePresc já restaurou +1; deload sem R9 mantém.
        // O ajuste do dia acompanha a mudança (a base do plano não muda).
        const antes = new Map(active.prescricoes.map((p) => [p.id, p]));
        const comAjuste = deload.prescricoes.map((p) => {
          const a = antes.get(p.id);
          if (!a) return p;
          const ajuste = (a.ajuste_series_dia ?? 0) + (p.series - a.series);
          const { ajuste_series_dia: _x, ...rest } = p;
          void _x;
          return ajuste ? { ...rest, ajuste_series_dia: ajuste } : rest;
        });
        sessoes = s.sessoes.map((x) =>
          x.id === active.id
            ? { ...x, prescricoes: comAjuste }
            : x,
        );
      }

      return {
        ...s,
        checkins: [...filtered, { ...ck, id }],
        alertas,
        sessoes,
      };
    });
  }, []);

  const addCardio = useCallback(
    (entrada: {
      minutos: number;
      tipo: TipoCardio;
      data?: string | null;
      distancia_km?: number | null;
      calorias_kcal?: number | null;
      intensidade?: IntensidadeCardio | null;
    }) => {
      setState((s) =>
        adicionarCardioNoEstado(s, {
          minutos: entrada.minutos,
          tipo: entrada.tipo,
          data: entrada.data || hojeIsoSaoPaulo(),
          distancia_km: entrada.distancia_km,
          calorias_kcal: entrada.calorias_kcal,
          intensidade: entrada.intensidade,
        }),
      );
    },
    [],
  );

  const removeCardio = useCallback((id: string) => {
    setState((s) => removerCardioDoEstado(s, id));
  }, []);

  const startSession = useCallback((sessaoId?: string, opts?: { minutos?: number }) => {
    setState((s) => {
      if (parqBloqueiaPrescricao(s.perfil)) {
        const agora = new Date().toISOString().slice(0, 10);
        const dup = s.alertas.some(
          (a) => !a.resolvido && a.motivo.startsWith("PAR-Q+"),
        );
        if (dup) return s;
        return {
          ...s,
          alertas: [
            ...s.alertas,
            {
              id: `alerta-parq-${Date.now()}`,
              nivel: "N2" as const,
              motivo: PARQ_BLOQUEIO_MSG,
              recomendacao:
                "Procure avaliação profissional (ePARmed-X+) antes de qualquer plano progressivo.",
              data: agora,
              origem_sessao_id: null,
              resolvido: false,
            },
          ],
        };
      }
      let sid = sessaoId;
      if (!sid) {
        sid = proximaSessao(s)?.id;
      }
      if (!sid) return s;
      let sess = s.sessoes.find((x) => x.id === sid);
      if (!sess) return s;

      // Dia de São Paulo (o UTC já vira amanhã às 21h).
      const agoraMs = Date.now();
      const hojeIso = hojeIsoSaoPaulo(agoraMs);

      // Continuar o treino de hoje: mantém o que já foi decidido no dia (tempo curto, leitura do dia,
      // ajustes ao vivo). Recalcular aqui desfaria essas escolhas no meio do treino.
      if (sess.status === "em_andamento" && !treinoAbertoAntigo(sess, agoraMs)) {
        return {
          ...s,
          active_sessao_id: sid,
          logger_prescricao_id: s.active_sessao_id === sid && s.logger_prescricao_id ? s.logger_prescricao_id : (ativos(sess.prescricoes)[0]?.id ?? null),
        };
      }

      // Repetir na semana: treino feito em outro dia guarda a execução anterior (com as séries)
      // como registro avulso daquele dia, em vez de apagar. As cargas vêm da memória (estados).
      // Treino esquecido aberto de outro dia: as séries ficam no dia delas e hoje começa do zero.
      s = liberarParaHoje(s, sid, agoraMs);
      sess = s.sessoes.find((x) => x.id === sid);
      if (!sess) return s;

      // Reinicia sessão concluída no mesmo dia: limpa registros dela e reaplica cargas do EstadoExercicio
      const reiniciando = sess.status === "concluida" || sess.status === "parcial";
      const registros = reiniciando
        ? s.registros.filter((r) => r.sessao_id !== sid)
        : s.registros;

      // Séries partem sempre da base do plano: o ajuste do treino anterior não acumula.
      const basePresc = semReposicao(limparPulos(voltarParaBase(sess.prescricoes))).map((p) => {
        const est = s.estados.find((e) => e.exercicio_id === p.exercicio_id);
        if (!est) return p;
        return aplicarEstadoNaPrescricao(p, est);
      });

      const ckHoje = s.checkins.find((c) => c.data === hojeIso) ?? null;
      const mesoHoje = mesocicloEfetivo(s, hojeIso);
      const rampa = aplicarRampaVolume({
        prescricoes: basePresc,
        exercicios: s.exercicios,
        estados: s.estados,
        mesociclo: mesoHoje,
        experiencia: s.perfil?.experiencia,
        checkin: ckHoje,
        sessoesDaSemana: sessoesDoPlano(s, hojeIso),
        registros: s.registros,
        hojeIso,
      });
      // Volume autorregulado: feedback por músculo (estímulo, articulação, recuperação) por cima da rampa.
      const auto = aplicarVolumeAutorregulado({
        prescricoes: rampa.prescricoes,
        exercicios: s.exercicios,
        feedbacks: s.feedbacks_musculo,
        mesociclo: mesoHoje,
        checkin: ckHoje,
        sessoesDaSemana: sessoesDoPlano(s, hojeIso),
      });
      const deload = avaliarCheckinDeload({
        checkin: ckHoje,
        mesociclo: mesoHoje,
        estados: s.estados,
        prescricoes: auto.prescricoes,
        exercicios: s.exercicios,
        data: hojeIso,
      });
      // Tempo curto: corta o que menos rende até caber (só hoje; a base do plano não muda).
      const doDia = opts?.minutos
        ? encurtarTreino({
            prescricoes: deload.prescricoes,
            exercicios: s.exercicios,
            minutos: opts.minutos,
            prioridades: s.perfil?.prioridades_musculares,
            duracao: (ps) => estimateDurationMin(ps, s.exercicios),
          }).prescricoes
        : deload.prescricoes;
      // O que faltou na semana (por músculo) entra hoje nos exercícios do mesmo músculo (só hoje).
      const repos = reposicaoDoDia({
        state: { ...s, registros },
        sessaoId: sid,
        prescricoes: doDia,
        hoje: hojeIso,
        deload: ehSemanaDeload(mesoHoje),
      });
      const prescricoes = marcarAjusteDoDia(basePresc, repos.prescricoes);

      // Alertas de R5/R6/AGUA do dia (R9 já pode ter vindo do check-in)
      const alertas = [...s.alertas];
      for (const a of deload.alertas) {
        const dup = alertas.some(
          (x) =>
            x.data === a.data &&
            !x.resolvido &&
            x.motivo === a.motivo,
        );
        if (dup) continue;
        // Evita duplicar R9 se saveCheckin já criou
        if (a.motivo.startsWith("Check-in:") && ckHoje) {
          const hasR9 = alertas.some(
            (x) =>
              x.data === hojeIso &&
              !x.resolvido &&
              x.motivo.startsWith("Check-in:"),
          );
          if (hasR9) continue;
        }
        alertas.push({
          ...a,
          id: `alerta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          origem_sessao_id: sid,
          resolvido: false,
        });
      }

      const firstPresc = ativos(prescricoes)[0]?.id ?? null;
      return {
        ...s,
        registros,
        // Exercício novo do bloco de reposição: entra na memória de carga.
        estados: repos.estadosNovos.length ? [...s.estados, ...repos.estadosNovos] : s.estados,
        active_sessao_id: sid,
        logger_prescricao_id: firstPresc,
        alertas,
        sessoes: s.sessoes.map((x) =>
          x.id === sid
            ? {
                ...x,
                prescricoes,
                // O que estava previsto ao começar (sem a reposição): base da conta semanal por músculo.
                plano_do_dia: ativos(prescricoes)
                  .filter((p) => !p.reposicao_extra)
                  .map((p) => ({ exercicio_id: p.exercicio_id, series: p.series - (p.series_reposicao ?? 0) })),
                reposicoes_geradas: undefined,
                status: "em_andamento" as const,
                data: hojeIso,
                iniciada_em: new Date().toISOString(),
                finalizada_em: undefined,
                // A sessão se repete toda semana: a leitura do dia anterior não vale pra hoje.
                leitura_dia: undefined,
                volume_por_grupo: x.volume_por_grupo.map((v) => ({
                  ...v,
                  realizado: 0,
                })),
                rest_timer: {
                  status: "idle" as const,
                  segundos_totais: prescricoes[0]?.descanso_seg ?? 120,
                  segundos_restantes: prescricoes[0]?.descanso_seg ?? 120,
                },
              }
            : x,
        ),
      };
    });
  }, []);

  const setLoggerPrescricao = useCallback((prescricaoId: string) => {
    setState((s) => ({ ...s, logger_prescricao_id: prescricaoId }));
  }, []);

  const logSerie = useCallback(
    (serie: Omit<RegistroSerie, "id" | "executado_em">, opts?: { ancorar?: boolean }) => {
      let result: {
        cargas_atualizadas: boolean;
        trabalho_kg?: number;
        back_off_kg?: number | null;
        adaptacao?: AdaptacaoAoVivo;
      } = { cargas_atualizadas: false };

      setState((s) => {
        const reg: RegistroSerie = {
          ...serie,
          id: `reg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          executado_em: new Date().toISOString(),
        };
        let next = { ...s, registros: [...s.registros, reg] };

        const sess = next.sessoes.find((x) => x.id === serie.sessao_id);
        const presc = sess?.prescricoes.find((p) => p.id === serie.prescricao_id);
        const ex =
          next.exercicios.find((e) => e.id === serie.exercicio_id) ??
          next.exercicios.find((e) => e.id === presc?.exercicio_id);

        // Âncora de aquecimento → recalcula sugestões das séries restantes
        // ancorar=false: o logger já pré-preenche o aquecimento com a carga de aquecimento (60%),
        // então ela não pode virar a carga de trabalho do dia.
        if (serie.tipo_serie === "aquecimento" && opts?.ancorar !== false) {
          if (presc && ex) {
            const ancora = ancorarCargaDeAquecimento({
              cargaKg: serie.carga_kg,
              tecnica: presc.tecnica,
              grupo: ex.grupo_primario,
              prescricoesPendentes: presc,
            });
            result = {
              cargas_atualizadas: true,
              trabalho_kg: ancora.trabalho_kg,
              back_off_kg: ancora.back_off_kg,
            };
            next = {
              ...next,
              sessoes: next.sessoes.map((sessao) =>
                sessao.id !== serie.sessao_id
                  ? sessao
                  : {
                      ...sessao,
                      prescricoes: sessao.prescricoes.map((p) =>
                        p.id === presc.id ? ancora.prescricao : p,
                      ),
                      ancoras_sessao: [
                        ...(sessao.ancoras_sessao ?? []).filter(
                          (a) => a.exercicio_id !== presc.exercicio_id,
                        ),
                        {
                          exercicio_id: presc.exercicio_id,
                          trabalho_kg: ancora.trabalho_kg,
                        },
                      ],
                    },
              ),
              estados: next.estados.map((est) =>
                est.exercicio_id !== presc.exercicio_id
                  ? est
                  : {
                      ...est,
                      carga_atual_kg: ancora.trabalho_kg,
                      alvo_proxima_sessao: {
                        ...est.alvo_proxima_sessao,
                        carga_kg: ancora.trabalho_kg,
                      },
                      origem_carga: "usuario" as const,
                      atualizado_em: new Date().toISOString(),
                    },
              ),
            };
          }
        } else if (presc && ex) {
          // Adaptação ao vivo (trabalho/top/back_off) — só sessão atual
          const seriesAnteriores = next.registros.filter(
            (r) =>
              r.sessao_id === serie.sessao_id &&
              r.prescricao_id === serie.prescricao_id &&
              r.id !== reg.id,
          );
          const estado = next.estados.find(
            (e) => e.exercicio_id === presc.exercicio_id,
          );
          const stepKg = incrementoCargaKg(ex.grupo_primario);
          const adapt = adaptarAposSerie({
            registro: reg,
            seriesAnteriores,
            presc,
            estado,
            stepKg,
          });
          if (adapt.aplicada) {
            const prescAtualizada = aplicarAdaptacaoNaPrescricao(presc, adapt);
            result = {
              cargas_atualizadas: true,
              trabalho_kg: adapt.carga_sugerida_kg ?? prescAtualizada.carga.trabalho_kg,
              back_off_kg: null,
              adaptacao: adapt,
            };
            next = {
              ...next,
              sessoes: next.sessoes.map((sessao) =>
                sessao.id !== serie.sessao_id
                  ? sessao
                  : {
                      ...sessao,
                      prescricoes: sessao.prescricoes.map((p) =>
                        p.id === presc.id ? prescAtualizada : p,
                      ),
                    },
              ),
            };
          } else {
            result = { ...result, adaptacao: adapt };
          }
        }
        return next;
      });
      return result;
    },
    [],
  );

  const startRest = useCallback((seconds: number) => {
    setState((s) => {
      const sid = s.active_sessao_id;
      if (!sid) return s;
      return {
        ...s,
        sessoes: s.sessoes.map((sess) =>
          sess.id === sid
            ? {
                ...sess,
                rest_timer: {
                  status: "running" as const,
                  segundos_totais: seconds,
                  segundos_restantes: seconds,
                  iniciado_em: new Date().toISOString(),
                },
              }
            : sess,
        ),
      };
    });
  }, []);

  const tickRest = useCallback((seconds: number) => {
    setState((s) => {
      const sid = s.active_sessao_id;
      if (!sid) return s;
      return {
        ...s,
        sessoes: s.sessoes.map((sess) => {
          if (sess.id !== sid || !sess.rest_timer) return sess;
          const restante = Math.max(0, seconds);
          return {
            ...sess,
            rest_timer: {
              ...sess.rest_timer,
              segundos_restantes: restante,
              status: restante === 0 ? ("done" as const) : sess.rest_timer.status,
            },
          };
        }),
      };
    });
  }, []);

  const skipRest = useCallback(() => {
    setState((s) => {
      const sid = s.active_sessao_id;
      if (!sid) return s;
      return {
        ...s,
        sessoes: s.sessoes.map((sess) =>
          sess.id === sid && sess.rest_timer
            ? {
                ...sess,
                rest_timer: {
                  ...sess.rest_timer,
                  segundos_restantes: 0,
                  status: "done" as const,
                },
              }
            : sess,
        ),
      };
    });
  }, []);

  const addRest = useCallback((seconds: number) => {
    setState((s) => {
      const sid = s.active_sessao_id;
      if (!sid) return s;
      return {
        ...s,
        sessoes: s.sessoes.map((sess) => {
          if (sess.id !== sid || !sess.rest_timer) return sess;
          const next = sess.rest_timer.segundos_restantes + seconds;
          return {
            ...sess,
            rest_timer: {
              ...sess.rest_timer,
              segundos_restantes: next,
              segundos_totais: Math.max(sess.rest_timer.segundos_totais, next),
              status: "running" as const,
            },
          };
        }),
      };
    });
  }, []);

  const finishSession = useCallback((): DecisaoProgressao[] => {
    let decisoes: DecisaoProgressao[] = [];
    setState((s) => {
      const sid = s.active_sessao_id;
      const r = concluirSessao(s, { gravarSnapshot: true });
      decisoes = r.decisoes;
      if (!sid) return r.state;
      // O que ainda falta na semana, por músculo, e em quais treinos da semana entra (só para mostrar).
      const hoje = hojeIsoSaoPaulo();
      // Escolhas automáticas da semana são refeitas; a do usuário fica.
      const base = semAutomaticas(r.state, hoje);
      const geradas = faltaAoEncerrar(base, sid, hoje, ehSemanaDeload(mesocicloEfetivo(r.state, hoje)), { semBloco: true });
      // Para cada músculo que falta, o app já deixa escolhida a forma recomendada de compensar.
      const comEscolhas = escolherAutomaticamente(base, geradas, hoje, sid, new Date().toISOString());
      return {
        ...comEscolhas,
        sessoes: comEscolhas.sessoes.map((x) =>
          x.id === sid
            ? {
                ...x,
                // Reposição feita hoje não vira base do treino (ele se repete toda semana).
                prescricoes: semReposicao(x.prescricoes),
                reposicoes_geradas: geradas.length ? geradas : undefined,
              }
            : x,
        ),
      };
    });
    return decisoes;
  }, []);

  const updatePerfilAndRemount = useCallback(
    async (partial: Partial<Perfil>, opts?: { skipLlm?: boolean }) => {
      // Snapshot current for merge
      let snapshot = state;
      setState((s) => {
        snapshot = s;
        return s;
      });
      const base = snapshot.perfil ?? seedState.perfil!;
      // Never silently clear a PAR-Q "sim" block via remount patch
      const perfil: Perfil = {
        ...base,
        ...partial,
        // Preserve PAR-Q gate fields unless explicitly re-answered
        parq_liberado:
          partial.parq_respostas != null
            ? partial.parq_liberado ?? base.parq_liberado
            : base.parq_liberado,
        parq_respondido_em:
          partial.parq_respostas != null
            ? partial.parq_respondido_em ?? base.parq_respondido_em
            : base.parq_respondido_em,
        parq_respostas:
          partial.parq_respostas != null
            ? partial.parq_respostas
            : base.parq_respostas,
        onboarding_concluido: true,
      };

      if (parqBloqueiaPrescricao(perfil)) {
        setState((s) => ({
          ...s,
          perfil: { ...perfil, onboarding_concluido: false, parq_liberado: false },
        }));
        return { ok: false, fonte: "motor" as const, error: PARQ_BLOQUEIO_MSG };
      }

      const catalog =
        snapshot.exercicios.length > 0
          ? snapshot.exercicios
          : CATALOG_EXERCICIOS;
      const dataInicioPrev = snapshot.plano?.mesociclo?.data_inicio ?? null;

      // Try authenticated API (LLM path); fall back to local motor
      try {
        const res = await fetch("/api/plan/remount", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            perfil: partial,
            perfil_base: perfil,
            estados: snapshot.estados,
            // Janela recente: suficiente para memória/tendência e payload enxuto.
            registros: snapshot.registros.slice(-1200),
            skip_llm: opts?.skipLlm ?? false,
          }),
        });
        if (res.ok) {
          const body = (await res.json()) as {
            plano: typeof snapshot.plano;
            sessoes: typeof snapshot.sessoes;
            estados: typeof snapshot.estados;
            volumes_semanais: typeof snapshot.volumes_semanais;
            fonte: "motor" | "motor+llm";
            perfil: Perfil;
          };
          let plano = body.plano!;
          let sessoes = body.sessoes;
          if (dataInicioPrev && plano) {
            plano = {
              ...plano,
              mesociclo: { ...plano.mesociclo, data_inicio: dataInicioPrev },
            };
            sessoes = agendarSessoes(sessoes, plano, dataInicioPrev);
          }
          setState((s) => ({
            ...s,
            perfil: body.perfil ?? perfil,
            plano,
            sessoes,
            estados: body.estados,
            volumes_semanais:
              body.volumes_semanais?.length
                ? body.volumes_semanais
                : s.volumes_semanais,
            active_sessao_id: null,
            logger_prescricao_id: null,
            exercicios: catalog,
          }));
          return { ok: true, fonte: body.fonte };
        }
        if (res.status === 403) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          return {
            ok: false,
            fonte: "motor" as const,
            error: err.error ?? PARQ_BLOQUEIO_MSG,
          };
        }
        // Non-ok / unauthenticated → local motor
      } catch {
        /* offline */
      }

      const local = await remountPlano({
        perfil,
        catalog,
        estadosAnteriores: snapshot.estados,
        registros: snapshot.registros,
        skipLlm: true,
      });
      let plano = local.plano;
      let sessoes = local.sessoes;
      if (dataInicioPrev) {
        plano = {
          ...plano,
          mesociclo: { ...plano.mesociclo, data_inicio: dataInicioPrev },
        };
        sessoes = agendarSessoes(sessoes, plano, dataInicioPrev);
      }
      setState((s) => ({
        ...s,
        perfil,
        plano,
        sessoes,
        estados: local.estados,
        volumes_semanais:
          local.volumes_semanais.length
            ? local.volumes_semanais
            : s.volumes_semanais,
        active_sessao_id: null,
        logger_prescricao_id: null,
        exercicios: catalog,
      }));
      return { ok: true, fonte: local.fonte };
    },
    [state],
  );

  const setDataInicio = useCallback((isoDate: string) => {
    setState((s) => {
      if (!s.plano) return s;
      const plano = {
        ...s.plano,
        mesociclo: { ...s.plano.mesociclo, data_inicio: isoDate },
      };
      const sessoes = agendarSessoes(s.sessoes, plano, isoDate);
      return { ...s, plano, sessoes };
    });
  }, []);

  const trocarTreinoDeHoje = useCallback((paraId: string, opts?: { descartar?: string[] }) => {
    const r = trocarTreinoHoje(state, paraId, hojeIsoSaoPaulo(), opts);
    if (!r.ok) return { ok: false, motivo: r.motivo };
    setState(r.state);
    return { ok: true, saiu: r.saiu, desmarcados: r.desmarcados, feitosHoje: r.feitosHoje, seriesApagadas: r.seriesApagadas };
  }, [state]);

  const recomecarTreino = useCallback((sessaoId: string) => {
    const r = recomecarTreinoHoje(state, sessaoId, hojeIsoSaoPaulo());
    if (!r.ok) return { ok: false, motivo: r.motivo };
    setState(r.state);
    return { ok: true, seriesApagadas: r.seriesApagadas };
  }, [state]);

  const escolherCompensacao = useCallback((grupo: GrupoMuscular, opcao: OpcaoCompensacao) => {
    setState((s) => comCompensacao(s, compensacaoDaOpcao(opcao, grupo, hojeIsoSaoPaulo(), false, new Date().toISOString())));
  }, []);

  const markCalendario = useCallback(
    (sessaoId: string | null, action: AcaoDia, dataDia: string, escolhido?: string | null) => {
      setState((s) => marcarDia(s, agendaEfetiva(s, hojeIsoSaoPaulo()).sessoes, dataDia, sessaoId, action, escolhido));
    },
    [],
  );

  const limparDiaCalendario = useCallback((data: string, sessaoId: string | null) => {
    const r = limparDia(state, data, sessaoId);
    if (!r.ok) return { ok: false, motivo: r.motivo };
    setState(r.state);
    return { ok: true, tirado: r.tirado };
  }, [state]);

  const desfazerLimpezaDia = useCallback((data: string) => {
    setState((s) => desfazerLimpeza(s, data));
  }, []);

  const registrarFeitoDia = useCallback((data: string, sessaoIdDoDia: string | null, escolhido: string) => {
    setState((s) => {
      const hoje = hojeIsoSaoPaulo();
      return registrarFeitoNoDia(s, agendaEfetiva(s, hoje).sessoes, data, sessaoIdDoDia, escolhido, hoje);
    });
  }, []);

  const desmarcarFeitoDia = useCallback((sessaoId: string) => {
    setState((s) => desmarcarFeito(s, sessaoId));
  }, []);

  const trocarExercicio = useCallback((deId: string, paraId: string) => {
    const next = aplicarTroca(state, deId, paraId);
    if (!next) return false;
    setState(next);
    return true;
  }, [state]);

  const dispensarTrocaSugerida = useCallback((deId: string, paraId: string) => {
    setState((s) => dispensarTroca(s, deId, paraId));
  }, []);

  const editarSessao = useCallback((r: Rascunho) => {
    const res = aplicarEdicao(state, r);
    if (!res.ok) return { ok: false, erro: res.erro };
    setState(res.state);
    return { ok: true };
  }, [state]);

  const desfazerEdicaoSessao = useCallback((sessaoId: string) => {
    const res = desfazerEdicao(state, sessaoId);
    if (!res.ok) return { ok: false, erro: res.erro };
    setState(res.state);
    return { ok: true };
  }, [state]);

  const corrigirSessaoConcluida = useCallback((r: RascunhoCorrecao) => {
    const res = aplicarCorrecao(state, r);
    if (!res.ok) return { ok: false, erro: res.erro };
    if (res.state !== state) setState(res.state);
    return { ok: true, avisos: res.avisos };
  }, [state]);

  const desfazerCorrecaoSessao = useCallback((sessaoId: string) => {
    const res = desfazerCorrecao(state, sessaoId);
    if (!res.ok) return { ok: false, erro: res.erro };
    setState(res.state);
    return { ok: true };
  }, [state]);

  const voltarSessaoAoCoach = useCallback((sessaoId: string) => {
    const res = voltarAoCoach(state, sessaoId);
    if (!res.ok) return { ok: false, erro: res.erro };
    setState(res.state);
    return { ok: true };
  }, [state]);

  const editarAoVivo = useCallback((r: RascunhoAoVivo) => {
    const res = aplicarEdicaoAoVivo(state, r);
    if (!res.ok) return { ok: false as const, erro: res.erro };
    setState(res.state);
    return { ok: true as const, removidas: res.montagem.removidas, linhas: res.montagem.linhas };
  }, [state]);

  const desfazerAoVivo = useCallback(() => {
    const res = desfazerEdicaoAoVivo(state);
    if (!res.ok) return { ok: false as const, erro: res.erro };
    setState(res.state);
    return { ok: true as const };
  }, [state]);

  const resetApp = useCallback(() => {
    setState(resetState());
  }, []);

  const importarDados = useCallback((novo: AppState) => {
    // Vira a versão deste aparelho; o envio ao servidor sai como qualquer mudança.
    setState(comVolumeRecalculado(corrigirDataDoTreinoNoturno(novo)));
  }, []);

  const value = useMemo(
    () => ({
      state,
      ready,
      updatePerfil,
      finishOnboarding,
      completeOnboarding,
      saveCheckin,
      registrarFeedbackMusculo,
      responderLeituraDia,
      addCardio,
      removeCardio,
      startSession,
      setLoggerPrescricao,
      logSerie,
      startRest,
      tickRest,
      skipRest,
      addRest,
      finishSession,
      resetApp,
      importarDados,
      updatePerfilAndRemount,
      setDataInicio,
      markCalendario,
      trocarTreinoDeHoje,
      recomecarTreino,
      escolherCompensacao,
      syncErro,
      limparDiaCalendario,
      desfazerLimpezaDia,
      registrarFeitoDia,
      desmarcarFeitoDia,
      trocarExercicio,
      dispensarTrocaSugerida,
      editarSessao,
      desfazerEdicaoSessao,
      corrigirSessaoConcluida,
      desfazerCorrecaoSessao,
      voltarSessaoAoCoach,
      editarAoVivo,
      desfazerAoVivo,
    }),
    [
      state,
      ready,
      updatePerfil,
      finishOnboarding,
      completeOnboarding,
      saveCheckin,
      registrarFeedbackMusculo,
      responderLeituraDia,
      addCardio,
      removeCardio,
      startSession,
      setLoggerPrescricao,
      logSerie,
      startRest,
      tickRest,
      skipRest,
      addRest,
      finishSession,
      resetApp,
      importarDados,
      updatePerfilAndRemount,
      setDataInicio,
      markCalendario,
      trocarTreinoDeHoje,
      recomecarTreino,
      escolherCompensacao,
      syncErro,
      limparDiaCalendario,
      desfazerLimpezaDia,
      registrarFeitoDia,
      desmarcarFeitoDia,
      trocarExercicio,
      dispensarTrocaSugerida,
      editarSessao,
      desfazerEdicaoSessao,
      corrigirSessaoConcluida,
      desfazerCorrecaoSessao,
      voltarSessaoAoCoach,
      editarAoVivo,
      desfazerAoVivo,
    ],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

/** Igual a useApp, mas devolve null fora do AppProvider (componentes visuais reaproveitados). */
export function useAppOpcional() {
  return useContext(AppCtx);
}

export function useApp() {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error("useApp fora de AppProvider");
  return ctx;
}
