/**
 * Centralized API configuration & Google Apps Script backend integration.
 *
 * URL-гейтвея выбирается по приоритету:
 *   1. Сохранённый URL в localStorage (общий для устройства/семьи).
 *   2. URL-параметр приглашения (?api=...&family=... или ?syncUrl=...).
 *   3. VITE_APPS_SCRIPT_URL из окружения (fallback).
 */

const STORAGE_KEY = 'app-google-script-url';
const FAMILY_STORAGE_KEY = 'app-family-id';

export const DEFAULT_APPS_SCRIPT_URL: string =
  (import.meta.env.VITE_APPS_SCRIPT_URL as string) || '';

export const TEMPLATE_SHEET_URL: string =
  (import.meta.env.VITE_TEMPLATE_SHEET_URL as string) ||
  'https://docs.google.com/spreadsheets/d/1zf03OeKysENwtL2gLEsIhDse_rK37oGCgaYFzlgXe7Q/copy';

export const getAppsScriptUrl = (): string => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved.trim().startsWith('http')) {
      return saved.trim();
    }
  } catch (e) {
    console.warn('Could not read from localStorage:', e);
  }

  try {
    const urlParams = new URLSearchParams(window.location.search);
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const hashParams = new URLSearchParams(hashQuery);
    const incoming =
      urlParams.get('api') ||
      urlParams.get('syncUrl') ||
      urlParams.get('scriptUrl') ||
      hashParams.get('api') ||
      hashParams.get('syncUrl') ||
      hashParams.get('scriptUrl');
    if (incoming) {
      const decoded = decodeURIComponent(incoming).trim();
      if (decoded.startsWith('http')) {
        return decoded;
      }
    }
  } catch {
    // ignore
  }

  return DEFAULT_APPS_SCRIPT_URL;
};

