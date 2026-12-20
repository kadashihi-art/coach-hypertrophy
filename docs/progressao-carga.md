# Quando a carga sobe (12/2026)

Código: `src/lib/engine/progression.ts` (R1–R12). Smoke: `smoke:progressao-forca`, além de `smoke:engine`, `smoke:subida` e `smoke:plato`.

## O problema
Num histórico real de 157 sessões, o motor não subiu a carga nenhuma vez pela dupla progressão. As causas foram três:
1. **Faixa larga (6–12) + regra rígida.** Subir exigia todas as séries no topo (12) com RIR ≥ alvo. Quem fica em 8–10 reps com RIR 1–2 nunca chegava lá (ex.: leg press 140 × 10 @ RIR 2, seis treinos seguidos).
2. **Topo da faixa com RIR abaixo do alvo** (ex.: 30 × 12 @ RIR 0) caía em R3, "manter e checar fadiga", indefinidamente.
3. **R10 (volume do grupo baixo) devolvia "manter carga"** antes da progressão. Volume é assunto de séries, não de carga.

## O que mudou
Segurança, deload e platô continuam antes de tudo, na mesma ordem: R7, R12, R9, R6, R5, R11.

- **R1 pela força.** Calcula o e1RM com RIR (Epley com reps + RIR) de cada série e tira a média; as séries finais, cansadas, puxam a média pra baixo.
  - Se a carga de cima sai com pelo menos piso + 1 reps no RIR alvo, sobe um degrau sem esperar o topo.
  - Em carga alta o degrau é pequeno perto da força, então sobe antes. Em carga leve, onde o degrau pesa mais, a regra pede reps perto do topo.
  - Ex.: 140 × 10/10 @ 2 na faixa 6–12 → 145 kg (~8 reps no RIR 2).
  - Ex.: 60 × 12/11/10 @ 2/2/1 na faixa 8–12 → mantém, porque a última série não caberia.
- **R1 no topo com RIR baixo.** Todas as séries no topo, mesmo com RIR abaixo do alvo, sobe um degrau só, nunca dois. Só sobe se o salto couber (`subidaCabe`).
- **R8 (top set/back-off)** usa a mesma subida pela força sobre o top set.
- **R10** não trava mais a carga. Se a carga sobe ou cai, essa decisão vale e o aviso de volume vai junto no texto. Se a carga mantém, R10 continua como antes. O alerta de volume (`alertas-volume.ts`) não muda.
- **Texto de manter.** R2 e R3 dizem o que falta: "Sobe pra 47,5 kg quando fizer 10 reps com RIR 2". Com degrau grande em carga leve: "2,5 kg é um salto grande em 6 kg: sobe quando passar de 15 reps".

O que não mudou:
- Dor (R7) e falha (R4) mandam.
- Calibração da 1ª sessão (R12), deload programado (R6) e platô (R5).
- Limite de salto relativo (10%) e "2 degraus só com muita sobra e RIR OK".
- Só o motor define kg/reps/RIR.

## Por que é seguro
- Progredir carga ou reps dá hipertrofia parecida. O que trava o resultado é ficar parado na mesma carga e nas mesmas reps.
- A conta usa o RIR que a própria pessoa marcou, já corrigido pela queda de reps (`rirPelaQueda`). A carga nova tem que caber na faixa com o RIR alvo e 1 rep de folga.
- Se a pessoa não aguenta a carga nova, R2, R3 e R4 seguram ou reduzem na sessão seguinte.
