import React, { useMemo, useRef, useState } from 'react';
import {
  Camera, Upload, X, Check, Loader2, Utensils, Plus,
  Trash2, ChevronLeft, ChevronRight, Flame, Sparkles, Activity, Pencil,
} from 'lucide-react';
import type { Meal, MealType, Biomarker } from '../types';
import { useFamily } from '../context/FamilyContext';
import { compressImage } from '../utils/imageCompression';
import { parseDocument } from '../config/api';
import { MEAL_TYPE_LABELS, MEAL_TYPE_OPTIONS, calcNutritionTargets } from '../utils/nutrition';
import type { NutritionGoal } from '../utils/nutrition';

interface FoodDish {
  name: string;
  weightGrams: number;
}

interface FoodPreview {
  dishes: FoodDish[];
  totalWeightGrams: number;
  calories: number;
  proteinGrams: number;
  fatGrams: number;
  carbsGrams: number;
  assessment: string;
  recommendation: string;
}

interface NutritionReview {
  deficits?: { title: string; detail: string }[];
  addProducts?: string[];
  limitProducts?: string[];
  conclusion?: string;
}

interface EditMealForm {
  id: string;
  date: string;
  time: string;
  memberName?: string;
  mealType: MealType;
  dishes: string;
  weightGrams: string;
  calories: string;
  proteinGrams: string;
  fatGrams: string;
  carbsGrams: string;
  aiComment: string;
}

const GOAL_OPTIONS: { value: NutritionGoal; label: string }[] = [
  { value: 'maintain', label: 'Поддержание' },
  { value: 'cut', label: 'Снижение веса' },
  { value: 'bulk', label: 'Набор массы' },
];

function toIso(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function nowTime(): string {
  return new Date().toTimeString().slice(0, 5);
}

function suggestMealType(): MealType {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 21) return 'dinner';
  return 'snack';
}

const ProgressBar: React.FC<{ label: string; current: number; target: number; unit: string; color: string }> = ({
  label, current, target, unit, color,
}) => {
  const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-[10px] mb-1">
        <span className="font-bold text-gray-500 dark:text-gray-400">{label}</span>
        <span className="font-bold text-gray-700 dark:text-gray-200">
          {Math.round(current)} / {Math.round(target)} {unit}
        </span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  );
};

