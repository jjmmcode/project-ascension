# Sistema RPG

## Curva de niveles (implementada en `src/features/progression/leveling.ts`)

`xpToNext(L) = redondeo a decenas de 45 · L^1.1` (curva aprobada el 23-11-2026; antes era `100 · L^1.5`,
que dejaba el nivel 60 a ~32 años y el 100 a ~117 años de entrenamiento constante).

Tiempo aproximado con una semana realista (5 sesiones + 2 de caminadora + misión ≈ 650 XP):

| Nivel | XP para subir | XP acumulada | Tiempo aprox. | Rango que habilita |
|---|---|---|---|---|
| 1 | 50 | 0 | — | E |
| 10 | 570 | 2.410 | ~1 mes | D |
| 20 | 1.210 | 10.960 | ~4 meses | C |
| 30 | 1.900 | 26.150 | ~10 meses | B |
| 45 | 2.960 | 62.030 | ~1,8 años | A |
| 60 | 4.070 | 114.150 | ~3,4 años | S |
| 75 | 5.200 | 183.050 | ~5,4 años | SS |
| 90 | 6.350 | 269.060 | ~8 años | SSS |
| 100 | — | 336.080 | ~10 años | SSS+ |

El nivel mide constancia; la fuerza real la miden los exámenes de rango (más abajo).

## Recompensas base (configurables en `settings`, Etapa 5)

| Acción | XP | Tope diario |
|---|---|---|
| Entrenamiento completado (≥ 3 series marcadas como hechas) | 100 | 1 por día (el 2.º del día se guarda, sin XP) |
| Sobrecarga progresiva: ejercicio que mejora frente a la última vez (más peso o más reps; Plotkin et al. 2022). También cuenta sumar más reps en las mismas series sin bajar el peso, aunque una serie suelta baje (12-9-8-7 → 11-11-10-10) | 10 por ejercicio | 50 por día |
| Récord personal: mejor serie de siempre en un ejercicio (más carga, o igual carga con más reps; sin 1RM estimado) | 15 por ejercicio | 45 por día |
| Registrar comida | 10 | 4 por día |
| Objetivo de hidratación alcanzado | 20 | 1 por día |
| Registro de progreso semanal (peso o cintura) | 50 | 1 por semana |
| Descanso planificado respetado | 30 | Solo en días marcados como descanso |

## Reglas de bienestar

- No hay XP por bajar de peso ni por la magnitud del cambio.
- No hay XP extra por entrenar por encima del plan semanal. Un séptimo entreno no da más que el cuarto.
- No registrar comidas no penaliza. Las rachas toleran días de descanso planificados y un "día de gracia" semanal.
- Los días marcados como enfermedad o pausa congelan rachas sin restar nada.

## Estadísticas del personaje (índices ficticios 0–100, Etapa 5)

| Stat | Fórmula (transparente) | Representa |
|---|---|---|
| STR | Progreso relativo de tu mejor e1RM o reps por ejercicio frente a tu propia línea base | Tendencia de fuerza, **no** fuerza absoluta |
| END | Minutos de cardio y series totales de las últimas 4 semanas, frente a tu objetivo | Volumen de trabajo |
| CON | % de sesiones planificadas completadas en 4 semanas | Constancia |
| MOB | Sesiones de movilidad registradas en 4 semanas | Hábito de movilidad |
| REC | Descansos planificados respetados y RPE medio de sesión | Gestión de la recuperación |

Cada stat se muestra con la etiqueta **"índice del juego"** y un botón *¿Cómo se calcula?*. Ninguna se deriva de la XP.

