import { m001Initial } from './001_initial';
import { m002LoadModes } from './002_load_modes';
import { m003PlanAndProfile } from './003_plan_and_profile';
import { m004ExerciseSwap } from './004_exercise_swap';
import { m005WorkoutEnergy } from './005_workout_energy';
import { m006Penance } from './006_penance';
import { m007Cardio } from './007_cardio';
import { m008AssistanceFix } from './008_assistance_fix';
import { m009SessionOrder } from './009_session_order';
import { m010CardioMachine } from './010_cardio_machine';
import { m011CardioHandrails } from './011_cardio_handrails';
import { m012Nutrition } from './012_nutrition';
import { m013SetTechnique } from './013_set_technique';
import { m014SafeKcalTarget } from './014_safe_kcal_target';

export interface Migration {
  /** Entero creciente, sin huecos. Nunca modificar una migración ya publicada: crear una nueva. */
  version: number;
  name: string;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [m001Initial, m002LoadModes, m003PlanAndProfile, m004ExerciseSwap, m005WorkoutEnergy, m006Penance, m007Cardio, m008AssistanceFix, m009SessionOrder, m010CardioMachine, m011CardioHandrails, m012Nutrition, m013SetTechnique, m014SafeKcalTarget];