export const NutritionPage: React.FC = () => {
  const { userProfile, activeMember, appsScriptUrl, pushMeal, deleteMealRemote } = useFamily();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [selectedDate, setSelectedDate] = useState<string>(() => toIso(new Date()));
  const [goal, setGoal] = useState<NutritionGoal>(() => {
    const saved = localStorage.getItem('app-nutrition-goal');
    return saved === 'cut' || saved === 'bulk' || saved === 'maintain' ? saved : 'maintain';
  });
  const [meals, setMeals] = useState<Meal[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('app-meals-list') || '[]');
      if (Array.isArray(saved)) return saved;
    } catch {}
    return [];
  });

  const [foodLoading, setFoodLoading] = useState(false);
  const [foodStep, setFoodStep] = useState('');
  const [foodPreview, setFoodPreview] = useState<FoodPreview | null>(null);
  const [foodMealType, setFoodMealType] = useState<MealType>(() => suggestMealType());

  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState({
    mealType: 'breakfast' as MealType,
    dishes: '',
    weightGrams: '',
    calories: '',
    proteinGrams: '',
    fatGrams: '',
    carbsGrams: '',
  });

  const [reviewLoading, setReviewLoading] = useState(false);
  const [review, setReview] = useState<NutritionReview | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedMeal, setSelectedMeal] = useState<Meal | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState<EditMealForm | null>(null);

  const age = Math.max(1, new Date().getFullYear() - (activeMember.birthYear || userProfile.birthYear || 1995));
  const height = activeMember.height ?? userProfile.height ?? 175;
  const weight = activeMember.weight ?? userProfile.weight ?? 70;

  const targets = useMemo(
    () => calcNutritionTargets({ gender: activeMember.gender, age, height, weight, goal }),
    [activeMember.gender, age, height, weight, goal],
  );

  const dayMeals = useMemo(() => meals.filter((m) => m.date === selectedDate), [meals, selectedDate]);

  const totals = useMemo(() => {
    return dayMeals.reduce(
      (acc, m) => ({
        calories: acc.calories + (m.calories || 0),
        proteinGrams: acc.proteinGrams + (m.proteinGrams || 0),
        fatGrams: acc.fatGrams + (m.fatGrams || 0),
        carbsGrams: acc.carbsGrams + (m.carbsGrams || 0),
      }),
      { calories: 0, proteinGrams: 0, fatGrams: 0, carbsGrams: 0 },
    );
  }, [dayMeals]);

  React.useEffect(() => {
    localStorage.setItem('app-meals-list', JSON.stringify(meals));
  }, [meals]);

  React.useEffect(() => {
    localStorage.setItem('app-nutrition-goal', goal);
  }, [goal]);

  const buildMealRecord = (meal: Meal): Record<string, unknown> => ({
    'ID_Записи': meal.id,
    'Дата': meal.date,
    'Время': meal.time,
    'Член_семьи': meal.memberName || activeMember.name || '',
    'Прием_пищи': MEAL_TYPE_LABELS[meal.mealType],
    'Блюда': meal.dishes,
    'Вес_г': meal.weightGrams,
    'Ккал': meal.calories,
    'Белки_г': meal.proteinGrams,
    'Жиры_г': meal.fatGrams,
    'Углеводы_г': meal.carbsGrams,
    'Комментарий_ИИ': meal.aiComment || '',
  });

  const addMealAndSync = (meal: Meal) => {
    setMeals((prev) => [meal, ...prev]);
    pushMeal(buildMealRecord(meal));
  };

  const handleFoodFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    if (!appsScriptUrl) {
      setNotice('Подключите базу Google Таблиц (шлюз Apps Script) в Настройках.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFoodLoading(true);
    setFoodStep('Сжатие фото...');
    try {
      const compressed = await compressImage(file, 800, 0.7);
      setFoodStep('Распознавание блюда через Gemini...');
      const res = await parseDocument('food', compressed.base64, compressed.mimeType);
      if (res?.success && res.data) {
        const d = res.data;
        setFoodPreview({
          dishes: Array.isArray(d.dishes)
            ? d.dishes.map((x: any) => ({ name: String(x.name || ''), weightGrams: Number(x.weightGrams || 0) }))
            : [],
          totalWeightGrams: Number(d.totalWeightGrams || 0),
          calories: Number(d.calories || 0),
          proteinGrams: Number(d.proteinGrams || 0),
          fatGrams: Number(d.fatGrams || 0),
          carbsGrams: Number(d.carbsGrams || 0),
          assessment: String(d.assessment || ''),
          recommendation: String(d.recommendation || ''),
        });
        setFoodMealType(suggestMealType());
      } else {
        setNotice(res?.message || 'Не удалось распознать блюдо. Добавьте приём пищи вручную.');
      }
    } catch {
      setNotice('Не удалось распознать блюдо. Добавьте приём пищи вручную.');
    } finally {
      setFoodLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const saveFoodMeal = () => {
    if (!foodPreview) return;
    const dishesText = foodPreview.dishes
      .map((d) => (d.weightGrams ? `${d.name} (${d.weightGrams} г)` : d.name).trim())
      .filter(Boolean)
      .join(', ');
    const meal: Meal = {
      id: crypto.randomUUID(),
      date: selectedDate,
      time: nowTime(),
      mealType: foodMealType,
      dishes: dishesText || 'Приём пищи',
      weightGrams: foodPreview.totalWeightGrams,
      calories: foodPreview.calories,
      proteinGrams: foodPreview.proteinGrams,
      fatGrams: foodPreview.fatGrams,
      carbsGrams: foodPreview.carbsGrams,
      memberName: activeMember.name || '',
      aiComment: [foodPreview.assessment, foodPreview.recommendation].filter(Boolean).join(' '),
    };
    addMealAndSync(meal);
    setFoodPreview(null);
  };

  const saveManual = () => {
    if (!manual.dishes.trim()) {
      setNotice('Укажите блюда для ручного ввода.');
      return;
    }
    const meal: Meal = {
      id: crypto.randomUUID(),
      date: selectedDate,
      time: nowTime(),
      mealType: manual.mealType,
      dishes: manual.dishes.trim(),
      weightGrams: Number(manual.weightGrams) || 0,
      calories: Number(manual.calories) || 0,
      proteinGrams: Number(manual.proteinGrams) || 0,
      fatGrams: Number(manual.fatGrams) || 0,
      carbsGrams: Number(manual.carbsGrams) || 0,
      memberName: activeMember.name || '',
    };
    addMealAndSync(meal);
    setManual({
      mealType: 'breakfast',
      dishes: '',
      weightGrams: '',
      calories: '',
      proteinGrams: '',
      fatGrams: '',
      carbsGrams: '',
    });
    setShowManual(false);
  };

  const handleDeleteMeal = (id: string) => {
    setMeals((prev) => prev.filter((m) => m.id !== id));
    deleteMealRemote(id);
  };

  const openMealDetail = (meal: Meal) => {
    setSelectedMeal(meal);
    setEditMode(false);
    setEditForm(null);
  };

  const closeDetail = () => {
    setSelectedMeal(null);
    setEditMode(false);
    setEditForm(null);
  };

  const updateEditForm = (patch: Partial<EditMealForm>) => {
    setEditForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const startEditing = () => {
    if (!selectedMeal) return;
    setEditForm({
      id: selectedMeal.id,
      date: selectedMeal.date,
      time: selectedMeal.time,
      memberName: selectedMeal.memberName,
      mealType: selectedMeal.mealType,
      dishes: selectedMeal.dishes,
      weightGrams: selectedMeal.weightGrams ? String(selectedMeal.weightGrams) : '',
      calories: selectedMeal.calories ? String(selectedMeal.calories) : '',
      proteinGrams: selectedMeal.proteinGrams ? String(selectedMeal.proteinGrams) : '',
      fatGrams: selectedMeal.fatGrams ? String(selectedMeal.fatGrams) : '',
      carbsGrams: selectedMeal.carbsGrams ? String(selectedMeal.carbsGrams) : '',
      aiComment: selectedMeal.aiComment || '',
    });
    setEditMode(true);
  };

  const saveEdit = () => {
    if (!editForm) return;
    if (!editForm.dishes.trim()) {
      setNotice('Укажите блюда.');
      return;
    }
    const updated: Meal = {
      id: editForm.id,
      date: editForm.date,
      time: editForm.time,
      memberName: editForm.memberName,
      mealType: editForm.mealType,
      dishes: editForm.dishes.trim(),
      weightGrams: Number(editForm.weightGrams) || 0,
      calories: Number(editForm.calories) || 0,
      proteinGrams: Number(editForm.proteinGrams) || 0,
      fatGrams: Number(editForm.fatGrams) || 0,
      carbsGrams: Number(editForm.carbsGrams) || 0,
      aiComment: editForm.aiComment.trim() || undefined,
    };
    setMeals((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    pushMeal(buildMealRecord(updated));
    setSelectedMeal(updated);
    setEditMode(false);
    setEditForm(null);
    setNotice('Изменения сохранены.');
    setTimeout(() => setNotice(null), 3000);
  };

  const confirmDelete = () => {
    if (!selectedMeal) return;
    handleDeleteMeal(selectedMeal.id);
    closeDetail();
  };

  const shiftDate = (days: number) => {
    const d = new Date(selectedDate + 'T00:00:00');
    d.setDate(d.getDate() + days);
    setSelectedDate(toIso(d));
  };

  const loadBiomarkers = (): Biomarker[] => {
    try {
      const analysis = JSON.parse(localStorage.getItem('app-last-analysis') || 'null');
      if (analysis && Array.isArray(analysis.biomarkers)) return analysis.biomarkers;
    } catch {}
    return [];
  };

  const runNutritionReview = async () => {
    setReviewLoading(true);
    setNotice(null);
    setReview(null);
    try {
      const biomarkers = loadBiomarkers();
      const end = new Date(selectedDate + 'T00:00:00');
      const start = new Date(end.getTime() - 13 * 86400000);
      const startIso = toIso(start);
      const recent = meals.filter((m) => m.date >= startIso && m.date <= selectedDate);
      const mealsSummary = recent.map((m) => ({
        date: m.date,
        mealType: MEAL_TYPE_LABELS[m.mealType],
        dishes: m.dishes,
        calories: m.calories,
        proteinGrams: m.proteinGrams,
        fatGrams: m.fatGrams,
        carbsGrams: m.carbsGrams,
      }));
      const context = {
        biomarkers: biomarkers.map((b) => ({
          name: b.name, value: b.value, unit: b.unit, refMin: b.refMin, refMax: b.refMax, status: b.status,
        })),
        profile: { gender: activeMember.gender, age, height, weight, bmi: activeMember.bmi ?? userProfile.bmi ?? 22 },
        mealsSummary,
      };
      const res = await parseDocument('nutrition_review', '', 'application/json', context);
      if (res?.success && res.data) {
        setReview(res.data);
      } else {
        setNotice(res?.message || 'Не удалось выполнить анализ рациона.');
      }
    } catch {
      setNotice('Не удалось выполнить анализ рациона.');
    } finally {
      setReviewLoading(false);
    }
  };

  return (
    <div className="px-4 pt-3 pb-6 flex flex-col gap-4 w-full overflow-x-hidden">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shadow-xs border border-emerald-100 dark:border-emerald-900/50">
            <Utensils size={20} />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight">Питание</h1>
            <p className="text-[11px] text-gray-400 dark:text-gray-400">Дневник питания и КБЖУ</p>
          </div>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <Activity size={14} className="flex-shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Daily KБЖУ targets */}
      <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20 card-animate">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5">
            <Flame size={16} className="text-orange-500" />
            <span className="text-sm font-bold text-gray-900 dark:text-white">Дневная норма КБЖУ</span>
          </div>
          <span className="text-[10px] font-semibold text-gray-400">
            {height} см · {weight} кг · {age} лет
          </span>
        </div>

        <div className="flex gap-1.5 mb-3">
          {GOAL_OPTIONS.map((g) => (
            <button
              key={g.value}
              onClick={() => setGoal(g.value)}
              className={`flex-1 py-1.5 px-2 rounded-xl text-[10px] font-bold transition-all border ${
                goal === g.value
                  ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                  : 'bg-gray-50 dark:bg-[#1a202c] text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-emerald-400'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5">
          <ProgressBar label="Калории" current={totals.calories} target={targets.calories} unit="ккал" color="#f97316" />
          <ProgressBar label="Белки" current={totals.proteinGrams} target={targets.proteinGrams} unit="г" color="#6366f1" />
          <ProgressBar label="Жиры" current={totals.fatGrams} target={targets.fatGrams} unit="г" color="#f59e0b" />
          <ProgressBar label="Углеводы" current={totals.carbsGrams} target={targets.carbsGrams} unit="г" color="#10b981" />
        </div>
      </div>

      {/* Day selector */}
      <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#161b26] rounded-2xl p-2 shadow-sm border border-purple-100/60 dark:border-purple-500/20">
        <button onClick={() => shiftDate(-1)} className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 hover:text-purple-600">
          <ChevronLeft size={18} />
        </button>
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
          className="flex-1 text-center text-sm font-bold bg-transparent text-gray-900 dark:text-white focus:outline-none"
        />
        <button onClick={() => shiftDate(1)} className="w-9 h-9 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 hover:text-purple-600">
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Food photo / manual actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={foodLoading}
          className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 shadow-xs flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-all hover:border-emerald-400"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
            <Camera size={17} />
          </div>
          <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 text-center leading-tight">
            Сфотографировать / загрузить еду
          </span>
        </button>
        <button
          onClick={() => { setShowManual(true); setNotice(null); }}
          className="p-3 rounded-2xl bg-white dark:bg-[#161b26] border border-purple-100/60 dark:border-purple-500/20 shadow-xs flex flex-col items-center justify-center gap-1.5 active:scale-95 transition-all hover:border-purple-300"
        >
          <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 flex items-center justify-center">
            <Plus size={17} />
          </div>
          <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300 text-center leading-tight">
            Ввести вручную
          </span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFoodFile}
        className="hidden"
      />

      {/* Food recognition progress */}
      {foodLoading && (
        <div className="bg-white dark:bg-[#161b26] rounded-3xl p-6 text-center border border-purple-100/60 dark:border-purple-500/20 shadow-sm">
          <Loader2 size={26} className="animate-spin text-emerald-600 mx-auto mb-2" />
          <p className="text-xs font-bold text-gray-900 dark:text-white">{foodStep}</p>
        </div>
      )}

      {/* Food preview card */}
      {foodPreview && !foodLoading && (
        <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-emerald-200/70 dark:border-emerald-800/50 card-animate">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Check size={15} className="text-emerald-600" /> Распознанное блюдо
            </h3>
            <button onClick={() => setFoodPreview(null)} className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-400">
              <X size={14} />
            </button>
          </div>

          {foodPreview.dishes.length > 0 && (
            <div className="space-y-1 mb-2">
              {foodPreview.dishes.map((d, i) => (
                <div key={i} className="flex items-center justify-between text-xs text-gray-700 dark:text-gray-300">
                  <span className="truncate pr-2">{d.name}</span>
                  <span className="font-bold flex-shrink-0">{d.weightGrams || 0} г</span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 mb-3">
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Приём пищи</label>
              <div className="flex gap-1 flex-wrap">
                {MEAL_TYPE_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    onClick={() => setFoodMealType(o.value)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                      foodMealType === o.value
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-gray-50 dark:bg-[#1a202c] text-gray-500 border-gray-200 dark:border-gray-700'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-3">
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Вес (г)</label>
              <input
                type="number"
                step="any"
                value={foodPreview.totalWeightGrams}
                onChange={(e) => setFoodPreview((prev) => prev ? { ...prev, totalWeightGrams: Number(e.target.value) || 0 } : prev)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Ккал</label>
              <input
                type="number"
                step="any"
                value={foodPreview.calories}
                onChange={(e) => setFoodPreview((prev) => prev ? { ...prev, calories: Number(e.target.value) || 0 } : prev)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Белки (г)</label>
              <input
                type="number"
                step="any"
                value={foodPreview.proteinGrams}
                onChange={(e) => setFoodPreview((prev) => prev ? { ...prev, proteinGrams: Number(e.target.value) || 0 } : prev)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Жиры (г)</label>
              <input
                type="number"
                step="any"
                value={foodPreview.fatGrams}
                onChange={(e) => setFoodPreview((prev) => prev ? { ...prev, fatGrams: Number(e.target.value) || 0 } : prev)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Углеводы (г)</label>
              <input
                type="number"
                step="any"
                value={foodPreview.carbsGrams}
                onChange={(e) => setFoodPreview((prev) => prev ? { ...prev, carbsGrams: Number(e.target.value) || 0 } : prev)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
              />
            </div>
          </div>

          {(foodPreview.assessment || foodPreview.recommendation) && (
            <div className="mb-3 p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed">
              {foodPreview.assessment && <p>{foodPreview.assessment}</p>}
              {foodPreview.recommendation && <p className="mt-1">{foodPreview.recommendation}</p>}
            </div>
          )}

          <button
            onClick={saveFoodMeal}
            className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Upload size={14} />
            <span>Сохранить в журнал</span>
          </button>
        </div>
      )}

      {/* Manual entry form */}
      {showManual && !foodLoading && (
        <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20 card-animate">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Ручной ввод приёма пищи</h3>
            <button onClick={() => setShowManual(false)} className="text-[11px] font-bold text-purple-700 dark:text-purple-400">Закрыть</button>
          </div>
          <div className="space-y-2.5">
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Приём пищи</label>
              <div className="flex gap-1.5">
                {MEAL_TYPE_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    onClick={() => setManual((prev) => ({ ...prev, mealType: o.value }))}
                    className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold border ${
                      manual.mealType === o.value
                        ? 'bg-purple-700 text-white border-purple-700'
                        : 'bg-gray-50 dark:bg-[#1a202c] text-gray-500 border-gray-200 dark:border-gray-700'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[10px] font-bold text-gray-400 block mb-1">Блюда</label>
              <input
                type="text"
                value={manual.dishes}
                onChange={(e) => setManual((prev) => ({ ...prev, dishes: e.target.value }))}
                placeholder="Например: Овсянка с бананом"
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold text-gray-400 block mb-1">Вес (г)</label>
                <input
                  type="number"
                  step="any"
                  value={manual.weightGrams}
                  onChange={(e) => setManual((prev) => ({ ...prev, weightGrams: e.target.value }))}
                  placeholder="0"
                  className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-gray-400 block mb-1">Ккал</label>
                <input
                  type="number"
                  step="any"
                  value={manual.calories}
                  onChange={(e) => setManual((prev) => ({ ...prev, calories: e.target.value }))}
                  placeholder="0"
                  className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-gray-400 block mb-1">Белки (г)</label>
                <input
                  type="number"
                  step="any"
                  value={manual.proteinGrams}
                  onChange={(e) => setManual((prev) => ({ ...prev, proteinGrams: e.target.value }))}
                  placeholder="0"
                  className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-gray-400 block mb-1">Жиры (г)</label>
                <input
                  type="number"
                  step="any"
                  value={manual.fatGrams}
                  onChange={(e) => setManual((prev) => ({ ...prev, fatGrams: e.target.value }))}
                  placeholder="0"
                  className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="text-[10px] font-bold text-gray-400 block mb-1">Углеводы (г)</label>
                <input
                  type="number"
                  step="any"
                  value={manual.carbsGrams}
                  onChange={(e) => setManual((prev) => ({ ...prev, carbsGrams: e.target.value }))}
                  placeholder="0"
                  className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                />
              </div>
            </div>
            <button onClick={saveManual} className="w-full py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5">
              <Plus size={14} />
              <span>Сохранить в журнал</span>
            </button>
          </div>
        </div>
      )}

      {/* Journal for the day */}
      <div>
        <div className="flex items-center justify-between mb-2 px-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400">
            Журнал за день ({dayMeals.length})
          </h3>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
            {Math.round(totals.calories)} ккал
          </span>
        </div>

        {dayMeals.length === 0 ? (
          <div className="p-4 rounded-2xl bg-gray-50/60 dark:bg-[#1a202c]/40 border border-gray-100 dark:border-gray-800 text-center text-xs text-gray-400">
            Записей за выбранный день нет
          </div>
        ) : (
          <div className="space-y-2">
            {dayMeals.map((m) => (
              <div
                key={m.id}
                onClick={() => openMealDetail(m)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openMealDetail(m);
                  }
                }}
                className="bg-white dark:bg-[#161b26] rounded-2xl p-3 shadow-sm border border-purple-100/50 dark:border-purple-500/20 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition-all hover:border-purple-300 dark:hover:border-purple-700"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center flex-shrink-0">
                  <Utensils size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded">
                      {MEAL_TYPE_LABELS[m.mealType]}
                    </span>
                    {m.time && <span className="text-[10px] text-gray-400">{m.time}</span>}
                  </div>
                  <p className="text-xs font-bold text-gray-900 dark:text-white line-clamp-2 mt-0.5 leading-snug">{m.dishes}</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {m.weightGrams > 0 ? `${Math.round(m.weightGrams)} г · ` : ''}
                    Б {Math.round(m.proteinGrams)} · Ж {Math.round(m.fatGrams)} · У {Math.round(m.carbsGrams)} г
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span className="text-xs font-black text-gray-900 dark:text-white whitespace-nowrap">
                    {Math.round(m.calories)} ккал
                  </span>
                  <ChevronRight size={16} className="text-gray-300 dark:text-gray-600" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Nutrition review by analyses */}
      <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20">
        <div className="flex items-center gap-2 mb-2">
          <Sparkles size={16} className="text-purple-600 dark:text-purple-400" />
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">Анализ рациона с учётом анализов</h3>
        </div>
        <p className="text-[11px] text-gray-400 mb-3 leading-relaxed">
          Собирает свежие биомаркеры и рацион за последние 7–14 дней и формирует персональные рекомендации.
        </p>
        <button
          onClick={runNutritionReview}
          disabled={reviewLoading}
          className="w-full py-2.5 bg-purple-700 hover:bg-purple-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
        >
          {reviewLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          <span>{reviewLoading ? 'Анализируем рацион...' : 'Оценить питание по анализам'}</span>
        </button>

        {review && (
          <div className="mt-3 space-y-3 text-xs animate-fade-in">
            {Array.isArray(review.deficits) && review.deficits.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">На что обратить внимание</p>
                {review.deficits.map((d, i) => (
                  <div key={i} className="p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 border border-rose-100 dark:border-rose-900/40">
                    <p className="font-bold text-rose-800 dark:text-rose-200">{d.title}</p>
                    {d.detail && <p className="text-[11px] text-gray-600 dark:text-gray-300 mt-0.5">{d.detail}</p>}
                  </div>
                ))}
              </div>
            )}

            {Array.isArray(review.addProducts) && review.addProducts.length > 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
                <p className="font-bold text-emerald-800 dark:text-emerald-200 mb-1">Стоит добавить</p>
                <ul className="list-disc list-inside text-[11px] text-gray-700 dark:text-gray-300 space-y-0.5">
                  {review.addProducts.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </div>
            )}

            {Array.isArray(review.limitProducts) && review.limitProducts.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40">
                <p className="font-bold text-amber-800 dark:text-amber-200 mb-1">Стоит ограничить</p>
                <ul className="list-disc list-inside text-[11px] text-gray-700 dark:text-gray-300 space-y-0.5">
                  {review.limitProducts.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </div>
            )}

            {review.conclusion && (
              <div className="p-2.5 rounded-xl bg-purple-50/60 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/40">
                <p className="font-bold text-purple-800 dark:text-purple-200 mb-1">Вывод</p>
                <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-relaxed">{review.conclusion}</p>
              </div>
            )}

            <p className="text-[10px] text-gray-400 leading-normal">
              Рекомендации носят информационный характер и не заменяют консультацию врача-диетолога.
            </p>
          </div>
        )}
      </div>

      {/* Meal detail / edit modal */}
      {selectedMeal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-sm animate-fade-in"
          onClick={closeDetail}
        >
          <div
            className="w-full max-w-[390px] max-h-[90vh] overflow-y-auto bg-white dark:bg-[#161b26] rounded-t-3xl p-5 animate-slide-up shadow-2xl border-t border-purple-500/20"
            onClick={(e) => e.stopPropagation()}
          >
            {editMode && editForm ? (
              <>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-extrabold text-gray-900 dark:text-white">Редактирование записи</h2>
                  <button onClick={() => { setEditMode(false); setEditForm(null); }} className="w-8 h-8 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center text-gray-500 dark:text-gray-400">
                    <X size={16} />
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1.5">Приём пищи</label>
                    <div className="flex gap-1.5 flex-wrap">
                      {MEAL_TYPE_OPTIONS.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          onClick={() => updateEditForm({ mealType: o.value })}
                          className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold border ${
                            editForm.mealType === o.value
                              ? 'bg-purple-700 text-white border-purple-700'
                              : 'bg-gray-50 dark:bg-[#1a202c] text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700'
                          }`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1.5">Блюда / состав</label>
                    <textarea
                      value={editForm.dishes}
                      onChange={(e) => updateEditForm({ dishes: e.target.value })}
                      rows={2}
                      placeholder="Например: Овсянка с бананом"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white resize-none focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 block mb-1">Вес (г)</label>
                      <input type="number" step="any" value={editForm.weightGrams} onChange={(e) => updateEditForm({ weightGrams: e.target.value })} className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 block mb-1">Ккал</label>
                      <input type="number" step="any" value={editForm.calories} onChange={(e) => updateEditForm({ calories: e.target.value })} className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 block mb-1">Белки (г)</label>
                      <input type="number" step="any" value={editForm.proteinGrams} onChange={(e) => updateEditForm({ proteinGrams: e.target.value })} className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 block mb-1">Жиры (г)</label>
                      <input type="number" step="any" value={editForm.fatGrams} onChange={(e) => updateEditForm({ fatGrams: e.target.value })} className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white" />
                    </div>
                    <div className="col-span-2">
                      <label className="text-[10px] font-bold text-gray-400 block mb-1">Углеводы (г)</label>
                      <input type="number" step="any" value={editForm.carbsGrams} onChange={(e) => updateEditForm({ carbsGrams: e.target.value })} className="w-full px-2.5 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white" />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1.5">Комментарий ИИ-диетолога</label>
                    <textarea
                      value={editForm.aiComment}
                      onChange={(e) => updateEditForm({ aiComment: e.target.value })}
                      rows={3}
                      placeholder="Оценка состава и рекомендация"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white resize-none focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button onClick={saveEdit} className="flex-1 py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5">
                      <Check size={14} />
                      <span>Сохранить изменения</span>
                    </button>
                    <button onClick={() => { setEditMode(false); setEditForm(null); }} className="px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs text-gray-500 dark:text-gray-400 font-semibold">
                      Отмена
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start justify-between mb-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded">
                        {MEAL_TYPE_LABELS[selectedMeal.mealType]}
                      </span>
                      {selectedMeal.time && <span className="text-[11px] text-gray-400">{selectedMeal.time}</span>}
                    </div>
                    <p className="text-xs text-gray-400">{selectedMeal.date}</p>
                  </div>
                  <button onClick={closeDetail} className="w-8 h-8 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center text-gray-500 dark:text-gray-400 flex-shrink-0">
                    <X size={16} />
                  </button>
                </div>

                <div className="mb-3 p-3 rounded-2xl bg-gray-50 dark:bg-[#1a202c]/60 border border-gray-100 dark:border-gray-800">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Блюда</p>
                  <p className="text-sm font-bold text-gray-900 dark:text-white whitespace-pre-wrap leading-relaxed">{selectedMeal.dishes}</p>
                </div>

                <div className="grid grid-cols-2 gap-2 mb-3">
                  <div className="p-2.5 rounded-xl bg-gray-50 dark:bg-[#1a202c]/60 border border-gray-100 dark:border-gray-800">
                    <p className="text-[10px] text-gray-400">Вес</p>
                    <p className="text-sm font-black text-gray-900 dark:text-white">{Math.round(selectedMeal.weightGrams)} г</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-50 dark:bg-[#1a202c]/60 border border-gray-100 dark:border-gray-800">
                    <p className="text-[10px] text-gray-400">Калории</p>
                    <p className="text-sm font-black text-gray-900 dark:text-white">{Math.round(selectedMeal.calories)} ккал</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-50 dark:bg-[#1a202c]/60 border border-gray-100 dark:border-gray-800">
                    <p className="text-[10px] text-gray-400">Белки</p>
                    <p className="text-sm font-black text-gray-900 dark:text-white">{Math.round(selectedMeal.proteinGrams)} г</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-50 dark:bg-[#1a202c]/60 border border-gray-100 dark:border-gray-800">
                    <p className="text-[10px] text-gray-400">Жиры</p>
                    <p className="text-sm font-black text-gray-900 dark:text-white">{Math.round(selectedMeal.fatGrams)} г</p>
                  </div>
                  <div className="col-span-2 p-2.5 rounded-xl bg-gray-50 dark:bg-[#1a202c]/60 border border-gray-100 dark:border-gray-800">
                    <p className="text-[10px] text-gray-400">Углеводы</p>
                    <p className="text-sm font-black text-gray-900 dark:text-white">{Math.round(selectedMeal.carbsGrams)} г</p>
                  </div>
                </div>

                {selectedMeal.aiComment && (
                  <div className="mb-3 p-3 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mb-1">Комментарий ИИ-диетолога</p>
                    <p className="text-xs text-gray-700 dark:text-gray-200 whitespace-pre-wrap leading-relaxed">{selectedMeal.aiComment}</p>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button onClick={startEditing} className="flex-1 py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5">
                    <Pencil size={14} />
                    <span>Редактировать</span>
                  </button>
                  <button onClick={confirmDelete} className="px-3 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 text-xs font-bold flex items-center gap-1.5 border border-rose-200 dark:border-rose-800/50">
                    <Trash2 size={14} />
                    <span>Удалить</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NutritionPage;
