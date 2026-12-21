import React, { useEffect, useRef, useState } from 'react';
import {
  Stethoscope, Send, Bot, ShieldAlert, Loader2, Sparkles, Trash2, WifiOff,
} from 'lucide-react';
import type { Biomarker } from '../types';
import { useFamily } from '../context/FamilyContext';

interface Message {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  time: string;
  model?: string;
}

const CACHE_KEY = 'app-doctor-chat';

const quickPrompts = [
  'Что значат мои отклонения в анализах?',
  'Как часто сдавать анализы в моём возрасте?',
  'Какую диету и образ жизни скорректировать?',
  'К какому профильному врачу записаться?',
];

function loadBiomarkers(): Biomarker[] {
  try {
    const analysis = JSON.parse(localStorage.getItem('app-last-analysis') || 'null');
    if (analysis && Array.isArray(analysis.biomarkers)) return analysis.biomarkers;
  } catch {}
  return [];
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const DoctorPage: React.FC = () => {
  const { userProfile, activeMember, appsScriptUrl } = useFamily();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const welcomeText = React.useMemo(() => {
    return `Здравствуйте, ${activeMember.name || userProfile.firstName || 'пациент'}! Я ваш персональный ИИ-Доктор. Я помогу разобрать показатели анализов, объяснить отклонения и подсказать дальнейшие шаги. Что вас интересует?`;
  }, [activeMember.name, userProfile.firstName]);

  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
      if (Array.isArray(cached) && cached.length > 0) return cached;
    } catch {}
    return [{
      id: 'welcome',
      sender: 'ai',
      text: '',
      time: nowTime(),
    }];
  });

  // Подставляем актуальное приветствие, если чат пустой.
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === 'welcome' && !prev[0].text) {
        return [{ ...prev[0], text: welcomeText }];
      }
      return prev;
    });
  }, [welcomeText]);

  useEffect(() => {
    localStorage.setItem(CACHE_KEY, JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Однократная подгрузка серверной истории чата (объединяется с локальным кэшем).
  useEffect(() => {
    if (!appsScriptUrl || !userProfile.email) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(appsScriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'loadChatHistory', email: userProfile.email }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data?.success || !Array.isArray(data.messages) || !data.messages.length) return;
        setMessages((prev) => {
          const existing = new Set(prev.map((m) => `${m.text}|${m.time}`));
          const restored: Message[] = data.messages
            .map((m: any, i: number) => ({
              id: `hist-${Date.now()}-${i}`,
              sender: (m.role === 'user' ? 'user' : 'ai') as 'user' | 'ai',
              text: String(m.text || ''),
              time: m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
              model: m.model ? String(m.model) : undefined,
            }))
            .filter((m: Message) => m.text && !existing.has(`${m.text}|${m.time}`));
          return restored.length ? [...restored, ...prev] : prev;
        });
      } catch {
        // история не критична
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appsScriptUrl, userProfile.email]);

  const buildContext = (): string => {
    const age = new Date().getFullYear() - (activeMember.birthYear || userProfile.birthYear || 1995);
    const gender = activeMember.gender === 'female' ? 'Женский' : 'Мужской';
    const height = activeMember.height ?? userProfile.height ?? 175;
    const weight = activeMember.weight ?? userProfile.weight ?? 70;
    const bmi = activeMember.bmi ?? userProfile.bmi ?? 22;
    const biomarkers = loadBiomarkers();
    const abnormal = biomarkers.filter((b) => b.status !== 'in-range');
    return `Пациент: ${activeMember.name || userProfile.firstName || 'Пациент'}, пол: ${gender}, возраст: ${age} лет, рост: ${height} см, вес: ${weight} кг, ИМТ: ${bmi} кг/м², группа крови: ${userProfile.bloodType || 'не указана'}.\n` +
      `Биомаркеры пациента:\n${biomarkers.map((b) => `${b.name}: ${b.value} ${b.unit} (норма: ${b.refMin}-${b.refMax}, статус: ${b.status})`).join('\n') || 'нет загруженных анализов'}\n` +
      `Отклонения от нормы: ${abnormal.map((b) => b.name).join(', ') || 'нет'}.`;
  };

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || input).trim();
    if (!text || loading) return;

    const userMsg: Message = { id: crypto.randomUUID(), sender: 'user', text, time: nowTime() };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180000);

    try {
      if (!appsScriptUrl || !appsScriptUrl.includes('script.google.com')) {
        setMessages((prev) => [...prev, {
          id: crypto.randomUUID(),
          sender: 'ai',
          text: '⚠️ Облачный шлюз ИИ-Доктора не подключён. Откройте Настройки и подключите Google Таблицу (Apps Script), чтобы получать персональные ответы на основе ваших анализов.',
          time: nowTime(),
          model: 'offline',
        }]);
        return;
      }

      const res = await fetch(appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'geminiChat',
          prompt: text,
          systemInstruction: buildContext(),
          email: userProfile.email || '',
        }),
        signal: controller.signal,
      });

      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.text) {
          setMessages((prev) => [...prev, {
            id: crypto.randomUUID(),
            sender: 'ai',
            text: String(data.text),
            time: nowTime(),
            model: data.model ? String(data.model) : undefined,
          }]);
          return;
        }
        const errText = data?.success === true && !data?.text
          ? 'Бэкенд вернул пустой ответ (возможно, не опубликована новая версия Google Apps Script)'
          : (data?.message || data?.error || 'Ошибка сервера.');
        setMessages((prev) => [...prev, {
          id: crypto.randomUUID(),
          sender: 'ai',
          text: `⚠️ ${errText}`,
          time: nowTime(),
          model: 'error',
        }]);
        return;
      }

      setMessages((prev) => [...prev, {
        id: crypto.randomUUID(),
        sender: 'ai',
        text: '⚠️ Сетевая ошибка при обращении к облачному шлюзу. Попробуйте ещё раз.',
        time: nowTime(),
        model: 'error',
      }]);
    } catch (err) {
      setMessages((prev) => [...prev, {
        id: crypto.randomUUID(),
        sender: 'ai',
        text: `⚠️ ${(err as Error)?.message || 'Неизвестная ошибка.'}`,
        time: nowTime(),
        model: 'error',
      }]);
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  };

  const clearChat = () => {
    const fresh: Message = { id: 'welcome', sender: 'ai', text: welcomeText, time: nowTime() };
    setMessages([fresh]);
  };

  const isCloud = Boolean(appsScriptUrl && appsScriptUrl.includes('script.google.com'));

  return (
    <div className="px-4 pt-3 pb-6 flex flex-col gap-3 w-full">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-700 dark:text-indigo-300 shadow-xs border border-indigo-100 dark:border-indigo-900/50">
            <Bot size={20} />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight flex items-center gap-1.5">
              ИИ-Доктор
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 flex items-center gap-0.5">
                <Sparkles size={9} /> AI
              </span>
            </h1>
            <p className="text-[11px] text-gray-400 dark:text-gray-400 flex items-center gap-1">
              {isCloud ? (
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Cloud Шлюз подключён
                </span>
              ) : (
                <span className="flex items-center gap-1 text-gray-400">
                  <WifiOff size={10} /> Шлюз не подключён
                </span>
              )}
            </p>
          </div>
        </div>
        <button
          onClick={clearChat}
          className="w-9 h-9 rounded-2xl bg-white dark:bg-[#1e2433] flex items-center justify-center text-gray-400 hover:text-rose-500 border border-gray-100 dark:border-gray-800 shadow-xs transition-colors"
          title="Очистить историю чата"
        >
          <Trash2 size={16} />
        </button>
      </div>

      {/* Context hint */}
      <div className="px-3 py-2 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 text-[11px] text-indigo-800 dark:text-indigo-200 leading-relaxed">
        ИИ-Доктор использует параметры профиля и загруженные биомаркеры активного члена семьи. Ответы носят информационный характер.
      </div>

      {/* Chat history */}
      <div className="flex flex-col gap-3">
        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[88%] p-3 rounded-2xl shadow-xs leading-relaxed whitespace-pre-wrap text-[12px] ${
                m.sender === 'user'
                  ? 'bg-indigo-700 text-white rounded-br-none'
                  : 'bg-white dark:bg-[#161b26] text-gray-900 dark:text-gray-100 border border-indigo-100/60 dark:border-indigo-500/20 rounded-bl-none'
              }`}
            >
              {m.sender === 'ai' && (
                <div className="flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 mb-1">
                  <Stethoscope size={11} />
                  <span>ИИ-Доктор</span>
                  {m.model && m.model !== 'offline' && m.model !== 'error' && (
                    <span className="text-[8px] font-medium bg-indigo-100 dark:bg-indigo-900/60 text-indigo-500 dark:text-indigo-300 px-1.5 py-0.5 rounded-md ml-1">
                      {m.model}
                    </span>
                  )}
                </div>
              )}
              <div>{m.text}</div>
            </div>
            <span className="text-[9px] text-gray-400 mt-0.5 px-1">{m.time}</span>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 p-3 rounded-2xl bg-white dark:bg-[#161b26] border border-indigo-100/60 dark:border-indigo-500/20 text-gray-500 text-xs w-fit">
            <Loader2 size={14} className="animate-spin text-indigo-600" />
            <span>ИИ-Доктор изучает ваши биомаркеры и формирует ответ...</span>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Quick prompts */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {quickPrompts.map((qp) => (
          <button
            key={qp}
            onClick={() => handleSend(qp)}
            disabled={loading}
            className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-[#161b26] hover:bg-indigo-50 dark:hover:bg-indigo-950/80 px-2.5 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800/80 shadow-2xs whitespace-nowrap flex-shrink-0 active:scale-95 transition-all"
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Input bar */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          placeholder="Спросите ИИ-Доктора о ваших анализах..."
          className="flex-1 px-3 py-2.5 text-xs rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#161b26] text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500"
        />
        <button
          onClick={() => handleSend()}
          disabled={!input.trim() || loading}
          className="w-10 h-10 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-40 text-white flex items-center justify-center shadow-xs active:scale-95 transition-all flex-shrink-0"
        >
          <Send size={16} />
        </button>
      </div>

      {/* Legal disclaimer */}
      <div className="flex items-start gap-1.5 px-3 py-2 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/40 text-[10px] text-amber-800 dark:text-amber-200 leading-normal">
        <ShieldAlert size={13} className="flex-shrink-0 mt-0.5" />
        <span>ИИ-Доктор не ставит клинический диагноз. Консультация носит информационный характер и не заменяет очный визит к врачу.</span>
      </div>
    </div>
  );
};

export default DoctorPage;
