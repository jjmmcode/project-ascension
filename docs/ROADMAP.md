# Plan de implementación

Cada etapa termina con: `npm run typecheck` ✅ · `npm test` ✅ · bundle Android ✅ · prueba en el teléfono.

| Etapa | Contenido | Estado |
|---|---|---|
| 1 — Fundamentos | Expo + TS + Router, tema, 5 tabs, componentes UI, curva de niveles + tests | ✅ Validada en dispositivo |
| 2 — Persistencia | Cliente SQLite, migración v1 (esquema completo), transacciones anidables, repositorios (perfil, ajustes, objetivos, mediciones), Zod, onboarding con importación histórica, 30 tests contra SQLite real | ✅ Lista para validar |
| 3 — Entrenamiento | Catálogo de ejercicios base (según tu equipo), rutinas, plan semanal 3/4 días, sesión en vivo, series rápidas, historial, récords | ⏳ |
| 4 — Nutrición e hidratación | Alimentos propios y favoritos, registro por gramos o porciones, macros con snapshot, agua con un toque, objetivos | ⏳ |
| 5 — RPG | Servicio de XP idempotente, topes, misiones diarias y semanales con evaluación automática, rachas, stats | ⏳ |
| 6 — Progreso | Mediciones, fotos privadas, gráficos SVG, comparar períodos, import/export JSON con vista previa | ⏳ |
| 7 — Distribución | QA, accesibilidad, `eas build` APK, documentación final | ⏳ |

## Avance real (noviembre de 2026)

| Entrega | Contenido | Estado |
|---|---|---|
| Entrenamiento | Plan semanal, sesión en vivo, biblioteca con técnica, kcal por sesión | ✅ |
| Físico | Rank por músculo, mapa de fuerza y volumen, radar, animación de subida | ✅ |
| Progresión 1–2 | Atributos automáticos, rangos E → SSS+ con examen, misión semanal | ✅ |
| Utilidades | Copia de seguridad JSON, temporizador de descanso, sugerencia de progresión | ✅ |
| Entrega 3 | Penitencia, emblema roto, modo descanso, XP doble de regreso, sonidos | ✅ |
| Fase 2 | Caminadora: kcal ACSM, RES, eje Cardio, línea para Fitia | ✅ |
| Fase 3 | Nutrición vía Health Connect (Fitia), mantenimiento real, InBody mensual, atributo VIT (ver NUTRITION.md) | ✅ |

## Diciembre de 2026 → v1.0.0

| Entrega | Contenido | Estado |
|---|---|---|
| Fase 4 | Progresión de calidad: cumplimiento del objetivo, fuerza estimada, gráfico de fuerza/volumen, calidad de la serie y peso de trabajo | ✅ |
| v1.0.0 | Primera versión estable en Android; historial en `CHANGELOG.md`, Releases por versión, diagramas en `docs/DIAGRAMS.md` y fuentes en `docs/BIBLIOGRAPHY.md` | ✅ |
| Próximo | Leaderboard privado (cuando haya NAS) · versión iOS (pendiente de decidir) | ⏳ |