export const saveAppsScriptUrl = (url: string): void => {
  try {
    const clean = url.trim();
    if (clean && clean.startsWith('http')) {
      localStorage.setItem(STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (e) {
    console.warn('Could not write to localStorage:', e);
  }
};

export const getFamilyId = (): string => {
  try {
    const saved = localStorage.getItem(FAMILY_STORAGE_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }

  try {
    const urlParams = new URLSearchParams(window.location.search);
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const hashParams = new URLSearchParams(hashQuery);
    const fam = urlParams.get('family') || hashParams.get('family');
    if (fam && fam.trim()) {
      localStorage.setItem(FAMILY_STORAGE_KEY, fam.trim());
      return fam.trim();
    }
  } catch {
    // ignore
  }

  return '';
};

/**
 * SHA-256 хэш пароля с солью от email/ID (Web Crypto API).
 * Пароль в открытом виде никогда не отправляется и не сохраняется.
 */
export async function hashPassword(password: string, salt: string): Promise<string> {
  const normalizedSalt = salt.toLowerCase().trim();
  const data = new TextEncoder().encode(`${normalizedSalt}::${password}`);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
}

export interface RemoteUserRecord {
  ID_Пользователя?: string;
  Персональный_ID?: string;
  Фамилия?: string;
  Имя?: string;
  Отчество?: string;
  Роль_в_семье?: string;
  Email?: string;
  Год_рождения?: number | string;
  Пол?: string;
  Рост_см?: number | string;
  Вес_кг?: number | string;
  ИМТ?: number | string;
  Группа_крови?: string;
  Полис_ОМС?: string;
  Дата_регистрации?: string;
  twoFactorEnabled?: boolean;
  [key: string]: any;
}

async function postAction(payload: Record<string, unknown>): Promise<any> {
  const url = getAppsScriptUrl();
  if (!url) {
    return { success: false, error: 'NO_GATEWAY', message: 'Не настроен URL шлюза Apps Script. Откройте Настройки и подключите базу.' };
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err.message || 'NETWORK_ERROR', message: 'Сетевая ошибка при обращении к серверу.' };
  }
}

export async function pingAppsScript(): Promise<{ success: boolean; message?: string }> {
  const url = getAppsScriptUrl();
  if (!url) return { success: false, message: 'URL шлюза не задан.' };
  try {
    const res = await fetch(`${url}?action=ping`, { method: 'GET' });
    const data = await res.json();
    return { success: Boolean(data && data.success), message: data?.status || (data?.error as string) };
  } catch (err: any) {
    return { success: false, message: err.message || 'Нет соединения со шлюзом.' };
  }
}

export async function checkUser(email: string): Promise<{ exists: boolean; user?: RemoteUserRecord | null }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return { exists: false, user: null };
  const url = getAppsScriptUrl();
  if (!url) return { exists: false, user: null };
  try {
    const res = await fetch(`${url}?action=checkUser&email=${encodeURIComponent(cleanEmail)}`, { method: 'GET' });
    const data = await res.json();
    return { exists: Boolean(data?.success && data?.exists), user: data?.user || null };
  } catch {
    return { exists: false, user: null };
  }
}

export interface RegisterPayload {
  email: string;
  passwordHash: string;
  firstName?: string;
  lastName?: string;
  middleName?: string;
  birthYear?: number;
  gender?: string;
  height?: number;
  weight?: number;
  bmi?: number;
  bloodType?: string;
  policyOMS?: string;
  familyRole?: string;
}

export async function registerUserRemote(payload: RegisterPayload): Promise<any> {
  return postAction({ action: 'registerUser', ...payload });
}

export async function loginUserRemote(email: string, passwordHash: string): Promise<any> {
  return postAction({ action: 'loginUser', email: email.trim().toLowerCase(), passwordHash });
}

export async function sendVerificationCode(email: string, purpose: string = 'reset_password'): Promise<any> {
  return postAction({ action: 'sendVerificationCode', email: email.trim().toLowerCase(), purpose });
}

export async function verifyCodeAndResetPassword(
  email: string,
  code: string,
  newPasswordHash: string,
): Promise<any> {
  return postAction({ action: 'verifyCodeAndResetPassword', email: email.trim().toLowerCase(), code: code.trim(), newPasswordHash });
}

export async function verifyCode(email: string, code: string): Promise<any> {
  return postAction({ action: 'verifyCode', email: email.trim().toLowerCase(), code: code.trim() });
}

export async function deleteRemoteUser(email: string): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return false;
  const res = await postAction({ action: 'deleteUser', email: cleanEmail });
  return Boolean(res && res.success);
}

// === Двусторонняя синхронизация (строго по familyId) ===

export async function pullAll(familyId: string): Promise<any> {
  return postAction({ action: 'pullAll', familyId });
}

export async function syncExpenseRemote(familyId: string, data: Record<string, unknown>): Promise<any> {
  return postAction({ action: 'syncExpense', familyId, data });
}

export async function deleteExpenseRemote(familyId: string, id: string): Promise<any> {
  return postAction({ action: 'deleteExpense', familyId, id });
}

export async function syncBiomarkersRemote(familyId: string, items: Record<string, unknown>[]): Promise<any> {
  return postAction({ action: 'syncBiomarkers', familyId, items });
}

export async function syncMealRemote(familyId: string, data: Record<string, unknown>): Promise<any> {
  return postAction({ action: 'syncMeal', familyId, data });
}

export async function deleteMealRemote(familyId: string, id: string): Promise<any> {
  return postAction({ action: 'deleteMeal', familyId, id });
}

// === Gemini relay (ключ берётся на сервере, не передаётся с клиента) ===

export async function parseDocument(
  mode: 'receipt' | 'analysis' | 'food' | 'nutrition_review',
  imageBase64: string,
  mimeType: string,
  context?: Record<string, unknown>,
): Promise<any> {
  const url = getAppsScriptUrl();
  if (!url) return { success: false, error: 'NO_GATEWAY', message: 'Не настроен URL шлюза Apps Script.' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'parseDocument', mode, image: imageBase64, mimeType, context }),
      signal: controller.signal,
    });
    const data = await res.json();
    // Протокол требует, чтобы успешный ответ обязательно содержал распарсенные данные.
    // Если сервер вернул { success: true } без объекта data (например, старая версия шлюза
    // провалилась в дефолтную ветку) — считаем это ошибкой протокола.
    if (
      data &&
      data.success === true &&
      (!data.data || typeof data.data !== 'object' || Array.isArray(data.data) || Object.keys(data.data).length === 0)
    ) {
      return {
        success: false,
        error: 'EMPTY_RESPONSE',
        message: 'Бэкенд вернул пустой ответ (возможно, не опубликована новая версия Google Apps Script)',
      };
    }
    return data;
  } catch (err: any) {
    return { success: false, error: 'PARSE_FAILED', message: err.name === 'AbortError' ? 'Превышен таймаут запроса (180 секунд / 3 минуты).' : (err.message || 'Сетевая ошибка.') };
  } finally {
    clearTimeout(timer);
  }
}
