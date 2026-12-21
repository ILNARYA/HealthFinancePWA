/**
 * ==============================================================================
 * Google Apps Script — Production Backend API для «Здоровье и Финансы (Семейный хаб)»
 * ==============================================================================
 * 
 * ВОЗМОЖНОСТИ:
 * 1. Реальная отправка 6-значных кодов на Email (Яндекс, Gmail, Mail.ru) через MailApp.
 * 2. Реестр пользователей и защита от повторной регистрации (таблица «Пользователи_и_Семья»).
 * 3. Полная поддержка восстановления и смены пароля (action: 'resetPassword').
 * 4. Хранение секретов в «Свойствах скрипта» (PropertiesService):
 *    - SPREADSHEET_ID или SPREADSHEET_URL (ваша база данных)
 *    - GEMINI_API_KEY (API ключ нейросети Gemini)
 *    Это архитектурный стандарт: секреты хранятся на защищенных серверах Google,
 *    не раскрываются в браузере клиента и работают полностью без региональных блокировок!
 * 5. Автоматическое создание всех листов и колонок в новой таблице.
 * 6. Нейросетевой шлюз к Gemini (gemini-4-hydrogen, gemini-3.8-flash, gemini-4-argon) с сохранением диалогов в лист «ИИ_Врач_Чат».
 * 7. Автоматический каскад и Exponential Backoff при HTTP 503 (высокая нагрузка на сервера Google).
 * 
 * ИНСТРУКЦИЯ ПО ДОБАВЛЕНИЮ ПЕРЕМЕННЫХ (Свойств скрипта):
 * 1. В левом меню редактора Apps Script нажмите на значок шестерёнки ⚙️ «Настройки проекта» (Project Settings).
 * 2. Прокрутите страницу вниз до раздела «Свойства скрипта» (Script Properties).
 * 3. Нажмите «Добавить свойство скрипта» (Add script property) и введите:
 * 
 *    • ПЕРЕМЕННАЯ 1 (Google Таблица):
 *      Свойство (Property): SPREADSHEET_ID   (или SPREADSHEET_URL)
 *      Значение (Value): ID вашей таблицы (из URL) или полная ссылка https://docs.google.com/spreadsheets/d/...
 * 
 *    • ПЕРЕМЕННАЯ 2 (Ключ Gemini API):
 *      Свойство (Property): GEMINI_API_KEY
 *      Значение (Value): Ваш ключ из Google AI Studio (начинается с AIzaSy...)
 * 
 * 4. Нажмите «Сохранить свойства скрипта».
 * Теперь скрипт автоматически использует этот ключ для всех запросов ИИ-Врача и OCR чеков!
 */

/**
 * Получение API ключа Gemini из свойств скрипта (Project Settings -> Script Properties):
 * 1. Проверяет GEMINI_API_KEY, GEMINI_KEY, API_KEY в ScriptProperties.
 * 2. Если в свойствах скрипта не задано — использует ключ, переданный из PWA (payload.apiKey).
 */
function getGeminiApiKey(passedKey) {
  try {
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('GEMINI_API_KEY')
           || props.getProperty('GEMINI_KEY')
           || props.getProperty('API_KEY');
    if (key && key.trim()) {
      return key.trim();
    }
  } catch (err) {
    Logger.log('Property GEMINI_API_KEY read notice: ' + err);
  }

  if (passedKey && typeof passedKey === 'string' && passedKey.trim()) {
    return passedKey.trim();
  }

  return '';
}

/**
 * Получение объекта Google Таблицы:
 * 1. Сначала из «Свойств скрипта» (Script Properties: SPREADSHEET_ID или SPREADSHEET_URL)
 * 2. Если не задано — из связанной активной таблицы (SpreadsheetApp.getActiveSpreadsheet())
 */
