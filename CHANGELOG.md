# Historial de versiones

Todo sale del historial real de Git y de GitHub Actions. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versiones [SemVer](https://semver.org/lang/es/).

- Cada versión tiene su **etiqueta** (`vX.Y.Z`) y su **Release** en GitHub.
- **Build** = ejecución del workflow «APK Android» (`.github/workflows/android-apk.yml`): instala, revisa tipos, corre las pruebas y compila el APK.
- Hasta la v0.8.0 cada build reemplazaba el APK de `apk-main`, así que esos APK ya no se conservan. Desde la v1.0.0, cada etiqueta `v*` publica su propio APK permanente.
- Builds cancelados: se reemplazaron por un push posterior (concurrencia `cancel-in-progress`) o se atascaron en la cola de GitHub.

## [1.0.1] — 2026-12-30 · Mantenimiento real seguro

Corrige una sugerencia peligrosa: con días registrados a medias y pocos pesajes en Navidad, el mantenimiento salió en 1.510 kcal y la meta sugerida en 1.130 kcal.

- Los días con menos del 60 % de la meta se marcan ⚠ y no cuentan, salvo que se confirmen.
- Si el mantenimiento queda por debajo del basal × 1,2 (Mifflin-St Jeor) o de 1.500 kcal, se muestra «Datos inconsistentes» sin sugerencia.
- La meta sugerida nunca baja de 1.500 kcal ni del basal; la confianza media o alta exige ≥3 pesajes por semana.
- Migración v14: una meta guardada por debajo de 1.500 kcal vuelve a 2.330 kcal.

## [1.0.0] — 2026-12-30 · Primera versión estable

Primera versión que se considera estable para uso diario en Android: entrenamiento, cardio, nutrición y progresión RPG completos y probados (214 pruebas automáticas).

- Versión de la app 1.0.0 (el `versionCode` sigue siendo 100 + número de build, desde `app.config.js`).
- Cada etiqueta `v*` compila y publica un APK permanente en su Release.
- `CHANGELOG.md` con todo el historial, y diagramas de arquitectura y mapa mental en `docs/DIAGRAMS.md`.

## [0.8.0] — 2026-12-29 → 2026-12-30 · Progresión de calidad

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `ba78295` | 2026-12-29 | Cumplimiento del objetivo (✅ cumplida / 🎯 casi a 1–2 reps, % vs la última vez), sobrecarga por reps en las mismas series, pista de descanso | #36 ✅ |
| `7532100` | 2026-12-30 | Las reps extra cuentan; comparación justa a mitad de sesión; fuerza estimada (Epley) al cambiar el peso; gráfico de fuerza/volumen/peso máximo | #37 ⛔ cola de GitHub |
| `032f952` | 2026-12-30 | Calidad de la serie (🟢 limpia / 🟡 al límite / 🔴 forzada): las forzadas no cuentan para progresar; sugerencia de bajar peso; peso de trabajo | #38 ✅ |

## [0.7.0] — 2026-12-21 · Fase 3: nutrición

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `af8a35f` | 2026-12-21 | Nutrición desde Health Connect (lo que escribe Fitia), mantenimiento real por balance energético, InBody mensual, atributo VIT, registro manual de respaldo | #35 ✅ |

## [0.6.0] — 2026-12-15 → 2026-12-16 · Preparar sesión y récords

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `2b842f4` | 2026-12-15 | Preparar sesión antes de entrenar, récords personales, comparación con hace 4 semanas, progreso semanal y mensual | #33 ✅ |
| `5d8399b` | 2026-12-16 | Récord: solo se marca la primera serie que lo supera | #34 ✅ |

## [0.5.0] — 2026-12-10 → 2026-12-11 · Disciplina, cardio con datos de máquina y sobrecarga

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `bb0b9be` | 2026-12-10 | Disciplina por constancia semanal; caminadora con FC, velocidad, inclinación, km y kcal de la máquina | #21 ✅ |
| `f0765cf` | 2026-12-10 | Se quita «Para Fitia»: el ejercicio no se registra en Fitia | #22 ✅ |
| `638e0a2` | 2026-12-10 | Alternativas de ejercicio y agarre con mancuerna | #23 ✅ |
| `0e1bfbb` | 2026-12-10 | Press militar en máquina (selector y Smith) | #24 ✅ |
| `cc19b9b` | 2026-12-10 | Elevaciones posteriores sentado con mancuernas | #25 ✅ |
| `f006bd5` | 2026-12-10 | Curl de muñeca sentado con brazos colgando | #26 ⛔ reemplazado |
| `422ce7c` | 2026-12-10 | Curl de muñeca de pie en dos direcciones | #27 ✅ |
| `dcff939` | 2026-12-10 | Caminadora: «agarrado de las barras» (−12 % kcal) | #28 ✅ |
| `d44bab7` | 2026-12-10 | Caminadora: editar el historial con recálculo de kcal | #29 ✅ |
| `749bf91` | 2026-12-11 | Peso muerto rumano y curl con barra: historial de lb a kg | #30 ✅ |
| `664626e` | 2026-12-11 | Sobrecarga progresiva: indicador por serie, resumen y XP | #31 ✅ |
| `a30bc7e` | 2026-12-11 | Prensa de gemelos sentado (Cybex Eagle NX) | #32 ✅ |

## [0.4.0] — 2026-12-07 · Ordenar ejercicios y kit de agarre

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `2aa1d65` | 2026-12-07 | Integra «lastre o asistencia por serie» en main | #17 ⛔ reemplazado |
| `4df2542` | 2026-12-07 | Fondos asistidos en máquina; press inclinado/declinado más fáciles de encontrar | #18 ✅ |
| `678db35` | 2026-12-07 | Ordenar ejercicios arrastrando; polea con cuerda en «mi equipamiento» | #19 ✅ |
| `fc8fe43` | 2026-12-07 | Kit de agarre: hand grip ajustable y extensión de dedos con banda | #20 ✅ |

## [0.3.0] — 2026-11-30 → 2026-12-02 · Barras, libras y core

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `eb20192` | 2026-11-30 | Ejercicios con barra: se anotan los discos y se suma la barra | #9 ✅ |
| `1e5bf68` | 2026-12-01 | Solo los press suman la barra por defecto | #10 ✅ |
| `8faf1e2` | 2026-12-01 | Curl con barra en peso total y selector de barra | #11 ✅ |
| `f518a58` | 2026-12-01 | Libras o kilos por ejercicio | #12 ✅ |
| `8cc6f9e` | 2026-12-02 | Russian twist con mancuerna | #13 ✅ |
| `439d6c3` | 2026-12-02 | Plancha con arrastre y elevación de rodillas en fondos | #14 ✅ |
| `b3484cf` | 2026-12-02 | Crunch abdominal en máquina | #15 ⛔ reemplazado |
| `26aaac8` | 2026-12-02 | Crunch con agarre arriba y ab coaster | #16 ✅ |

## [0.2.0] — 2026-11-23 → 2026-11-24 · Penitencia, exámenes y lastre

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `b95f8f0` | 2026-11-23 | Arreglo: «no such savepoint» al abrir pestañas | #3 ✅ |
| `6e2501f` | 2026-11-23 | Perder rango: emblema destrozado 7 días seguidos baja una letra | #4 ✅ |
| `1c51d9d` | 2026-11-23 | Extensión de tríceps sobre la cabeza en polea | #5 ✅ |
| `9fd639b` | 2026-11-23 | Exámenes más exigentes y curva de niveles calibrada | #6 ⛔ reemplazado |
| `5e2a149` | 2026-11-23 | Temporizador de descanso sobre la barra de navegación | #7 ✅ |
| `40f2001` | 2026-11-24 | Lastre o asistencia por serie en dominadas y fondos (rama `feat/asistencia-por-serie`) | #8 ✅ |

## [0.1.0] — 2026-11-21 · Primera versión

| Commit | Fecha | Cambio | Build |
|---|---|---|---|
| `74a88cc` | 2026-11-21 | App Android de entrenamiento con progresión RPG: plan semanal, sesión en vivo, biblioteca con técnica, rank por músculo, atributos, rangos con examen, penitencia, caminadora, copia de seguridad | #1 ✅ |
| `64d1305` | 2026-11-21 | El día de cardio abre directo la caminadora | #2 ✅ |
