# Diagramas de Project Ascension (v1.0.0)

GitHub dibuja estos diagramas automáticamente (Mermaid). Reflejan el estado de la v1.0.0.

## 1. Arquitectura digital

Con qué se desarrolla, cómo se compila y publica, y con qué sistemas habla la app en el teléfono.

```mermaid
flowchart LR
  subgraph DEV["Desarrollo"]
    J["Joel: pide cambios y prueba en el teléfono"]
    C["Claude: análisis, evidencia y código"]
    R[("GitHub: jjmmcode/project-ascension")]
    J --> C
    C -->|"commits a nombre de Joel"| R
  end

  subgraph CI["GitHub Actions: workflow APK Android"]
    A1["npm ci"] --> A2["tsc --noEmit"] --> A3["jest: 214 pruebas"] --> A4["expo prebuild"] --> A5["gradle assembleRelease"]
  end

  subgraph REL["GitHub Releases"]
    RM["apk-main: build de prueba más reciente"]
    RV["vX.Y.Z: APK permanente por versión"]
  end

  subgraph PHONE["Teléfono Android"]
    APP["Project Ascension"]
    DB[("SQLite local: fuente de verdad")]
    HC["Health Connect"]
    FITIA["Fitia: registro de comida y peso"]
    APP <--> DB
    FITIA -->|"escribe comidas, agua y peso"| HC
    HC -->|"solo lectura"| APP
  end

  DOCS["Confluence: documentación"]
  NAS["Futuro: NAS con PocketBase o Supabase para leaderboard"]

  R -->|"push a main o etiqueta v*"| CI
  A5 --> REL
  REL -->|"descarga e instala"| APP
  R -.-> DOCS
  APP -.->|"pendiente"| NAS
```

## 2. Arquitectura de la app (capas)

Cada capa usa solo la de abajo. La lógica de cálculo es pura y se prueba sin React ni base de datos.

```mermaid
flowchart TB
  subgraph UI["1. Rutas y pantallas: src/app (Expo Router)"]
    T["Pestañas: Status, Entrenar, Nutrición, Quests, Progreso"]
    S["Pantallas: sesión, preparar, caminadora, ejercicios, rutina, ajustes"]
  end
  subgraph FEAT["2. Dominio: src/features (lógica pura)"]
    F1["training: sobrecarga, récords, cumplimiento, fuerza estimada, técnica, progresión"]
    F2["attributes: FUE, RES, DIS, VIT"]
    F3["physique: rank por músculo"]
    F4["nutrition: agregación, mantenimiento real, InBody"]
    F5["cardio: kcal ACSM"]
    F6["progression y penance: niveles, rangos, exámenes, penitencia"]
  end
  subgraph SERV["3. Casos de uso: src/services"]
    SV1["workoutSession, plan, xp, progression"]
    SV2["nutrition, healthConnect, cardio, attributes, backup"]
  end
  subgraph DATA["4. Datos: src/database"]
    REPO["Repositorios: único lugar con SQL"]
    MIG["Migraciones v1 a v13"]
    SQL[("expo-sqlite")]
  end
  STORE["Zustand: caché en memoria"]
  NAT["Módulos nativos: Health Connect, audio, archivos"]

  UI --> FEAT
  UI --> SERV
  SERV --> FEAT
  SERV --> REPO
  REPO --> SQL
  MIG --> SQL
  UI <--> STORE
  SERV --> NAT
```

## 3. Cómo funciona una sesión de entrenamiento

```mermaid
sequenceDiagram
  actor U as Joel
  participant P as Preparar sesión
  participant W as Sesión en vivo
  participant L as Lógica (features)
  participant D as SQLite
  U->>P: Empezar el día de la rutina
  P->>L: Sugerencia de progresión y peso de trabajo
  P->>W: Empezar tal cual o con ajustes de hoy
  loop Cada serie
    U->>W: Reps y peso, marcar hecha
    W->>D: Guardar serie
    W->>L: Comparar con la última vez
    L-->>W: Sobrecarga, cumplida o casi, récord
    U->>W: Calidad: limpia, al límite o forzada
    W-->>U: Temporizador de descanso
  end
  U->>W: Terminar sesión
  W->>L: XP: sesión, sobrecarga, récords
  L->>D: Eventos de XP (idempotentes)
  L-->>U: Nivel, puntos de atributo, rank por músculo
```

## 4. Flujo de nutrición

```mermaid
flowchart LR
  F["Fitia: comida, agua y peso"] --> HC["Health Connect"]
  HC -->|"al abrir la pestaña, cada 10 min o más"| SY["Sincronización idempotente: 30 días"]
  M["Registro manual de respaldo"] --> ND
  SY --> ND[("nutrition_days")]
  SY --> BM[("body_metrics: pesos importados")]
  IB["InBody mensual"] --> BM
  ND --> MT["Mantenimiento real: ingesta menos cambio de peso x 7700"]
  BM --> MT
  MT --> SG["Meta sugerida: 0,25 a 1 % del peso por semana"]
  ND --> VIT["Atributo VIT"]
  BM --> VIT
```

## 5. Modelo de datos (resumen)

```mermaid
erDiagram
  profiles ||--o{ workouts : registra
  workouts ||--o{ workout_sets : contiene
  exercises ||--o{ workout_sets : "se hace en"
  profiles ||--o{ workout_templates : tiene
  workout_templates ||--o{ workout_template_exercises : incluye
  profiles ||--o{ cardio_sessions : registra
  profiles ||--o{ nutrition_days : registra
  profiles ||--o{ body_metrics : mide
  profiles ||--o{ xp_events : gana
  profiles ||--o{ xp_penalties : pierde
  profiles ||--o{ settings : configura
```

## 6. Mapa mental

```mermaid
mindmap
  root((Project Ascension))
    Entrenamiento
      Plan semanal y rutinas
      Preparar sesión
      Sesión en vivo
        Calidad de la serie
        Cumplimiento del objetivo
        Temporizador de descanso
      Biblioteca con técnica
      Alternativas de ejercicio
      Barras y discos, kg o lb
    Progresión
      Sobrecarga progresiva
      Récords personales
      Fuerza estimada Epley
      Gráfico semanal y mensual
      Peso de trabajo
    Cardio
      Caminadora
      kcal ACSM
      Datos de la máquina
    Nutrición
      Health Connect y Fitia
      Mantenimiento real
      InBody mensual
      Meta sugerida
    RPG
      Niveles y XP
      Atributos FUE RES DIS VIT
      Rank por músculo
      Rangos E a SSS+ con examen
      Penitencia y emblema
    Datos
      SQLite local
      Copia de seguridad JSON
    Futuro
      Leaderboard privado en NAS
      Versión iOS
```
