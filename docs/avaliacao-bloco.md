# Bloco por treinos feitos e avaliação do bloco

## O bloco conta treinos, não semanas do calendário
Um bloco de 6 semanas num plano de N dias é **6 × N treinos**. A semana do bloco avança com treino feito:
`semana = min(semana do calendário, ⌊feitos ÷ N⌋ + 1)`.

- **Treino feito** = um (treino do plano, dia) com séries registradas (reps > 0, sem aquecimento/preparatória) ou marcado feito no calendário (`src/lib/plan/treinos-feitos.ts`).
- **Faltou** = o calendário já pedia e não foi feito. Faltas **não contam** no bloco: ficam por fazer, e a agenda continua projetando esses treinos nas semanas seguintes (`agenda-semanal.ts` desloca as fases pelo atraso).
- A semana nunca passa à frente do calendário: treinar a mais numa semana não adianta o bloco.
- A semana leve (deload) começa quando os treinos das 5 primeiras semanas foram feitos, e o bloco só termina depois dos treinos dela.

Código: `progressoDoBloco` e `semanaDoBloco` em `src/lib/plan/mesociclo.ts`; `fecharBloco` usa a semana em que caiu o primeiro treino da semana leve. O Plano mostra "X de Y treinos feitos · faltam Z".

## Avaliação do bloco
`src/lib/inteligencia/avaliacao-bloco.ts` (`avaliarBloco`), determinística e só leitura. Aparece como prévia na última semana e completa quando o bloco termina, no cartão de fim de bloco em `/hoje`.

| Parte | Como mede |
|---|---|
| Frequência | Treinos feitos ÷ planejados e quantas semanas de calendário o bloco levou. Média ≥ 90% do plano = ótima, ≥ 75% = boa, abaixo = baixa. |
| Força | e1RM (Epley, reps + RIR até 3) por sessão em cada exercício do plano, média das 2 primeiras × 2 últimas sessões (ignora a 1ª, de calibração, com 4+ sessões). Mediana entre exercícios, ritmo por semana, destaques (≥ 3%), parados (≤ 0,5% com 4+ sessões) e quantas vezes a carga usada subiu. |
| Execução | % das séries até a falha (RIR 0) e com 4+ reps sobrando. |
| Recuperação | Séries com dor e músculos com dor frequente (`fecharBloco`). |
| Nível | `avaliarNivel` (docs/reavaliacao-nivel.md), ignorando o "Agora não" do cartão do dia. |

**Próximos passos**, em ordem de impacto: frequência (sugere um plano de dias que caiba na rotina), mudança de nível, volume por músculo (±2 séries), trocar exercícios parados, ajuste de proximidade da falha, e manter/ajustar conforme a força.

Nada muda sozinho. Em **Confirmar e começar o novo bloco** o plano é remontado com o ajuste de volume e, se a caixa estiver marcada, com o nível novo (`experiencia`, `nivel_mudado_em`). As cargas continuam de onde pararam.

Base: Schoenfeld et al. 2017 (volume semanal), Refalo et al. 2023 (proximidade da falha), Rippetoe & Kilgore (classificação de nível pela velocidade de adaptação).

`npm run smoke:avaliacao-bloco`: bloco em dia fecha e sugere subir; faltas não contam e o bloco fecha depois; frequência baixa vira o 1º passo; exercício parado e falha demais viram passos; avaliar não grava.
