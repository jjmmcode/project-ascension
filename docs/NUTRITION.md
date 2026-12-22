# Nutrición (Fase 3)

Fitia sigue siendo el lugar donde se anota la comida (base de alimentos, foto, voz). Ascension
**no duplica ese registro**: lo lee de Health Connect y se encarga del análisis.

## Flujo de datos

```
Fitia ──escribe──▶ Health Connect ──lee (solo lectura)──▶ Ascension
  comidas (NutritionRecord, una por comida)
  agua (HydrationRecord), peso (WeightRecord)
```

- Permisos: `READ_NUTRITION`, `READ_HYDRATION`, `READ_WEIGHT`. Ascension nunca escribe en Health Connect.
- Librería: `react-native-health-connect` 5.x (Nueva Arquitectura; la 6.x exige RN ≥ 0.89). Plugin de Expo
  incluido; `expo-build-properties` sube `minSdkVersion` a 26 (requisito de Health Connect).
- Sincroniza al abrir la pestaña (si pasaron >10 min) o con «Sincronizar ahora». Ventana: 30 días.
- **Idempotente**: cada sincronización recalcula cada día completo con todo lo que hay en Health Connect.
  Editar o borrar una comida en Fitia se refleja sin duplicar; un día cuyas comidas se borraron desaparece.
  Health Connect manda sobre el registro manual de ese día.
- Pesos: se importan a `body_metrics` (fuente `import`) con el id del registro en `external_id`
  (índice único): nunca se duplican, y los borrados en Fitia se borran aquí.
- Registro manual (respaldo): kcal y macros del día, por si Health Connect no trae un día.

Tabla `nutrition_days` (migración v12): un día por perfil, totales de kcal, proteína, carbohidratos, grasa,
fibra, agua, n.º de comidas y fuente.

## Mantenimiento real

Método de balance energético (*intake-balance*): gasto ≈ ingesta media − cambio de peso × 7.700 kcal/kg.

- Ventana: 28 días que terminan ayer (hoy está incompleto).
- Ingesta: media de los días registrados. Cambio de peso: pendiente por mínimos cuadrados de las medias
  diarias (filtra el ruido de agua y sal).
- Mínimo para estimar: 10 días con comida, 6 días con pesaje y 10 días entre el primer y el último pesaje.
- Confianza: baja → media (≥18 días, ≥14 registrados) → alta (≥26 días, ≥21 registrados, ≥12 pesajes).
  Hall y Chow (2011) muestran que hacen falta pesajes durante >28 días para un margen <300 kcal/día.
- Meta sugerida: déficit para perder 0,25–1 % del peso por semana (por defecto 0,5 %; Helms et al., 2014),
  con tope del 25 % del mantenimiento. «Usar como mi meta» la guarda; después se pone igual en Fitia.

## InBody mensual

Se anota a mano (la app de InBody no tiene integración fiable con Health Connect). Campos: peso, % de grasa,
masa muscular esquelética y masa grasa (opcional; si falta, % × peso).

La comparación solo avisa con cambios mayores al ruido del equipo: músculo −0,5 kg o grasa ±1 kg.
La bioimpedancia marca ~3 puntos menos de grasa que el DEXA: comparar siempre contra el mismo equipo y en las
mismas condiciones (mañana, ayunas, después del baño, sin entrenar).

## Atributo VIT

| Hecho | Peso | Regla |
|---|---|---|
| Día con proteína | 1 | proteína ≥ 90 % de la meta |
| Día con kcal en rango | 1 | kcal a ±10 % de la meta |
| Semana constante | 3 | ≥5 días registrados, ≥4 con proteína y ≥4 con kcal en rango |
| Semana de pesajes | 1 | ≥4 días con pesaje |
| InBody | 2 | como máximo uno cada 21 días |

- Los puntos de un día se dan cuando el día termina (medianoche en Santiago).
- Se usan las metas actuales para todo el historial.
- Pérdida: los puntos de VIT quedan perdidos tras 6 semanas sin registrar comida y se recuperan al volver.
