import React, { useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Upload, AlertTriangle, CheckCircle2,
  XCircle, ShieldAlert, Sparkles, Loader2,
  FileCheck2, Moon, Sun, Lock, Users, Bot,
  Layers, BarChart3, FileText, Plus, KeyRound
} from 'lucide-react';
import type { AnalysisResult, Biomarker, BiomarkerCategory, HealthScore } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useFamily } from '../context/FamilyContext';
import { FamilySwitcherModal } from '../components/family/FamilySwitcherModal';
import { AiDoctorModal } from '../components/ai/AiDoctorModal';
import HealthIndex from '../components/dashboard/HealthIndex';
import BiomarkerRangeChart from '../components/dashboard/BiomarkerRangeChart';
import { CustomSelect } from '../components/common/CustomSelect';
import { generateMonthOptions, currentMonthId } from '../utils/months';
import { compressImage } from '../utils/imageCompression';
import { parseDocument } from '../config/api';

const ZERO_SCORE: HealthScore = {
  metabolism: 0,
  sleepRecovery: 0,
  immune: 0,
  kidney: 0,
  liver: 0,
  blood: 0,
  overall: 0,
};

const StatusBadge: React.FC<{ status: Biomarker['status'] }> = ({ status }) => {
  const config = {
    'in-range': {
      icon: CheckCircle2,
      text: 'В норме',
      cls: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800',
    },
    below: {
      icon: AlertTriangle,
      text: 'Ниже нормы',
      cls: 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800',
    },
    above: {
      icon: XCircle,
      text: 'Выше нормы',
      cls: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800',
    },
  };
  const c = config[status];
  const Icon = c.icon;

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border flex-shrink-0 ${c.cls}`}>
      <Icon size={11} />
      <span>{c.text}</span>
    </span>
  );
};

const categoryLabelsRu: Record<string, string> = {
  metabolism: 'Диета & Метаболизм',
  sleepRecovery: 'Сон & Восстановление',
  immune: 'Иммунитет',
  kidney: 'Почки',
  liver: 'Печень',
  blood: 'Кровь',
};

const biomarkerCategoryOptions = [
  { value: 'metabolism', label: 'Диета & Метаболизм' },
  { value: 'sleepRecovery', label: 'Сон & Восстановление' },
  { value: 'immune', label: 'Иммунитет' },
  { value: 'kidney', label: 'Почки' },
  { value: 'liver', label: 'Печень' },
  { value: 'blood', label: 'Кровь' },
];

const AnalysesPage: React.FC = () => {
  const { isDark, toggleTheme } = useTheme();
  const { activeMember, lockApp, appsScriptUrl, pushBiomarkers } = useFamily();
  const monthOptions = React.useMemo(() => generateMonthOptions(12), []);
  const [selectedMonthId, setSelectedMonthId] = useState<string>(monthOptions[0]?.id || currentMonthId());
  const selectedMonth = monthOptions.find((m) => m.id === selectedMonthId) || monthOptions[0];

  const [result, setResult] = useState<AnalysisResult | null>(() => {
    const saved = localStorage.getItem('app-last-analysis');
    return saved ? JSON.parse(saved) : null;
  });
  const isNewUser = !result || !result.biomarkers || result.biomarkers.length === 0;

  const [showFamilyModal, setShowFamilyModal] = useState(false);
  const [showAiDoctor, setShowAiDoctor] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [searchParams] = useSearchParams();
  const [subTab, setSubTab] = useState<'upload' | 'charts'>(() => {
    return searchParams.get('tab') === 'charts' ? 'charts' : 'upload';
  });
  const [activeChartTab, setActiveChartTab] = useState<'radar' | 'range'>('radar');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Manual biomarker entry form
  const [manualList, setManualList] = useState<Biomarker[]>([]);
  const [manualForm, setManualForm] = useState({
    name: '',
    value: '',
    unit: '',
    refMin: '',
    refMax: '',
    category: 'metabolism' as BiomarkerCategory,
    date: new Date().toISOString().split('T')[0],
  });

  const [aiLoading, setAiLoading] = useState(false);
  const [aiLoadingStep, setAiLoadingStep] = useState('');
  const [aiPreview, setAiPreview] = useState<AnalysisResult | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!appsScriptUrl) {
      setNotice('Подключите базу Google Таблиц (шлюз Apps Script) в Настройках. Пока можно добавить показатели вручную.');
      setShowManualForm(true);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setAiLoading(true);
    setAiLoadingStep('Сжатие изображения...');
    setNotice(null);
    try {
      const compressed = await compressImage(file);
      setAiLoadingStep('Распознавание бланка через Gemini...');
      const res = await parseDocument('analysis', compressed.base64, compressed.mimeType);
      if (res && res.success && res.data) {
        const d = res.data;
        const markers: Biomarker[] = Array.isArray(d.biomarkers)
          ? d.biomarkers.map((b: any) => {
              const value = Number(b.value);
              const refMin = Number(b.refMin);
              const refMax = Number(b.refMax);
              let status: Biomarker['status'] = 'in-range';
              if (b.status === 'low' || (refMax > refMin && value < refMin)) status = 'below';
              if (b.status === 'high' || (refMax > refMin && value > refMax)) status = 'above';
              return {
                id: crypto.randomUUID(),
                name: String(b.name || ''),
                category: 'blood' as BiomarkerCategory,
                value,
                unit: String(b.unit || ''),
                refMin,
                refMax,
                date: d.date || new Date().toISOString().split('T')[0],
                status,
              };
            })
          : [];
        setAiPreview({
          id: crypto.randomUUID(),
          fileName: file.name,
          date: d.date || new Date().toISOString().split('T')[0],
          biomarkers: markers,
          summary: `Распознано ${markers.length} биомаркеров из бланка (${d.laboratory || 'лаборатория не указана'}).`,
          recommendations: [],
        });
      } else {
        setNotice(res?.message || 'Не удалось распознать бланк.');
        setShowManualForm(true);
      }
    } catch {
      setNotice('Не удалось распознать бланк. Добавьте показатели вручную.');
      setShowManualForm(true);
    } finally {
      setAiLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmAiAnalysis = () => {
    if (!aiPreview || !aiPreview.biomarkers.length) return;
    localStorage.setItem('app-last-analysis', JSON.stringify(aiPreview));
    setResult(aiPreview);
    pushBiomarkers(aiPreview.biomarkers.map((b) => ({
      'ID_Записи': b.id,
      'Дата_анализа': b.date,
      'Пациент': activeMember.name || '',
      'Категория': b.category,
      'Биомаркер': b.name,
      'Значение': b.value,
      'Ед_изм': b.unit,
      'Норма_Мин': b.refMin,
      'Норма_Макс': b.refMax,
      'Статус_нормы': b.status === 'in-range' ? 'В норме' : b.status === 'below' ? 'Ниже нормы' : 'Выше нормы',
      'Клинический_комментарий': '',
    })));
    setAiPreview(null);
    setNotice('Анализ сохранён и отправлен в Google Таблицу.');
    setTimeout(() => setNotice(null), 4000);
  };

  const handleManualChange = (field: keyof typeof manualForm, value: string) => {
    setManualForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddManualBiomarker = (e: React.FormEvent) => {
    e.preventDefault();
    const name = manualForm.name.trim();
    const value = Number(manualForm.value);
    if (!name || !manualForm.value.trim() || Number.isNaN(value)) return;

    const refMin = manualForm.refMin.trim() === '' ? 0 : Number(manualForm.refMin);
    const refMax = manualForm.refMax.trim() === '' ? 0 : Number(manualForm.refMax);
    const status: Biomarker['status'] = refMax > refMin
      ? (value < refMin ? 'below' : value > refMax ? 'above' : 'in-range')
      : 'in-range';

    const biomarker: Biomarker = {
      id: crypto.randomUUID(),
      name,
      category: manualForm.category,
      value,
      unit: manualForm.unit.trim(),
      refMin,
      refMax,
      date: manualForm.date,
      status,
    };

    setManualList((prev) => [...prev, biomarker]);
    setManualForm((prev) => ({ ...prev, name: '', value: '', unit: '', refMin: '', refMax: '' }));
  };

  const handleSaveManualAnalysis = () => {
    if (manualList.length === 0) {
      setNotice('Добавьте хотя бы один показатель перед сохранением.');
      return;
    }
    const now = new Date();
    const newResult: AnalysisResult = {
      id: crypto.randomUUID(),
      fileName: `Ручной ввод — ${now.toLocaleDateString('ru-RU')}`,
      date: now.toISOString().split('T')[0],
      biomarkers: manualList,
      summary: `Показатели добавлены вручную (${manualList.length}).`,
      recommendations: [],
    };
    localStorage.setItem('app-last-analysis', JSON.stringify(newResult));
    setResult(newResult);
    setManualList([]);
    setShowManualForm(false);
    setNotice('Показатели сохранены. Автоматический ИИ-разбор появится после подключения Gemini.');
    setTimeout(() => setNotice(null), 4000);
  };

  return (
    <div className="px-4 pt-3 pb-6 flex flex-col gap-4 w-full overflow-x-hidden">
      {/* Header with Family Member & Security Lock */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => setShowFamilyModal(true)}
          className="flex items-center gap-2 p-1 pr-2 rounded-2xl bg-white dark:bg-[#1e2433] border border-purple-100 dark:border-purple-900/50 shadow-xs hover:border-purple-300 transition-all text-left min-w-0"
          title="Переключить профиль члена семьи"
        >
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center font-black text-white text-xs shadow-xs flex-shrink-0"
            style={{ backgroundColor: activeMember.color }}
          >
            {activeMember.avatar}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-xs font-black text-gray-900 dark:text-white truncate">
                {activeMember.name}
              </span>
              <Users size={11} className="text-purple-600 dark:text-purple-400" />
            </div>
            <span className="text-[10px] text-gray-400 dark:text-gray-400 block truncate">
              {activeMember.roleLabel}
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            onClick={lockApp}
            className="w-9 h-9 bg-white dark:bg-[#1e2433] rounded-2xl flex items-center justify-center text-gray-500 hover:text-purple-600 dark:text-gray-400 shadow-sm border border-gray-100 dark:border-gray-800 transition-colors"
            title="Заблокировать экран (PIN-код)"
          >
            <Lock size={16} />
          </button>
          <button
            onClick={toggleTheme}
            className="w-9 h-9 bg-white dark:bg-[#1e2433] rounded-2xl flex items-center justify-center text-gray-500 dark:text-yellow-400 shadow-sm border border-gray-100 dark:border-gray-800 transition-colors"
            title={isDark ? 'Светлая тема' : 'Тёмная тема'}
          >
            {isDark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </div>

      {/* Screen Title */}
      <div className="px-1 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight">
              Анализы и ИИ-разбор
            </h1>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Загрузка бланков и консультация ИИ
          </p>
        </div>
        <button
          onClick={() => setShowAiDoctor(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-100 dark:bg-purple-950/80 hover:bg-purple-200 text-purple-700 dark:text-purple-300 text-xs font-bold border border-purple-200 dark:border-purple-800 active:scale-95 transition-all shadow-xs flex-shrink-0"
        >
          <Bot size={14} />
          <span>Спросить ИИ</span>
        </button>
      </div>

      {/* Sub-tab Navigation: Upload / Clinical Charts */}
      <div className="flex bg-gray-100/80 dark:bg-[#1a202c] p-1 rounded-2xl border border-gray-200/50 dark:border-gray-800">
        <button
          onClick={() => setSubTab('upload')}
          className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            subTab === 'upload'
              ? 'bg-white dark:bg-[#2b3347] text-purple-700 dark:text-purple-300 shadow-xs'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          <FileText size={13} />
          <span>Бланки и загрузка</span>
        </button>
        <button
          onClick={() => setSubTab('charts')}
          className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            subTab === 'charts'
              ? 'bg-white dark:bg-[#2b3347] text-purple-700 dark:text-purple-300 shadow-xs'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
          }`}
        >
          <BarChart3 size={13} />
          <span>Графика и динамика</span>
        </button>
      </div>

      {/* Notice Banner */}
      {notice && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <KeyRound size={14} className="flex-shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {subTab === 'charts' ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400">
              Графики биомаркеров
            </span>
            <div className="flex items-center bg-gray-100/90 dark:bg-[#1e2433] p-0.5 rounded-xl border border-gray-200/50 dark:border-gray-800">
              <button
                onClick={() => setActiveChartTab('radar')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  activeChartTab === 'radar'
                    ? 'bg-white dark:bg-[#2b3347] text-purple-700 dark:text-purple-300 shadow-xs'
                    : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <Layers size={11} />
                <span>Паук (Score)</span>
              </button>
              <button
                onClick={() => setActiveChartTab('range')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                  activeChartTab === 'range'
                    ? 'bg-white dark:bg-[#2b3347] text-purple-700 dark:text-purple-300 shadow-xs'
                    : 'text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                <BarChart3 size={11} />
                <span>Свечи (Диапазоны)</span>
              </button>
            </div>
          </div>

          {activeChartTab === 'radar' ? (
            <HealthIndex
              score={ZERO_SCORE}
              selectedMonthId={selectedMonthId}
              onMonthChange={setSelectedMonthId}
              availableMonths={monthOptions.map((m) => ({ id: m.id, label: m.label }))}
              isEmpty={isNewUser}
            />
          ) : (
            <div className="space-y-3">
              <BiomarkerRangeChart
                isEmpty={isNewUser}
                onUploadClick={() => setSubTab('upload')}
              />
              <div className="bg-purple-50 dark:bg-purple-950/40 p-3 rounded-2xl border border-purple-100 dark:border-purple-900/50 flex items-center justify-between text-xs">
                <span className="text-purple-900 dark:text-purple-200 font-semibold">
                  Период наблюдения: {selectedMonth?.label || ''}
                </span>
                <button
                  onClick={() => setActiveChartTab('radar')}
                  className="text-purple-700 dark:text-purple-400 font-bold hover:underline"
                >
                  К паук-диаграмме →
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Upload Zone */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="relative overflow-hidden border-2 border-dashed border-purple-300 dark:border-purple-600/60 hover:border-purple-600 dark:hover:border-purple-400 rounded-3xl p-4.5 text-center cursor-pointer bg-purple-50/30 dark:bg-[#161b26]/50 hover:bg-purple-50/60 transition-all duration-300 group shadow-sm w-full"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={handleFileUpload}
              className="hidden"
            />
            <div className="w-12 h-12 bg-white dark:bg-[#1e2433] rounded-2xl mx-auto mb-2 flex items-center justify-center text-purple-700 dark:text-purple-400 shadow-md group-hover:scale-110 transition-transform">
              <Upload size={20} />
            </div>
            <p className="text-sm font-bold text-gray-800 dark:text-white">
              Загрузить фото или скан PDF
            </p>
            <p className="text-xs text-gray-400 dark:text-gray-400 mt-0.5">
              Поддерживаются форматы PDF, JPEG, PNG из любых лабораторий
            </p>
          </div>

          {/* AI recognition progress */}
          {aiLoading && (
            <div className="bg-white dark:bg-[#161b26] rounded-3xl p-6 text-center border border-purple-100/60 dark:border-purple-500/20 shadow-sm w-full">
              <Loader2 size={28} className="animate-spin text-purple-600 mx-auto mb-2" />
              <p className="text-xs font-bold text-gray-900 dark:text-white">{aiLoadingStep}</p>
            </div>
          )}

          {/* AI preview for confirmation */}
          {aiPreview && !aiLoading && (
            <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20 w-full">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">Предпросмотр распознанного анализа</h3>
                <span className="text-[10px] font-bold text-purple-700 dark:text-purple-300">{aiPreview.biomarkers.length} пок.</span>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-3">{aiPreview.fileName} · {aiPreview.date}</p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {aiPreview.biomarkers.map((b) => (
                  <div key={b.id} className="flex items-center justify-between text-xs border-b border-gray-100 dark:border-gray-800 pb-1.5">
                    <span className="text-gray-800 dark:text-gray-200 truncate">{b.name}</span>
                    <span className="font-bold text-purple-700 dark:text-purple-300">{b.value} {b.unit}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-3">
                <button onClick={handleConfirmAiAnalysis} className="flex-1 py-2 bg-purple-700 text-white rounded-xl text-xs font-bold">Сохранить анализ</button>
                <button onClick={() => { setAiPreview(null); setShowManualForm(true); }} className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-xl text-xs text-gray-500">Вручную</button>
              </div>
            </div>
          )}

          {/* Empty State for Clean Slate */}
          {!result && !showManualForm && !aiLoading && !aiPreview && (
            <div className="bg-white dark:bg-[#161b26] rounded-3xl p-6 text-center border border-purple-100/60 dark:border-purple-500/20 shadow-sm w-full card-animate">
              <div className="w-12 h-12 bg-purple-50 dark:bg-purple-950/60 rounded-2xl flex items-center justify-center text-purple-700 dark:text-purple-400 mx-auto mb-2.5">
                <Sparkles size={22} />
              </div>
              <h3 className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider mb-1">
                У вас пока нет загруженных анализов
              </h3>
              <p className="text-xs text-gray-400 max-w-[280px] mx-auto leading-relaxed">
                Загрузите бланк выше (после подключения Gemini) или добавьте показатели вручную.
              </p>
              <button
                onClick={() => setShowManualForm(true)}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold shadow-xs active:scale-95 transition-all"
              >
                <Plus size={13} />
                <span>Добавить показатели вручную</span>
              </button>
            </div>
          )}

          {/* Manual Biomarker Entry Form */}
          {showManualForm && (
            <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20 card-animate w-full">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Ручное добавление показателей
                </h3>
                <button
                  onClick={() => setShowManualForm(false)}
                  className="text-[11px] font-bold text-purple-700 dark:text-purple-400"
                >
                  Закрыть
                </button>
              </div>

              <form onSubmit={handleAddManualBiomarker} className="space-y-2.5">
                <div>
                  <label className="text-[10px] font-bold text-gray-400 block mb-1">Название показателя *</label>
                  <input
                    type="text"
                    value={manualForm.name}
                    onChange={(e) => handleManualChange('name', e.target.value)}
                    placeholder="Например: Глюкоза натощак"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1">Значение *</label>
                    <input
                      type="number"
                      step="any"
                      value={manualForm.value}
                      onChange={(e) => handleManualChange('value', e.target.value)}
                      placeholder="5.1"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1">Ед. изм.</label>
                    <input
                      type="text"
                      value={manualForm.unit}
                      onChange={(e) => handleManualChange('unit', e.target.value)}
                      placeholder="ммоль/л"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1">Норма min</label>
                    <input
                      type="number"
                      step="any"
                      value={manualForm.refMin}
                      onChange={(e) => handleManualChange('refMin', e.target.value)}
                      placeholder="3.9"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 block mb-1">Норма max</label>
                    <input
                      type="number"
                      step="any"
                      value={manualForm.refMax}
                      onChange={(e) => handleManualChange('refMax', e.target.value)}
                      placeholder="5.8"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-gray-400 block mb-1">Клиническая группа</label>
                  <CustomSelect
                    value={manualForm.category}
                    onChange={(val) => handleManualChange('category', val)}
                    options={biomarkerCategoryOptions}
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} />
                  <span>Добавить показатель</span>
                </button>
              </form>

              {manualList.length > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800 space-y-2">
                  <p className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
                    Добавлено: {manualList.length}
                  </p>
                  {manualList.map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-xs">
                      <span className="text-gray-800 dark:text-gray-200 truncate">{b.name}</span>
                      <span className="font-bold text-purple-700 dark:text-purple-300">{b.value} {b.unit}</span>
                    </div>
                  ))}
                  <button
                    onClick={handleSaveManualAnalysis}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 size={14} />
                    <span>Сохранить анализ</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Analysis Result */}
          {result && !showManualForm && (
            <div className="flex flex-col gap-3.5 card-animate w-full">
              {/* File Card Header */}
              <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20 flex items-center justify-between transition-colors w-full overflow-hidden">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-10 h-10 bg-purple-50 dark:bg-purple-950/60 rounded-2xl flex items-center justify-center text-purple-700 dark:text-purple-400 flex-shrink-0">
                    <FileCheck2 size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                      {result.fileName}
                    </p>
                    <p className="text-[11px] text-gray-400 dark:text-gray-400 mt-0.5 truncate">
                      Пациент: {activeMember.name} · {result.date}
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-bold text-purple-800 dark:text-purple-300 bg-purple-100/70 dark:bg-purple-950/80 px-2 py-0.5 rounded-xl flex-shrink-0 ml-1.5">
                  {result.biomarkers.length} пок.
                </span>
              </div>

              {/* Biomarkers Table / Cards */}
              <div className="bg-white dark:bg-[#161b26] rounded-3xl p-4 shadow-sm border border-purple-100/60 dark:border-purple-500/20 transition-colors w-full overflow-hidden">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white tracking-tight">
                    Показатели
                  </h3>
                  <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-full border border-rose-100 dark:border-rose-900/50 flex-shrink-0">
                    {result.biomarkers.filter((b) => b.status !== 'in-range').length} отклонения
                  </span>
                </div>

                <div className="space-y-2.5">
                  {result.biomarkers.map((bio) => {
                    const isOutlier = bio.status !== 'in-range';
                    return (
                      <div
                        key={bio.id}
                        className={`p-3 rounded-2xl border transition-all w-full overflow-hidden ${
                          isOutlier
                            ? 'border-rose-200/80 dark:border-rose-900/50 bg-rose-50/30 dark:bg-rose-950/20'
                            : 'border-gray-100 dark:border-gray-800 bg-gray-50/40 dark:bg-[#1a202c]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5 gap-1.5">
                          <div className="flex items-center gap-1 min-w-0 flex-1">
                            <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                              {bio.name}
                            </span>
                            <span className="text-[9px] font-semibold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950 px-1.5 py-0.5 rounded flex-shrink-0">
                              {categoryLabelsRu[bio.category] || bio.category}
                            </span>
                          </div>
                          <StatusBadge status={bio.status} />
                        </div>

                        <div className="flex items-baseline justify-between text-xs gap-1">
                          <div className="min-w-0 flex items-baseline gap-1">
                            <span className="text-base font-black text-gray-900 dark:text-white">
                              {bio.value}
                            </span>
                            <span className="text-gray-400 font-medium text-[11px] truncate">
                              {bio.unit}
                            </span>
                          </div>
                          <span className="text-[11px] text-gray-400 dark:text-gray-400 font-medium truncate text-right flex-shrink-0">
                            Норма: {bio.refMin}–{bio.refMax} {bio.unit}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Disclaimer */}
              <div className="bg-amber-50/70 dark:bg-amber-950/30 rounded-2xl p-3 border border-amber-200/80 dark:border-amber-900/50 flex items-start gap-2.5 w-full">
                <ShieldAlert size={16} className="text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                <p className="text-[10px] text-amber-900 dark:text-amber-200 leading-normal">
                  <strong>Медицинский дисклеймер:</strong> разбор носит исключительно информационный характер и не заменяет врачебного диагноза. Обязательно проконсультируйтесь с лечащим врачом.
                </p>
              </div>
            </div>
          )}
        </>
      )}

      {/* Family Cabinet Switcher Modal */}
      <FamilySwitcherModal
        isOpen={showFamilyModal}
        onClose={() => setShowFamilyModal(false)}
      />

      {/* AI Doctor Assistant Modal */}
      <AiDoctorModal
        isOpen={showAiDoctor}
        onClose={() => setShowAiDoctor(false)}
        biomarkers={result?.biomarkers || []}
        clinicalSummary={result?.summary || ''}
      />
    </div>
  );
};

export default AnalysesPage;
