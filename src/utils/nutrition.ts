import type { MealType } from '../types';

export const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

export const MEAL_TYPE_OPTIONS: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Завтрак' },
  { value: 'lunch', label: 'Обед' },
  { value: 'dinner', label: 'Ужин' },
  { value: 'snack', label: 'Перекус' },
];

export function mealTypeFromLabel(label: string): MealType {
  const l = (label || '').toLowerCase();
  if (l.includes('завтрак')) return 'breakfast';
  if (l.includes('обед')) return 'lunch';
  if (l.includes('ужин')) return 'dinner';
  return 'snack';
}

export type NutritionGoal = 'maintain' | 'cut' | 'bulk';

export const NUTRITION_GOAL_LABELS: Record<NutritionGoal, string> = {
  maintain: 'Поддержание',
  cut: 'Снижение веса',
  bulk: 'Набор массы',
};

export interface NutritionTargets {
  calories: number;
  proteinGrams: number;
  fatGrams: number;
  carbsGrams: number;
}

/**
 * Формула Миффлина — Сан-Жеора с базовым коэффициентом активности 1.375.
 */
export function calcNutritionTargets(opts: {
  gender: 'male' | 'female';
  age: number;
  height: number; // см
  weight: number; // кг
  goal: NutritionGoal;
}): NutritionTargets {
  const { gender, age, height, weight, goal } = opts;
  const bmr =
    gender === 'male'
      ? 10 * weight + 6.25 * height - 5 * age + 5
      : 10 * weight + 6.25 * height - 5 * age - 161;

  const tdee = bmr * 1.375;
  let calories = tdee;
  if (goal === 'cut') calories = tdee * 0.85;
  if (goal === 'bulk') calories = tdee * 1.15;

  const proteinGrams = Math.round(weight * (goal === 'bulk' ? 2.0 : goal === 'cut' ? 2.0 : 1.6));
  const fatGrams = Math.round((calories * 0.25) / 9);
  const carbsGrams = Math.max(0, Math.round((calories - proteinGrams * 4 - fatGrams * 9) / 4));

  return {
    calories: Math.round(calories),
    proteinGrams,
    fatGrams,
    carbsGrams,
  };
}
