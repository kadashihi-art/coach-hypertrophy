"use client";
/**
 * Cronômetro de descanso do logger (pill sticky no rodapé).
 * Tempo vem de endAt (timestamp) persistido em localStorage — continua certo em background.
 * Som (src/lib/som/motor.ts): aviso aos 10 s, bipes 3-2-1 e sino no fim, agendados no áudio com
 * precisão; vibração junto. Fim também tem flash. Tela bloqueada: notificação via service worker
 * (Notification Triggers onde existir; senão o SW tenta agendar enquanto estiver vivo).
 */
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { agendarDescanso, cancelarDescanso, destravarAudio, instalarDestravarAudio, tocarFimAgora, EVENTO_PREF_SOM } from "@/lib/som/motor";
import {
  PASSO_AJUSTE_S,
  REST_STORAGE_KEY,
  ajustar,
  formatar,
  iniciar,
  progresso,
  pular,
  restanteSeg,
  retomar,
  serializar,
  type FaseSerie,
  type RestTimerState,
} from "@/lib/treino/rest-timer";

function semMovimento(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

async function swPost(msg: unknown) {
  try {
    if (!("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage(msg);
  } catch {
    /* ignore */
  }
}
function podeNotificar(): boolean {
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}
function agendarAviso(t: RestTimerState | null) {
  if (!t || t.pulado || !podeNotificar()) {
    void swPost({ type: "rest-cancel" });
    return;
  }
  void swPost({ type: "rest-schedule", endAt: t.endAt, title: "Descanso acabou", body: "Bora pra próxima série 💪" });
}

export function useRestTimer() {
  const [timer, setTimer] = useState<RestTimerState | null>(null);
  const [agora, setAgora] = useState(0);
  const avisado = useRef<number | null>(null);

  // Retoma do localStorage ao montar / voltar pro app
  useEffect(() => {
    const ler = () => {
      setTimer(retomar(localStorage.getItem(REST_STORAGE_KEY)));
      setAgora(Date.now());
    };
    ler();
    const onVis = () => document.visibilityState === "visible" && ler();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const salvar = useCallback((t: RestTimerState | null) => {
    const raw = serializar(t);
    if (raw) localStorage.setItem(REST_STORAGE_KEY, raw);
    else localStorage.removeItem(REST_STORAGE_KEY);
    setTimer(t);
    setAgora(Date.now());
    agendarAviso(t);
  }, []);

  const ativo = !!timer && !timer.pulado && timer.endAt > agora;
  useEffect(() => {
    if (!timer || timer.pulado) return;
    const id = window.setInterval(() => setAgora(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [timer]);

  // Avisos sonoros agendados pro descanso atual; refaz ao mudar o tempo, ao voltar pro app
  // (o áudio pode ter sido suspenso) e ao mudar as preferências de som.
  const agendadoPara = useRef<number | null>(null);
  const [versaoSom, setVersaoSom] = useState(0);
  useEffect(() => {
    instalarDestravarAudio();
    const refazer = () => setVersaoSom((v) => v + 1);
    const onVis = () => document.visibilityState === "visible" && refazer();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener(EVENTO_PREF_SOM, refazer);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener(EVENTO_PREF_SOM, refazer);
    };
  }, []);
  useEffect(() => {
    if (!timer || timer.pulado || timer.endAt <= Date.now()) {
      cancelarDescanso();
      agendadoPara.current = null;
      return;
    }
    agendadoPara.current = agendarDescanso(timer.endAt, timer.totalMs / 1000) ? timer.endAt : null;
  }, [timer, versaoSom]);
  useEffect(() => () => cancelarDescanso(), []);

  // Fim natural sem som agendado (áudio ainda travado): toca o fim na hora, uma vez por endAt.
  useEffect(() => {
    if (!timer || timer.pulado || timer.endAt > agora || avisado.current === timer.endAt) return;
    avisado.current = timer.endAt;
    if (agendadoPara.current === timer.endAt) return;
    if (agora - timer.endAt < 5000) tocarFimAgora();
  }, [timer, agora]);

  return {
    timer,
    agora,
    ativo,
    iniciar: (seg: number, fase: FaseSerie) => {
      destravarAudio();
      avisado.current = null;
      salvar(iniciar(seg, fase));
    },
    mais: () => timer && salvar(ajustar(timer, PASSO_AJUSTE_S)),
    menos: () => timer && salvar(ajustar(timer, -PASSO_AJUSTE_S)),
    pular: () => timer && salvar(pular(timer)),
    fechar: () => salvar(null),
  };
}

export function RestTimerPill({ rt, compacto = false }: { rt: ReturnType<typeof useRestTimer>; compacto?: boolean }) {
  const { timer, agora } = rt;
  const [perm, setPerm] = useState<NotificationPermission | "indisponivel">("indisponivel");
  useEffect(() => {
    const id = requestAnimationFrame(() => setPerm(typeof Notification === "undefined" ? "indisponivel" : Notification.permission));
    return () => cancelAnimationFrame(id);
  }, []);
  if (!timer) return null;
  const seg = restanteSeg(timer, agora);
  const fim = seg === 0;
  const reta = !fim && seg <= 5;
  const p = progresso(timer, agora);
  const rm = semMovimento();
  const cls = ["rt-pill", compacto ? "rt-compacto" : "", fim ? "rt-fim" : "", reta ? "rt-reta" : "", rm ? "rt-rm" : ""].join(" ");
  // portal no body: ancestrais com transform (motion-fade-up) quebram position:fixed
  return (
    <>
      <div aria-hidden className="rt-spacer" />
      {createPortal(
      <div className={cls} role="timer" aria-live={fim || reta ? "assertive" : "off"} aria-label={fim ? "Descanso acabou" : `Descanso: faltam ${seg} segundos`}>
        {fim && !rm ? <span key={timer.endAt} aria-hidden className="rt-burst" /> : null}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold text-muted">{fim ? (timer.pulado ? "Descanso encerrado" : "Descanso acabou — bora!") : timer.rotulo}</p>
            <p key={reta ? seg : "t"} className="rt-tempo num">{fim ? "0:00" : formatar(seg)}</p>
          </div>
          {fim ? (
            <button type="button" onClick={rt.fechar} className="rt-btn rt-btn-main">Ok</button>
          ) : (
            <div className="flex gap-1.5">
              <button type="button" onClick={rt.menos} className="rt-btn" aria-label="Tirar 15 segundos">−15s</button>
              <button type="button" onClick={rt.mais} className="rt-btn" aria-label="Somar 15 segundos">+15s</button>
              <button type="button" onClick={rt.pular} className="rt-btn rt-btn-main">Pular</button>
            </div>
          )}
        </div>
        <div className="rt-track" aria-hidden>
          <div className="rt-fill" style={{ "--rt-p": p } as CSSProperties} />
        </div>
        {perm === "default" && !fim ? (
          <button
            type="button"
            className="mt-1.5 text-[11px] font-semibold text-accent underline-offset-2 hover:underline"
            onClick={async () => {
              try {
                const r = await Notification.requestPermission();
                setPerm(r);
                if (r === "granted") agendarAviso(timer);
              } catch {
                /* ignore */
              }
            }}
          >
            Me avisar mesmo com a tela bloqueada
          </button>
        ) : null}
      </div>
      , document.body)}
    </>
  );
}
