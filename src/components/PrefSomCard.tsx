"use client";
/** Você → Sons e vibração. Preferência por aparelho (localStorage), vale na hora. */
import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import { destravarAudio, EVENTO_PREF_SOM, prefSomAtual, salvarPrefSom, tocar } from "@/lib/som/motor";
import { PREF_SOM_PADRAO, type PrefSom, type VolumeSom } from "@/lib/som/preferencias";

function Interruptor({ label, desc, on, onChange, testid }: { label: string; desc?: string; on: boolean; onChange: (v: boolean) => void; testid: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-testid={testid}
      onClick={() => onChange(!on)}
      className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-border px-1 py-3 text-left text-sm last:border-b-0"
    >
      <span className="min-w-0">
        <span className="block">{label}</span>
        {desc ? <span className="block text-[11px] text-muted">{desc}</span> : null}
      </span>
      <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-ink-800"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-ink-950 transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

const VOLUMES: Array<{ v: VolumeSom; t: string }> = [
  { v: "baixo", t: "Baixo" },
  { v: "medio", t: "Médio" },
  { v: "alto", t: "Alto" },
];

export function PrefSomCard() {
  const [p, setP] = useState<PrefSom>(PREF_SOM_PADRAO);
  useEffect(() => {
    const ler = () => setP(prefSomAtual());
    ler();
    window.addEventListener(EVENTO_PREF_SOM, ler);
    return () => window.removeEventListener(EVENTO_PREF_SOM, ler);
  }, []);
  const mudar = (x: Partial<PrefSom>) => {
    const n = { ...p, ...x };
    setP(n);
    salvarPrefSom(n);
  };
  const ouvir = (s: "teste_contagem" | "teste_fim") => {
    destravarAudio();
    // Dá um instante pro áudio retomar antes de tocar (iOS).
    window.setTimeout(() => tocar(s), 60);
  };
  return (
    <div data-testid="pref-som"><Card className="mb-4 !py-1">
      <Interruptor testid="som-ativo" label="Sons" desc="Cronômetro, série concluída e fim do treino" on={p.ativo} onChange={(v) => mudar({ ativo: v })} />
      {p.ativo ? (
        <>
          <div className="flex min-h-12 items-center justify-between gap-3 border-b border-border px-1 py-3 text-sm">
            <span>Volume</span>
            <span className="flex gap-1.5">
              {VOLUMES.map((x) => (
                <button
                  key={x.v}
                  type="button"
                  aria-pressed={p.volume === x.v}
                  data-testid={`som-volume-${x.v}`}
                  onClick={() => {
                    mudar({ volume: x.v });
                    ouvir("teste_fim");
                  }}
                  className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${p.volume === x.v ? "border-accent text-accent" : "border-border text-muted"}`}
                >
                  {x.t}
                </button>
              ))}
            </span>
          </div>
          <Interruptor testid="som-contagem" label="Contagem no descanso" desc="Aviso aos 10 s e bipes no 3, 2, 1" on={p.contagem} onChange={(v) => mudar({ contagem: v })} />
          <Interruptor testid="som-treino" label="Sons da série e do fim do treino" on={p.sons_treino} onChange={(v) => mudar({ sons_treino: v })} />
        </>
      ) : null}
      <Interruptor testid="som-vibrar" label="Vibração" desc="No Android; o iPhone não deixa sites vibrarem" on={p.vibrar} onChange={(v) => mudar({ vibrar: v })} />
      {p.ativo ? (
        <div className="flex gap-2 px-1 py-3">
          <button type="button" data-testid="som-ouvir" onClick={() => ouvir(p.contagem ? "teste_contagem" : "teste_fim")} className="min-h-10 flex-1 rounded-[14px] border border-border text-sm font-semibold text-bone-50">
            Ouvir o fim do descanso
          </button>
        </div>
      ) : null}
      {p.ativo ? <p className="px-1 pb-3 text-[11px] text-muted">No iPhone, a chave de silencioso também cala os sons do app.</p> : null}
    </Card></div>
  );
}