function getSpreadsheet() {
  try {
    var props = PropertiesService.getScriptProperties();
    var sheetIdOrUrl = props.getProperty('SPREADSHEET_ID') || props.getProperty('SPREADSHEET_URL');
    if (sheetIdOrUrl) {
      sheetIdOrUrl = sheetIdOrUrl.trim();
      if (sheetIdOrUrl.indexOf('http') === 0) {
        return SpreadsheetApp.openByUrl(sheetIdOrUrl);
      } else {
        return SpreadsheetApp.openById(sheetIdOrUrl);
      }
    }
  } catch (err) {
    Logger.log('Property SPREADSHEET_ID / SPREADSHEET_URL notice: ' + err);
  }

  try {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (err2) {
    Logger.log('Active spreadsheet notice: ' + err2);
  }

  throw new Error('Не найдена Google Таблица. Укажите свойство скрипта SPREADSHEET_ID или SPREADSHEET_URL в настройках проекта.');
}

/**
 * ==============================================================================
 * ГЛАВНАЯ ФУНКЦИЯ ДЛЯ ОДНОКРАТНОЙ АВТОРИЗАЦИИ ВСЕХ ПРАВ (MailApp, UrlFetchApp, Sheets)
 * ==============================================================================
 * 
 * ИНСТРУКЦИЯ:
 * 1. В верхней панели редактора Google Apps Script в списке функций выберите:
 *    «authorizeAllPermissions»
 * 2. Нажмите кнопку «Выполнить» (Run ▶).
 * 3. Google запросит доступ к «Подключению к внешним службам (UrlFetchApp)».
 *    Нажмите «Просмотреть разрешения» -> выберите аккаунт -> «Дополнительно» -> «Разрешить».
 * 4. В журнале отобразится «ВСЕ РАЗРЕШЕНИЯ УСПЕШНО ПОЛУЧЕНЫ!».
 */
function authorizeAllPermissions() {
  Logger.log('--- Запуск первичной авторизации всех разрешений ---');

  // 1. Авторизация MailApp (отправка писем с кодами)
  var userEmail = Session.getActiveUser().getEmail() || '';
  Logger.log('1. MailApp проверен для: ' + userEmail);

  // 2. Авторизация UrlFetchApp (вызовы Gemini API для ИИ-Врача и OCR)
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com', { muteHttpExceptions: true });
  Logger.log('2. UrlFetchApp проверен, код ответа: ' + res.getResponseCode());

  // 3. Авторизация SpreadsheetApp (база данных)
  var ss = getSpreadsheet();
  initializeAllSheets(ss);
  Logger.log('3. Google Таблица проверена и все листы (включая ИИ_Врач_Чат и Логи_и_Ошибки) созданы: ' + ss.getName());

  Logger.log('--- ВСЕ РАЗРЕШЕНИЯ УСПЕШНО ПОЛУЧЕНЫ! Скрипт готов к работе. ---');
}

function testSendEmail() {
  authorizeAllPermissions();
}

/**
 * Логирование ошибок и системных событий в специальный лист «Логи_и_Ошибки».
 */
function logErrorToSheet(module, errorDesc, userEmail, details) {
  try {
    var ss = getSpreadsheet();
    var logSheet = ss.getSheetByName('Логи_и_Ошибки');
    if (!logSheet) {
      logSheet = ss.insertSheet('Логи_и_Ошибки');
      logSheet.appendRow(['Дата_и_Время', 'Модуль', 'Тип', 'Описание_Ошибки', 'Email', 'Детали_Запроса']);
      var hdr = logSheet.getRange(1, 1, 1, 6);
      hdr.setFontWeight('bold');
      hdr.setBackground('#fee2e2');
      hdr.setFontColor('#991b1b');
    }
    var now = new Date().toISOString();
    logSheet.appendRow([now, module, 'ERROR', String(errorDesc).substring(0, 500), userEmail || '', String(details || '').substring(0, 500)]);
  } catch (e) {
    Logger.log('Could not log error to sheet: ' + e);
  }
}

const SHEET_NAMES = {
  USERS: 'Пользователи_и_Семья',
  CODES: 'Коды_Верификации',
  BIOMARKERS: 'Анализы_и_Биомаркеры',
  EXPENSES: 'Медицинские_Расходы',
  SCORES: 'Индекс_Здоровья_Сводка',
  INVITES: 'Семейные_Инвайты',
  MEALS: 'Дневник_Питания'
};

function resolveSheet(ss, key) {
  var nameMap = {
    'users': ['Пользователи_и_Семья', 'users', 'Users'],
    'expenses': ['Медицинские_Расходы', 'expenses', 'Expenses'],
    'biomarkers': ['Анализы_и_Биомаркеры', 'biomarkers', 'Biomarkers'],
    'scores': ['Индекс_Здоровья_Сводка', 'scores', 'Scores'],
    'invites': ['Семейные_Инвайты', 'invites', 'Invites'],
    'codes': ['Коды_Верификации', 'codes', 'Codes'],
    'meals': ['Дневник_Питания', 'meals', 'Meals']
  };
  var candidates = nameMap[key] || [key];
  for (var i = 0; i < candidates.length; i++) {
    var sh = ss.getSheetByName(candidates[i]);
    if (sh) return sh;
  }
  return getOrCreateSheet(ss, candidates[0]);
}

/**
 * Нормализация имени колонки: удаление BOM, схлопывание лишних пробелов,
 * trim и приведение к нижнему регистру. Используется для надёжного сравнения заголовков.
 */
function normalizeHeaderName(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/^\ufeff/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Безопасная миграция заголовков листа при обновлении скрипта.
 * 1. Нормализует существующую 1-ю строку.
 * 2. Если справа есть дублирующиеся колонки (то же нормализованное имя, что и левее) —
 *    переносит их непустые значения в основную (левую) колонку и удаляет дублирующий столбец.
 * 3. Добавляет в конец 1-й строки только те expectedHeaders, которых ещё нет на листе.
 */
function syncSheetHeaders(sheet, expectedHeaders) {
  if (!expectedHeaders || expectedHeaders.length === 0) return;

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();

  // Пустой лист: просто записываем заголовки.
  if (lastRow === 0 || lastCol === 0) {
    sheet.appendRow(expectedHeaders.slice());
    var hdr = sheet.getRange(1, 1, 1, expectedHeaders.length);
    hdr.setFontWeight('bold');
    hdr.setBackground('#f3e8ff');
    hdr.setFontColor('#581c87');
    return;
  }

  var headerValues = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var normalized = [];
  for (var i = 0; i < headerValues.length; i++) normalized.push(normalizeHeaderName(headerValues[i]));

  // Определяем колонки-дубликаты (правое вхождение уже встреченного имени).
  var keepMap = {};
  var duplicateIndices = [];
  for (var j = 0; j < normalized.length; j++) {
    var n = normalized[j];
    if (n === '') continue;
    if (Object.prototype.hasOwnProperty.call(keepMap, n)) {
      duplicateIndices.push(j);
    } else {
      keepMap[n] = j;
    }
  }

  // Переносим непустые значения из дублирующих колонок в основную колонку.
  if (duplicateIndices.length > 0) {
    var numRows = sheet.getLastRow();
    var values = sheet.getRange(1, 1, numRows, lastCol).getValues();
    for (var d = 0; d < duplicateIndices.length; d++) {
      var dupCol = duplicateIndices[d];
      var n2 = normalized[dupCol];
      var primaryCol = keepMap[n2];
      for (var r = 1; r < values.length; r++) {
        var pv = values[r][primaryCol];
        var dv = values[r][dupCol];
        if ((pv === '' || pv === null || pv === undefined) && dv !== '' && dv !== null && dv !== undefined) {
          values[r][primaryCol] = dv;
        }
      }
    }
    sheet.getRange(1, 1, numRows, lastCol).setValues(values);

    // Удаляем дублирующие колонки справа налево.
    duplicateIndices.sort(function (a, b) { return b - a; });
    for (var dd = 0; dd < duplicateIndices.length; dd++) {
      sheet.deleteColumn(duplicateIndices[dd] + 1);
    }

    lastCol = sheet.getLastColumn();
    headerValues = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    normalized = [];
    for (var k = 0; k < headerValues.length; k++) normalized.push(normalizeHeaderName(headerValues[k]));
  }

  // Добавляем только отсутствующие expectedHeaders.
  var seen = {};
  for (var m = 0; m < normalized.length; m++) {
    if (normalized[m] !== '') seen[normalized[m]] = true;
  }
  var missing = [];
  for (var e = 0; e < expectedHeaders.length; e++) {
    var en = normalizeHeaderName(expectedHeaders[e]);
    if (en === '') continue;
    if (Object.prototype.hasOwnProperty.call(seen, en)) continue;
    missing.push(expectedHeaders[e]);
    seen[en] = true;
  }
  if (missing.length > 0) {
    sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
  }
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  // Заголовки синхронизируются идемпотентно: на существующем листе ничего не дублируется.
  if (headers && headers.length > 0) {
    syncSheetHeaders(sheet, headers);
  }
  return sheet;
}

function initializeAllSheets(ss) {
  // getOrCreateSheet идемпотентно синхронизирует заголовки (syncSheetHeaders):
  // на существующем листе дубли не создаются, а отсутствующие колонки добавляются справа.
  getOrCreateSheet(ss, SHEET_NAMES.USERS, [
    'ID_Пользователя', 'Персональный_ID', 'Фамилия', 'Имя', 'Отчество', 'Роль_в_семье',
    'Email', 'Год_рождения', 'Пол', 'Рост_см', 'Вес_кг', 'ИМТ', 'Группа_крови', 'Полис_ОМС', 'Дата_регистрации', 'Пароль_Hash', 'TOTP_Secret'
  ]);
  getOrCreateSheet(ss, SHEET_NAMES.CODES, [
    'Email', 'Код', 'Создан', 'Истекает', 'Статус', 'Назначение'
  ]);
  getOrCreateSheet(ss, SHEET_NAMES.EXPENSES, [
    'ID_Траты', 'Дата', 'Месяц', 'Персональный_ID', 'Член_семьи', 'Категория_расхода',
    'Название_услуги_или_лекарства', 'Сумма_руб', 'Клиника_или_Врач', 'Специальность', 'Номер_чека_OCR'
  ]);
  getOrCreateSheet(ss, 'Позиции_Чека', [
    'ID_Позиции', 'ID_Траты', 'Персональный_ID', 'Название', 'Цена', 'Количество'
  ]);
  getOrCreateSheet(ss, SHEET_NAMES.BIOMARKERS, [
    'ID_Записи', 'Дата_анализа', 'Персональный_ID', 'Пациент', 'Категория', 'Биомаркер',
    'Значение', 'Ед_изм', 'Норма_Мин', 'Норма_Макс', 'Статус_нормы', 'Клинический_комментарий'
  ]);
  getOrCreateSheet(ss, SHEET_NAMES.SCORES, [
    'Месяц', 'Score', 'Дата_Расчета', 'Заметки', 'Семья'
  ]);
  getOrCreateSheet(ss, SHEET_NAMES.INVITES, [
    'ID', 'Кому_ID', 'От_Кого_ID', 'Роль', 'Статус', 'Дата'
  ]);
  getOrCreateSheet(ss, SHEET_NAMES.MEALS, [
    'ID_Записи', 'Дата', 'Время', 'Персональный_ID', 'Член_семьи', 'Прием_пищи',
    'Блюда', 'Вес_г', 'Ккал', 'Белки_г', 'Жиры_г', 'Углеводы_г', 'Комментарий_ИИ'
  ]);
  getOrCreateSheet(ss, 'Логи_API', [
    'Дата_и_Время', 'Action', 'Email', 'IP', 'Статус'
  ]);
  getOrCreateSheet(ss, 'ИИ_Врач_Чат', [
    'Email', 'Timestamp', 'Role', 'Message', 'Model', 'PatientContext'
  ]);
  getOrCreateSheet(ss, 'Логи_и_Ошибки', [
    'Дата_и_Время', 'Модуль', 'Тип', 'Описание_Ошибки', 'Email', 'Детали_Запроса'
  ]);
}

function appendRecordToSheet(sheet, record) {
  if (!record || typeof record !== 'object') return;
  var lastCol = sheet.getLastColumn();
  if (lastCol === 0) {
    var keys = Object.keys(record);
    sheet.appendRow(keys);
    lastCol = keys.length;
  }
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var row = headers.map(function(h) {
    var cleanHeader = normalizeHeaderName(h);
    if (cleanHeader === '') return '';
    // Строгое сопоставление по нормализованному имени существующего заголовка.
    // Новые колонки «на лету» не создаются: у листа уже есть строка заголовков.
    if (Object.prototype.hasOwnProperty.call(record, String(h))) {
      return record[String(h)];
    }
    for (var k in record) {
      if (normalizeHeaderName(k) === cleanHeader) {
        return record[k];
      }
    }
    return '';
  });
  sheet.appendRow(row);
}

function getHeaderIndex(data, names) {
  if (!data || data.length === 0 || !data[0]) return -1;
  var headers = data[0].map(function (h) { return h ? h.toString().trim().replace(/^\ufeff/, '').toLowerCase() : ''; });
  for (var n = 0; n < names.length; n++) {
    var idx = headers.indexOf(names[n].toLowerCase());
    if (idx !== -1) return idx;
  }
  return -1;
}

function safeUserRecord(record) {
  var out = {};
  for (var k in record) {
    var kl = k.toLowerCase();
    if (kl === 'пароль' || kl === 'пароль_hash' || kl === 'password' || kl === 'totp_secret' || kl === 'totp') continue;
    out[k] = record[k];
  }
  return out;
}

function generateUniquePersonalId(usersSheet) {
  var data = usersSheet.getDataRange().getValues();
  var ids = {};
  var pidIdx = getHeaderIndex(data, ['персональный_id']);
  if (pidIdx === -1) pidIdx = 1;
  for (var i = 1; i < data.length; i++) {
    var v = (data[i][pidIdx] || '').toString();
    if (v) ids[v.toUpperCase()] = true;
  }
  var pid;
  do {
    pid = 'MED-' + Math.floor(1000 + Math.random() * 9000);
  } while (ids[pid]);
  return pid;
}

function logApi(action, email, status) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('Логи_API');
    if (!sheet) {
      sheet = ss.insertSheet('Логи_API');
      sheet.appendRow(['Дата_и_Время', 'Action', 'Email', 'IP', 'Статус']);
    }
    sheet.appendRow([new Date().toISOString(), action, email || '', '', status || 'OK']);
  } catch (e) {
    Logger.log('logApi notice: ' + e);
  }
}

function handleRegisterUser(ss, payload) {
  var email = (payload.email || '').trim().toLowerCase();
  var passwordHash = payload.passwordHash || '';
  if (!email || email.indexOf('@') === -1 || !passwordHash) {
    return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Требуются корректный email и хэш пароля.' });
  }

  var usersSheet = resolveSheet(ss, 'users');
  var data = usersSheet.getDataRange().getValues();
  var emailIdx = getHeaderIndex(data, ['email']);

  if (emailIdx !== -1) {
    for (var i = 1; i < data.length; i++) {
      var cur = (data[i][emailIdx] || '').toString().toLowerCase().trim();
      if (cur === email) {
        return jsonResponse({ success: false, error: 'USER_ALREADY_EXISTS', message: 'Пользователь с таким email уже зарегистрирован.' });
      }
    }
  }

  var personalId = generateUniquePersonalId(usersSheet);
  var record = {};
  record['ID_Пользователя'] = payload.id || ('user_' + new Date().getTime());
  record['Персональный_ID'] = personalId;
  record['Фамилия'] = payload.lastName || '';
  record['Имя'] = payload.firstName || '';
  record['Отчество'] = payload.middleName || '';
  record['Роль_в_семье'] = payload.familyRole || 'Глава семьи';
  record['Email'] = email;
  record['Год_рождения'] = payload.birthYear || 1995;
  record['Пол'] = payload.gender === 'female' ? 'Женский' : 'Мужской';
  record['Рост_см'] = payload.height || 175;
  record['Вес_кг'] = payload.weight || 70;
  record['ИМТ'] = payload.bmi || 22.9;
  record['Группа_крови'] = payload.bloodType || 'A(II) Rh+';
  record['Полис_ОМС'] = payload.policyOMS || '';
  record['Дата_регистрации'] = new Date().toISOString();
  record['Пароль_Hash'] = passwordHash;
  record['TOTP_Secret'] = '';
  appendRecordToSheet(usersSheet, record);

  return jsonResponse({ success: true, personalId: personalId, user: safeUserRecord(record) });
}

