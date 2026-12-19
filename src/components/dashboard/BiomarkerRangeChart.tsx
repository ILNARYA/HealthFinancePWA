import React from 'react';
import { FlaskConical } from 'lucide-react';

interface Props {
  isEmpty?: boolean;
  onUploadClick?: () => void;
}

const BiomarkerRangeChart: React.FC<Props> = ({ onUploadClick }) => {
  return (
    <div className="bg-white dark:bg-[#161b26] rounded-3xl p-5 shadow-sm border border-purple-100/60 dark:border-purple-500/20 card-animate relative transition-colors">
      <div className="flex items-center gap-3 mb-3 pb-3 border-b border-gray-100 dark:border-gray-800">
        <div className="w-10 h-10 rounded-2xl bg-purple-50 dark:bg-purple-950/50 flex items-center justify-center flex-shrink-0 border border-purple-100 dark:border-purple-900/40">
          <FlaskConical size={22} className="text-purple-700 dark:text-purple-400" />
        </div>
        <div>
          <p className="text-sm font-bold text-gray-900 dark:text-white tracking-tight">
            Диапазоны биомаркеров
          </p>
          <p className="text-[11px] text-gray-400 dark:text-gray-500">
            Динамика коридоров нормы
          </p>
        </div>
      </div>

      <div className="h-48 mt-2 p-4 rounded-2xl bg-gray-50/50 dark:bg-[#1a202c]/40 border border-dashed border-purple-200 dark:border-purple-800/60 flex flex-col items-center justify-center text-center">
        <p className="text-xs font-bold text-gray-800 dark:text-gray-200">
          Многолетняя динамика пока недоступна
        </p>
        <p className="text-[11px] text-gray-400 dark:text-gray-400 max-w-[280px] mt-1 leading-relaxed">
          Загрузите первый лабораторный бланк, чтобы система начала строить график коридоров нормы
        </p>
        {onUploadClick && (
          <button
            onClick={onUploadClick}
            className="mt-3 px-3 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-bold shadow-xs active:scale-95 transition-all"
          >
            + Загрузить анализ
          </button>
        )}
      </div>
    </div>
  );
};

export default BiomarkerRangeChart;
