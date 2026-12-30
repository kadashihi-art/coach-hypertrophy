# Sons e vibração

Tudo sintetizado com Web Audio em `src/lib/som/motor.ts`: sem arquivos de áudio, sem licença e funciona offline.

## Cronômetro de descanso
| Momento | Som | Vibração (Android) |
|---|---|---|
| Faltam 10 s (descanso ≥ 30 s) | dois toques suaves subindo (sol–dó) | curta dupla |
| 3, 2, 1 | bipe com ataque de "madeira", subindo de tom (lá, si, ré); o 1 mais forte | curta |
| Zero | arpejo de sino (dó–mi–sol–dó) duas vezes, a segunda mais longa | longa (220-90-220-90-450) |

- **Precisão:** os avisos são agendados na linha do tempo do áudio quando o descanso começa (`agendarDescanso`), não num `setInterval`. A contagem sai no ritmo certo e continua se o navegador desacelerar os timers da página.
- **Mudanças:** ±15 s, Pular e Ok cancelam e reagendam. Ao voltar pro app, o agendamento é refeito a partir do tempo que falta, porque o sistema pode ter suspendido o áudio.
- **Fallback:** sem som agendado (áudio ainda travado), o fim toca na hora, se tiver acabado há menos de 5 s.
- **Tela bloqueada:** a notificação do service worker cuida do aviso, com vibração forte e `silent: false`.
- A agenda (`src/lib/som/agenda.ts`) é pura e testada no `smoke:sons`.

## Treino
- **Série concluída:** um "pop" curto. **Série dentro da meta** (reps e RIR): dois tons brilhantes.
- **Finalizar treino:** acorde subindo e um sino.

## Preferências (Você → Sons e vibração)
- Sons on/off, volume (baixo/médio/alto), contagem no descanso, sons da série/treino, vibração e um botão "Ouvir".
- Ficam no aparelho (`localStorage`, chave `coach-hypertrophy:som`), fora do plano e da nuvem.
- **Mixagem:** volume mestre → compressor → saída. O "alto" fica forte sem distorcer quando as notas se somam (pico medido de ~0,74, sem clipping).

## Limites do sistema
- **iPhone:** a chave de silencioso cala o Web Audio, e sites não podem vibrar.
- **Desbloqueio do áudio:** acontece no primeiro toque na tela (`instalarDestravarAudio`), como o iOS exige.
