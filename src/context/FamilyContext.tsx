import React, { createContext, useContext, useState, useEffect } from 'react';
import type { FamilyMember, UserProfile, FamilyInvite, Meal } from '../types';
import {
  DEFAULT_APPS_SCRIPT_URL,
  getAppsScriptUrl,
  saveAppsScriptUrl,
  pullAll,
  syncExpenseRemote,
  deleteExpenseRemote as deleteExpenseRemoteApi,
  syncBiomarkersRemote,
  syncMealRemote,
  deleteMealRemote as deleteMealRemoteApi,
} from '../config/api';
import { mealTypeFromLabel } from '../utils/nutrition';

export interface GoogleAccountInfo {
  connected: boolean;
  email: string;
  name: string;
  sheetName: string;
  sheetId: string;
  lastSynced: string;
}

interface FamilyContextType {
  // Authentication & Session
  isAuthenticated: boolean;
  login: (credentials?: { email?: string; personalId?: string; password?: string; userData?: any }) => boolean;
  register: (registrationData: Partial<UserProfile>) => void;
  logout: () => void;
  resetToNewUser: () => void;
  // Current Adult User Profile (Individual cabinet)
  userProfile: UserProfile;
  updateUserProfile: (data: Partial<UserProfile>) => void;
  // Family & Household Hub
  familyName: string;
  setFamilyName: (name: string) => void;
  members: FamilyMember[];
  activeMember: FamilyMember;
  activeMemberId: string;
  setActiveMemberId: (id: string) => void;
  addMember: (member: Omit<FamilyMember, 'id'>) => void;
  removeMember: (id: string) => void;
  updateMemberRole: (memberId: string, newRole: FamilyMember['role']) => void;
  addExpenseToMember: (memberId: string, amount: number) => void;
  // Invites System
  invites: FamilyInvite[];
  sendFamilyInvite: (targetPersonalId: string, role: FamilyInvite['role']) => { success: boolean; message: string };
  acceptFamilyInvite: (inviteId: string) => void;
  declineFamilyInvite: (inviteId: string) => void;
  // Fast-track Child Verification (< 20 years + same surname)
  addChildMember: (childData: {
    firstName: string;
    lastName: string;
    birthYear: number;
    gender: 'male' | 'female';
    height?: number;
    weight?: number;
    bloodType: string;
    policyOMS: string;
  }) => { success: boolean; message: string; autoApproved: boolean };
  // View scope (Личный профиль vs Семейный хаб)
  viewScope: 'personal' | 'family';
  setViewScope: (scope: 'personal' | 'family') => void;
  // Security
  isPinSet: boolean;
  pinCode: string;
  isLocked: boolean;
  privacyMode: boolean;
  twoFactorEnabled: boolean;
  totpSecret: string;
  setPinCode: (pin: string) => void;
  setIsPinSet: (enabled: boolean) => void;
  setPrivacyMode: (enabled: boolean) => void;
  setTwoFactorEnabled: (enabled: boolean, secret?: string) => void;
  lockApp: () => void;
  unlockApp: (pin: string) => boolean;
  unlockDirectly: () => void;
  showPinSetupModal: boolean;
  openPinSetup: () => void;
  closePinSetup: () => void;
  purgeAllDataAndReset: () => void;
  // Google Account & Sheets Sync
  googleAccount: GoogleAccountInfo;
  appsScriptUrl: string;
  setAppsScriptUrl: (url: string) => void;
  googleSheetUrl: string;
  setGoogleSheetUrl: (url: string) => void;
  lastSyncTime: number | null;
  connectGoogleAccount: () => void;
  disconnectGoogleAccount: () => void;
  syncWithGoogleSheets: () => Promise<boolean>;
  pushExpense: (data: Record<string, unknown>) => Promise<any>;
  deleteExpenseRemote: (id: string) => Promise<any>;
  pushBiomarkers: (items: Record<string, unknown>[]) => Promise<any>;
  pushMeal: (data: Record<string, unknown>) => Promise<any>;
  deleteMealRemote: (id: string) => Promise<any>;
}

export const emptyUserProfile: UserProfile = {
  id: 'user_new',
  personalId: 'MED-1000',
  firstName: '',
  lastName: '',
  middleName: '',
  email: '',
  birthDate: '1995-01-01',
  birthYear: 1995,
  gender: 'male',
  height: 175,
  weight: 70,
  bmi: 22.9,
  bloodType: 'A(II) Rh+',
  policyOMS: '',
  policyDMS: '',
  avatar: '👤',
  familyRole: 'head',
  familyName: 'Моя семья',
  googleConnected: false,
};