function handleLoginUser(ss, payload) {
  var email = (payload.email || '').trim().toLowerCase();
  var passwordHash = payload.passwordHash || '';
  if (!email || !passwordHash) {
    return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Требуются email и хэш пароля.' });
  }

  var usersSheet = resolveSheet(ss, 'users');
  var data = usersSheet.getDataRange().getValues();
  if (data.length <= 1) {
    return jsonResponse({ success: false, error: 'USER_NOT_FOUND', message: 'Пользователь не найден.' });
  }

  var emailIdx = getHeaderIndex(data, ['email']);
  var hashIdx = getHeaderIndex(data, ['пароль_hash', 'пароль', 'password']);
  var totpIdx = getHeaderIndex(data, ['totp_secret', 'totp']);
  if (emailIdx === -1 || hashIdx === -1) {
    return jsonResponse({ success: false, error: 'SCHEMA_ERROR', message: 'Не найдены колонки Email / Пароль_Hash.' });
  }

  for (var i = 1; i < data.length; i++) {
    var rowEmail = (data[i][emailIdx] || '').toString().toLowerCase().trim();
    if (rowEmail === email) {
      var storedHash = (data[i][hashIdx] || '').toString();
      if (storedHash !== passwordHash) {
        logApi('loginUser', email, 'INVALID_PASSWORD');
        return jsonResponse({ success: false, error: 'INVALID_PASSWORD', message: 'Неверный email или пароль.' });
      }
      var rec = {};
      for (var c = 0; c < data[0].length; c++) {
        var hn = data[0][c] ? data[0][c].toString().trim().replace(/^\ufeff/, '') : '';
        rec[hn] = data[i][c];
      }
      var safe = safeUserRecord(rec);
      safe.twoFactorEnabled = totpIdx !== -1 && (data[i][totpIdx] || '').toString().trim() !== '';
      logApi('loginUser', email, 'OK');
      return jsonResponse({ success: true, user: safe });
    }
  }

  return jsonResponse({ success: false, error: 'USER_NOT_FOUND', message: 'Пользователь не найден.' });
}

function updatePasswordHash(ss, email, hash) {
  var usersSheet = resolveSheet(ss, 'users');
  var data = usersSheet.getDataRange().getValues();
  if (data.length <= 1) return jsonResponse({ success: false, error: 'USER_NOT_FOUND', message: 'Пользователь не найден.' });

  var emailIdx = getHeaderIndex(data, ['email']);
  var hashIdx = getHeaderIndex(data, ['пароль_hash', 'пароль', 'password']);
  if (emailIdx === -1) return jsonResponse({ success: false, error: 'USER_NOT_FOUND', message: 'Пользователь не найден.' });

  if (hashIdx === -1) {
    usersSheet.getRange(1, usersSheet.getLastColumn() + 1).setValue('Пароль_Hash');
    data = usersSheet.getDataRange().getValues();
    hashIdx = getHeaderIndex(data, ['пароль_hash', 'пароль', 'password']);
  }

  for (var i = 1; i < data.length; i++) {
    if ((data[i][emailIdx] || '').toString().toLowerCase().trim() === email) {
      usersSheet.getRange(i + 1, hashIdx + 1).setValue(hash);
      return jsonResponse({ success: true, message: 'Пароль обновлён.' });
    }
  }
  return jsonResponse({ success: false, error: 'USER_NOT_FOUND', message: 'Пользователь не найден.' });
}

function handleVerifyCodeAndResetPassword(ss, payload) {
  var email = (payload.email || '').trim().toLowerCase();
  var code = (payload.code || '').trim();
  var newPasswordHash = payload.newPasswordHash || '';
  if (!email || !code || !newPasswordHash) {
    return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Требуются email, код и хэш нового пароля.' });
  }

  var codesSheet = resolveSheet(ss, 'codes');
  var data = codesSheet.getDataRange().getValues();
  var emailIdx = getHeaderIndex(data, ['email']);
  var codeIdx = getHeaderIndex(data, ['код']);
  var statusIdx = getHeaderIndex(data, ['статус']);
  var expiresIdx = getHeaderIndex(data, ['истекает']);

  var now = new Date();
  for (var i = data.length - 1; i >= 1; i--) {
    var rEmail = emailIdx !== -1 ? (data[i][emailIdx] || '').toString().toLowerCase().trim() : '';
    var rCode = codeIdx !== -1 ? (data[i][codeIdx] || '').toString().trim() : '';
    var rStatus = statusIdx !== -1 ? (data[i][statusIdx] || '').toString().trim() : '';
    if (rEmail === email && rCode === code && rStatus === 'ACTIVE') {
      var expDate = expiresIdx !== -1 ? new Date(data[i][expiresIdx]) : new Date(0);
      if (now.getTime() > expDate.getTime()) {
        if (statusIdx !== -1) codesSheet.getRange(i + 1, statusIdx + 1).setValue('EXPIRED');
        return jsonResponse({ success: false, error: 'CODE_EXPIRED', message: 'Код истёк. Запросите новый код.' });
      }
      if (statusIdx !== -1) codesSheet.getRange(i + 1, statusIdx + 1).setValue('USED');
      return updatePasswordHash(ss, email, newPasswordHash);
    }
  }

  return jsonResponse({ success: false, error: 'INVALID_CODE', message: 'Неверный код подтверждения.' });
}

function handleVerifyCode(ss, payload) {
  var email = (payload.email || '').trim().toLowerCase();
  var code = (payload.code || '').trim();
  if (!email || !code) {
    return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Требуются email и код.' });
  }

  var codesSheet = resolveSheet(ss, 'codes');
  var data = codesSheet.getDataRange().getValues();
  var emailIdx = getHeaderIndex(data, ['email']);
  var codeIdx = getHeaderIndex(data, ['код']);
  var statusIdx = getHeaderIndex(data, ['статус']);
  var expiresIdx = getHeaderIndex(data, ['истекает']);

  var now = new Date();
  for (var i = data.length - 1; i >= 1; i--) {
    var rEmail = emailIdx !== -1 ? (data[i][emailIdx] || '').toString().toLowerCase().trim() : '';
    var rCode = codeIdx !== -1 ? (data[i][codeIdx] || '').toString().trim() : '';
    var rStatus = statusIdx !== -1 ? (data[i][statusIdx] || '').toString().trim() : '';
    if (rEmail === email && rCode === code && rStatus === 'ACTIVE') {
      var expDate = expiresIdx !== -1 ? new Date(data[i][expiresIdx]) : new Date(0);
      if (now.getTime() > expDate.getTime()) {
        if (statusIdx !== -1) codesSheet.getRange(i + 1, statusIdx + 1).setValue('EXPIRED');
        return jsonResponse({ success: false, error: 'CODE_EXPIRED', message: 'Код истёк.' });
      }
      if (statusIdx !== -1) codesSheet.getRange(i + 1, statusIdx + 1).setValue('USED');
      return jsonResponse({ success: true, message: 'Код подтверждён.' });
    }
  }
  return jsonResponse({ success: false, error: 'INVALID_CODE', message: 'Неверный код.' });
}

