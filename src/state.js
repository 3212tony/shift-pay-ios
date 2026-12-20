/* ShiftPay iOS — State, Inheritance, Payroll Engine, Undo & Backup */
(function () {
  'use strict';

  var SP = (window.SP = window.SP || {});

  var STORAGE_KEY = 'shiftpay_ios_v1';
  var AI_CFG_KEY = 'shiftpay_ios_ai_v1';
  var MAX_UNDO = 20;
  var WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
  var WEEKDAY_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeNum(val, fallback) {
    var fb = fallback === undefined ? 0 : fallback;
    if (val === '' || val === null || val === undefined) return fb;
    var n = Number(val);
    return Number.isFinite(n) ? n : fb;
  }

  function safeNonNeg(val, fallback) {
    return Math.max(0, safeNum(val, fallback));
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getTodayParts() {
    var d = new Date();
    var year = d.getFullYear();
    var month = d.getMonth() + 1;
    var day = d.getDate();
    var ym = year + '-' + pad2(month);
    return { ym: ym, ymd: ym + '-' + pad2(day), year: year, month: month, day: day };
  }

  function parseYM(ym) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if (!m) {
      var t = getTodayParts();
      return { year: t.year, month: t.month, ym: t.ym };
    }
    var year = Math.max(1970, Math.min(2100, parseInt(m[1], 10)));
    var month = Math.max(1, Math.min(12, parseInt(m[2], 10)));
    return { year: year, month: month, ym: year + '-' + pad2(month) };
  }

  function shiftYM(ym, delta) {
    var p = parseYM(ym);
    var total = p.year * 12 + (p.month - 1) + delta;
    var ny = Math.floor(total / 12);
    var nm = (total % 12) + 1;
    return ny + '-' + pad2(nm);
  }

  function getDaysInMonth(ym) {
    var p = parseYM(ym);
    return new Date(p.year, p.month, 0).getDate();
  }

  function getWeekday(ym, day) {
    var p = parseYM(ym);
    return new Date(p.year, p.month - 1, day).getDay();
  }

  function makeYMD(ym, day) {
    return parseYM(ym).ym + '-' + pad2(day);
  }

  function formatMoney(n) {
    var val = Math.round(safeNum(n, 0));
    var sign = val < 0 ? '-' : '';
    return sign + '$' + Math.abs(val).toLocaleString('en-US');
  }

  function formatHours(h) {
    var val = safeNonNeg(h, 0);
    return (Math.round(val * 100) / 100).toString();
  }

  function makeDefaultWeeklyTemplate() {
    var tpl = {};
    for (var i = 0; i < 7; i++) tpl[i] = 0;
    return tpl;
  }

  function makeEmptyDay(d) {
    return {
      day: d,
      hours: 0,
      doublePayOverride: null, // null=auto holiday, true=force 2x, false=force 1x
      note: ''
    };
  }

  function sanitizeDay(raw, d) {
    var r = raw && typeof raw === 'object' ? raw : {};
    var dp = null;
    if (r.doublePayOverride === true) dp = true;
    else if (r.doublePayOverride === false) dp = false;
    return {
      day: d,
      hours: Math.round(safeNonNeg(r.hours, 0) * 100) / 100,
      doublePayOverride: dp,
      note: typeof r.note === 'string' ? r.note : ''
    };
  }

  function sanitizeWeeklyTemplate(raw) {
    var tpl = makeDefaultWeeklyTemplate();
    if (!raw || typeof raw !== 'object') return tpl;
    for (var i = 0; i < 7; i++) {
      tpl[i] = Math.round(safeNonNeg(raw[i], 0) * 100) / 100;
    }
    return tpl;
  }

  function createEmptyState() {
    var today = getTodayParts();
    return {
      version: 1,
      currentYM: today.ym,
      autoHolidayDoublePay: true,
      months: {}
    };
  }

  var state = createEmptyState();
  var undoStack = [];

  function findSourceMonthKey(targetYM) {
    var keys = Object.keys(state.months)
      .filter(function (k) { return /^\d{4}-\d{2}$/.test(k) && k !== targetYM; })
      .sort();
    if (keys.length === 0) return null;
    var prev = null;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] < targetYM) prev = keys[i];
    }
    return prev || keys[0];
  }

  function ensureMonth(ym) {
    var norm = parseYM(ym).ym;
    var total = getDaysInMonth(norm);
    if (state.months[norm]) {
      var rec = state.months[norm];
      rec.hourlyRate = safeNonNeg(rec.hourlyRate, 200);
      rec.salaryAdjustment = safeNum(rec.salaryAdjustment, 0);
      rec.weeklyTemplate = sanitizeWeeklyTemplate(rec.weeklyTemplate);
      rec.days = rec.days && typeof rec.days === 'object' ? rec.days : {};
      for (var d = 1; d <= total; d++) {
        rec.days[d] = sanitizeDay(rec.days[d], d);
      }
      return rec;
    }

    var srcKey = findSourceMonthKey(norm);
    var src = srcKey ? state.months[srcKey] : null;
    var days = {};
    for (var day = 1; day <= total; day++) {
      days[day] = makeEmptyDay(day);
    }

    state.months[norm] = {
      ym: norm,
      hourlyRate: src ? safeNonNeg(src.hourlyRate, 200) : 200,
      salaryAdjustment: 0,
      weeklyTemplate: src ? sanitizeWeeklyTemplate(src.weeklyTemplate) : makeDefaultWeeklyTemplate(),
      days: days,
      inheritedFrom: srcKey || null
    };
    return state.months[norm];
  }

  function getCurrentMonth() {
    return ensureMonth(state.currentYM);
  }

  function setCurrentYM(ym) {
    var norm = parseYM(ym).ym;
    var isNew = !state.months[norm];
    state.currentYM = norm;
    var rec = ensureMonth(norm);
    saveState();
    return { record: rec, isNew: isNew, inheritedFrom: rec.inheritedFrom };
  }

  function isDayDoublePay(ym, dayObj) {
    if (dayObj && dayObj.doublePayOverride === true) return true;
    if (dayObj && dayObj.doublePayOverride === false) return false;
    if (!state.autoHolidayDoublePay) return false;
    var ymd = makeYMD(ym, dayObj ? dayObj.day : 1);
    return Boolean(SP.getTaiwanHoliday(ymd));
  }

  function calcDayPay(ym, dayObj, hourlyRate) {
    var hrs = safeNonNeg(dayObj ? dayObj.hours : 0, 0);
    var rate = safeNonNeg(hourlyRate, 0);
    var isDouble = isDayDoublePay(ym, dayObj);
    var mult = isDouble ? 2 : 1;
    var pay = hrs > 0 ? Math.round(hrs * rate * mult) : 0;
    return {
      hours: hrs,
      isDouble: isDouble,
      mult: mult,
      holidayName: SP.getTaiwanHoliday(makeYMD(ym, dayObj.day)),
      pay: pay
    };
  }

  function calcMonthStats(monthRecord) {
    var ym = monthRecord.ym;
    var rate = safeNonNeg(monthRecord.hourlyRate, 0);
    var adj = Math.round(safeNum(monthRecord.salaryAdjustment, 0));
    var totalDays = getDaysInMonth(ym);

    var workDays = 0;
    var doubleDays = 0;
    var totalHours = 0;
    var basePay = 0;

    for (var d = 1; d <= totalDays; d++) {
      var dobj = monthRecord.days[d] || makeEmptyDay(d);
      var dp = calcDayPay(ym, dobj, rate);
      if (dp.hours > 0) {
        workDays++;
        if (dp.isDouble) doubleDays++;
        totalHours += dp.hours;
        basePay += dp.pay;
      }
    }

    totalHours = Math.round(totalHours * 100) / 100;
    var totalPay = Math.round(basePay + adj);

    return {
      ym: ym,
      totalDays: totalDays,
      hourlyRate: rate,
      salaryAdjustment: adj,
      workDays: workDays,
      doubleDays: doubleDays,
      totalHours: totalHours,
      basePay: Math.round(basePay),
      totalPay: totalPay
    };
  }

  function calcCrossMonthSummary() {
    var keys = Object.keys(state.months)
      .filter(function (k) { return /^\d{4}-\d{2}$/.test(k); })
      .sort();
    var rows = [];
    var years = {};
    keys.forEach(function (ym) {
      var st = calcMonthStats(ensureMonth(ym));
      var y = ym.slice(0, 4);
      if (!years[y]) years[y] = { year: y, months: 0, workDays: 0, totalHours: 0, totalPay: 0 };
      years[y].months++;
      years[y].workDays += st.workDays;
      years[y].totalHours += st.totalHours;
      years[y].totalPay += st.totalPay;
      rows.push(st);
    });
    Object.keys(years).forEach(function (y) {
      years[y].totalHours = Math.round(years[y].totalHours * 100) / 100;
    });
    return { rows: rows, years: years };
  }

  function pushUndo(label) {
    ensureMonth(state.currentYM);
    undoStack.push({
      label: label || '變更',
      ym: state.currentYM,
      snapshot: deepClone(state.months[state.currentYM])
    });
    if (undoStack.length > MAX_UNDO) undoStack.shift();
  }

  function undo() {
    if (undoStack.length === 0) return null;
    var entry = undoStack.pop();
    state.months[entry.ym] = entry.snapshot;
    state.currentYM = entry.ym;
    ensureMonth(state.currentYM);
    saveState();
    return entry.label;
  }

  function getUndoCount() {
    return undoStack.length;
  }

  function applyWeeklyTemplateToMonth(overwriteExisting) {
    var rec = getCurrentMonth();
    pushUndo('套用每週固定時數');
    var total = getDaysInMonth(rec.ym);
    var applied = 0;
    for (var d = 1; d <= total; d++) {
      var wd = getWeekday(rec.ym, d);
      var tplHrs = safeNonNeg(rec.weeklyTemplate[wd], 0);
      if (tplHrs > 0 && (overwriteExisting || rec.days[d].hours === 0)) {
        rec.days[d].hours = tplHrs;
        applied++;
      } else if (overwriteExisting && tplHrs === 0 && rec.days[d].hours > 0) {
        rec.days[d].hours = 0;
      }
    }
    saveState();
    return applied;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.months && typeof parsed.months === 'object') {
          state = createEmptyState();
          state.currentYM = parseYM(parsed.currentYM || getTodayParts().ym).ym;
          state.autoHolidayDoublePay = parsed.autoHolidayDoublePay !== false;
          Object.keys(parsed.months).forEach(function (ym) {
            if (!/^\d{4}-\d{2}$/.test(ym)) return;
            var m = parsed.months[ym];
            if (!m || typeof m !== 'object') return;
            var total = getDaysInMonth(ym);
            var days = {};
            for (var d = 1; d <= total; d++) {
              days[d] = sanitizeDay(m.days && m.days[d], d);
            }
            state.months[ym] = {
              ym: ym,
              hourlyRate: safeNonNeg(m.hourlyRate, 200),
              salaryAdjustment: safeNum(m.salaryAdjustment, 0),
              weeklyTemplate: sanitizeWeeklyTemplate(m.weeklyTemplate),
              days: days,
              inheritedFrom: m.inheritedFrom || null
            };
          });
        }
      }
    } catch (e) {
      console.warn('loadState failed:', e);
      state = createEmptyState();
    }
    ensureMonth(state.currentYM);
    return state;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.warn('saveState failed:', e);
      return false;
    }
  }

  function exportBackupJSON() {
    var payload = {
      app: 'ShiftPay iOS',
      version: 1,
      exportedAt: new Date().toISOString(),
      state: state
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'shiftpay-backup-' + getTodayParts().ymd + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function importBackupJSON(jsonStr) {
    var parsed;
    try {
      parsed = JSON.parse(jsonStr);
    } catch (e) {
      return { ok: false, error: 'JSON 格式錯誤，無法解析。' };
    }
    var src = parsed && parsed.state ? parsed.state : parsed;
    if (!src || !src.months || typeof src.months !== 'object') {
      return { ok: false, error: '備份檔缺少有效的月份資料。' };
    }
    var keys = Object.keys(src.months).filter(function (k) { return /^\d{4}-\d{2}$/.test(k); });
    if (keys.length === 0) return { ok: false, error: '備份檔內沒有 YYYY-MM 月份紀錄。' };

    pushUndo('還原備份');
    var nextMonths = {};
    keys.forEach(function (ym) {
      var m = src.months[ym];
      if (!m || typeof m !== 'object') return;
      var total = getDaysInMonth(ym);
      var days = {};
      for (var d = 1; d <= total; d++) {
        days[d] = sanitizeDay(m.days && m.days[d], d);
      }
      nextMonths[ym] = {
        ym: ym,
        hourlyRate: safeNonNeg(m.hourlyRate, 200),
        salaryAdjustment: safeNum(m.salaryAdjustment, 0),
        weeklyTemplate: sanitizeWeeklyTemplate(m.weeklyTemplate),
        days: days,
        inheritedFrom: m.inheritedFrom || null
      };
    });
    state.months = nextMonths;
    state.autoHolidayDoublePay = src.autoHolidayDoublePay !== false;
    state.currentYM = nextMonths[src.currentYM] ? src.currentYM : keys.sort()[keys.length - 1];
    ensureMonth(state.currentYM);
    saveState();
    return { ok: true, count: keys.length };
  }

  SP.AI_CFG_KEY = AI_CFG_KEY;
  SP.WEEKDAY_NAMES = WEEKDAY_NAMES;
  SP.WEEKDAY_DISPLAY_ORDER = WEEKDAY_DISPLAY_ORDER;
  SP.esc = esc;
  SP.safeNum = safeNum;
  SP.safeNonNeg = safeNonNeg;
  SP.pad2 = pad2;
  SP.getTodayParts = getTodayParts;
  SP.parseYM = parseYM;
  SP.shiftYM = shiftYM;
  SP.getDaysInMonth = getDaysInMonth;
  SP.getWeekday = getWeekday;
  SP.makeYMD = makeYMD;
  SP.formatMoney = formatMoney;
  SP.formatHours = formatHours;

  SP.getState = function () { return state; };
  SP.loadState = loadState;
  SP.saveState = saveState;
  SP.ensureMonth = ensureMonth;
  SP.getCurrentMonth = getCurrentMonth;
  SP.setCurrentYM = setCurrentYM;
  SP.isDayDoublePay = isDayDoublePay;
  SP.calcDayPay = calcDayPay;
  SP.calcMonthStats = calcMonthStats;
  SP.calcCrossMonthSummary = calcCrossMonthSummary;
  SP.pushUndo = pushUndo;
  SP.undo = undo;
  SP.getUndoCount = getUndoCount;
  SP.applyWeeklyTemplateToMonth = applyWeeklyTemplateToMonth;
  SP.exportBackupJSON = exportBackupJSON;
  SP.importBackupJSON = importBackupJSON;
})();
