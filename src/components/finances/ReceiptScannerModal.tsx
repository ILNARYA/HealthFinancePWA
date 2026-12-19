import React, { useState, useRef } from 'react';
import {
  Camera, Upload, X, Check, Loader2,
  Receipt, Stethoscope, TestTube, Pill, HeartPulse,
  Store, CloudUpload
} from 'lucide-react';
import { useFamily } from '../../context/FamilyContext';
import type { Expense } from '../../types';
import { CustomSelect } from '../common/CustomSelect';
import { compressImage } from '../../utils/imageCompression';
import { parseDocument } from '../../config/api';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaveExpense: (expense: Expense) => void;
}

interface ParsedReceipt {
  merchant: string;
  date: string;
  category: Expense['category'];
  items: { name: string; price: number }[];
  total: number;
  doctor?: string;
  specialty?: string;
  fiscalNumber: string;
}

const categoryLabels: Record<Expense['category'], string> = {
  doctor: 'Приём врача',
  analysis: 'Анализы',
  medicine: 'Лекарства',
  procedure: 'Процедуры',
};

const categoryIcons: Record<Expense['category'], React.ComponentType<{ size?: number; className?: string }>> = {
  doctor: Stethoscope,
  analysis: TestTube,
  medicine: Pill,
  procedure: HeartPulse,
};