function doGet(e) {
  try {
    var ss = getSpreadsheet();
    initializeAllSheets(ss);

    var action = (e && e.parameter && e.parameter.action) || 'ping';
    var email = (e && e.parameter && e.parameter.email) || '';

    // 0. Проверка связи и статуса конфигурации (включая GEMINI_API_KEY)
    if (action === 'ping' || action === 'status' || action === 'checkGeminiConfig') {
      var geminiKey = getGeminiApiKey();
      return jsonResponse({
        success: true,
        status: 'OK',
        spreadsheetConnected: true,
        geminiConfigured: Boolean(geminiKey && geminiKey.length > 5),
        geminiSource: geminiKey ? 'ScriptProperties' : 'None',
        timestamp: new Date().toISOString()
      });
    }

    // 0.4. Список доступных моделей для вашего ключа (GET ?action=listModels)
    if (action === 'listModels') {
      var listApiKey = getGeminiApiKey();
      if (!listApiKey) {
        return jsonResponse({ success: false, error: 'GEMINI_KEY_MISSING' });
      }
      try {
        var listUrl = 'https://generativelanguage.googleapis.com/v1beta/models?key=' + listApiKey;
        var listRes = UrlFetchApp.fetch(listUrl, { muteHttpExceptions: true });
        var listCode = listRes.getResponseCode();
        var listText = listRes.getContentText();
        if (listCode >= 200 && listCode < 300) {
          var listParsed = JSON.parse(listText);
          var modelsList = (listParsed.models || []).map(function(m) {
            return {
              name: m.name.replace('models/', ''),
              displayName: m.displayName,
              description: m.description,
              supportedGenerationMethods: m.supportedGenerationMethods
            };
          });
          return jsonResponse({ success: true, count: modelsList.length, models: modelsList });
        } else {
          return jsonResponse({ success: false, code: listCode, error: listText });
        }
      } catch (listErr) {
        return jsonResponse({ success: false, error: listErr.toString() });
      }
    }

    // 0.5. Мгновенный тест конкретной модели Gemini (GET ?action=testModel&model=gemini-4-hydrogen)
    if (action === 'testModel') {
      var testModelName = (e && e.parameter && e.parameter.model) || 'gemini-4-hydrogen';
      var testApiKey = getGeminiApiKey();
      if (!testApiKey) {
        return jsonResponse({ success: false, error: 'GEMINI_KEY_MISSING' });
      }
      var tStart = new Date().getTime();
      var testUrl = 'https://generativelanguage.googleapis.com/v1beta/models/' + testModelName + ':generateContent?key=' + testApiKey;
      try {
        var tRes = UrlFetchApp.fetch(testUrl, {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({
            contents: [{ parts: [{ text: 'Привет! Ответь одним словом: РАБОТАЕТ' }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 200,
              thinkingConfig: { thinkingLevel: 'low' }
            }
          }),
          muteHttpExceptions: true
        });
        var tCode = tRes.getResponseCode();
        var tText = tRes.getContentText();
        var tReply = '';
        try {
          var tParsed = JSON.parse(tText);
          var tParts = tParsed?.candidates?.[0]?.content?.parts || [];
          for (var pi = 0; pi < tParts.length; pi++) {
            if (tParts[pi].thought === true) continue;
            if (tParts[pi].text) tReply += tParts[pi].text;
          }
        } catch (_) {}
        return jsonResponse({
          success: tCode >= 200 && tCode < 300,
          model: testModelName,
          code: tCode,
          elapsedMs: new Date().getTime() - tStart,
          reply: tReply.trim(),
          rawError: tCode >= 300 ? tText : undefined
        });
      } catch (tErr) {
        return jsonResponse({
          success: false,
          model: testModelName,
          error: tErr.toString(),
          elapsedMs: new Date().getTime() - tStart
        });
      }
    }

    // 1. Проверка существования пользователя (без пароля и секретов)
    if (action === 'checkUser' && email) {
      var userSheet = resolveSheet(ss, 'users');
      var data = userSheet.getDataRange().getValues();
      var emailIndex = getHeaderIndex(data, ['email']);
      if (emailIndex === -1) emailIndex = 6;

      var exists = false;
      var safeUser = null;
      for (var i = 1; i < data.length; i++) {
        var rowEmail = (data[i][emailIndex] || '').toString().toLowerCase().trim();
        if (rowEmail === email.trim().toLowerCase()) {
          exists = true;
          var rec = {};
          for (var c = 0; c < data[0].length; c++) {
            var hn = data[0][c] ? data[0][c].toString().trim().replace(/^\ufeff/, '') : '';
            rec[hn] = data[i][c];
          }
          safeUser = safeUserRecord(rec);
          break;
        }
      }
      return jsonResponse({ success: true, exists: exists, user: safeUser });
    }

    // 2. Безопасное чтение ТОЛЬКО разрешённых таблиц с обязательным familyId
    var tableParam = (e && e.parameter && e.parameter.table) || '';
    var familyId = (e && e.parameter && e.parameter.familyId) || '';
    var allowedTables = ['expenses', 'biomarkers', 'scores', 'invites', 'meals'];
    if (tableParam === 'users' || tableParam === 'codes' || allowedTables.indexOf(tableParam) === -1) {
      return jsonResponse({ success: false, error: 'FORBIDDEN', message: 'Доступ к этой таблице закрыт.' });
    }
    if (!familyId) {
      return jsonResponse({ success: true, count: 0, data: [], filtered: true });
    }

    var sheet = resolveSheet(ss, tableParam);
    var sheetData = sheet.getDataRange().getValues();
    if (sheetData.length <= 1) {
      return jsonResponse({ success: true, count: 0, data: [], filtered: true });
    }

    var colHeaders = sheetData[0];
    var pidIdx = getHeaderIndex(sheetData, ['персональный_id']);
    var dataRows = sheetData.slice(1);
    var result = [];
    for (var r = 0; r < dataRows.length; r++) {
      var row = dataRows[r];
      var rowPid = pidIdx !== -1 ? (row[pidIdx] || '').toString() : '';
      if (rowPid !== familyId) continue;
      var item = {};
      colHeaders.forEach(function (h, idx) {
        var cleanH = h ? h.toString().trim().replace(/^\ufeff/, '') : '';
        item[cleanH] = row[idx];
      });
      result.push(item);
    }

    return jsonResponse({ success: true, count: result.length, data: result, filtered: true });
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}

function handleSendVerificationCode(ss, targetEmail, otpCode, userName, purpose) {
  var cleanEmail = (targetEmail || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return jsonResponse({ success: false, error: 'INVALID_EMAIL', message: 'Некорректный адрес email' });
  }

  purpose = purpose || 'register';
  var userSheet = resolveSheet(ss, 'users');
  var usersData = userSheet.getDataRange().getValues();
  var userFound = false;

  if (usersData.length > 1) {
    var uHeaders = usersData[0].map(function(h) { return h ? h.toString().trim().replace(/^\ufeff/, '').toLowerCase() : ''; });
    var emailCol = uHeaders.indexOf('email');
    if (emailCol === -1) emailCol = 6;

    for (var i = 1; i < usersData.length; i++) {
      var curEmail = (usersData[i][emailCol] || '').toString().toLowerCase().trim();
      if (curEmail === cleanEmail) {
        userFound = true;
        break;
      }
    }
  }

  // Для РЕГИСТРАЦИИ: если уже есть, возвращаем предупреждение (но не блокируем принудительно)
  if (purpose === 'register' && userFound) {
    return jsonResponse({
      success: false,
      error: 'USER_ALREADY_EXISTS',
      message: 'Пользователь с адресом ' + cleanEmail + ' уже зарегистрирован! Пожалуйста, выполните вход.'
    });
  }

  // Генерация кода ТОЛЬКО на сервере (клиентский код игнорируется)
  var code = Math.floor(100000 + Math.random() * 900000).toString();
  var now = new Date();
  var expiresAt = new Date(now.getTime() + 10 * 60 * 1000);

  // Сохранение в лист Коды_Верификации
  var codeSheet = resolveSheet(ss, 'codes');
  codeSheet.appendRow([cleanEmail, code, now.toISOString(), expiresAt.toISOString(), 'ACTIVE', purpose]);

  // Заголовок и текст письма в зависимости от назначения
  var isReset = (purpose === 'reset_password' || purpose === 'reset_pin' || purpose === 'pin_reset');
  var subject = isReset 
    ? 'Код сброса доступа (PIN / пароль): ' + code + ' — Здоровье & Финансы' 
    : 'Код подтверждения: ' + code + ' — Здоровье & Финансы';

  var purposeDesc = isReset
    ? 'Вы запросили сброс PIN-кода или пароля для доступа в семейный кабинет.'
    : 'Вы указали этот адрес электронной почты для регистрации личного кабинета.';

  var greeting = userName ? 'Здравствуйте, ' + userName + '!' : 'Здравствуйте!';
  var htmlBody = 
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, Helvetica, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e9d5ff; border-radius: 20px; background-color: #ffffff; color: #1e1b4b;">' +
      '<div style="text-align: center; margin-bottom: 24px;">' +
        '<div style="width: 48px; height: 48px; margin: 0 auto 12px; background: #7c3aed; border-radius: 14px; display: flex; align-items: center; justify-content: center; color: #ffffff; font-size: 24px; font-weight: bold; line-height: 48px;">' +
          '❤' +
        '</div>' +
        '<h2 style="color: #7c3aed; margin: 0; font-size: 22px; font-weight: 800;">Здоровье & Финансы</h2>' +
        '<p style="color: #64748b; font-size: 13px; margin: 4px 0 0;">Единый семейный медицинский хаб</p>' +
      '</div>' +
      '<p style="font-size: 14px; color: #334155; line-height: 1.5; margin-bottom: 16px;">' +
        greeting + ' ' + purposeDesc +
      '</p>' +
      '<p style="font-size: 14px; font-weight: bold; color: #1e1b4b; margin-bottom: 8px;">' +
        (isReset ? 'Ваш код для сброса пароля:' : 'Ваш одноразовый код подтверждения:') +
      '</p>' +
      '<div style="text-align: center; margin: 20px 0;">' +
        '<span style="display: inline-block; font-size: 32px; font-weight: 900; letter-spacing: 6px; color: #7c3aed; background: #faf5ff; border: 2px dashed #c084fc; padding: 12px 28px; border-radius: 16px;">' +
          code +
        '</span>' +
      '</div>' +
      '<p style="font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 16px;">' +
        '• Код действует <strong>10 минут</strong>.<br/>' +
        '• Никому не сообщайте этот код.<br/>' +
        '• Если вы не совершали этот запрос, ваш аккаунт в безопасности — просто проигнорируйте письмо.' +
      '</p>' +
      '<hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0 16px;" />' +
      '<p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">' +
        'Безопасность медицинских данных · 152-ФЗ · AES-256 GCM' +
      '</p>' +
    '</div>';

  try {
    MailApp.sendEmail({
      to: cleanEmail,
      subject: subject,
      htmlBody: htmlBody
    });
  } catch (mailErr) {
    try {
      GmailApp.sendEmail(cleanEmail, subject, 'Ваш код: ' + code, { htmlBody: htmlBody });
    } catch (gmailErr) {
      return jsonResponse({
        success: false,
        error: 'EMAIL_SEND_FAILED',
        message: 'Ошибка отправки через Google Mail: ' + mailErr.toString()
      });
    }
  }

  return jsonResponse({
    success: true,
    message: 'Код успешно отправлен на адрес ' + cleanEmail
  });
}

function handleResetPassword(ss, targetEmail, newPassword) {
  var cleanEmail = (targetEmail || '').trim().toLowerCase();
  if (!cleanEmail || !newPassword) {
    return jsonResponse({ success: false, error: 'Email and newPassword required' });
  }

  var userSheet = resolveSheet(ss, 'users');
  var data = userSheet.getDataRange().getValues();
  if (data.length <= 1) {
    return jsonResponse({ success: false, error: 'USER_NOT_FOUND', message: 'Таблица пользователей пуста' });
  }

  var headers = data[0].map(function(h) { return h ? h.toString().trim().replace(/^\ufeff/, '').toLowerCase() : ''; });
  var emailIndex = headers.indexOf('email');
  if (emailIndex === -1) emailIndex = 6;

  var passwordIndex = headers.indexOf('пароль');
  if (passwordIndex === -1) passwordIndex = headers.indexOf('password');
  if (passwordIndex === -1) {
    // Добавим колонку «Пароль», если её ещё нет
    passwordIndex = headers.length;
    userSheet.getRange(1, passwordIndex + 1).setValue('Пароль');
  }

  var updated = false;
  for (var i = 1; i < data.length; i++) {
    var rowEmail = (data[i][emailIndex] || '').toString().toLowerCase().trim();
    if (rowEmail === cleanEmail) {
      userSheet.getRange(i + 1, passwordIndex + 1).setValue(newPassword);
      updated = true;
      break;
    }
  }

  if (updated) {
    return jsonResponse({
      success: true,
      message: 'Пароль для пользователя ' + cleanEmail + ' успешно обновлён.'
    });
  } else {
    return jsonResponse({
      success: false,
      error: 'USER_NOT_FOUND',
      message: 'Пользователь ' + cleanEmail + ' не найден.'
    });
  }
}

function handleDeleteUser(ss, targetEmail) {
  var cleanEmail = (targetEmail || '').trim().toLowerCase();
  if (!cleanEmail) {
    return jsonResponse({ success: false, error: 'Email required' });
  }
  var userSheet = resolveSheet(ss, 'users');
  var data = userSheet.getDataRange().getValues();
  if (data.length <= 1) {
    return jsonResponse({ success: true, count: 0, message: 'Таблица пользователей пуста' });
  }
  var headers = data[0].map(function(h) { return h ? h.toString().trim().replace(/^\ufeff/, '').toLowerCase() : ''; });
  var emailIndex = headers.indexOf('email');
  if (emailIndex === -1) emailIndex = 6;

  var deletedCount = 0;
  for (var i = data.length - 1; i >= 1; i--) {
    var rowEmail = (data[i][emailIndex] || '').toString().toLowerCase().trim();
    if (rowEmail === cleanEmail) {
      userSheet.deleteRow(i + 1);
      deletedCount++;
    }
  }

  return jsonResponse({
    success: true,
    deletedCount: deletedCount,
    message: 'Пользователь ' + cleanEmail + ' удалён из базы (' + deletedCount + ' строк).'
  });
}

function readSheetFamily(sheet, familyId) {
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var pidIdx = getHeaderIndex(data, ['персональный_id']);
  var colHeaders = data[0];
  var result = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (pidIdx !== -1 && (row[pidIdx] || '').toString() !== familyId) continue;
    var item = {};
    colHeaders.forEach(function (h, idx) {
      var cleanH = h ? h.toString().trim().replace(/^\ufeff/, '') : '';
      item[cleanH] = row[idx];
    });
    result.push(item);
  }
  return result;
}

function readFamilyTable(ss, key, familyId) {
  return readSheetFamily(resolveSheet(ss, key), familyId);
}

function upsertById(sheet, record, idField) {
  if (!record || typeof record !== 'object') return { updated: false, appended: false };
  var data = sheet.getDataRange().getValues();
  var idIdx = getHeaderIndex(data, [idField]);
  var idValue = String(record[idField] || '');
  if (!idValue || idIdx === -1) {
    appendRecordToSheet(sheet, record);
    return { updated: false, appended: true };
  }

  var foundRow = -1;
  for (var i = 1; i < data.length; i++) {
    if ((data[i][idIdx] || '').toString() === idValue) { foundRow = i; break; }
  }

  if (foundRow === -1) {
    appendRecordToSheet(sheet, record);
    return { updated: false, appended: true };
  }

  var headers = data[0];
  for (var c = 0; c < headers.length; c++) {
    var cleanHeader = headers[c] ? headers[c].toString().trim().replace(/^\ufeff/, '') : '';
    if (cleanHeader === '') continue;
    if (record[cleanHeader] !== undefined) {
      sheet.getRange(foundRow + 1, c + 1).setValue(record[cleanHeader]);
    } else {
      for (var k in record) {
        if (k.replace(/^\ufeff/, '').toLowerCase() === cleanHeader.toLowerCase()) {
          sheet.getRange(foundRow + 1, c + 1).setValue(record[k]);
          break;
        }
      }
    }
  }
  return { updated: true, appended: false };
}

function deleteById(sheet, idField, idValue) {
  var data = sheet.getDataRange().getValues();
  var idIdx = getHeaderIndex(data, [idField]);
  if (idIdx === -1) return 0;
  var deleted = 0;
  for (var i = data.length - 1; i >= 1; i--) {
    if ((data[i][idIdx] || '').toString() === String(idValue)) {
      sheet.deleteRow(i + 1);
      deleted++;
    }
  }
  return deleted;
}

function handleSyncExpense(ss, payload) {
  var record = payload.data || {};
  var familyId = payload.familyId || record['Персональный_ID'] || '';
  if (!familyId) return jsonResponse({ success: false, error: 'FAMILY_REQUIRED', message: 'familyId обязателен.' });

  record['Персональный_ID'] = familyId;
  if (!record['ID_Траты']) record['ID_Траты'] = payload.id || Utilities.getUuid();

  var sheet = resolveSheet(ss, 'expenses');
  var res = upsertById(sheet, record, 'ID_Траты');
  logApi('syncExpense', familyId, res.updated ? 'UPDATED' : 'APPENDED');
  return jsonResponse({ success: true, id: record['ID_Траты'], updated: res.updated });
}

function handleDeleteExpense(ss, payload) {
  var familyId = payload.familyId || '';
  var id = payload.id || '';
  if (!familyId || !id) return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Требуются familyId и id.' });

  var sheet = resolveSheet(ss, 'expenses');
  var deleted = deleteById(sheet, 'ID_Траты', id);

  var posSheet = ss.getSheetByName('Позиции_Чека');
  if (posSheet) deleteById(posSheet, 'ID_Траты', id);

  logApi('deleteExpense', familyId, 'OK');
  return jsonResponse({ success: true, deleted: deleted });
}

function handleSyncBiomarkers(ss, payload) {
  var familyId = payload.familyId || '';
  if (!familyId) return jsonResponse({ success: false, error: 'FAMILY_REQUIRED', message: 'familyId обязателен.' });

  var items = payload.items || (payload.data ? [payload.data] : []);
  if (!items.length) return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Нет данных биомаркеров.' });

  var sheet = resolveSheet(ss, 'biomarkers');
  var count = 0;
  for (var i = 0; i < items.length; i++) {
    var rec = items[i] || {};
    rec['Персональный_ID'] = familyId;
    if (!rec['ID_Записи']) rec['ID_Записи'] = Utilities.getUuid();
    upsertById(sheet, rec, 'ID_Записи');
    count++;
  }
  logApi('syncBiomarkers', familyId, 'OK');
  return jsonResponse({ success: true, count: count });
}

function upsertByIdAndFamily(sheet, record, idField, familyId) {
  if (!record || typeof record !== 'object') return { updated: false, appended: false };
  var data = sheet.getDataRange().getValues();
  var idIdx = getHeaderIndex(data, [idField]);
  var pidIdx = getHeaderIndex(data, ['персональный_id']);
  var idValue = String(record[idField] || '');

  var foundRow = -1;
  if (idIdx !== -1 && pidIdx !== -1 && idValue) {
    for (var i = 1; i < data.length; i++) {
      if ((data[i][idIdx] || '').toString() === idValue && (data[i][pidIdx] || '').toString() === familyId) {
        foundRow = i;
        break;
      }
    }
  }

  if (foundRow === -1) {
    appendRecordToSheet(sheet, record);
    return { updated: false, appended: true };
  }

  var headers = data[0];
  for (var c = 0; c < headers.length; c++) {
    var cleanHeader = normalizeHeaderName(headers[c]);
    if (cleanHeader === '') continue;
    var matchedKey = null;
    if (Object.prototype.hasOwnProperty.call(record, String(headers[c]))) {
      matchedKey = String(headers[c]);
    } else {
      for (var k in record) {
        if (normalizeHeaderName(k) === cleanHeader) { matchedKey = k; break; }
      }
    }
    if (matchedKey !== null) {
      sheet.getRange(foundRow + 1, c + 1).setValue(record[matchedKey]);
    }
  }
  return { updated: true, appended: false };
}

function deleteByIdAndFamily(sheet, idField, idValue, familyId) {
  var data = sheet.getDataRange().getValues();
  var idIdx = getHeaderIndex(data, [idField]);
  var pidIdx = getHeaderIndex(data, ['персональный_id']);
  if (idIdx === -1 || pidIdx === -1) return 0;
  var deleted = 0;
  for (var i = data.length - 1; i >= 1; i--) {
    if ((data[i][idIdx] || '').toString() === String(idValue) && (data[i][pidIdx] || '').toString() === familyId) {
      sheet.deleteRow(i + 1);
      deleted++;
    }
  }
  return deleted;
}

function handleSyncMeal(ss, payload) {
  var record = payload.data || {};
  var familyId = payload.familyId || record['Персональный_ID'] || '';
  if (!familyId) return jsonResponse({ success: false, error: 'FAMILY_REQUIRED', message: 'familyId обязателен.' });

  record['Персональный_ID'] = familyId;
  if (!record['ID_Записи']) record['ID_Записи'] = payload.id || Utilities.getUuid();

  var sheet = resolveSheet(ss, 'meals');
  var res = upsertByIdAndFamily(sheet, record, 'ID_Записи', familyId);
  logApi('syncMeal', familyId, res.updated ? 'UPDATED' : 'APPENDED');
  return jsonResponse({ success: true, id: record['ID_Записи'], updated: res.updated });
}

function handleDeleteMeal(ss, payload) {
  var familyId = payload.familyId || '';
  var id = payload.id || '';
  if (!familyId || !id) return jsonResponse({ success: false, error: 'INVALID_INPUT', message: 'Требуются familyId и id.' });

  var sheet = resolveSheet(ss, 'meals');
  var deleted = deleteByIdAndFamily(sheet, 'ID_Записи', id, familyId);
  logApi('deleteMeal', familyId, 'OK');
  return jsonResponse({ success: true, deleted: deleted });
}

function handlePullAll(ss, payload) {
  var familyId = payload.familyId || '';
  if (!familyId) return jsonResponse({ success: false, error: 'FAMILY_REQUIRED', message: 'familyId обязателен.' });

  var expenses = readFamilyTable(ss, 'expenses', familyId);
  var biomarkers = readFamilyTable(ss, 'biomarkers', familyId);
  var scores = readFamilyTable(ss, 'scores', familyId);
  var invites = readFamilyTable(ss, 'invites', familyId);
  var meals = readFamilyTable(ss, 'meals', familyId);

  var positions = [];
  var posSheet = ss.getSheetByName('Позиции_Чека');
  if (posSheet) positions = readSheetFamily(posSheet, familyId);

  logApi('pullAll', familyId, 'OK');
  return jsonResponse({
    success: true,
    familyId: familyId,
    expenses: expenses,
    biomarkers: biomarkers,
    scores: scores,
    invites: invites,
    meals: meals,
    positions: positions
  });
}

function buildParsePrompt(mode) {
  if (mode === 'analysis') {
    return 'Ты медицинский OCR-ассистент. Распознай бланк лабораторных анализов и верни ТОЛЬКО валидный JSON без markdown. ' +
      'Схема: {"date":"YYYY-MM-DD","laboratory":"название лаборатории","biomarkers":[{"name":"название","value":число,"unit":"ед. изм.","refMin":число,"refMax":число,"status":"normal|low|high"}]}. ' +
      'status вычисляй из сравнения value с refMin/refMax. Если поле неизвестно, используй null или пустую строку.';
  }
  if (mode === 'food') {
    return 'Ты ассистент-диетолог. Распознай еду на фотографии (тарелку, продукт или приём пищи) и верни ТОЛЬКО валидный JSON без markdown и пояснений. ' +
      'Схема: {"dishes":[{"name":"название блюда/продукта","weightGrams":число}],"totalWeightGrams":число,"calories":число,"proteinGrams":число,"fatGrams":число,"carbsGrams":число,"assessment":"краткая оценка состава (1-2 предложения)","recommendation":"краткая рекомендация (1-2 предложения)"}. ' +
      'Числа ориентировочные. Если поле неизвестно, используй null или 0.';
  }
  if (mode === 'nutrition_review') {
    return 'Ты врач-диетолог доказательной медицины. Проанализируй предоставленный JSON-контекст: биомаркеры пациента (особенно отклонения от нормы), параметры профиля (пол, возраст, рост, вес) и сводку питания за последние 7–14 дней. ' +
      'Верни ТОЛЬКО валидный JSON без markdown. Схема: {"deficits":[{"title":"на что обратить внимание","detail":"пояснение"}],"addProducts":["продукты, которые стоит добавить"],"limitProducts":["продукты, которые стоит ограничить"],"conclusion":"общий вывод и рекомендации"}. ' +
      'Ответ должен быть персонализированным и на русском языке.';
  }
  return 'Ты медицинский OCR-ассистент. Распознай чек/счёт и верни ТОЛЬКО валидный JSON без markdown. ' +
    'Схема: {"merchant":"клиника/аптека","date":"YYYY-MM-DD","total":число,"category":"Анализы|Приём врача|Лекарства|Стоматология|Диагностика|Прочее",' +
    '"doctor":"ФИО врача или пусто","specialty":"специальность или пусто","items":[{"name":"название","price":число,"quantity":число}]}.';
}

function handleParseDocument(payload) {
  var mode = payload.mode;
  if (mode !== 'analysis' && mode !== 'receipt' && mode !== 'food' && mode !== 'nutrition_review') {
    mode = 'receipt';
  }
  var email = (payload.email || '').trim().toLowerCase();
  var familyId = payload.familyId || '';
  var logKey = email || familyId || '';
  logApi('parseDocument:' + mode, logKey, 'STARTED');

  var apiKey = getGeminiApiKey();
  if (!apiKey) {
    var keyMsg = 'GEMINI_API_KEY не задан в свойствах скрипта.';
    logErrorToSheet('parseDocument', 'Отсутствует GEMINI_API_KEY', logKey, mode);
    logApi('parseDocument:' + mode, logKey, 'ERROR: NO_KEY');
    return jsonResponse({ success: false, error: 'GEMINI_KEY_MISSING', message: keyMsg });
  }

  var imageBase64 = payload.image || payload.base64 || payload.imageBase64 || payload.fileBase64 || '';
  var mimeType = payload.mimeType || 'image/jpeg';

  // Режимы: 'nutrition_review' принимает текстовый JSON-контекст без изображения;
  // остальные режимы требуют изображение.
  var parts = [];
  if (mode === 'nutrition_review') {
    var contextText = typeof payload.context === 'string'
      ? payload.context
      : JSON.stringify(payload.context || {});
    if (!contextText || contextText === '{}' || contextText === 'null') {
      logErrorToSheet('parseDocument', 'Не передан контекст анализов и рациона', logKey, mode);
      logApi('parseDocument:' + mode, logKey, 'ERROR: NO_CONTEXT');
      return jsonResponse({ success: false, error: 'NO_CONTEXT', message: 'Не передан контекст анализов и рациона.' });
    }
    parts.push({ text: contextText });
    parts.push({ text: buildParsePrompt(mode) });
  } else {
    if (!imageBase64) {
      logErrorToSheet('parseDocument', 'Не передано изображение/документ', logKey, mode);
      logApi('parseDocument:' + mode, logKey, 'ERROR: NO_IMAGE');
      return jsonResponse({ success: false, error: 'NO_IMAGE', message: 'Не передано изображение/документ.' });
    }
    parts.push({ inline_data: { mime_type: mimeType, data: imageBase64 } });
    parts.push({ text: buildParsePrompt(mode) });
  }

  var models = ['gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
  var start = new Date().getTime();
  var lastError = '';

  for (var m = 0; m < models.length; m++) {
    var modelName = models[m];
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + modelName + ':generateContent?key=' + apiKey;
    var body = {
      contents: [{ parts: parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 }
      }
    };

    try {
      var res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
      var code = res.getResponseCode();
      var text = res.getContentText();
      if (code >= 200 && code < 300) {
        var parsed = JSON.parse(text);
        var jsonText = '';
        var respParts = parsed && parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts;
        if (respParts) {
          for (var p = 0; p < respParts.length; p++) {
            if (respParts[p].text) jsonText += respParts[p].text;
          }
        }
        var data = {};
        try {
          data = jsonText ? JSON.parse(jsonText) : {};
        } catch (jsonErr) {
          lastError = 'Некорректный JSON от модели ' + modelName + ': ' + jsonErr.toString();
          logErrorToSheet('parseDocument', lastError, logKey, jsonText.substring(0, 300));
          break;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          lastError = 'Пустой результат от модели ' + modelName;
          break;
        }
        logApi('parseDocument:' + mode, logKey, 'SUCCESS (' + modelName + ')');
        return jsonResponse({ success: true, mode: mode, data: data, model: modelName, elapsedMs: new Date().getTime() - start });
      } else {
        lastError = 'HTTP ' + code + ': ' + text.substring(0, 300);
        if (code === 503 || code === 429) {
          Utilities.sleep(1000);
          continue;
        }
        break;
      }
    } catch (err) {
      lastError = err.toString();
      break;
    }
  }

  logErrorToSheet('parseDocument', lastError, logKey, mode);
  logApi('parseDocument:' + mode, logKey, 'ERROR');
  return jsonResponse({ success: false, error: 'PARSE_FAILED', message: lastError });
}

function doPost(e) {
  try {
    var ss = getSpreadsheet();
    initializeAllSheets(ss);

    // Надёжное извлечение тела запроса: основной путь — e.postData.contents (text/plain),
    // резервный — e.parameter.payload (если шлюз перекодировал тело в form-параметр).
    var rawBody = '';
    if (e && e.postData && e.postData.contents) {
      rawBody = String(e.postData.contents);
    } else if (e && e.parameter && e.parameter.payload) {
      rawBody = String(e.parameter.payload);
    }
    if (!rawBody) {
      logErrorToSheet('doPost', 'Пустое тело запроса', '', '');
      return jsonResponse({ success: false, error: 'EMPTY_BODY', message: 'Пустое тело запроса.' });
    }

    var payload = {};
    try {
      payload = JSON.parse(rawBody);
    } catch (parseErr) {
      logErrorToSheet('doPost', 'Некорректный JSON: ' + parseErr.toString(), '', rawBody.substring(0, 300));
      return jsonResponse({ success: false, error: 'INVALID_JSON', message: 'Некорректный JSON в теле запроса.' });
    }

    var action = payload.action || '';
    var requestEmail = (payload.email || payload.familyId || '').toString().toLowerCase();
    logApi(action || 'unknown', requestEmail, 'RECEIVED');

    if (!action) {
      return jsonResponse({ success: false, error: 'UNKNOWN_ACTION', message: 'Не передан параметр action.' });
    }

    // 1. ОТПРАВКА 6-ЗНАЧНОГО КОДА (генерация и отправка на сервере)
    if (action === 'sendVerificationCode' || action === 'sendPasswordResetCode' || action === 'sendPinResetCode') {
      var targetEmail = (payload.email || '').trim().toLowerCase();
      var userName = payload.name || '';
      var purpose = payload.purpose || (action === 'sendPinResetCode' ? 'pin_reset' : action === 'sendPasswordResetCode' ? 'reset_password' : 'register');
      return handleSendVerificationCode(ss, targetEmail, '', userName, purpose);
    }

    // 2. РЕГИСТРАЦИЯ (проверка дубликата email, уникальный Персональный_ID, хэш пароля)
    if (action === 'registerUser') {
      return handleRegisterUser(ss, payload);
    }

    // 2.5. ВХОД (проверка email и хэша пароля на сервере)
    if (action === 'loginUser') {
      return handleLoginUser(ss, payload);
    }

    // 2.6. ПРОВЕРКА OTP КОДА И СБРОС ПАРОЛЯ (хэш нового пароля)
    if (action === 'verifyCodeAndResetPassword') {
      return handleVerifyCodeAndResetPassword(ss, payload);
    }

    // 2.7. УНИВЕРСАЛЬНАЯ ПРОВЕРКА OTP КОДА (например, для сброса PIN)
    if (action === 'verifyCode') {
      return handleVerifyCode(ss, payload);
    }

    // 3. ДВУСТОРОННЯЯ СИНХРОНИЗАЦИЯ (строго по familyId)
    if (action === 'syncExpense') {
      return handleSyncExpense(ss, payload);
    }
    if (action === 'deleteExpense') {
      return handleDeleteExpense(ss, payload);
    }
    if (action === 'syncBiomarkers') {
      return handleSyncBiomarkers(ss, payload);
    }
    if (action === 'syncMeal') {
      return handleSyncMeal(ss, payload);
    }
    if (action === 'deleteMeal') {
      return handleDeleteMeal(ss, payload);
    }
    if (action === 'pullAll') {
      return handlePullAll(ss, payload);
    }

    // 3.5. РАСПОЗНАВАНИЕ ЧЕКОВ И БЛАНКОВ АНАЛИЗОВ ЧЕРЕЗ GEMINI
    if (action === 'parseDocument' || action === 'recognizeGemini') {
      return handleParseDocument(payload);
    }

    // 3. СБРОС ПАРОЛЯ (legacy, без OTP — для совместимости со старыми клиентами)
    if (action === 'resetPassword' || action === 'updatePassword') {
      var resetEmail = (payload.email || '').trim().toLowerCase();
      var newPass = payload.newPassword || payload.password || '';
      return handleResetPassword(ss, resetEmail, newPass);
    }

    // 4. УДАЛЕНИЕ ПОЛЬЗОВАТЕЛЯ ДЛЯ ОЧИСТКИ И ПЕРЕРЕГИСТРАЦИИ
    if (action === 'deleteUser' && payload.email) {
      return handleDeleteUser(ss, payload.email);
    }

    // 5. НЕЙРОСЕТЕВОЙ КЛИНИЧЕСКИЙ ШЛЮЗ GEMINI API (РАБОТАЕТ БЕЗ РЕГИОНАЛЬНЫХ БЛОКИРОВОК)
    if (action === 'geminiChat' || action === 'aiDoctor') {
      return handleGeminiChat(payload);
    }

    if (action === 'geminiVision' || action === 'ocrReceipt') {
      return handleGeminiVision(payload);
    }

    // 5.5. ЗАГРУЗКА ИСТОРИИ ЧАТА ИИ-ВРАЧА
    if (action === 'loadChatHistory') {
      var chatEmail = (payload.email || '').trim().toLowerCase();
      if (!chatEmail) {
        return jsonResponse({ success: false, error: 'EMAIL_REQUIRED' });
      }
      var chatSheet = ss.getSheetByName('ИИ_Врач_Чат');
      if (!chatSheet) {
        return jsonResponse({ success: true, messages: [] });
      }
      var chatData = chatSheet.getDataRange().getValues();
      var chatMessages = [];
      for (var ci = 1; ci < chatData.length; ci++) {
        if ((chatData[ci][0] || '').toString().toLowerCase().trim() === chatEmail) {
          chatMessages.push({
            timestamp: (chatData[ci][1] || '').toString(),
            role: (chatData[ci][2] || '').toString(),
            text: (chatData[ci][3] || '').toString(),
            model: (chatData[ci][4] || '').toString()
          });
        }
      }
      // Возвращаем последние 40 сообщений
      return jsonResponse({
        success: true,
        messages: chatMessages.slice(-40)
      });
    }

    // 6. ОБЫЧНОЕ ДОБАВЛЕНИЕ ЗАПИСИ (expenses, biomarkers, users)
    var targetTable = payload.table || 'expenses';
    var sheetToAppend = resolveSheet(ss, targetTable);
    if (payload.data) {
      appendRecordToSheet(sheetToAppend, payload.data);
      return jsonResponse({ success: true, message: 'Record appended', table: targetTable });
    }

    logApi(action || 'unknown', requestEmail, 'UNKNOWN_ACTION');
    return jsonResponse({ success: false, error: 'UNKNOWN_ACTION', message: 'Неизвестное действие: ' + (action || '(пусто)') });
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}

function handleGeminiChat(payload) {
  var userPrompt = payload.prompt || payload.text || '';
  var passedSystemInstruction = payload.systemInstruction || '';
  var userEmail = (payload.email || '').trim().toLowerCase();
  logApi('geminiChat', userEmail, 'STARTED');

  // Приоритетно берем GEMINI_API_KEY из «Свойств скрипта» (Project Settings), затем из payload
  var apiKey = getGeminiApiKey(payload.apiKey);

  if (!apiKey) {
    logErrorToSheet('GeminiChat', 'Отсутствует GEMINI_API_KEY', userEmail, userPrompt.substring(0, 100));
    logApi('geminiChat', userEmail, 'ERROR: NO_KEY');
    return jsonResponse({
      success: false,
      error: 'GEMINI_KEY_MISSING',
      message: 'API ключ Gemini не найден. Добавьте свойство GEMINI_API_KEY в Настройках проекта (Project Settings -> Script Properties) Google Apps Script.'
    });
  }

  // ======= ВЫСОКОКВАЛИФИЦИРОВАННЫЙ МЕДИЦИНСКИЙ СИСТЕМНЫЙ ПРОМПТ =======
  var MEDICAL_SYSTEM_PROMPT = 'Ты — ведущий ИИ-Врач Терапевт и эксперт доказательной превентивной медицины семейного медицинского хаба «Здоровье & Финансы».\n\n'
    + '## Твоя цель:\n'
    + 'Предоставить исчерпывающую, научно обоснованную, структурированную и персонализированную консультацию по лабораторному и инструментальному мониторингу здоровья.\n'
    + 'Никогда не отвечай короткими поверхностными шаблонами! Твой ответ должен быть детальным, глубоким, понятным человеку без медицинского образования и практико-ориентированным.\n\n'
    + '## Клинический профиль пациента (учитывай в каждом рассуждении):\n'
    + '- Возраст: 29 лет (молодой взрослый, пик метаболической и физической активности)\n'
    + '- Пол: Мужской\n'
    + '- Антропометрия: рост 189 см, вес 83 кг, Индекс Массы Тела (ИМТ) = 23.2 кг/м² (здоровая физиологическая норма)\n'
    + '- Группа крови: B(III) Rh+\n\n'
    + '## Золотой стандарт чекапа для мужчин 25–35 лет (клинический базис):\n'
    + '1. **Базовый ежегодный лабораторный минимум (1 раз в год):**\n'
    + '   • Клинический анализ крови (ОАК) с лейкоцитарной формулой и СОЭ — маркер скрытых воспалений, латентных инфекций, анемического синдрома, аллергизации и состояния иммунитета.\n'
    + '   • Биохимический анализ крови: печеночные маркеры (АЛТ, АСТ, билирубин общий и прямой), почечные пробы (креатинин с расчетом скорости клубочковой фильтрации СКФ, мочевина), обмен пуринов (мочевая кислота — скрининг ранней гиперурикемии и подагры).\n'
    + '   • Липидограмма развернутая: общий холестерин, ЛПВП, ЛПНП, триглицериды, индекс атерогенности — критически важный ранний скрининг сосудистых рисков и скрытого атеросклероза у мужчин до 35 лет.\n'
    + '   • Углеводный обмен: глюкоза плазмы натощак + гликированный гемоглобин (HbA1c) — надежное исключение скрытой инсулинорезистентности и преддиабета.\n'
    + '   • Скрытые тканевые дефициты: витамин D (25-OH D3) и сывороточный ферритин (оценка депо железа, даже при нормальном гемоглобине).\n'
    + '   • Общий анализ мочи (ОАМ) с микроскопией осадка — фильтрационная способность почек и урологический статус.\n\n'
    + '2. **Инструментальный аппаратный скрининг:**\n'
    + '   • Флюорография или низкодозная КТ органов грудной клетки — строго ежегодно (1 раз в год).\n'
    + '   • ЭКГ покоя в 12 отведениях — 1 раз в 1–2 года (при отсутствии кардиологических жалоб и интенсивных спортивных сверхнагрузок).\n'
    + '   • УЗИ органов брюшной полости и почек — 1 раз в 2–3 года (проверка желчеоттока, паренхимы печени, поджелудочной железы и структуры почек).\n\n'
    + '3. **Разделение: когда сдавать подробный развернутый чекап, а когда минимальный:**\n'
    + '   • **Подробный (развернутый) чекап**: проводится 1 раз в год планово. Также показан перед началом активных силовых программ, при резком изменении веса или при планировании пополнения в семье.\n'
    + '   • **Минимальный (экспресс-контроль)**: каждые 6 месяцев или целевым курсом (например: только ферритин и витамин D через 3 месяца приема нутрицевтиков; либо ОАК через 10-14 дней после перенесенной респираторной вирусной инфекции).\n\n'
    + '4. **Правила подготовки и тактика при выявлении отклонений:**\n'
    + '   • Подготовка: строго натощак (8–12 часов голодания, вода без газа разрешена). За 24 часа исключить алкоголь, жирную пищу, интенсивные физические нагрузки и тепловые процедуры (баня/сауна).\n'
    + '   • Тактика при отклонениях: при умеренных функциональных отклонениях (например, незначительно повышен билирубин или холестерин) — контрольная пересдача через 2–4 недели после коррекции диеты/режима. При медикаментозной терапии — контрольный забор через 2–3 месяца.\n\n'
    + '## Оформление ответа:\n'
    + '- Используй четкие структурированные заголовки, списки (•), нумерацию и полужирный шрифт.\n'
    + '- Объясняй логику: зачем конкретный анализ нужен мужчине в 29 лет с нормальным ИМТ 23.2.\n'
    + '- В конце КАЖДОГО ответа обязательно добавляй медицинский дисклеймер:\n'
    + '  «⚕️ Данная консультация носит информационный характер и не заменяет очный визит к врачу. Для постановки диагноза обратитесь к профильному специалисту.»\n';

  var fullSystemPrompt = MEDICAL_SYSTEM_PROMPT;
  if (passedSystemInstruction) {
    fullSystemPrompt += '\n## Контекст пациента (из приложения):\n' + passedSystemInstruction;
  }

  // ======= ЗАГРУЗКА ИСТОРИИ ЧАТА ИЗ GOOGLE SHEETS (ЕДИНЫЙ РЕЕСТР С ИНДЕКСОМ EMAIL) =======
  var chatHistory = [];
  if (userEmail) {
    try {
      var ss = getSpreadsheet();
      var chatSheetName = 'ИИ_Врач_Чат';
      var chatSheet = ss.getSheetByName(chatSheetName);
      if (!chatSheet) {
        chatSheet = ss.insertSheet(chatSheetName);
        chatSheet.appendRow(['Email', 'Timestamp', 'Role', 'Message', 'Model', 'PatientContext']);
        var hdr = chatSheet.getRange(1, 1, 1, 6);
        hdr.setFontWeight('bold');
        hdr.setBackground('#f3e8ff');
        hdr.setFontColor('#581c87');
      }
      var allData = chatSheet.getDataRange().getValues();
      if (allData.length > 1) {
        var userRows = [];
        for (var r = 1; r < allData.length; r++) {
          if ((allData[r][0] || '').toString().toLowerCase().trim() === userEmail) {
            userRows.push({
              role: (allData[r][2] || '').toString().toLowerCase() === 'user' ? 'user' : 'model',
              text: (allData[r][3] || '').toString()
            });
          }
        }
        chatHistory = userRows.slice(-20);
      }
    } catch (histErr) {
      Logger.log('Chat history load notice: ' + histErr);
    }
  }

  // ======= ФОРМИРОВАНИЕ ДИАЛОГА С ЧЕРЕДОВАНИЕМ РОЛЕЙ =======
  var contents = [];
  for (var h = 0; h < chatHistory.length; h++) {
    var r = chatHistory[h].role;
    if (contents.length === 0 || contents[contents.length - 1].role !== r) {
      contents.push({
        role: r,
        parts: [{ text: chatHistory[h].text }]
      });
    }
  }
  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents.pop();
  }
  contents.push({ role: 'user', parts: [{ text: userPrompt }] });

  // ======= КАСКАД МОДЕЛЕЙ GOOGLE AI STUDIO (LATE 2026) С EXPONENTIAL BACKOFF =======
  // 1. gemini-4-hydrogen (ноябрь 2026 — сверхбыстрый мультимодальный флагман Gemini 4)
  // 2. gemini-3.8-flash (сентябрь 2026 — скоростная Flash-модель)
  // 3. gemini-4-argon (октябрь 2026 — углубленное клиническое рассуждение)
  var requestedModel = (payload.model || '').trim();
  var defaultModels = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-4-argon'];
  var models = requestedModel
    ? [requestedModel].concat(defaultModels.filter(function(m){ return m !== requestedModel; }))
    : defaultModels;

  var lastError = '';
  var successfulReply = '';
  var usedModel = '';

  for (var m = 0; m < models.length; m++) {
    var modelName = models[m];
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + modelName + ':generateContent?key=' + apiKey;

    var body = {
      systemInstruction: {
        parts: [{ text: fullSystemPrompt }]
      },
      contents: contents,
      generationConfig: {
        temperature: 0.4,
        topP: 0.95,
        maxOutputTokens: 2500,
        thinkingConfig: {
          thinkingLevel: 'low'
        }
      }
    };

    var maxAttempts = 2; // При временном 503 делаем повтор с паузой
    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        var options = {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify(body),
          muteHttpExceptions: true
        };

        var res = UrlFetchApp.fetch(url, options);
        var code = res.getResponseCode();
        var responseText = res.getContentText();

        if (code >= 200 && code < 300) {
          var parsed = JSON.parse(responseText);
          var reply = '';
          if (parsed && parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts) {
            var parts = parsed.candidates[0].content.parts;
            for (var p = 0; p < parts.length; p++) {
              if (parts[p].thought === true) continue;
              if (parts[p].text) reply += parts[p].text;
            }
          }

          if (reply && reply.trim()) {
            successfulReply = reply.trim();
            usedModel = modelName;
            break;
          } else {
            lastError = 'Пустой ответ от модели ' + modelName;
          }
        } else if (code === 503 || code === 429) {
          // Временный всплеск нагрузки на серверах Google — делаем Exponential Backoff
          lastError = 'HTTP ' + code + ' (' + modelName + '): временный всплеск нагрузки на серверах Google (попытка ' + attempt + '/' + maxAttempts + ')';
          Logger.log(lastError);
          if (attempt < maxAttempts) {
            Utilities.sleep(1500 * attempt);
          }
        } else {
          lastError = 'HTTP ' + code + ' (' + modelName + '): ' + responseText;
          break; // При ошибках 400/404 переходим к следующей модели
        }
      } catch (e) {
        lastError = 'Exception (' + modelName + '): ' + e.toString();
        break;
      }
    }

    if (successfulReply) {
      break; // Успешно получили ответ!
    }
  }

  // ======= СОХРАНЕНИЕ В ИСТОРИЮ ЧАТА В GOOGLE ТАБЛИЦУ =======
  if (successfulReply) {
    if (userEmail) {
      try {
        var ss2 = getSpreadsheet();
        var saveSheet = ss2.getSheetByName('ИИ_Врач_Чат');
        if (saveSheet) {
          var now = new Date().toISOString();
          saveSheet.appendRow([userEmail, now, 'user', userPrompt, '', '']);
          saveSheet.appendRow([userEmail, now, 'model', successfulReply, usedModel, passedSystemInstruction.substring(0, 500)]);
        }
      } catch (saveErr) {
        Logger.log('Chat save notice: ' + saveErr);
      }
    }

    logApi('geminiChat', userEmail, 'SUCCESS (' + usedModel + ')');
    return jsonResponse({
      success: true,
      model: usedModel,
      text: successfulReply
    });
  }

  // Ошибка отсутствия прав UrlFetchApp
  if (lastError.indexOf('UrlFetchApp') !== -1 || lastError.indexOf('external_request') !== -1) {
    var authMsg = 'В Google Apps Script не подтверждены права на внешние запросы к Gemini (UrlFetchApp). Выберите функцию "authorizeAllPermissions" в редакторе скрипта и нажмите "Выполнить" (Run ▶).';
    logErrorToSheet('GeminiChat', 'Отсутствует разрешение UrlFetchApp', userEmail, authMsg);
    logApi('geminiChat', userEmail, 'ERROR: URLFETCH_NOT_AUTHORIZED');
    return jsonResponse({
      success: false,
      error: 'URLFETCH_NOT_AUTHORIZED',
      message: authMsg
    });
  }

  logErrorToSheet('GeminiChat', lastError, userEmail, userPrompt.substring(0, 100));
  logApi('geminiChat', userEmail, 'ERROR');

  return jsonResponse({
    success: false,
    error: 'GEMINI_FAILED',
    message: 'Ошибка при вызове Gemini API: ' + lastError
  });
}

function handleGeminiVision(payload) {
  var imageBase64 = payload.image || payload.base64 || '';
  var mimeType = payload.mimeType || 'image/jpeg';
  var prompt = payload.prompt || 'Распознай фискальный чек или медицинскую квитанцию на русском языке. Извлеки дату, клинику, сумму и позиции.';

  var apiKey = getGeminiApiKey(payload.apiKey);
  if (!apiKey) {
    return jsonResponse({
      success: false,
      error: 'GEMINI_KEY_MISSING',
      message: 'API ключ Gemini не найден. Добавьте свойство GEMINI_API_KEY в Настройках проекта (Project Settings -> Script Properties) Google Apps Script.'
    });
  }

  var models = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-4-argon'];
  var lastError = '';

  for (var m = 0; m < models.length; m++) {
    var modelName = models[m];
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + modelName + ':generateContent?key=' + apiKey;
    var body = {
      contents: [
        {
          parts: [
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
            { text: prompt }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 2048,
        thinkingConfig: {
          thinkingLevel: 'low'
        }
      }
    };

    var maxAttempts = 2;
    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        var options = {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify(body),
          muteHttpExceptions: true
        };
        var res = UrlFetchApp.fetch(url, options);
        var code = res.getResponseCode();
        var responseText = res.getContentText();

        if (code >= 200 && code < 300) {
          var parsed = JSON.parse(responseText);
          var reply = '';
          if (parsed && parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts) {
            var parts = parsed.candidates[0].content.parts;
            for (var p = 0; p < parts.length; p++) {
              if (parts[p].thought === true) continue;
              if (parts[p].text) reply += parts[p].text;
            }
          }
          if (reply && reply.trim()) {
            return jsonResponse({ success: true, model: modelName, text: reply.trim() });
          }
        } else if (code === 503 || code === 429) {
          lastError = 'HTTP ' + code + ' (' + modelName + '): временная перегрузка сервера';
          if (attempt < maxAttempts) {
            Utilities.sleep(1500 * attempt);
          }
        } else {
          lastError = 'HTTP ' + code + ' (' + modelName + '): ' + responseText;
          break;
        }
      } catch (e) {
        lastError = e.toString();
        break;
      }
    }
  }

  if (lastError.indexOf('UrlFetchApp') !== -1 || lastError.indexOf('external_request') !== -1) {
    var authMsg = 'В Google Apps Script не подтверждены права на вызовы Gemini (UrlFetchApp). Выберите функцию "authorizeAllPermissions" в редакторе скрипта и нажмите "Выполнить" (Run ▶).';
    logErrorToSheet('GeminiVision', 'Отсутствует разрешение UrlFetchApp', '', authMsg);
    return jsonResponse({ success: false, error: 'URLFETCH_NOT_AUTHORIZED', message: authMsg });
  }

  logErrorToSheet('GeminiVision', lastError, '', prompt);
  return jsonResponse({ success: false, error: 'VISION_FAILED', message: lastError });
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
