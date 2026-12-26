# Escolha de exercícios por evidência de hipertrofia

Código:
- `src/lib/plan/evidencia-exercicio.ts`: estudos, nota por exercício (`MERITO`), regras de cobertura e o "por quê".
- `src/lib/plan/cobertura-exercicios.ts`: aplica a cobertura no plano gerado.
- `src/lib/plan/gerar-plano.ts`: soma a nota no ranking do slot e roda a cobertura antes do equilíbrio de volume.
- `src/lib/plan/trocar-exercicio.ts`: a troca também ranqueia pela nota e mostra a ciência.
- `src/lib/plan/qualidade-exercicio.ts`: qualidade prática (estabilidade + progressão de carga).
- `src/lib/plan/sugerir-trocas.ts`: card "Trocas que eu sugiro" no Plano.

Smoke: `smoke:selecao-exercicios`, `smoke:qualidade-exercicio`.

## Estudos (conferidos na fonte)
| Estudo | Achado usado no app |
|---|---|
| Maeo et al., 2023 (Eur J Sport Sci) | Tríceps com o braço acima da cabeça cresceu mais que com o braço ao lado do corpo, mesmo com menos carga (sobretudo a cabeça longa). |
| Maeo et al., 2021 (Med Sci Sports Exerc) | Flexora sentada: +14% no volume do posterior contra +9% na deitada, em 12 semanas. |
| Kassiano et al., 2023 (J Strength Cond Res) | Panturrilha treinada na parte alongada cresceu mais que na parte curta. |
| Pedrosa et al., 2022 (Eur J Sport Sci) | Extensora no trecho com o joelho mais dobrado deu mais hipertrofia perto do joelho. |
| Zabaleta-Korta et al., 2021 (J Sports Sci) | Agachamento e extensora fazem o quadríceps crescer em regiões diferentes; o reto femoral responde pouco só ao agachamento. |
| Chaves et al. (supino reto × inclinado) | O inclinado fez a parte de cima do peito crescer mais. |
| Int J Sports Med, 2025 (rosca inclinada × Scott) | Inclinada cresceu mais na parte de cima do braço; Scott, perto do cotovelo. |
| Plotkin et al., 2023 (Front Physiol) | Hip thrust e agachamento: glúteo parecido; o agachamento ainda fez crescer quadríceps e adutores. |
| Haugen et al., 2023 (BMC Sports Sci Med Rehabil) | Máquina e peso livre: hipertrofia parecida. |
| Kassiano et al., 2022 (J Strength Cond Res, revisão) | Variar ajuda quando cobre ângulos diferentes; trocar demais atrapalha. |
| Schoenfeld, Ogborn & Krieger, 2017 (J Sports Sci, meta-análise) | Relação gradual entre séries por semana e hipertrofia (usado em "como compensar"). |
| Schoenfeld, Grgic & Krieger, 2019 (J Sports Sci, meta-análise) | Com o volume da semana igual, a frequência muda pouco a hipertrofia (repor em outro dia vale). |
| Remmert, Pelland et al. (SportRxiv, pré-print) | Retorno decrescente quando a sessão acumula muitas séries do músculo (perto de 11 fracionadas): espalhar a reposição. |

Sem fonte conferida, o app não cita estudo: o exercício recebe só a explicação geral do tipo (composto ou isolador).

## Nota por exercício
Bônus de 0 a 12 pontos somado ao ranking do slot.
Exemplos: tríceps overhead +12, flexora sentada +12, extensora +6, rosca inclinada +6, panturrilha em pé +4, supino inclinado +3.
Efeito direto: a flexora sentada passa na frente da deitada.

## Qualidade prática (desde 12/2026, todos os níveis)
O app não fica preso ao exercício "convencional". Ranking do slot = evidência (acima)
+ 2 × qualidade + academia (+5) + histórico. A lista `prefer` do slot só define o alvo
(músculo e composto/isolador do 1º item) e desempata (até +3).

Qualidade = estabilidade + progressão de carga (faixa ≈ −4 a +5,5):
| Estabilidade | pts | Progressão de carga | pts |
| --- | --- | --- | --- |
| Máquina | 3 | Anilhas (articulada, leg press) | 2 |
| Smith / cabo | 2 | Barra / Smith | 2 |
| Peso livre com corpo apoiado (banco) | 1 | Pilha, composto | 1 |
| Peso livre | 0 | Pilha, isolador / halter, composto | 0 / 1 |
| Exige equilíbrio (agachamento livre, remada curvada, búlgaro) / elástico | −1 | Halter num isolador | −1 |
| | | Kettlebell / peso do corpo / elástico | −2 / −2 (−1 com carga extra) / −3 |