## Rangos y examen de rango (20-11-2026)
Nueve rangos: E (1), D (10), C (20), B (30), A (45), S (60), SS (75), SSS (90), SSS+ (100) — nivel mínimo entre
paréntesis. Además del nivel, cada rango exige un examen de fuerza sobre 11 músculos, **de su misma letra o superior**
(tabla aprobada el 23-11-2026): D 6 en D · C 6 en C · B 6 en B · A 6 en A · S 6 en S · SS 8 en S · SSS 10 en S ·
SSS+ los 11 en S. Los ranks musculares siguen los niveles de fuerza estándar: D principiante, C novato,
B intermedio (más fuerte que el 50 %), A avanzado (80 %), S élite (95 %).
El examen se aprueba solo al cumplirse (+200 XP, una vez) y el rango aprobado se guarda (`rank.passed`): no baja
aunque los músculos pierdan rank; solo se pierde por inactividad (ver PENANCE.md). Código: `features/progression/exams.ts`, `services/progression.ts`.

## Misión secundaria semanal
Cada semana ISO se fija el músculo con menor rank de fuerza (sin datos = más débil). Meta: 10 series de ese
músculo antes del domingo; +50 XP una vez por semana, entregados al terminar la sesión que la cumple.


## VIT · Vitalidad (Fase 3)

Se gana con la nutrición leída de Fitia vía Health Connect: días con la proteína cumplida (≥90 %), días con las kcal a ±10 % de la meta, semanas constantes, semanas con ≥4 pesajes e InBody mensual. Se pierde tras 6 semanas sin registrar comida. Detalle en [NUTRITION.md](NUTRITION.md).

## Cumplimiento del objetivo (sin XP propio)

- Cada serie hecha se marca **✅ cumplida** (llega a las reps objetivo) o **🎯 casi** (a 1–2 reps): terminar a 1–2 reps del fallo da hipertrofia similar a llegar al fallo (Refalo et al., 2024).
- Por ejercicio: **% del objetivo** (series × reps) frente a la última vez. Las reps de más cuentan (el % puede pasar de 100). A mitad del ejercicio solo se comparan las series hechas contra las mismas de la última vez.
- Si las reps caen 4 o más de la primera a la última serie, se sugiere descansar 2–3 min en ese ejercicio (con 1 min las reps caen más; Senna et al., 2011).
- No da XP aparte: premiaría estancarse, y cuando el % sube con el mismo peso ya cuenta como sobrecarga.
- Se descartaron el método escalera / pirámide / rest-pause como función: con el volumen igualado no dan más hipertrofia (Angleri et al., 2017; Davies et al., 2021).

## Series con distinto peso: fuerza estimada

- Si una serie lleva **menos peso** que la última vez, se compara con la fuerza estimada (Epley: peso × (1 + reps/30)): sube más de 2 % → progreso; ±2 % → igual; menos → bajada. Más peso sigue contando siempre como progreso (inicio de la doble progresión).
- Las fórmulas son más precisas con menos de 10 reps (Mayhew et al., 2008), por eso solo se usan para comparar pesos distintos y en el gráfico; los récords siguen con números reales.
- Gráfico de cada ejercicio: **Fuerza estimada** (por defecto), **Volumen** (series × reps × peso) o **Peso máx.**
- La comparación con hace 4 semanas muestra la fuerza estimada y solo muestra el volumen cuando el ejercicio está terminado.

## Calidad de la serie (técnica)

- Al marcar una serie, un toque opcional: **🟢 Limpia** (buena técnica, 2+ reps en reserva), **🟡 Al límite** (0–1 reps en reserva) o **🔴 Forzada** (técnica perdida: impulso o recorrido incompleto). Basado en la escala RIR (Zourdos et al., 2016; Helms et al., 2016), simplificada porque estimar las reps en reserva tiene error de ~1 rep (Halperin et al., 2022).
- Las **forzadas no cuentan** para la sobrecarga, el objetivo de reps, los récords, la fuerza estimada ni para subir de peso.
- Si la mitad o más de las series de la última vez salieron forzadas, la sugerencia propone **bajar ~10 %** (redondeado al salto del equipo) y buscar reps controladas.
- **Peso de trabajo**: el mayor peso de tus últimas 3 sesiones con una serie no forzada que llegó al menos a objetivo − 2 reps.