export const ReceiptScannerModal: React.FC<Props> = ({ isOpen, onClose, onSaveExpense }) => {
  const { members, activeMemberId, addExpenseToMember, pushExpense, appsScriptUrl } = useFamily();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState('');
  const [parsedData, setParsedData] = useState<ParsedReceipt | null>(null);
  const [targetMemberId, setTargetMemberId] = useState<string>(activeMemberId);
  const [syncToSheets, setSyncToSheets] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setParsedData(null);

    if (!appsScriptUrl) {
      setLoading(false);
      setError('Подключите базу Google Таблиц (шлюз Apps Script) в Настройках.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setLoading(true);
    setLoadingStep('Сжатие изображения...');
    try {
      const compressed = await compressImage(file);
      setLoadingStep('Распознавание документа через Gemini...');
      const res = await parseDocument('receipt', compressed.base64, compressed.mimeType);

      if (res && res.success && res.data) {
        const d = res.data;
        const categoryMap: Record<string, Expense['category']> = {
          'Анализы': 'analysis',
          'Приём врача': 'doctor',
          'Лекарства': 'medicine',
          'Стоматология': 'doctor',
          'Диагностика': 'procedure',
          'Прочее': 'procedure',
        };
        setParsedData({
          merchant: d.merchant || file.name.replace(/\.[^/.]+$/, ''),
          date: d.date || new Date().toISOString().split('T')[0],
          category: categoryMap[d.category] || 'medicine',
          items:
            Array.isArray(d.items) && d.items.length > 0
              ? d.items.map((it: any) => ({ name: String(it.name || ''), price: Number(it.price || 0) }))
              : [{ name: 'Медицинские услуги', price: Number(d.total) || 0 }],
          total: Number(d.total) || 0,
          doctor: d.doctor || '',
          specialty: d.specialty || '',
          fiscalNumber: '',
        });
        setLoading(false);
        return;
      }

      setLoading(false);
      setError(res?.message || 'Не удалось распознать чек. Проверьте ключ GEMINI_API_KEY на сервере.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      console.warn('Receipt parse error:', err);
      setLoading(false);
      setError('Не удалось распознать чек. Попробуйте другой снимок или внесите расход вручную.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = () => {
    if (!parsedData) return;

    const chosenMember = members.find((m) => m.id === targetMemberId) || members[0];

    const newExpense: Expense = {
      id: crypto.randomUUID(),
      title: parsedData.merchant,
      amount: parsedData.total,
      date: parsedData.date,
      category: parsedData.category,
      doctor: parsedData.doctor,
      specialty: parsedData.specialty,
      memberId: chosenMember.id,
      memberName: chosenMember.name,
    };

    onSaveExpense(newExpense);
    addExpenseToMember(chosenMember.id, parsedData.total);

    if (syncToSheets) {
      pushExpense({
        'ID_Траты': newExpense.id,
        'Дата': newExpense.date,
        'Месяц': newExpense.date?.slice(0, 7) || '',
        'Член_семьи': newExpense.memberName || '',
        'Категория_расхода': newExpense.category,
        'Название_услуги_или_лекарства': newExpense.title,
        'Сумма_руб': newExpense.amount,
        'Клиника_или_Врач': newExpense.doctor || '',
        'Специальность': newExpense.specialty || '',
        'Номер_чека_OCR': '',
      });
    }

    onClose();
    setParsedData(null);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in p-3.5 select-none">
      <div className="w-full max-w-[360px] bg-white dark:bg-[#161b26] rounded-3xl p-4.5 border border-purple-500/20 shadow-2xl animate-scale-in text-gray-900 dark:text-white max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-2.5 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 flex items-center justify-center text-purple-700 dark:text-purple-400">
              <Camera size={18} />
            </div>
            <div>
              <h3 className="text-sm font-extrabold tracking-tight">
                Фотосканер чеков
              </h3>
              <p className="text-[10px] text-gray-400">
                ИИ-распознавание аптек и клиник
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-400 hover:text-gray-700"
          >
            <X size={15} />
          </button>
        </div>

        {error && (
          <div className="mt-3 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200">
            {error}
          </div>
        )}

        {/* Camera / Upload Area */}
        {!parsedData && !loading && (
          <div className="mt-3.5 space-y-3">
            <div className="flex justify-center">
              {appsScriptUrl ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] text-emerald-700 dark:text-emerald-300 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Gemini OCR готов (серверный ключ)
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-[10px] text-purple-700 dark:text-purple-300 font-bold">
                  <span>OCR не настроен</span>
                  <span className="text-[9px] text-gray-400 font-normal">(подключите базу в Настройках)</span>
                </div>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf"
              capture="environment"
              onChange={handleFileUpload}
              className="hidden"
            />

            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-purple-300 dark:border-purple-600/60 hover:border-purple-600 rounded-3xl p-6 text-center cursor-pointer bg-purple-50/40 dark:bg-[#1a202c]/50 transition-all group shadow-xs"
            >
              <div className="w-14 h-14 rounded-2xl bg-white dark:bg-[#161b26] text-purple-700 dark:text-purple-400 flex items-center justify-center mx-auto mb-2.5 shadow-md group-hover:scale-105 transition-transform">
                <Camera size={26} />
              </div>
              <p className="text-sm font-bold text-gray-900 dark:text-white">
                Сфотографировать чек
              </p>
              <p className="text-xs text-gray-400 mt-0.5">
                Наведите камеру на бумажный чек или загрузите фото / PDF
              </p>
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-purple-100/70 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 text-xs font-bold">
                <Upload size={13} />
                <span>Выбрать из галереи</span>
              </div>
            </div>
          </div>
        )}

        {/* Scanning Progress */}
        {loading && (
          <div className="py-8 text-center space-y-4 animate-fade-in">
            <div className="relative w-20 h-28 mx-auto bg-gray-100 dark:bg-gray-800 rounded-2xl overflow-hidden border-2 border-purple-500 shadow-xl flex items-center justify-center">
              <Receipt size={36} className="text-purple-600 opacity-40" />
              {/* Animated Laser Scanning Line */}
              <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-purple-500 via-emerald-400 to-indigo-500 shadow-lg shadow-emerald-400/80 animate-bounce" />
            </div>
            <div>
              <p className="text-sm font-black text-gray-900 dark:text-white">
                ИИ считывает чек
              </p>
              <p className="text-xs text-purple-700 dark:text-purple-300 mt-1 min-h-[18px] font-medium">
                {loadingStep}
              </p>
            </div>
            <Loader2 size={24} className="animate-spin text-purple-600 mx-auto" />
          </div>
        )}

        {/* Parsed Result Form */}
        {parsedData && !loading && (
          <div className="mt-2.5 space-y-2.5 animate-fade-in">
            {/* Top Success Banner */}
            <div className="p-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold">
                <Check size={14} />
                <span className="text-[11px]">
                  Распознано через Gemini Vision
                </span>
              </div>
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                {parsedData.fiscalNumber}
              </span>
            </div>

            {/* Merchant & Sum */}
            <div className="bg-gray-50 dark:bg-[#1a202c] p-2.5 rounded-2xl border border-gray-200 dark:border-gray-700 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <Store size={15} className="text-purple-600 dark:text-purple-400 flex-shrink-0" />
                  <span className="text-xs font-bold truncate">{parsedData.merchant}</span>
                </div>
                <span className="text-sm font-black text-purple-700 dark:text-purple-300">
                  {parsedData.total.toLocaleString('ru-RU')} ₽
                </span>
              </div>

              {parsedData.doctor && (
                <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400 pt-1 border-t border-gray-200/50 dark:border-gray-700/50">
                  <Stethoscope size={13} className="text-purple-600" />
                  <span>Врач: <strong>{parsedData.doctor}</strong> ({parsedData.specialty})</span>
                </div>
              )}
            </div>

            {/* Itemized Table */}
            <div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1 px-1">
                Позиции чека ({parsedData.items.length})
              </p>
              <div className="bg-white dark:bg-[#1a202c] rounded-2xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800 overflow-hidden text-xs max-h-24 overflow-y-auto">
                {parsedData.items.map((item, idx) => (
                  <div key={idx} className="p-2 flex items-center justify-between">
                    <span className="text-gray-700 dark:text-gray-300 truncate pr-2 text-[11px]">
                      {item.name}
                    </span>
                    <span className="font-bold flex-shrink-0 text-[11px]">
                      {item.price.toLocaleString('ru-RU')} ₽
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Category and Family Member Selectors */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-[10px] font-bold text-gray-400 block mb-1">
                  Категория расходов
                </label>
                <div className="flex items-center gap-1.5 p-2 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 font-bold">
                  {React.createElement(categoryIcons[parsedData.category], { size: 14 })}
                  <span>{categoryLabels[parsedData.category]}</span>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-gray-400 block mb-1">
                  Член семьи
                </label>
                <CustomSelect
                  value={targetMemberId}
                  onChange={setTargetMemberId}
                  options={members.map((m) => ({ value: m.id, label: `${m.name} (${m.roleLabel})` }))}
                  buttonClassName="px-2.5 py-2 border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#1a202c] text-gray-900 dark:text-white"
                />
              </div>
            </div>

            {/* Google Sheets Sync Checkbox */}
            <div className="flex items-center justify-between p-2 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/40 text-xs">
              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                <CloudUpload size={15} />
                <span className="text-[10.5px] font-medium">Записать строку в Google Таблицу</span>
              </div>
              <input
                type="checkbox"
                checked={syncToSheets}
                onChange={(e) => setSyncToSheets(e.target.checked)}
                className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleSave}
                className="flex-1 py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-2xl font-bold text-xs shadow-lg shadow-purple-500/25 transition-all flex items-center justify-center gap-1.5"
              >
                <Check size={15} />
                <span>Добавить {parsedData.total.toLocaleString('ru-RU')} ₽</span>
              </button>
              <button
                type="button"
                onClick={() => setParsedData(null)}
                className="px-3 py-2.5 rounded-2xl border border-gray-200 dark:border-gray-700 text-xs text-gray-500 font-semibold"
              >
                Заново
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
