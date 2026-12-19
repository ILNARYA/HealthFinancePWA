import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import HealthIndex from '../components/dashboard/HealthIndex';
import BiomarkerCard from '../components/dashboard/BiomarkerCard';
import SpendingSummary from '../components/dashboard/SpendingSummary';
import type { HealthScore, Expense, AnalysisResult } from '../types';
import { Activity, Sparkles, Moon, Sun, BarChart3, Lock, Users, EyeOff, Bot, FileUp, Receipt } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useFamily } from '../context/FamilyContext';
import { FamilySwitcherModal } from '../components/family/FamilySwitcherModal';
import { AiDoctorModal } from '../components/ai/AiDoctorModal';
import { ReceiptScannerModal } from '../components/finances/ReceiptScannerModal';
import { generateMonthOptions, currentMonthId } from '../utils/months';

const ZERO_SCORE: HealthScore = {
  metabolism: 0,
  sleepRecovery: 0,
  immune: 0,
  kidney: 0,
  liver: 0,
  blood: 0,
  overall: 0,
};

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const monthOptions = React.useMemo(() => generateMonthOptions(12), []);
  const [selectedMonthId, setSelectedMonthId] = useState<string>(monthOptions[0]?.id || currentMonthId());
  const [showFamilyModal, setShowFamilyModal] = useState(false);
  const [showAiModal, setShowAiModal] = useState(false);
  const [showReceiptScanner, setShowReceiptScanner] = useState(false);
  const [expensesVersion, setExpensesVersion] = useState(0);
  const { isDark, toggleTheme } = useTheme();
  const { activeMember, lockApp, privacyMode, setPrivacyMode, viewScope, setViewScope } = useFamily();

  const analysis = React.useMemo<AnalysisResult | null>(() => {
    const saved = localStorage.getItem('app-last-analysis');
    if (!saved) return null;
    try {
      return JSON.parse(saved) as AnalysisResult;
    } catch {
      return null;
    }
  }, []);

  const hasUploadedAnalyses = Boolean(analysis?.biomarkers && analysis.biomarkers.length > 0);
  const isNewUser = !hasUploadedAnalyses;

  const selectedMonth = monthOptions.find((m) => m.id === selectedMonthId) || monthOptions[0];

  const currentMonthExpenses = React.useMemo(() => {
    let list: Expense[] = [];
    try {
      const saved = localStorage.getItem('app-expenses-list');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const prefix = selectedMonth?.prefix || currentMonthId();
          list = parsed.filter((e: Expense) => (e.date || '').startsWith(prefix));
        }
      }
    } catch {}

    if (viewScope === 'personal' && activeMember) {
      return list.filter((e) => {
        if (e.memberId) return e.memberId === activeMember.id;
        if (e.memberName && activeMember.name) return e.memberName.toLowerCase() === activeMember.name.toLowerCase();
        return true;
      });
    }
    return list;
  }, [selectedMonthId, selectedMonth, viewScope, activeMember, expensesVersion]);

  const handleSaveScannedExpense = (exp: Expense) => {
    try {
      const saved = localStorage.getItem('app-expenses-list');
      const list = saved ? JSON.parse(saved) : [];
      const updated = [exp, ...list];
      localStorage.setItem('app-expenses-list', JSON.stringify(updated));
    } catch {}
    setExpensesVersion((v) => v + 1);
    setShowReceiptScanner(false);
  };

  return (
    <div className="px-4 pt-3 pb-6 flex flex-col gap-4 w-full">
      {/* Top Header with Family Profile Switcher and Security Lock */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => setShowFamilyModal(true)}
          className="flex items-center gap-2.5 text-left group p-1 pr-2 rounded-2xl hover:bg-gray-100/70 dark:hover:bg-gray-800/60 transition-all min-w-0 flex-1 mr-1"
          title="Нажмите, чтобы открыть Семейный кабинет"
        >
          <div
            className="w-10 h-10 rounded-2xl text-white flex items-center justify-center font-black text-sm shadow-md flex-shrink-0"
            style={{ backgroundColor: activeMember.color }}
          >
            {activeMember.avatar}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-extrabold text-gray-900 dark:text-white tracking-tight leading-tight">
              Привет, {activeMember.name || 'Пользователь'}
            </h1>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[11px] text-gray-400 dark:text-gray-400 font-medium flex-shrink-0">
                {activeMember.roleLabel}
              </span>
              {isNewUser ? (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[9px] font-bold border border-purple-200 dark:border-purple-800 flex-shrink-0">
                  Новый профиль
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[9px] font-bold border border-emerald-200 dark:border-emerald-800 flex-shrink-0">
                  <Sparkles size={8} /> Норма
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          {/* View Scope Switcher: Личный vs Семейный */}
          <div className="flex items-center bg-gray-100/90 dark:bg-[#1e2433] p-0.5 rounded-xl border border-gray-200/50 dark:border-gray-800">
            <button
              onClick={() => setViewScope('personal')}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
                viewScope === 'personal'
                  ? 'bg-white dark:bg-[#2b3347] text-purple-700 dark:text-purple-300 shadow-xs'
                  : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
              title="Режим: Только мои личные расходы и анализы"
            >
              Мой
            </button>
            <button
              onClick={() => setViewScope('family')}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
                viewScope === 'family'
                  ? 'bg-white dark:bg-[#2b3347] text-purple-700 dark:text-purple-300 shadow-xs'
                  : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
              title="Режим: Общий семейный бюджет всей семьи"
            >
              Семья
            </button>
          </div>

          {/* Privacy Mode Quick Toggle Pill */}
          {privacyMode && (
            <button
              onClick={() => setPrivacyMode(false)}
              className="w-8 h-8 bg-purple-100 dark:bg-purple-950/80 rounded-xl flex items-center justify-center text-purple-700 dark:text-purple-300 shadow-xs border border-purple-300 dark:border-purple-800 transition-colors"
              title="Приватный режим включен. Нажмите, чтобы отключить"
            >
              <EyeOff size={15} />
            </button>
          )}

          {/* Quick Lock Button */}
          <button
            onClick={lockApp}
            className="w-8 h-8 bg-white dark:bg-[#1e2433] rounded-xl flex items-center justify-center text-gray-500 hover:text-purple-600 dark:text-gray-400 shadow-xs border border-gray-100 dark:border-gray-800 transition-colors"
            title="Заблокировать экран (PIN-код)"
          >
            <Lock size={15} />
          </button>
          {/* Dark Mode Quick Toggle */}
          <button
            onClick={toggleTheme}
            className="w-8 h-8 bg-white dark:bg-[#1e2433] rounded-xl flex items-center justify-center text-gray-500 dark:text-yellow-400 shadow-xs border border-gray-100 dark:border-gray-800 transition-colors"
            title={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
          >
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>

      {/* Quick Access Action Hub */}
      <div className="grid grid-cols-4 gap-2">
        <button
          onClick={() => navigate('/analyses')}
          className="p-2.5 rounded-2xl bg-white dark:bg-[#161b26] border border-purple-100/60 dark:border-purple-500/20 shadow-xs flex flex-col items-center justify-center gap-1 active:scale-95 transition-all hover:border-purple-300 group"
          title="Загрузить лабораторный бланк (PDF / фото)"
        >
          <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 flex items-center justify-center group-hover:scale-105 transition-transform">
            <FileUp size={16} />
          </div>
          <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300">+ Анализ</span>
        </button>

        <button
          onClick={() => setShowReceiptScanner(true)}
          className="p-2.5 rounded-2xl bg-white dark:bg-[#161b26] border border-purple-100/60 dark:border-purple-500/20 shadow-xs flex flex-col items-center justify-center gap-1 active:scale-95 transition-all hover:border-purple-300 group"
          title="Сканировать или внести чек расхода"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center group-hover:scale-105 transition-transform">
            <Receipt size={16} />
          </div>
          <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300">+ Чек</span>
        </button>

        <button
          onClick={() => setShowAiModal(true)}
          className="p-2.5 rounded-2xl bg-white dark:bg-[#161b26] border border-purple-100/60 dark:border-purple-500/20 shadow-xs flex flex-col items-center justify-center gap-1 active:scale-95 transition-all hover:border-purple-300 group"
          title="Консультация с ИИ-Врачом"
        >
          <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center group-hover:scale-105 transition-transform">
            <Bot size={16} />
          </div>
          <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300">ИИ-Врач</span>
        </button>

        <button
          onClick={() => setShowFamilyModal(true)}
          className="p-2.5 rounded-2xl bg-white dark:bg-[#161b26] border border-purple-100/60 dark:border-purple-500/20 shadow-xs flex flex-col items-center justify-center gap-1 active:scale-95 transition-all hover:border-purple-300 group"
          title="Семейный профиль и роли"
        >
          <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 flex items-center justify-center group-hover:scale-105 transition-transform">
            <Users size={16} />
          </div>
          <span className="text-[10px] font-bold text-gray-700 dark:text-gray-300">Семья</span>
        </button>
      </div>

      {/* Primary Visual Zone: Compact Health Radar */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400 truncate">
              Оценка здоровья
            </span>
            {isNewUser && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex-shrink-0">
                Нет данных
              </span>
            )}
          </div>

          <button
            onClick={() => navigate('/analyses?tab=charts')}
            className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/80 transition-all active:scale-95 shadow-2xs flex-shrink-0"
            title="Открыть все графики и диапазоны на странице Анализы"
          >
            <BarChart3 size={12} />
            <span>Графики →</span>
          </button>
        </div>

        {isNewUser && (
          <div className="bg-purple-50/80 dark:bg-purple-950/40 p-2.5 rounded-2xl border border-purple-100 dark:border-purple-900/40 flex items-center gap-2 text-xs">
            <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse flex-shrink-0" />
            <p className="text-[11px] text-purple-900 dark:text-purple-200 font-medium leading-relaxed">
              Загрузите первый лабораторный бланк, чтобы рассчитать персональный индекс здоровья.
            </p>
          </div>
        )}

        {/* Compact Health Radar Widget */}
        <HealthIndex
          score={ZERO_SCORE}
          selectedMonthId={selectedMonthId}
          onMonthChange={setSelectedMonthId}
          availableMonths={monthOptions.map((m) => ({ id: m.id, label: m.label }))}
          isEmpty={isNewUser}
        />
      </div>

      {/* Monthly Medical Finance Card */}
      <SpendingSummary
        expenses={currentMonthExpenses}
        monthLabel={selectedMonth?.label || ''}
      />

      {/* Key Biomarkers from the last uploaded analysis */}
      <div>
        <div className="flex items-center justify-between mb-2.5 px-1">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400">
              Показатели анализов крови
            </h3>
            <p className="text-[11px] text-gray-400 dark:text-gray-400">
              {isNewUser ? 'Ожидание первого медицинского бланка' : analysis?.fileName || 'Последний загруженный бланк'}
            </p>
          </div>
          {!isNewUser && (
            <span className="text-xs font-semibold text-purple-700 dark:text-purple-400">
              {analysis?.biomarkers.length || 0} пок.
            </span>
          )}
        </div>

        {isNewUser ? (
          <div className="bg-purple-50/40 dark:bg-[#161b26]/50 rounded-3xl p-5 border border-dashed border-purple-200 dark:border-purple-800/60 text-center">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 max-w-[260px] mx-auto">
              Биомаркеры появятся здесь после загрузки и разбора вашего первого бланка анализов
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {analysis?.biomarkers.map((bio) => (
              <BiomarkerCard key={bio.id} biomarker={bio} />
            ))}
          </div>
        )}
      </div>

      {/* History note when no trend data is available yet */}
      {!isNewUser && (
        <div className="bg-white dark:bg-[#161b26] rounded-3xl p-5 shadow-sm border border-purple-100/60 dark:border-purple-500/20 card-animate transition-colors">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white tracking-tight">
                Динамика индекса здоровья
              </h3>
              <p className="text-[11px] text-gray-400 dark:text-gray-400">
                История появится после накопления нескольких анализов
              </p>
            </div>
            <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 flex items-center justify-center text-purple-700 dark:text-purple-400">
              <Activity size={18} />
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Нет данных за прошлые периоды.
          </p>
        </div>
      )}

      {/* Family Cabinet Switcher Modal */}
      <FamilySwitcherModal
        isOpen={showFamilyModal}
        onClose={() => setShowFamilyModal(false)}
      />

      {/* AI Doctor Modal */}
      <AiDoctorModal
        isOpen={showAiModal}
        onClose={() => setShowAiModal(false)}
      />

      {/* Quick Receipt Scanner Modal */}
      <ReceiptScannerModal
        isOpen={showReceiptScanner}
        onClose={() => setShowReceiptScanner(false)}
        onSaveExpense={handleSaveScannedExpense}
      />
    </div>
  );
};

export default DashboardPage;
