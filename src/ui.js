/* ShiftPay iOS — Minimalist Reactive UI Controllers */
(function () {
  'use strict';

  var SP = (window.SP = window.SP || {});

  var HOUR_CHIPS = [0, 4, 5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 10];

  var uiState = {
    editingDay: null,
    daySheetDirty: false,
    activeAiTab: 'nlp', // 'nlp' | 'ocr' | 'chat'
    previewItems: [],
    ocrDataUrl: null,
    ocrRawFile: null,
    toastTimer: null,
    rateEditing: false
  };

  function ensureDayUndoPushed() {
    if (!uiState.daySheetDirty && uiState.editingDay) {
      SP.pushUndo('編輯 ' + uiState.editingDay + ' 日');
      uiState.daySheetDirty = true;
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(msg, tone) {
    var box = $('sp-toast');
    if (!box) return;
    var bg = tone === 'error' ? 'bg-rose-600' : tone === 'warn' ? 'bg-amber-600' : 'bg-slate-900/95';
    box.className =
      'sp-toast fixed left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-full text-xs font-semibold text-white shadow-lg max-w-[90vw] text-center ' +
      bg;
    box.style.bottom = 'max(22px, calc(env(safe-area-inset-bottom, 0px) + 12px))';
    box.textContent = msg;
    box.classList.remove('hidden');
    if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
    uiState.toastTimer = setTimeout(function () {
      box.classList.add('hidden');
    }, 2400);
  }

  function openSheet(id) {
    var el = $(id);
    if (el) el.classList.remove('hidden');
  }

  function closeSheet(id) {
    var el = $(id);
    if (el) el.classList.add('hidden');
  }

  function renderHeaderAndHero() {
    var rec = SP.getCurrentMonth();
    var p = SP.parseYM(rec.ym);
    var st = SP.calcMonthStats(rec);

    $('header-month-label').textContent = p.year + '年' + p.month + '月';
    var mInp = $('header-month-input');
    if (mInp && mInp.value !== rec.ym) mInp.value = rec.ym;

    $('hero-total-pay').textContent = SP.formatMoney(st.totalPay);
    $('hero-rate-value').textContent = SP.formatMoney(st.hourlyRate);
    $('hero-hours').textContent = SP.formatHours(st.totalHours) + 'h';
    $('hero-workdays').textContent = st.workDays + ' 天';
    $('hero-doubledays').textContent = st.doubleDays + ' 天';

    var adjBadge = $('hero-adj-badge');
    if (adjBadge) {
      if (st.salaryAdjustment !== 0) {
        var sign = st.salaryAdjustment > 0 ? '+' : '';
        adjBadge.textContent = '含調整 ' + sign + SP.formatMoney(st.salaryAdjustment);
        adjBadge.classList.remove('hidden');
      } else {
        adjBadge.classList.add('hidden');
      }
    }

    var undoCount = SP.getUndoCount();
    var undoBtn = $('btn-settings-undo');
    if (undoBtn) {
      undoBtn.disabled = undoCount === 0;
      undoBtn.textContent = undoCount > 0 ? '↩ 復原上一步（' + undoCount + '）' : '↩ 復原上一步';
    }
    var quickUndo = $('btn-quick-undo');
    if (quickUndo) {
      quickUndo.classList.toggle('hidden', undoCount === 0);
    }
  }

  function renderCalendar() {
    var rec = SP.getCurrentMonth();
    var totalDays = SP.getDaysInMonth(rec.ym);
    var firstWd = SP.getWeekday(rec.ym, 1); // 0=Sun..6=Sat
    var offset = (firstWd + 6) % 7; // Mon=0..Sun=6
    var today = SP.getTodayParts();
    var grid = $('calendar-grid');
    if (!grid) return;

    var cells = [];
    for (var b = 0; b < offset; b++) {
      cells.push('<div class="min-h-[64px] sm:min-h-[78px]"></div>');
    }

    for (var d = 1; d <= totalDays; d++) {
      var dobj = rec.days[d];
      var ymd = SP.makeYMD(rec.ym, d);
      var wd = SP.getWeekday(rec.ym, d);
      var isToday = ymd === today.ymd;
      var isWeekend = wd === 0 || wd === 6;
      var dp = SP.calcDayPay(rec.ym, dobj, rec.hourlyRate);
      var hasHoliday = Boolean(dp.holidayName);
      var hasWork = dp.hours > 0;

      var cellBg = hasWork && dp.isDouble
        ? 'bg-amber-50 border-amber-300'
        : hasWork
          ? 'bg-blue-50/75 border-blue-200'
          : hasHoliday
            ? 'bg-rose-50/60 border-rose-200/80'
            : 'bg-white border-transparent hover:border-slate-200';

      var todayRing = isToday ? 'ring-2 ring-blue-500 ring-offset-1' : '';
      var dayNumColor = hasHoliday || isWeekend ? 'text-rose-500' : 'text-slate-800';

      var hoursBadge = '';
      if (hasWork) {
        hoursBadge =
          '<div class="mt-auto w-full text-center rounded-lg py-0.5 text-[11px] sm:text-xs font-bold tabular-nums ' +
          (dp.isDouble ? 'bg-amber-500 text-white' : 'bg-blue-600 text-white') + '">' +
            SP.formatHours(dp.hours) + 'h' +
          '</div>';
      } else if (dobj.note) {
        hoursBadge = '<div class="mt-auto text-[9px] text-slate-400 truncate text-center">' + SP.esc(dobj.note) + '</div>';
      }

      var topRight = '';
      if (dp.isDouble && hasWork) {
        topRight = '<span class="text-[9px] font-extrabold text-amber-600 leading-none">2×</span>';
      } else if (hasHoliday) {
        topRight = '<span class="text-[8px] font-bold text-rose-500 leading-none">假</span>';
      }

      cells.push(
        '<button type="button" data-day="' + d + '" class="sp-day-cell ' + cellBg + ' ' + todayRing +
          ' border rounded-xl p-1 sm:p-1.5 flex flex-col justify-between items-stretch text-left overflow-hidden shadow-sm">' +
          '<div class="flex items-center justify-between gap-0.5">' +
            '<span class="text-xs font-bold tabular-nums leading-none ' + dayNumColor + '">' + d + '</span>' +
            topRight +
          '</div>' +
          (hasHoliday
            ? '<div class="text-[8px] sm:text-[9px] font-semibold text-rose-500 truncate leading-tight my-0.5">' + SP.esc(dp.holidayName) + '</div>'
            : '') +
          hoursBadge +
        '</button>'
      );
    }

    grid.innerHTML = cells.join('');
  }

  function renderAll() {
    renderHeaderAndHero();
    renderCalendar();
  }

  // Day Bottom Sheet
  function updateDaySheetUI() {
    var d = uiState.editingDay;
    if (!d) return;
    var rec = SP.getCurrentMonth();
    var dobj = rec.days[d];
    var dp = SP.calcDayPay(rec.ym, dobj, rec.hourlyRate);
    var p = SP.parseYM(rec.ym);
    var wd = SP.WEEKDAY_NAMES[SP.getWeekday(rec.ym, d)];

    $('day-sheet-title').textContent = p.month + '月' + d + '日（週' + wd + '）';

    var hBadge = $('day-sheet-holiday');
    if (dp.holidayName) {
      hBadge.textContent = '國定假日・' + dp.holidayName;
      hBadge.classList.remove('hidden');
    } else {
      hBadge.classList.add('hidden');
    }

    $('day-sheet-hours-input').value = SP.formatHours(dobj.hours);
    $('day-sheet-double-toggle').checked = dp.isDouble;

    var dpDesc = $('day-sheet-double-desc');
    if (dp.holidayName && dobj.doublePayOverride === null) {
      dpDesc.textContent = '國定假日已自動開啟雙薪（可手動關閉）';
    } else if (dobj.doublePayOverride === true) {
      dpDesc.textContent = '已手動設為 2× 雙薪';
    } else if (dobj.doublePayOverride === false) {
      dpDesc.textContent = '已手動改為 1× 一般計薪';
    } else {
      dpDesc.textContent = '一般工作日 1×（臨時支援可開啟雙薪）';
    }

    $('day-sheet-note').value = dobj.note || '';

    var payPreview = $('day-sheet-pay-preview');
    if (dp.hours > 0) {
      payPreview.textContent =
        SP.formatHours(dp.hours) + 'h × ' + SP.formatMoney(rec.hourlyRate) +
        (dp.isDouble ? ' × 2倍' : '') + ' ＝ ' + SP.formatMoney(dp.pay);
    } else {
      payPreview.textContent = '本日休假（$0）';
    }

    // Hour Chips active state
    var chipsWrap = $('day-sheet-chips');
    chipsWrap.innerHTML = HOUR_CHIPS.map(function (h) {
      var active = Math.abs(dobj.hours - h) < 0.001;
      var label = h === 0 ? '休假 0h' : SP.formatHours(h) + 'h';
      return (
        '<button type="button" data-chip-hours="' + h + '" class="py-2.5 px-2 rounded-xl text-xs font-bold tabular-nums transition ' +
          (active
            ? 'bg-blue-600 text-white shadow-sm'
            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50') + '">' +
          label +
        '</button>'
      );
    }).join('');
  }

  function renderDayChipHighlights(hours) {
    var chipsWrap = $('day-sheet-chips');
    if (!chipsWrap) return;
    chipsWrap.querySelectorAll('[data-chip-hours]').forEach(function (btn) {
      var h = SP.safeNonNeg(btn.getAttribute('data-chip-hours'), 0);
      var active = Math.abs(hours - h) < 0.001;
      btn.className = 'py-2.5 px-2 rounded-xl text-xs font-bold tabular-nums transition ' +
        (active
          ? 'bg-blue-600 text-white shadow-sm'
          : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50');
    });
  }

  function openDaySheet(dayNum) {
    uiState.editingDay = dayNum;
    uiState.daySheetDirty = false;
    updateDaySheetUI();
    openSheet('sheet-day');
  }

  // Inline Hourly Rate Editor inside Hero Card
  function toggleRateEditor(show) {
    uiState.rateEditing = show;
    var disp = $('hero-rate-pill');
    var edit = $('hero-rate-edit-wrap');
    if (show) {
      var rec = SP.getCurrentMonth();
      $('hero-rate-input').value = String(rec.hourlyRate);
      disp.classList.add('hidden');
      edit.classList.remove('hidden');
      setTimeout(function () {
        $('hero-rate-input').focus();
        $('hero-rate-input').select();
      }, 30);
    } else {
      disp.classList.remove('hidden');
      edit.classList.add('hidden');
    }
  }

  // Settings Sheet
  function syncSettingsSheet() {
    var rec = SP.getCurrentMonth();
    var st = SP.getState();

    $('set-month-label').textContent = rec.ym;
    $('set-hourly-rate').value = String(rec.hourlyRate);
    $('set-salary-adj').value = String(rec.salaryAdjustment);
    $('set-auto-holiday').checked = Boolean(st.autoHolidayDoublePay);

    // Month holidays list
    var hList = SP.getHolidaysInMonth(rec.ym);
    var hWrap = $('set-month-holidays');
    if (hList.length === 0) {
      hWrap.innerHTML = '<span class="text-xs text-slate-400">本月無國定假日</span>';
    } else {
      hWrap.innerHTML = hList.map(function (h) {
        return '<span class="px-2 py-1 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-semibold border border-rose-100">' +
          h.day + '日 ' + SP.esc(h.name) + '</span>';
      }).join('');
    }

    // Weekly recurring hours (Mon..Sun)
    var wWrap = $('set-weekly-grid');
    wWrap.innerHTML = SP.WEEKDAY_DISPLAY_ORDER.map(function (wd) {
      var val = rec.weeklyTemplate[wd] || 0;
      return (
        '<label class="flex flex-col items-center gap-1 bg-slate-50 rounded-xl p-1.5 border border-slate-200">' +
          '<span class="text-[11px] font-bold ' + (wd === 0 || wd === 6 ? 'text-rose-500' : 'text-slate-600') + '">週' + SP.WEEKDAY_NAMES[wd] + '</span>' +
          '<input type="number" inputmode="decimal" step="0.5" min="0" data-tpl-wd="' + wd + '" value="' + (val > 0 ? val : '') + '" placeholder="0" ' +
            'class="w-full text-center text-xs font-bold tabular-nums py-1 rounded-lg border border-slate-300 bg-white" />' +
        '</label>'
      );
    }).join('');

    // AI Config
    $('set-ai-key').value = SP.ai.cfg.apiKey || '';
    $('set-ai-model').value = SP.ai.cfg.model || 'gemini-4-hydrogen';

    // Cross-month summary
    var sum = SP.calcCrossMonthSummary();
    var yWrap = $('set-cross-years');
    yWrap.innerHTML = Object.keys(sum.years).sort().map(function (y) {
      var yt = sum.years[y];
      return (
        '<div class="flex items-center justify-between text-xs bg-blue-50/70 border border-blue-100 rounded-xl px-3 py-2">' +
          '<span class="font-bold text-blue-900">' + SP.esc(y) + ' 年度累計</span>' +
          '<span class="tabular-nums font-bold text-blue-700">' + SP.formatHours(yt.totalHours) + 'h · ' + SP.formatMoney(yt.totalPay) + '</span>' +
        '</div>'
      );
    }).join('');

    var mWrap = $('set-cross-months');
    mWrap.innerHTML = sum.rows.map(function (r) {
      var cur = r.ym === rec.ym;
      return (
        '<button type="button" data-jump-ym="' + r.ym + '" class="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs border transition ' +
          (cur ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50') + '">' +
          '<span class="font-bold tabular-nums">' + r.ym + '</span>' +
          '<span class="tabular-nums">' + r.workDays + '天 · ' + SP.formatHours(r.totalHours) + 'h · <strong>' + SP.formatMoney(r.totalPay) + '</strong></span>' +
        '</button>'
      );
    }).join('');
  }

  // AI Sheet & Preview Checklist
  function switchAiTab(tab) {
    uiState.activeAiTab = tab;
    ['nlp', 'ocr', 'chat'].forEach(function (t) {
      var b = $('ai-tab-btn-' + t);
      var p = $('ai-tab-panel-' + t);
      if (b) {
        b.className = t === tab
          ? 'py-1.5 px-2 rounded-xl text-xs font-bold bg-white text-slate-900 shadow-sm whitespace-nowrap'
          : 'py-1.5 px-2 rounded-xl text-xs font-semibold text-slate-500 whitespace-nowrap';
      }
      if (p) p.classList.toggle('hidden', t !== tab);
    });
    var hasKey = Boolean((SP.ai.cfg.apiKey || '').trim());
    var badge = $('ai-key-status');
    if (badge) {
      badge.textContent = hasKey ? '已連結 Gemini API' : '離線快捷模式（可在 ⚙️ 設定填入 API Key）';
      badge.className = hasKey
        ? 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700'
        : 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600';
    }
  }

  function renderPreviewChecklist() {
    var rec = SP.getCurrentMonth();
    var p = SP.parseYM(rec.ym);
    var wrap = $('ai-preview-list');
    wrap.innerHTML = uiState.previewItems.map(function (it, idx) {
      var wd = SP.WEEKDAY_NAMES[SP.getWeekday(rec.ym, it.day)];
      var holiday = SP.getTaiwanHoliday(SP.makeYMD(rec.ym, it.day));
      var dpVal = it.doublePay === true ? 'true' : (it.doublePay === false ? 'false' : 'auto');
      return (
        '<div data-pv-idx="' + idx + '" class="bg-white rounded-xl border border-slate-200 p-2.5 flex items-center justify-between gap-2">' +
          '<label class="flex items-center gap-2 shrink-0 cursor-pointer">' +
            '<input type="checkbox" data-pv-field="checked" ' + (it.checked ? 'checked' : '') + ' class="w-4 h-4 rounded text-blue-600" />' +
            '<span class="text-xs font-bold tabular-nums">' + p.month + '/' + it.day + '(' + wd + ')</span>' +
            (holiday ? '<span class="text-[9px] text-rose-500 font-bold">' + SP.esc(holiday) + '</span>' : '') +
          '</label>' +
          '<div class="flex items-center gap-1.5">' +
            '<input type="number" inputmode="decimal" step="0.5" min="0" data-pv-field="hours" value="' + SP.formatHours(it.hours) + '" ' +
              'class="w-16 text-center text-xs font-bold tabular-nums py-1 rounded-lg border border-slate-300" />' +
            '<span class="text-[11px] text-slate-400">h</span>' +
            '<select data-pv-field="doublePay" class="text-[11px] font-semibold border border-slate-300 rounded-lg px-1.5 py-1 bg-slate-50">' +
              '<option value="auto"' + (dpVal === 'auto' ? ' selected' : '') + '>自動</option>' +
              '<option value="true"' + (dpVal === 'true' ? ' selected' : '') + '>2×雙薪</option>' +
              '<option value="false"' + (dpVal === 'false' ? ' selected' : '') + '>1×一般</option>' +
            '</select>' +
          '</div>' +
        '</div>'
      );
    }).join('');
    openSheet('sheet-ai-preview');
  }

  function handleMonthSwitch(newYM) {
    var res = SP.setCurrentYM(newYM);
    toggleRateEditor(false);
    renderAll();
    if (res.isNew && res.inheritedFrom) {
      showToast('已建立 ' + res.record.ym + '（繼承時薪 $' + res.record.hourlyRate + '）');
    }
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast(okMsg || '已複製');
      }).catch(function () {
        fallbackCopy(text, okMsg);
      });
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(okMsg || '已複製');
    } catch (e) {
      showToast('請手動選取複製', 'warn');
    }
    document.body.removeChild(ta);
  }

  function bindEvents() {
    // Month navigation
    $('btn-prev-month').addEventListener('click', function () {
      handleMonthSwitch(SP.shiftYM(SP.getState().currentYM, -1));
    });
    $('btn-next-month').addEventListener('click', function () {
      handleMonthSwitch(SP.shiftYM(SP.getState().currentYM, 1));
    });
    $('btn-today-month').addEventListener('click', function () {
      handleMonthSwitch(SP.getTodayParts().ym);
    });
    $('header-month-input').addEventListener('change', function (e) {
      if (e.target.value) handleMonthSwitch(e.target.value);
    });

    // Quick Undo button
    $('btn-quick-undo').addEventListener('click', function () {
      var lbl = SP.undo();
      if (lbl) {
        renderAll();
        showToast('已復原：' + lbl);
      }
    });

    // Inline hourly rate editing
    $('hero-rate-pill').addEventListener('click', function () {
      toggleRateEditor(true);
    });
    $('btn-hero-rate-save').addEventListener('click', function () {
      var rec = SP.getCurrentMonth();
      rec.hourlyRate = SP.safeNonNeg($('hero-rate-input').value, 0);
      SP.saveState();
      toggleRateEditor(false);
      renderAll();
      showToast('本月時薪已更新為 ' + SP.formatMoney(rec.hourlyRate));
    });
    $('hero-rate-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') $('btn-hero-rate-save').click();
      if (e.key === 'Escape') toggleRateEditor(false);
    });

    // Calendar cell tap -> Day Sheet
    $('calendar-grid').addEventListener('click', function (e) {
      var cell = e.target.closest('[data-day]');
      if (!cell) return;
      openDaySheet(parseInt(cell.getAttribute('data-day'), 10));
    });

    // Day Sheet interactions
    $('day-sheet-chips').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-chip-hours]');
      if (!btn || !uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      rec.days[uiState.editingDay].hours = SP.safeNonNeg(btn.getAttribute('data-chip-hours'), 0);
      SP.saveState();
      updateDaySheetUI();
      renderAll();
    });
    $('btn-day-minus').addEventListener('click', function () {
      if (!uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      var dobj = rec.days[uiState.editingDay];
      dobj.hours = Math.max(0, Math.round((dobj.hours - 0.5) * 100) / 100);
      SP.saveState();
      updateDaySheetUI();
      renderAll();
    });
    $('btn-day-plus').addEventListener('click', function () {
      if (!uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      var dobj = rec.days[uiState.editingDay];
      dobj.hours = Math.min(24, Math.round((dobj.hours + 0.5) * 100) / 100);
      SP.saveState();
      updateDaySheetUI();
      renderAll();
    });
    $('day-sheet-hours-input').addEventListener('input', function (e) {
      if (!uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      var hrs = Math.min(24, SP.safeNonNeg(e.target.value, 0));
      rec.days[uiState.editingDay].hours = hrs;
      SP.saveState();
      renderAll();
      renderDayChipHighlights(hrs);
      var dp = SP.calcDayPay(rec.ym, rec.days[uiState.editingDay], rec.hourlyRate);
      $('day-sheet-pay-preview').textContent = dp.hours > 0
        ? SP.formatHours(dp.hours) + 'h × ' + SP.formatMoney(rec.hourlyRate) + (dp.isDouble ? ' × 2倍' : '') + ' ＝ ' + SP.formatMoney(dp.pay)
        : '本日休假（$0）';
    });
    $('day-sheet-double-toggle').addEventListener('change', function (e) {
      if (!uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      var dobj = rec.days[uiState.editingDay];
      var holiday = SP.getTaiwanHoliday(SP.makeYMD(rec.ym, dobj.day));
      var autoIsDouble = Boolean(holiday) && SP.getState().autoHolidayDoublePay;
      dobj.doublePayOverride = e.target.checked === autoIsDouble ? null : e.target.checked;
      SP.saveState();
      updateDaySheetUI();
      renderAll();
    });
    $('day-sheet-note').addEventListener('input', function (e) {
      if (!uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      rec.days[uiState.editingDay].note = e.target.value;
      SP.saveState();
      renderCalendar();
    });
    $('btn-day-clear').addEventListener('click', function () {
      if (!uiState.editingDay) return;
      ensureDayUndoPushed();
      var rec = SP.getCurrentMonth();
      rec.days[uiState.editingDay].hours = 0;
      rec.days[uiState.editingDay].doublePayOverride = null;
      rec.days[uiState.editingDay].note = '';
      SP.saveState();
      updateDaySheetUI();
      renderAll();
      showToast('已清除本日紀錄');
    });

    // Open Settings & AI Sheets
    $('btn-open-settings').addEventListener('click', function () {
      syncSettingsSheet();
      openSheet('sheet-settings');
    });
    $('btn-open-ai').addEventListener('click', function () {
      switchAiTab(uiState.activeAiTab);
      openSheet('sheet-ai');
    });

    // Close sheets (backdrop or close button)
    document.body.addEventListener('click', function (e) {
      var closeBtn = e.target.closest('[data-close-sheet]');
      if (closeBtn) {
        closeSheet(closeBtn.getAttribute('data-close-sheet'));
        return;
      }
      if (e.target.classList && e.target.classList.contains('sheet-backdrop')) {
        e.target.classList.add('hidden');
        return;
      }
      var jumpBtn = e.target.closest('[data-jump-ym]');
      if (jumpBtn) {
        handleMonthSwitch(jumpBtn.getAttribute('data-jump-ym'));
        closeSheet('sheet-settings');
      }
    });

    // Settings live edits
    $('set-hourly-rate').addEventListener('input', function (e) {
      var rec = SP.getCurrentMonth();
      rec.hourlyRate = SP.safeNonNeg(e.target.value, 0);
      SP.saveState();
      renderAll();
    });
    $('set-salary-adj').addEventListener('input', function (e) {
      var rec = SP.getCurrentMonth();
      rec.salaryAdjustment = SP.safeNum(e.target.value, 0);
      SP.saveState();
      renderAll();
    });
    $('btn-adj-sign').addEventListener('click', function () {
      var rec = SP.getCurrentMonth();
      var cur = SP.safeNum($('set-salary-adj').value, 0);
      var next = cur === 0 ? -100 : -cur;
      rec.salaryAdjustment = next;
      $('set-salary-adj').value = String(next);
      SP.saveState();
      renderAll();
    });
    $('set-auto-holiday').addEventListener('change', function (e) {
      SP.getState().autoHolidayDoublePay = Boolean(e.target.checked);
      SP.saveState();
      renderAll();
    });
    $('set-weekly-grid').addEventListener('input', function (e) {
      var wd = e.target.getAttribute('data-tpl-wd');
      if (wd === null) return;
      var rec = SP.getCurrentMonth();
      rec.weeklyTemplate[wd] = SP.safeNonNeg(e.target.value, 0);
      SP.saveState();
    });
    $('btn-apply-weekly').addEventListener('click', function () {
      var rec = SP.getCurrentMonth();
      var hasAny = false;
      for (var w = 0; w < 7; w++) {
        if (SP.safeNonNeg(rec.weeklyTemplate[w], 0) > 0) { hasAny = true; break; }
      }
      if (!hasAny) {
        showToast('請先填入至少一天的每週固定時數', 'warn');
        return;
      }
      var n = SP.applyWeeklyTemplateToMonth(false);
      renderAll();
      showToast('已將每週固定時數填入 ' + n + ' 個空白日');
    });
    $('set-ai-key').addEventListener('input', function (e) {
      SP.ai.cfg.apiKey = e.target.value;
      SP.ai.saveConfig();
    });
    $('set-ai-model').addEventListener('input', function (e) {
      SP.ai.cfg.model = e.target.value;
      SP.ai.saveConfig();
    });
    $('set-ai-model-presets').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-model-preset]');
      if (!btn) return;
      var m = btn.getAttribute('data-model-preset');
      $('set-ai-model').value = m;
      SP.ai.cfg.model = m;
      SP.ai.saveConfig();
      showToast('已切換模型：' + m);
    });
    $('btn-test-ai-api').addEventListener('click', function () {
      var btn = $('btn-test-ai-api');
      var resEl = $('set-ai-test-result');
      btn.disabled = true;
      btn.textContent = '測試中...';
      resEl.className = 'text-[11px] rounded-xl px-2.5 py-2 bg-slate-100 text-slate-600';
      resEl.textContent = '正在連線至 Google Gemini API...';
      SP.ai.testConnection().then(function (r) {
        resEl.className = 'text-[11px] rounded-xl px-2.5 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold';
        resEl.textContent = '✅ 連線成功！（模型：' + r.model + '，回覆：' + r.reply + '）';
      }).catch(function (err) {
        resEl.className = 'text-[11px] rounded-xl px-2.5 py-2 bg-rose-50 text-rose-700 border border-rose-200';
        resEl.textContent = '❌ ' + (err.message || '連線失敗');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = '🔌 測試連線';
      });
    });
    $('btn-settings-undo').addEventListener('click', function () {
      var lbl = SP.undo();
      if (lbl) {
        renderAll();
        syncSettingsSheet();
        showToast('已復原：' + lbl);
      }
    });
    $('btn-settings-clear-month').addEventListener('click', function () {
      var rec = SP.getCurrentMonth();
      SP.pushUndo('清空本月');
      var total = SP.getDaysInMonth(rec.ym);
      for (var d = 1; d <= total; d++) {
        rec.days[d].hours = 0;
        rec.days[d].doublePayOverride = null;
        rec.days[d].note = '';
      }
      rec.salaryAdjustment = 0;
      SP.saveState();
      renderAll();
      syncSettingsSheet();
      showToast('已清空本月（可復原）');
    });
    $('btn-backup-export').addEventListener('click', function () {
      SP.exportBackupJSON();
      showToast('已匯出 JSON 備份檔');
    });
    $('input-backup-import').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        var res = SP.importBackupJSON(ev.target.result);
        if (res.ok) {
          renderAll();
          syncSettingsSheet();
          showToast('已還原 ' + res.count + ' 個月份紀錄');
        } else {
          showToast(res.error, 'error');
        }
      };
      reader.readAsText(f);
      e.target.value = '';
    });

    // AI Sheet Tabs
    ['nlp', 'ocr', 'chat'].forEach(function (t) {
      $('ai-tab-btn-' + t).addEventListener('click', function () { switchAiTab(t); });
    });

    // AI Tab 1: Natural Language Shift Entry
    $('btn-ai-nlp-run').addEventListener('click', function () {
      var text = $('ai-nlp-input').value.trim();
      var errEl = $('ai-nlp-error');
      errEl.classList.add('hidden');
      var btn = $('btn-ai-nlp-run');
      btn.disabled = true;
      btn.textContent = '解析中...';
      SP.ai.parseNaturalLanguage(text, SP.getCurrentMonth()).then(function (res) {
        btn.disabled = false;
        btn.textContent = '✨ 解析並預覽套用';
        if (!res.ok) {
          errEl.textContent = res.error;
          errEl.classList.remove('hidden');
          return;
        }
        if (res.warning) showToast(res.warning, 'warn');
        uiState.previewItems = res.items;
        closeSheet('sheet-ai');
        renderPreviewChecklist();
      });
    });

    // AI Tab 2: Photo OCR + Offline JSON Bridge
    function processOcrFile(file) {
      if (!file) return;
      SP.ai.compressPhotoFile(file, $('ai-ocr-contrast').checked).then(function (url) {
        uiState.ocrDataUrl = url;
        var img = $('ai-ocr-preview-img');
        img.src = url;
        img.classList.remove('hidden');
        showToast('照片已就緒');
      }).catch(function (err) {
        showToast(err.message, 'error');
      });
    }
    $('ai-ocr-file').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      uiState.ocrRawFile = f;
      processOcrFile(f);
      e.target.value = '';
    });
    $('ai-ocr-contrast').addEventListener('change', function () {
      if (uiState.ocrRawFile) {
        processOcrFile(uiState.ocrRawFile);
      }
    });
    $('btn-ai-ocr-run').addEventListener('click', function () {
      var errEl = $('ai-ocr-error');
      errEl.classList.add('hidden');
      var btn = $('btn-ai-ocr-run');
      btn.disabled = true;
      btn.textContent = '辨識中...';
      SP.ai.recognizePhoto(uiState.ocrDataUrl, SP.getCurrentMonth()).then(function (items) {
        uiState.previewItems = items;
        closeSheet('sheet-ai');
        renderPreviewChecklist();
      }).catch(function (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = '📷 執行照片辨識';
      });
    });
    $('btn-ai-ocr-copy-prompt').addEventListener('click', function () {
      copyText(SP.ai.buildOcrPrompt(SP.getCurrentMonth()), '已複製辨識 Prompt');
    });
    $('btn-ai-ocr-paste-json').addEventListener('click', function () {
      var errEl = $('ai-ocr-error');
      var res = SP.ai.parseShiftJsonPayload($('ai-ocr-json-input').value, SP.getCurrentMonth());
      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      uiState.previewItems = res.items;
      closeSheet('sheet-ai');
      renderPreviewChecklist();
    });

    // AI Tab 3: Salary Q&A / Reconciliation
    $('ai-chat-quick').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-quick-q]');
      if (!btn) return;
      $('ai-chat-input').value = btn.getAttribute('data-quick-q');
      $('btn-ai-chat-run').click();
    });
    $('btn-ai-chat-run').addEventListener('click', function () {
      var q = $('ai-chat-input').value.trim();
      var out = $('ai-chat-output');
      var btn = $('btn-ai-chat-run');
      btn.disabled = true;
      btn.textContent = '思考中...';
      SP.ai.askSalaryAssistant(q, SP.getCurrentMonth()).then(function (res) {
        out.textContent = res.text;
        out.classList.remove('hidden');
        $('btn-ai-chat-copy').classList.remove('hidden');
      }).catch(function (err) {
        out.textContent = err.message;
        out.classList.remove('hidden');
      }).finally(function () {
        btn.disabled = false;
        btn.textContent = '送出提問';
      });
    });
    $('btn-ai-chat-copy').addEventListener('click', function () {
      copyText($('ai-chat-output').textContent, '已複製回覆內容');
    });

    // Safe Preview Checklist edits & apply
    $('ai-preview-list').addEventListener('input', function (e) {
      var row = e.target.closest('[data-pv-idx]');
      if (!row) return;
      var it = uiState.previewItems[parseInt(row.getAttribute('data-pv-idx'), 10)];
      if (!it) return;
      var field = e.target.getAttribute('data-pv-field');
      if (field === 'checked') it.checked = e.target.checked;
      else if (field === 'hours') it.hours = SP.safeNonNeg(e.target.value, 0);
      else if (field === 'doublePay') it.doublePay = e.target.value === 'true' ? true : (e.target.value === 'false' ? false : null);
    });
    $('ai-preview-list').addEventListener('change', function (e) {
      var row = e.target.closest('[data-pv-idx]');
      if (!row) return;
      var it = uiState.previewItems[parseInt(row.getAttribute('data-pv-idx'), 10)];
      if (!it) return;
      var field = e.target.getAttribute('data-pv-field');
      if (field === 'checked') it.checked = e.target.checked;
      else if (field === 'doublePay') it.doublePay = e.target.value === 'true' ? true : (e.target.value === 'false' ? false : null);
    });
    $('btn-ai-preview-apply').addEventListener('click', function () {
      var n = SP.ai.applyPreviewItems(uiState.previewItems);
      closeSheet('sheet-ai-preview');
      renderAll();
      if (n > 0) showToast('已套用 ' + n + ' 天至月曆（可復原）');
    });
  }

  function init() {
    SP.loadState();
    SP.ai.loadConfig();
    bindEvents();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