const USER_DATA_KEYS = [
  'app-user-profile', 'app-family-members', 'app-family-invites', 'app-family-name',
  'app-active-member-id', 'app-expenses-list', 'app-last-analysis', 'app-users-registry-db',
  'app-pin-code', 'app-pin-enabled', 'app-2fa-enabled', 'app-privacy-mode', 'app-view-scope',
  'app-google-account', 'app-last-sync-time', 'app-is-authenticated', 'app-is-demo', 'app-gemini-api-key',
  'app-meals-list', 'app-doctor-chat',
];

/**
 * Полная очистка пользовательских данных при выходе или смене аккаунта.
 * Сохраняется только URL шлюза Apps Script (общий для устройства/семьи) и тема оформления.
 */
function clearUserDataKeepGateway() {
  try {
    USER_DATA_KEYS.forEach((k) => localStorage.removeItem(k));
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith('app-2fa-')) localStorage.removeItem(k);
    });
  } catch (e) {
    console.warn('clearUserData error:', e);
  }
}

const FamilyContext = createContext<FamilyContextType | undefined>(undefined);

export const FamilyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // View Scope: 'personal' (Только мои данные) vs 'family' (Сводный семейный бюджет и анализы)
  const [viewScope, setViewScopeState] = useState<'personal' | 'family'>(() => {
    return (localStorage.getItem('app-view-scope') as 'personal' | 'family') || 'family';
  });
  const setViewScope = (scope: 'personal' | 'family') => {
    setViewScopeState(scope);
    localStorage.setItem('app-view-scope', scope);
  };

  const [showPinSetupModal, setShowPinSetupModal] = useState<boolean>(false);
  const openPinSetup = () => setShowPinSetupModal(true);
  const closePinSetup = () => setShowPinSetupModal(false);

  const [googleSheetUrl, setGoogleSheetUrlState] = useState<string>(() => {
    return localStorage.getItem('app-google-sheet-url') || '';
  });
  const setGoogleSheetUrl = (url: string) => {
    setGoogleSheetUrlState(url);
    localStorage.setItem('app-google-sheet-url', url);
  };

  const [lastSyncTime, setLastSyncTime] = useState<number | null>(() => {
    const saved = localStorage.getItem('app-last-sync-time');
    return saved ? Number(saved) : null;
  });

  // Authentication & Session
  const [isAuthenticated, setIsAuthenticatedState] = useState<boolean>(() => {
    return localStorage.getItem('app-is-authenticated') === 'true';
  });

  // Adult Personal Profile
  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    const saved = localStorage.getItem('app-user-profile');
    if (saved) return JSON.parse(saved);
    return emptyUserProfile;
  });

  // Family Group Name
  const [familyName, setFamilyNameState] = useState<string>(() => {
    const saved = localStorage.getItem('app-family-name');
    if (saved) return saved;
    return 'Моя семья';
  });

  const [members, setMembers] = useState<FamilyMember[]>(() => {
    const saved = localStorage.getItem('app-family-members');
    if (saved) return JSON.parse(saved);
    return [];
  });

  const [invites, setInvites] = useState<FamilyInvite[]>(() => {
    const saved = localStorage.getItem('app-family-invites');
    if (saved) return JSON.parse(saved);
    return [];
  });

  const [activeMemberId, setActiveMemberId] = useState<string>(() => {
    return localStorage.getItem('app-active-member-id') || '';
  });

  // Security state
  const [pinCode, setPinCodeState] = useState<string>(() => {
    return localStorage.getItem('app-pin-code') || '';
  });

  const [isPinSet, setIsPinSetState] = useState<boolean>(() => {
    const code = localStorage.getItem('app-pin-code');
    return localStorage.getItem('app-pin-enabled') === 'true' && !!code;
  });

  const [privacyMode, setPrivacyModeState] = useState<boolean>(() => {
    return localStorage.getItem('app-privacy-mode') === 'true';
  });

  const currentEmail = (userProfile?.email || '').toLowerCase().trim();

  const [twoFactorEnabled, setTwoFactorEnabledState] = useState<boolean>(() => {
    return Boolean(currentEmail && localStorage.getItem(`app-2fa-${currentEmail}`) === 'true');
  });

  const [totpSecret, setTotpSecretState] = useState<string>(() => {
    return currentEmail ? (localStorage.getItem(`app-2fa-secret-${currentEmail}`) || '') : '';
  });

  const [isLocked, setIsLocked] = useState<boolean>(() => {
    const pin = localStorage.getItem('app-pin-code');
    const enabled = localStorage.getItem('app-pin-enabled') === 'true';
    return Boolean(enabled && pin);
  });

  // Google Account state
  const [googleAccount, setGoogleAccount] = useState<GoogleAccountInfo>(() => {
    const saved = localStorage.getItem('app-google-account');
    return saved
      ? JSON.parse(saved)
      : {
          connected: false,
          email: '',
          name: '',
          sheetName: 'Семейная база (Google Sheets)',
          sheetId: '',
          lastSynced: 'Не подключено',
        };
  });

  const [appsScriptUrl, setAppsScriptUrlState] = useState<string>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
      const hashParams = new URLSearchParams(hashQuery);
      const incomingUrl =
        urlParams.get('api') ||
        urlParams.get('syncUrl') ||
        urlParams.get('scriptUrl') ||
        hashParams.get('api') ||
        hashParams.get('syncUrl') ||
        hashParams.get('scriptUrl');
      if (incomingUrl) {
        const decoded = decodeURIComponent(incomingUrl).trim();
        if (decoded.startsWith('http')) {
          saveAppsScriptUrl(decoded);
          return decoded;
        }
      }
    } catch {
      // fallback
    }
    return getAppsScriptUrl();
  });

  const setAppsScriptUrl = (url: string) => {
    const clean = url.trim();
    setAppsScriptUrlState(clean || DEFAULT_APPS_SCRIPT_URL);
    saveAppsScriptUrl(clean || DEFAULT_APPS_SCRIPT_URL);
  };

  useEffect(() => {
    localStorage.setItem('app-user-profile', JSON.stringify(userProfile));
  }, [userProfile]);

  useEffect(() => {
    const email = (userProfile?.email || '').toLowerCase().trim();
    setTwoFactorEnabledState(Boolean(email && localStorage.getItem(`app-2fa-${email}`) === 'true'));
    setTotpSecretState(email ? (localStorage.getItem(`app-2fa-secret-${email}`) || '') : '');
  }, [userProfile?.email]);

  useEffect(() => {
    localStorage.setItem('app-family-name', familyName);
  }, [familyName]);

  useEffect(() => {
    localStorage.setItem('app-family-members', JSON.stringify(members));
  }, [members]);

  useEffect(() => {
    localStorage.setItem('app-family-invites', JSON.stringify(invites));
  }, [invites]);

  useEffect(() => {
    localStorage.setItem('app-active-member-id', activeMemberId);
  }, [activeMemberId]);

  useEffect(() => {
    localStorage.setItem('app-google-account', JSON.stringify(googleAccount));
  }, [googleAccount]);

  const setFamilyName = (name: string) => {
    setFamilyNameState(name);
    setUserProfile((prev) => ({ ...prev, familyName: name }));
  };

  const updateUserProfile = (data: Partial<UserProfile>) => {
    setUserProfile((prev) => {
      const updated = { ...prev, ...data };
      // Recalculate BMI and record weight history if height or weight changed
      if (data.height || data.weight) {
        const hMeter = updated.height / 100;
        updated.bmi = Math.round((updated.weight / (hMeter * hMeter)) * 10) / 10;
        const currentHist = prev.metricsHistory || [];
        const todayStr = new Date().toLocaleDateString('ru-RU');
        const newRecord = {
          date: todayStr,
          weight: updated.weight,
          height: updated.height,
          bmi: updated.bmi,
          timestamp: Date.now(),
        };
        updated.metricsHistory = [newRecord, ...currentHist.filter(h => h.date !== todayStr)].slice(0, 20);
      }
      return updated;
    });

    // Also synchronize active member if it is head
    setMembers((prev) =>
      prev.map((m) =>
        m.id === 'member_head' || m.role === 'head'
          ? {
              ...m,
              name: data.firstName || m.name,
              lastName: data.lastName || m.lastName,
              birthYear: data.birthYear || m.birthYear,
              bloodType: data.bloodType || m.bloodType,
              policyOMS: data.policyOMS || m.policyOMS,
              height: data.height || m.height,
              weight: data.weight || m.weight,
              bmi: data.height && data.weight ? Math.round((data.weight / ((data.height / 100) ** 2)) * 10) / 10 : m.bmi,
            }
          : m
      )
    );
  };

  const sendFamilyInvite = (targetPersonalId: string, role: FamilyInvite['role']) => {
    const cleanId = targetPersonalId.trim().toUpperCase();
    if (!cleanId) {
      return { success: false, message: 'Введите персональный ID личного кабинета.' };
    }
    if (cleanId === userProfile.personalId) {
      return { success: false, message: 'Вы не можете отправить приглашение самому себе.' };
    }

    // Check if member already in family
    const existing = members.find((m) => m.personalId?.toUpperCase() === cleanId);
    if (existing) {
      return { success: false, message: `Пользователь с ID ${cleanId} уже состоит в вашей семье.` };
    }

    const targetName = `Пользователь ${cleanId}`;

    const roleLabels: Record<FamilyInvite['role'], string> = {
      spouse: 'Супруг(а)',
      parent: 'Родственник / Родитель',
      head: 'Со-руководитель семьи',
    };

    const newInvite: FamilyInvite = {
      id: crypto.randomUUID(),
      fromUserId: userProfile.id,
      fromUserName: userProfile.firstName,
      fromUserSurname: userProfile.lastName,
      toPersonalId: cleanId,
      familyName,
      role,
      roleLabel: roleLabels[role],
      status: 'pending',
      createdAt: 'Только что',
    };

    setInvites((prev) => [newInvite, ...prev]);

    return {
      success: true,
      message: `Приглашение для ${targetName} (${cleanId}) успешно отправлено! Роль: «${roleLabels[role]}».`,
    };
  };

  const acceptFamilyInvite = (inviteId: string) => {
    setInvites((prev) =>
      prev.map((inv) => (inv.id === inviteId ? { ...inv, status: 'accepted' } : inv))
    );
  };

  const declineFamilyInvite = (inviteId: string) => {
    setInvites((prev) =>
      prev.map((inv) => (inv.id === inviteId ? { ...inv, status: 'declined' } : inv))
    );
  };

  const addChildMember = (childData: {
    firstName: string;
    lastName: string;
    birthYear: number;
    gender: 'male' | 'female';
    height?: number;
    weight?: number;
    bloodType: string;
    policyOMS: string;
  }) => {
    const isSameSurname = childData.lastName.trim().toLowerCase() === userProfile.lastName.trim().toLowerCase();
    const age = new Date().getFullYear() - childData.birthYear;
    const isUnder20 = age < 20;

    if (!isSameSurname) {
      return {
        success: false,
        message: `Фамилия «${childData.lastName}» не совпадает с фамилией главы семьи («${userProfile.lastName}»). Согласно регламенту, автодобавление разрешено только детям с единой фамилией. Для других родственников используйте инвайт по ID.`,
        autoApproved: false,
      };
    }

    if (!isUnder20) {
      return {
        success: false,
        message: `Возраст кандидата ${age} лет (≥ 20 лет). Взрослые дееспособные члены семьи регистрируют собственный личный кабинет через Google и добавляются по персональному ID с подтверждением.`,
        autoApproved: false,
      };
    }

    const newChild: FamilyMember = {
      id: crypto.randomUUID(),
      name: childData.firstName.trim(),
      lastName: childData.lastName.trim(),
      personalId: `MED-CH-${Math.floor(1000 + Math.random() * 9000)}`,
      role: 'child',
      roleLabel: childData.gender === 'male' ? 'Сын' : 'Дочь',
      birthYear: childData.birthYear,
      gender: childData.gender,
      height: childData.height || 110,
      weight: childData.weight || 20,
      bmi: childData.height && childData.weight
        ? Math.round((childData.weight / ((childData.height / 100) ** 2)) * 10) / 10
        : 15.2,
      bloodType: childData.bloodType || 'A(II) Rh+',
      policyOMS: childData.policyOMS || '1694 0000 0000 0000',
      avatar: childData.firstName.slice(0, 2).toUpperCase(),
      color: childData.gender === 'male' ? '#3b82f6' : '#f43f5e',
      healthScore: 0,
      analysesCount: 0,
      expensesTotal: 0,
      isVerifiedChild: true,
      inviteStatus: 'active',
    };

    setMembers((prev) => [...prev, newChild]);

    return {
      success: true,
      message: `Ребёнок ${childData.firstName} ${childData.lastName} (${age} лет) успешно добавлен в семейный кабинет без подтверждения! Проверка родства пройдена (общая фамилия «${childData.lastName}», возраст < 20 лет).`,
      autoApproved: true,
    };
  };

  const updateMemberRole = (memberId: string, newRole: FamilyMember['role']) => {
    const roleLabels: Record<FamilyMember['role'], string> = {
      head: 'Глава семьи',
      spouse: 'Супруг(а)',
      child: 'Ребёнок',
      parent: 'Родственник / Родитель',
    };

    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? { ...m, role: newRole, roleLabel: roleLabels[newRole] }
          : m
      )
    );
  };

  const setIsPinSet = (enabled: boolean) => {
    setIsPinSetState(enabled);
    localStorage.setItem('app-pin-enabled', String(enabled));
  };

  const setPinCode = (pin: string) => {
    setPinCodeState(pin);
    localStorage.setItem('app-pin-code', pin);
  };

  const setPrivacyMode = (enabled: boolean) => {
    setPrivacyModeState(enabled);
    localStorage.setItem('app-privacy-mode', String(enabled));
  };

  const setTwoFactorEnabled = (enabled: boolean, secret?: string) => {
    const email = (userProfile?.email || '').toLowerCase().trim();
    setTwoFactorEnabledState(enabled);
    if (email) {
      localStorage.setItem(`app-2fa-${email}`, String(enabled));
      if (enabled && secret) {
        localStorage.setItem(`app-2fa-secret-${email}`, secret);
        setTotpSecretState(secret);
      }
      if (!enabled) {
        localStorage.removeItem(`app-2fa-secret-${email}`);
        setTotpSecretState('');
      }
    }
    localStorage.setItem('app-2fa-enabled', String(enabled));
    setUserProfile((prev) => ({ ...prev, twoFactorEnabled: enabled }));
    try {
      const db = JSON.parse(localStorage.getItem('app-users-registry-db') || '[]');
      const updated = db.map((u: any) => {
        if (
          (userProfile.email && u.email?.toLowerCase() === userProfile.email.toLowerCase()) ||
          (userProfile.personalId && u.personalId === userProfile.personalId)
        ) {
          return { ...u, twoFactorEnabled: enabled, totpSecret: enabled && secret ? secret : (u.totpSecret || '') };
        }
        return u;
      });
      localStorage.setItem('app-users-registry-db', JSON.stringify(updated));
    } catch {}
  };

  const lockApp = () => {
    if (!pinCode) {
      setShowPinSetupModal(true);
      return;
    }
    setIsLocked(true);
  };

  const unlockApp = (pin: string) => {
    if (pin === pinCode) {
      setIsLocked(false);
      return true;
    }
    return false;
  };

  const unlockDirectly = () => {
    setIsLocked(false);
  };

  const addMember = (member: Omit<FamilyMember, 'id'>) => {
    const newMember: FamilyMember = {
      ...member,
      id: crypto.randomUUID(),
    };
    setMembers((prev) => [...prev, newMember]);
  };

  const removeMember = (id: string) => {
    if (members.length <= 1) return;
    setMembers((prev) => prev.filter((m) => m.id !== id));
    if (activeMemberId === id) {
      setActiveMemberId(members[0].id);
    }
  };

  const addExpenseToMember = (memberId: string, amount: number) => {
    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? { ...m, expensesTotal: m.expensesTotal + amount }
          : m
      )
    );
  };

  const connectGoogleAccount = () => {
    const extractedId = googleSheetUrl.includes('/d/')
      ? googleSheetUrl.split('/d/')[1].split('/')[0]
      : googleSheetUrl;
    setGoogleAccount({
      connected: true,
      email: userProfile.email || 'user@gmail.com',
      name: `${userProfile.firstName} ${userProfile.lastName}`.trim() || 'Пользователь',
      sheetName: userProfile.lastName ? `Здоровье — ${userProfile.lastName}` : 'Семейная база (Google Sheets)',
      sheetId: extractedId,
      lastSynced: 'Только что',
    });
  };

  const disconnectGoogleAccount = () => {
    setGoogleAccount({
      connected: false,
      email: '',
      name: '',
      sheetName: '',
      sheetId: '',
      lastSynced: '',
    });
  };

  const familyId = userProfile?.personalId || '';
  const syncLockRef = React.useRef<Promise<unknown>>(Promise.resolve());

  const withSyncLock = async <T,>(task: () => Promise<T>): Promise<T> => {
    const run = syncLockRef.current.then(task, task);
    syncLockRef.current = run.catch(() => {});
    return run;
  };

  const mergeExpenses = (remote: any[]) => {
    try {
      const local: any[] = JSON.parse(localStorage.getItem('app-expenses-list') || '[]');
      const map = new Map<string, any>();
      local.forEach((e: any) => map.set(String(e.id), e));
      remote.forEach((r: any) => {
        const id = String(r['ID_Траты'] || r.id || '');
        if (!id) return;
        map.set(id, {
          id,
          date: String(r['Дата'] || new Date().toISOString().split('T')[0]),
          category: r['Категория_расхода'] || 'doctor',
          title: String(r['Название_услуги_или_лекарства'] || 'Медицинская услуга'),
          amount: Number(r['Сумма_руб'] || 0),
          doctor: r['Клиника_или_Врач'] ? String(r['Клиника_или_Врач']) : undefined,
          specialty: r['Специальность'] ? String(r['Специальность']) : undefined,
          memberId: r['Персональный_ID'] ? String(r['Персональный_ID']) : undefined,
          memberName: r['Член_семьи'] ? String(r['Член_семьи']) : undefined,
        });
      });
      localStorage.setItem('app-expenses-list', JSON.stringify(Array.from(map.values())));
    } catch {}
  };

  const mergeMeals = (remote: any[]) => {
    try {
      const local: Meal[] = JSON.parse(localStorage.getItem('app-meals-list') || '[]');
      const map = new Map<string, Meal>();
      local.forEach((m) => {
        if (m && m.id) map.set(String(m.id), m);
      });
      remote.forEach((r: any) => {
        const id = String(r['ID_Записи'] || r.id || '');
        if (!id) return;
        map.set(id, {
          id,
          date: String(r['Дата'] || new Date().toISOString().split('T')[0]),
          time: String(r['Время'] || ''),
          personalId: r['Персональный_ID'] ? String(r['Персональный_ID']) : undefined,
          memberName: r['Член_семьи'] ? String(r['Член_семьи']) : undefined,
          mealType: mealTypeFromLabel(String(r['Прием_пищи'] || '')),
          dishes: String(r['Блюда'] || ''),
          weightGrams: Number(r['Вес_г'] || 0),
          calories: Number(r['Ккал'] || 0),
          proteinGrams: Number(r['Белки_г'] || 0),
          fatGrams: Number(r['Жиры_г'] || 0),
          carbsGrams: Number(r['Углеводы_г'] || 0),
          aiComment: r['Комментарий_ИИ'] ? String(r['Комментарий_ИИ']) : undefined,
        });
      });
      localStorage.setItem('app-meals-list', JSON.stringify(Array.from(map.values())));
    } catch {}
  };

  const syncWithGoogleSheets = async (): Promise<boolean> => {
    const now = Date.now();
    setLastSyncTime(now);
    localStorage.setItem('app-last-sync-time', String(now));

    if (!appsScriptUrl || !familyId) {
      setGoogleAccount((prev) => ({ ...prev, lastSynced: 'Нет шлюза или familyId' }));
      return false;
    }

    return withSyncLock(async () => {
      try {
        const res = await pullAll(familyId);
        if (res && res.success) {
          if (Array.isArray(res.expenses)) mergeExpenses(res.expenses);
          if (Array.isArray(res.biomarkers)) localStorage.setItem('app-biomarkers-list', JSON.stringify(res.biomarkers));
          if (Array.isArray(res.meals)) mergeMeals(res.meals);
          setGoogleAccount((prev) => ({ ...prev, lastSynced: 'Только что (pullAll)' }));
          return true;
        }
        setGoogleAccount((prev) => ({ ...prev, lastSynced: 'Ошибка синхронизации' }));
        return false;
      } catch (err) {
        console.error('Apps Script Sync failed:', err);
        setGoogleAccount((prev) => ({ ...prev, lastSynced: 'Ошибка связи' }));
        return false;
      }
    });
  };

  const pushExpense = (data: Record<string, unknown>) => {
    if (!familyId) return Promise.resolve({ success: false, error: 'FAMILY_REQUIRED' });
    return withSyncLock(() => syncExpenseRemote(familyId, data));
  };

  const deleteExpenseRemote = (id: string) => {
    if (!familyId) return Promise.resolve({ success: false, error: 'FAMILY_REQUIRED' });
    return withSyncLock(() => deleteExpenseRemoteApi(familyId, id));
  };

  const pushBiomarkers = (items: Record<string, unknown>[]) => {
    if (!familyId) return Promise.resolve({ success: false, error: 'FAMILY_REQUIRED' });
    return withSyncLock(() => syncBiomarkersRemote(familyId, items));
  };

  const pushMeal = (data: Record<string, unknown>) => {
    if (!familyId) return Promise.resolve({ success: false, error: 'FAMILY_REQUIRED' });
    return withSyncLock(() => syncMealRemote(familyId, data));
  };

  const deleteMealRemote = (id: string) => {
    if (!familyId) return Promise.resolve({ success: false, error: 'FAMILY_REQUIRED' });
    return withSyncLock(() => deleteMealRemoteApi(familyId, id));
  };

  const login = (credentials?: { email?: string; personalId?: string; password?: string; userData?: any }): boolean => {
    // 1. If explicit verified user profile is passed (from AuthPage)
    if (credentials?.userData) {
      const u = credentials.userData;
      const newEmail = (u.email || credentials.email || '').toLowerCase().trim();
      if (newEmail && userProfile.email && newEmail !== userProfile.email.toLowerCase().trim()) {
        clearUserDataKeepGateway();
      }
      const profile: UserProfile = {
        id: u.id || `user_${Date.now()}`,
        personalId: u.personalId || `MED-${Math.floor(1000 + Math.random() * 9000)}`,
        firstName: u.firstName || u.name?.split(' ')[0] || 'Пользователь',
        lastName: u.lastName || u.name?.split(' ').slice(1).join(' ') || '',
        middleName: u.middleName || '',
        email: u.email || credentials.email || 'user@family.local',
        birthDate: u.birthDate || '1995-01-01',
        birthYear: u.birthYear || 1995,
        gender: u.gender || 'male',
        height: u.height || 178,
        weight: u.weight || 75,
        bmi: u.bmi || 23.7,
        bloodType: u.bloodType || 'A(II) Rh+',
        policyOMS: u.policyOMS || '1694 0000 0000 0000',
        policyDMS: u.policyDMS || '',
        avatar: `${(u.firstName || u.name || 'П').slice(0, 1)}${(u.lastName || '').slice(0, 1)}`.toUpperCase() || 'ЯИ',
        familyRole: u.familyRole || 'head',
        familyName: u.familyName || 'Моя семья',
        googleConnected: u.registeredMethod === 'google',
      };

      const member: FamilyMember = {
        id: profile.id,
        name: profile.firstName,
        lastName: profile.lastName,
        personalId: profile.personalId,
        role: 'head',
        roleLabel: 'Глава семьи',
        birthYear: profile.birthYear,
        gender: profile.gender,
        height: profile.height,
        weight: profile.weight,
        bmi: profile.bmi,
        bloodType: profile.bloodType,
        policyOMS: profile.policyOMS,
        avatar: profile.avatar,
        color: '#7c3aed',
        healthScore: 0,
        analysesCount: 0,
        expensesTotal: 0,
        inviteStatus: 'active',
      };

      setUserProfile(profile);
      setMembers([member]);
      setActiveMemberId(member.id);
      setFamilyNameState(profile.familyName);
      setIsAuthenticatedState(true);
      localStorage.setItem('app-is-authenticated', 'true');
      localStorage.setItem('app-user-profile', JSON.stringify(profile));
      localStorage.setItem('app-family-members', JSON.stringify([member]));
      localStorage.setItem('app-family-invites', JSON.stringify([]));
      localStorage.setItem('app-family-name', profile.familyName);
      localStorage.setItem('app-active-member-id', member.id);
      return true;
    }

    if (!credentials?.personalId && !credentials?.email) {
      return false;
    }

    const clean = (credentials.personalId || credentials.email || '').trim().toLowerCase();

    // 2. Check persistent database of registered users in localStorage
    try {
      const existingUsers = JSON.parse(localStorage.getItem('app-users-registry-db') || '[]');
      const registeredUser = existingUsers.find(
        (u: any) => u.email?.toLowerCase() === clean || u.personalId?.toLowerCase() === clean
      );
      if (registeredUser) {
        return login({ email: clean, userData: registeredUser });
      }
    } catch (e) {
      console.warn('Failed reading users registry:', e);
    }

    // 3. Check currently saved profile in localStorage
    try {
      const savedProfile = JSON.parse(localStorage.getItem('app-user-profile') || '{}');
      if (savedProfile.email && savedProfile.email.toLowerCase() === clean) {
        return login({ email: clean, userData: savedProfile });
      }
    } catch {}

    // STRICT: Unknown user -> REJECT login! Never fabricate a phantom session!
    return false;
  };

  const register = (data: Partial<UserProfile>) => {
    clearUserDataKeepGateway();
    const personalId = data.personalId || `MED-${Math.floor(1000 + Math.random() * 9000)}`;
    const heightM = (data.height || 170) / 100;
    const bmiVal = data.height && data.weight
      ? Math.round((data.weight / (heightM * heightM)) * 10) / 10
      : 22.0;

    const newProfile: UserProfile = {
      id: data.id || `user_${Date.now()}`,
      personalId,
      firstName: data.firstName || 'Новый',
      lastName: data.lastName || 'Пользователь',
      middleName: data.middleName || '',
      email: data.email || 'user@gmail.com',
      birthDate: data.birthDate || '1995-01-01',
      birthYear: data.birthYear || 1995,
      gender: data.gender || 'male',
      height: data.height || 175,
      weight: data.weight || 70,
      bmi: bmiVal,
      bloodType: data.bloodType || 'A(II) Rh+',
      policyOMS: data.policyOMS || '1694 0000 0000 0000',
      policyDMS: data.policyDMS || '',
      avatar: `${(data.firstName || 'Н').slice(0, 1)}${(data.lastName || 'П').slice(0, 1)}`.toUpperCase(),
      familyRole: 'head',
      familyName: 'Моя семья',
      googleConnected: true,
    };

    setUserProfile(newProfile);

    // Also add to members
    const newMember: FamilyMember = {
      id: newProfile.id,
      name: newProfile.firstName,
      lastName: newProfile.lastName,
      personalId: newProfile.personalId,
      role: 'head',
      roleLabel: 'Глава семьи',
      birthYear: newProfile.birthYear,
      gender: newProfile.gender,
      height: newProfile.height,
      weight: newProfile.weight,
      bmi: newProfile.bmi,
      bloodType: newProfile.bloodType,
      policyOMS: newProfile.policyOMS,
      avatar: newProfile.avatar,
      color: '#7c3aed',
      healthScore: 0,
      analysesCount: 0,
      expensesTotal: 0,
      inviteStatus: 'active',
    };
    setMembers([newMember]);
    setActiveMemberId(newMember.id);
    setFamilyNameState('Моя семья');
    setIsAuthenticatedState(true);
    localStorage.setItem('app-is-authenticated', 'true');
    localStorage.setItem('app-user-profile', JSON.stringify(newProfile));
    localStorage.setItem('app-family-members', JSON.stringify([newMember]));
    localStorage.setItem('app-family-invites', JSON.stringify([]));
    localStorage.setItem('app-family-name', newProfile.familyName);
    localStorage.setItem('app-active-member-id', newMember.id);
  };

  const resetToNewUser = () => {
    clearUserDataKeepGateway();
    localStorage.setItem('app-is-authenticated', 'false');

    setIsAuthenticatedState(false);
    setUserProfile(emptyUserProfile);
    setMembers([]);
    setInvites([]);
    setActiveMemberId('');
    setFamilyNameState('Моя семья');
    setPinCodeState('');
    setIsPinSetState(false);
    setTwoFactorEnabledState(false);
    setTotpSecretState('');
    setIsLocked(false);
  };

  const purgeAllDataAndReset = () => {
    localStorage.removeItem('app-users-registry-db');
    resetToNewUser();
  };

  const logout = () => {
    clearUserDataKeepGateway();
    localStorage.setItem('app-is-authenticated', 'false');
    setIsAuthenticatedState(false);
    setUserProfile(emptyUserProfile);
    setMembers([]);
    setInvites([]);
    setActiveMemberId('');
    setFamilyNameState('Моя семья');
    setPinCodeState('');
    setIsPinSetState(false);
    setTwoFactorEnabledState(false);
    setTotpSecretState('');
    setIsLocked(false);
  };

  const activeMember: FamilyMember = members.find((m) => m.id === activeMemberId) || members[0] || {
    id: userProfile?.id || 'head_user',
    name: userProfile?.firstName || 'Пользователь',
    lastName: userProfile?.lastName || '',
    personalId: userProfile?.personalId || 'MED-NEW',
    role: 'head' as const,
    roleLabel: 'Глава семьи',
    birthYear: userProfile?.birthYear || 1995,
    gender: userProfile?.gender || ('male' as const),
    avatar: userProfile?.avatar || 'Я',
    color: '#7c3aed',
    healthScore: 0,
    analysesCount: 0,
    expensesTotal: 0,
    inviteStatus: 'active' as const,
  };

  return (
    <FamilyContext.Provider
      value={{
        isAuthenticated,
        login,
        register,
        logout,
        resetToNewUser,
        userProfile,
        updateUserProfile,
        familyName,
        setFamilyName,
        members,
        activeMember,
        activeMemberId,
        setActiveMemberId,
        addMember,
        removeMember,
        updateMemberRole,
        addExpenseToMember,
        invites,
        sendFamilyInvite,
        acceptFamilyInvite,
        declineFamilyInvite,
        addChildMember,
        viewScope,
        setViewScope,
        isPinSet,
        pinCode,
        isLocked,
        privacyMode,
        twoFactorEnabled,
        totpSecret,
        setPinCode,
        setIsPinSet,
        setPrivacyMode,
        setTwoFactorEnabled,
        lockApp,
        unlockApp,
        unlockDirectly,
        showPinSetupModal,
        openPinSetup,
        closePinSetup,
        purgeAllDataAndReset,
        googleAccount,
        connectGoogleAccount,
        disconnectGoogleAccount,
        syncWithGoogleSheets,
        pushExpense,
        deleteExpenseRemote,
        pushBiomarkers,
        pushMeal,
        deleteMealRemote,
        appsScriptUrl,
        setAppsScriptUrl,
        googleSheetUrl,
        setGoogleSheetUrl,
        lastSyncTime,
      }}
    >
      {children}
    </FamilyContext.Provider>
  );
};

export const useFamily = () => {
  const context = useContext(FamilyContext);
  if (!context) {
    throw new Error('useFamily must be used within FamilyProvider');
  }
  return context;
};