No iniciante a estabilidade positiva pesa 1,5×.
Por quê: máquina e peso livre dão hipertrofia parecida (Haugen et al., 2023); a estabilidade
não "faz crescer mais" sozinha, mas deixa a série acabar pelo músculo, perto da falha, com a
mesma execução semana a semana, e saltos de carga pequenos deixam a progressão aparecer.

Variedade: num mesmo plano, cada uso do exercício em outro treino da fase tira 2 pontos.
O treino irmão do mesmo tipo (Lower A × Lower B, Upper A × Upper B) pesa mais: o que já está
no A tira 10 pontos no B (12 no avançado, 4 no iniciante, que ganha em repetir pra aprender o
movimento). Isso vale também pros exercícios de reforço de volume. Variar o exercício entre os
treinos da semana distribui o estímulo por regiões do músculo (Zabaleta-Korta et al., 2021) e a
progressão segue em cada um. Limite: o B só varia se a alternativa perde no máximo 2 pontos de
qualidade (estabilidade + progressão); senão o mesmo exercício estável fica nos dois (ex.: hack
squat quando a outra opção de agachamento seria o goblet). As sugestões de troca também não
propõem trazer pro B o que já está no A. Repetição do mesmo treino (Upper A2) não é penalizada:
repetir ajuda a progredir.
Restrição que uma regra de cobertura evita (ex.: braço acima da cabeça com dor no ombro)
anula a evidência e tira 20 pontos.

Onde mais vale a mesma régua: troca de exercício (ranking, texto "Na prática: …" e
recomendação pela qualidade quando a nota sobe ≥ 2), bloco de compensação (`compensar.ts`) e
"Trocas que eu sugiro" (ganho ≥ 4; não mexe no que vem evoluindo ≥ 2% em 3+ sessões, nem
sugere exercício com dor recente; "Agora não" guarda o par em `trocas_dispensadas`).

## Cobertura por músculo na semana
| Regra | Pede | Como resolve |
|---|---|---|
| Tríceps | 1 exercício com o braço acima da cabeça | troca um isolador de tríceps (não aplica com dor no ombro) |
| Quadríceps | extensora | troca um composto repetido; senão acrescenta (se couber no tempo) |
| Posterior | flexora (dobrar o joelho) | troca um composto repetido; senão acrescenta (se couber no tempo) |
| Peito | supino inclinado (com 2+ exercícios de peito) | troca um supino repetido |
| Bíceps | rosca inclinada (com 2+ exercícios de bíceps) | troca uma rosca; a martelo fica por último (pega o braquial) |

- O primeiro composto de cada treino nunca é trocado.
- A troca mantém as séries. Acrescentar usa 2 séries (iniciante) ou 3, só se o treino continuar no tempo do perfil (+10%).
- Entre as opções, sai primeiro o exercício que você menos usa (histórico).
- Equipamento e restrições mandam. Sem cabo, não força o tríceps no cabo.
- Cada mudança vira uma linha na justificativa do plano, com o achado e o estudo.
- Em 45 perfis (2 a 6 dias; 45, 60 e 75 min; 3 níveis), o tempo máximo por treino ficou igual ao de antes.

## "Por quê" no app
- **Plano:** abaixo de cada exercício com vantagem específica aparece "Por quê: … (estudo)".
- **Troca de exercício:** a lista ordena pela nota, mostra "Ciência: …" e recomenda a melhor opção quando a vantagem é clara e o histórico não decide.
- **Coach:** o contexto da próxima sessão leva `por_que` de cada exercício. A conversa explica com esses estudos e não inventa outros.

O plano salvo não muda sozinho. As escolhas novas valem ao montar ou refazer o plano, sempre com confirmação.

## Catálogo por músculo e equipamento (30/11)
Todo músculo principal tem exercício direto em academia, em casa com halteres e só com peso do corpo/elástico (`smoke:planos-niveis` confere).
- Trapézio: encolhimento com barra, halteres e máquina (padrão novo `encolhimento`; grupo opcional, entra se você pedir).
- Casa (halteres): panturrilha em pé com halter, hip thrust com halter, flexora deitado com halter.
- Peso do corpo/elástico: flexão pike, elevação lateral com elástico, agachamento e afundo com peso do corpo, flexora nórdica, panturrilha no degrau, ponte de glúteo unilateral, rosca, tríceps e remada com elástico.
