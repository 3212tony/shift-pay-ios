/* ShiftPay iOS — Multi-Capability Gemini AI Assistant & Offline Fallbacks */
(function () {
  'use strict';

  var SP = (window.SP = window.SP || {});

  var aiCfg = {
    apiKey: '',
    model: 'gemini-4-hydrogen'
  };

  function loadAiConfig() {
    try {
      var raw = localStorage.getItem(SP.AI_CFG_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          aiCfg.apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
          aiCfg.model = typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : 'gemini-4-hydrogen';
        }
      }
    } catch (e) {
      // ignore
    }
    return aiCfg;
  }

  function saveAiConfig() {
    try {
      localStorage.setItem(SP.AI_CFG_KEY, JSON.stringify(aiCfg));
    } catch (e) {
      // ignore
    }
  }

  function buildShiftSchema() {
    return {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              day: { type: 'integer', description: 'Day of month (1..31)' },
              hours: { type: 'number', description: 'Work hours (0 means day off)' },
              doublePay: { type: 'boolean', description: 'True if double pay explicitly mentioned; omit/null if unspecified' },
              note: { type: 'string', description: 'Optional brief note' },
              confidence: { type: 'number', description: '0..1 confidence' }
            },
            required: ['day', 'hours']
          }
        }
      },
      required: ['items']
    };
  }

  function buildOcrPrompt(monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    var total = SP.getDaysInMonth(rec.ym);
    return [
      '請辨識附圖中的「' + rec.ym + '」排班表／工時表，並只輸出 JSON：',
      '本月共有 ' + total + ' 天（day 範圍 1 至 ' + total + '）。',
      '規則：',
      '- 每筆包含 day (整數)、hours (工時數值，休假填 0)、doublePay (若標註雙薪/2x 填 true，未標註省略或 null)、note (簡短備註)、confidence (0~1)。',
      '範例：{ "items": [ { "day": 1, "hours": 8, "doublePay": true, "note": "元旦", "confidence": 0.95 }, { "day": 2, "hours": 6.5, "confidence": 0.85 } ] }'
    ].join('\n');
  }

  function extractTextFromInteraction(data) {
    if (data && typeof data.output_text === 'string' && data.output_text.trim()) {
      return data.output_text;
    }
    if (data && Array.isArray(data.steps)) {
      for (var i = data.steps.length - 1; i >= 0; i--) {
        var st = data.steps[i];
        if (st && st.type === 'model_output' && Array.isArray(st.content)) {
          for (var j = 0; j < st.content.length; j++) {
            if (st.content[j] && st.content[j].type === 'text' && st.content[j].text) {
              return st.content[j].text;
            }
          }
        }
      }
    }
    if (data && Array.isArray(data.outputs)) {
      for (var k = data.outputs.length - 1; k >= 0; k--) {
        var out = data.outputs[k];
        if (out && out.type === 'text' && out.text) {
          return out.text;
        }
      }
    }
    return '';
  }

  function formatApiError(status, detail) {
    var d = String(detail || '');
    if (status === 400) {
      if (/api key|invalid.*key/i.test(d)) {
        return 'API Key 無效，請確認是否複製完整（含開頭字元，勿有空白）。';
      }
      return '請求格式錯誤（HTTP 400）：' + d.slice(0, 120);
    }
    if (status === 401 || status === 403) {
      return 'API Key 權限不足或已停用（HTTP ' + status + '），請檢查金鑰限制設定是否允許 https://3212tony.github.io。';
    }
    if (status === 404) {
      return '找不到此模型名稱（HTTP 404），請改選 gemini-4-hydrogen 或 gemini-3.8-flash。';
    }
    if (status === 429) {
      return '已超過 API 呼叫額度或頻率上限（HTTP 429），請稍後再試。';
    }
    if (status === 503 || status === 500) {
      return 'Google 伺服器目前流量尖峰暫時忙碌（HTTP ' + status + '），請稍後幾秒再試或點選下方其他模型。';
    }
    return 'Gemini API 錯誤（HTTP ' + status + '）：' + d.slice(0, 120);
  }

  function formatFetchError(err) {
    var msg = err && err.message ? err.message : String(err || '未知錯誤');
    if (/load failed|failed to fetch|networkerror/i.test(msg)) {
      return '無法連線至 Google Gemini API（' + msg + '）。請確認網路連線正常、未開啟阻擋腳本，或先點擊「⚙️ 設定 → 測試 API 連線」。';
    }
    return msg;
  }

  function sendInteractionsRequest(key, model, input, responseFormat) {
    var body = {
      model: model,
      input: input
    };
    if (responseFormat) {
      body.response_format = responseFormat;
    }
    // IMPORTANT: Do NOT send custom headers like Api-Revision in browser fetch(),
    // because Google's CORS preflight rejects them with HTTP 403 ("Load failed" on iOS Safari).
    return fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      body: JSON.stringify(body)
    }).then(function (resp) {
      if (!resp.ok) {
        return resp.text().then(function (t) {
          var err = new Error(formatApiError(resp.status, t));
          err.status = resp.status;
          err.rawBody = t;
          throw err;
        });
      }
      return resp.json();
    });
  }

  var FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash'];
  var lastUsedModel = '';

  function buildCandidateModels(primary) {
    var list = [];
    var seen = {};
    [primary].concat(FALLBACK_MODELS).forEach(function (m) {
      var name = String(m || '').trim();
      if (name && !seen[name]) {
        seen[name] = true;
        list.push(name);
      }
    });
    return list;
  }

  function isFallbackableError(err) {
    if (!err) return false;
    var s = err.status;
    return s === 503 || s === 500 || s === 429 || s === 404;
  }

  function callGemini(input, responseFormat) {
    var key = (aiCfg.apiKey || '').trim();
    if (!key) {
      return Promise.reject(new Error('尚未填寫 Gemini API Key（可至右上角 ⚙️ 設定填寫）。'));
    }
    var primaryModel = (aiCfg.model || 'gemini-4-hydrogen').trim();
    var candidates = buildCandidateModels(primaryModel);

    function tryIndex(idx) {
      var model = candidates[idx];
      return sendInteractionsRequest(key, model, input, responseFormat).catch(function (err) {
        // Retry same model once without response_format if server rejects schema field (HTTP 400 non-key error)
        if (responseFormat && err && err.status === 400 && !/api key|invalid.*key/i.test(err.rawBody || '')) {
          return sendInteractionsRequest(key, model, input, null);
        }
        throw err;
      }).then(function (data) {
        var text = extractTextFromInteraction(data);
        if (!text) throw new Error('API 未回傳文字內容，請重試或換一個模型。');
        lastUsedModel = model;
        return text;
      }).catch(function (err) {
        if (isFallbackableError(err) && idx + 1 < candidates.length) {
          return tryIndex(idx + 1);
        }
        throw new Error(formatFetchError(err));
      });
    }

    return tryIndex(0);
  }

  function testConnection() {
    var primaryModel = (aiCfg.model || 'gemini-4-hydrogen').trim();
    return callGemini('請只回覆：OK', null).then(function (reply) {
      var used = lastUsedModel || primaryModel;
      var label = used !== primaryModel ? used + '（原模型忙碌已自動切換）' : used;
      return { ok: true, model: label, reply: reply.trim().slice(0, 40) };
    });
  }

  function parseShiftJsonPayload(rawText, monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    var total = SP.getDaysInMonth(rec.ym);
    var text = String(rawText || '').trim();
    if (!text) return { ok: false, error: '內容為空，請貼上 JSON。' };

    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
    if (fence && fence[1]) {
      text = fence[1].trim();
    } else {
      var idxObj = text.indexOf('{');
      var idxArr = text.indexOf('[');
      var start = idxObj >= 0 && idxArr >= 0 ? Math.min(idxObj, idxArr) : Math.max(idxObj, idxArr);
      if (start > 0) text = text.slice(start);
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'JSON 解析失敗：' + e.message };
    }

    var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
    if (!list) return { ok: false, error: '找不到 items 陣列。' };

    var byDay = {};
    list.forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var dayNum = parseInt(it.day, 10);
      if (!Number.isFinite(dayNum) && typeof it.date === 'string') {
        var dm = /(\d{1,2})\s*$/.exec(it.date.trim());
        if (dm) dayNum = parseInt(dm[1], 10);
      }
      if (!Number.isFinite(dayNum) || dayNum < 1 || dayNum > total) return;

      var hrs = Math.round(SP.safeNonNeg(it.hours, 0) * 100) / 100;
      var dp = it.doublePay === true ? true : (it.doublePay === false ? false : null);
      var conf = it.confidence !== undefined ? SP.safeNum(it.confidence, 0.9) : 0.9;
      if (conf > 1 && conf <= 100) conf /= 100;
      conf = Math.max(0, Math.min(1, conf));

      byDay[dayNum] = {
        day: dayNum,
        hours: hrs,
        doublePay: dp,
        note: typeof it.note === 'string' ? it.note : '',
        confidence: Math.round(conf * 100) / 100,
        checked: true
      };
    });

    var items = Object.keys(byDay).map(function (k) { return byDay[k]; }).sort(function (a, b) { return a.day - b.day; });
    if (items.length === 0) return { ok: false, error: '沒有 1–' + total + ' 有效日期範圍內的資料。' };
    return { ok: true, items: items };
  }

  // Offline local natural-language parser (supports e.g. "3號 7.5小時, 4號 6小時雙薪, 5號休假")
  function parseNaturalLanguageLocal(text, monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    var total = SP.getDaysInMonth(rec.ym);
    var src = String(text || '').trim();
    if (!src) return { ok: false, error: '請輸入排班文字，例如：「3號 7.5小時，4號 6小時雙薪，5號休假」。' };

    var byDay = {};
    // Split clauses by comma/semicolon/newline/頓號
    var clauses = src.split(/[,，、;；\n]+/);
    var wdCharMap = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };

    clauses.forEach(function (clause) {
      var c = clause.trim();
      if (!c) return;
      var isOff = /(休假|排休|休息|放假|off)/i.test(c);
      var isDouble = /(雙薪|2倍|二倍|2x|double)/i.test(c);
      var hm = /(\d+(?:\.\d+)?)\s*(?:個?小時|時|h|hr|hrs)/i.exec(c);
      var hrs = isOff ? 0 : (hm ? SP.safeNonNeg(hm[1], 0) : null);

      // Extract explicit day numbers before 號/日
      var dayMatches = [];
      var dRe = /(?:(\d{1,2})\s*[-~到至]\s*(\d{1,2})\s*[號日])|(?:(\d{1,2})\s*[號日])/g;
      var m;
      while ((m = dRe.exec(c)) !== null) {
        if (m[1] && m[2]) {
          var a = parseInt(m[1], 10);
          var b = parseInt(m[2], 10);
          for (var d = Math.min(a, b); d <= Math.max(a, b); d++) {
            if (d >= 1 && d <= total) dayMatches.push(d);
          }
        } else if (m[3]) {
          var single = parseInt(m[3], 10);
          if (single >= 1 && single <= total) dayMatches.push(single);
        }
      }

      // Extract weekday phrases like "週二四" or "每週一五"
      if (dayMatches.length === 0) {
        var wm = /(?:每)?(?:週|星期|禮拜)([一二三四五六日天]+)/.exec(c);
        if (wm && wm[1]) {
          var targetWds = [];
          for (var wi = 0; wi < wm[1].length; wi++) {
            var code = wdCharMap[wm[1][wi]];
            if (code !== undefined) targetWds.push(code);
          }
          for (var dd = 1; dd <= total; dd++) {
            if (targetWds.indexOf(SP.getWeekday(rec.ym, dd)) >= 0) {
              dayMatches.push(dd);
            }
          }
        }
      }

      if (dayMatches.length > 0 && hrs !== null) {
        dayMatches.forEach(function (dn) {
          byDay[dn] = {
            day: dn,
            hours: Math.round(hrs * 100) / 100,
            doublePay: isDouble ? true : null,
            note: '',
            confidence: 0.9,
            checked: true
          };
        });
      }
    });

    var items = Object.keys(byDay).map(function (k) { return byDay[k]; }).sort(function (a, b) { return a.day - b.day; });
    if (items.length === 0) {
      return {
        ok: false,
        error: '離線模式未能解析出明確的「日期＋時數」，請試試「3號 7.5小時, 4號 6小時雙薪, 5號休假」，或在 ⚙️ 設定填入 Gemini API Key 使用完整語意解析。'
      };
    }
    return { ok: true, items: items, source: 'local' };
  }

  function parseNaturalLanguage(text, monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    var total = SP.getDaysInMonth(rec.ym);
    if (!(aiCfg.apiKey || '').trim()) {
      var localRes = parseNaturalLanguageLocal(text, rec);
      return Promise.resolve(localRes);
    }

    var today = SP.getTodayParts();
    var prompt = [
      '你是個人排班助理。目前編輯月份為 ' + rec.ym + '（共 ' + total + ' 天），今天是 ' + today.ymd + '。',
      '請把以下自然語言轉成結構化 JSON：{ "items": [ { "day": 整數, "hours": 數值(休假=0), "doublePay": true/false/null, "note": "", "confidence": 0~1 } ] }',
      '若句中未明確提到「雙薪/2倍」，doublePay 請填 null（讓系統保留國定假日自動雙薪）。',
      '使用者輸入：' + text
    ].join('\n');

    return callGemini(prompt, {
      type: 'text',
      mime_type: 'application/json',
      schema: buildShiftSchema()
    }).then(function (raw) {
      var parsed = parseShiftJsonPayload(raw, rec);
      if (parsed.ok) parsed.source = 'gemini';
      return parsed;
    }).catch(function (err) {
      // Fallback gracefully to local parser if API fails
      var fb = parseNaturalLanguageLocal(text, rec);
      if (fb.ok) {
        fb.warning = 'API 連線失敗，已改用離線快速解析（' + err.message + '）';
        return fb;
      }
      return { ok: false, error: err.message };
    });
  }

  function compressPhotoFile(file, enhanceHighContrast) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || 'image/')) {
        reject(new Error('請選擇有效的圖片檔。'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function (ev) {
        var img = new Image();
        img.onload = function () {
          var maxDim = 1280;
          var scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
          var w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
          var h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
          var c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          var cx = c.getContext('2d');
          cx.fillStyle = '#ffffff';
          cx.fillRect(0, 0, w, h);
          cx.drawImage(img, 0, 0, w, h);

          if (enhanceHighContrast) {
            var id = cx.getImageData(0, 0, w, h);
            var px = id.data;
            for (var i = 0; i < px.length; i += 4) {
              var g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
              var v = (g - 128) * 1.45 + 140;
              v = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
              px[i] = v;
              px[i + 1] = v;
              px[i + 2] = v;
            }
            cx.putImageData(id, 0, 0);
          }

          var dataUrl = c.toDataURL('image/jpeg', 0.82);
          resolve(dataUrl);
        };
        img.onerror = function () { reject(new Error('圖片解碼失敗。')); };
        img.src = ev.target.result;
      };
      reader.onerror = function () { reject(new Error('讀取圖片失敗。')); };
      reader.readAsDataURL(file);
    });
  }

  function recognizePhoto(dataUrl, monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    if (!dataUrl) return Promise.reject(new Error('請先選擇或拍攝班表照片。'));
    var base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    return callGemini(
      [
        { type: 'text', text: buildOcrPrompt(rec) },
        { type: 'image', data: base64, mime_type: 'image/jpeg' }
      ],
      {
        type: 'text',
        mime_type: 'application/json',
        schema: buildShiftSchema()
      }
    ).then(function (raw) {
      var parsed = parseShiftJsonPayload(raw, rec);
      if (!parsed.ok) throw new Error(parsed.error);
      return parsed.items;
    });
  }

  function buildReconciliationText(monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    var st = SP.calcMonthStats(rec);
    var p = SP.parseYM(rec.ym);
    var lines = [
      '【' + p.year + '年' + p.month + '月 工時與薪資對帳單】',
      '本月時薪：' + SP.formatMoney(st.hourlyRate) + '/h',
      '上班天數：' + st.workDays + ' 天（含雙薪 ' + st.doubleDays + ' 天）',
      '總工時：' + SP.formatHours(st.totalHours) + 'h',
      '工時薪資：' + SP.formatMoney(st.basePay)
    ];
    if (st.salaryAdjustment !== 0) {
      lines.push('薪資加減調整：' + (st.salaryAdjustment > 0 ? '+' : '') + SP.formatMoney(st.salaryAdjustment));
    }
    lines.push('本月預估實領：' + SP.formatMoney(st.totalPay));
    lines.push('--- 逐日明細 ---');
    for (var d = 1; d <= st.totalDays; d++) {
      var dobj = rec.days[d];
      if (!dobj || (dobj.hours === 0 && !dobj.note)) continue;
      var dp = SP.calcDayPay(rec.ym, dobj, st.hourlyRate);
      var wd = SP.WEEKDAY_NAMES[SP.getWeekday(rec.ym, d)];
      var tags = [];
      if (dp.holidayName) tags.push(dp.holidayName);
      if (dp.isDouble) tags.push('2×雙薪');
      if (dobj.note) tags.push(dobj.note);
      lines.push(
        SP.pad2(p.month) + '/' + SP.pad2(d) + '(' + wd + ') ' +
        SP.formatHours(dp.hours) + 'h → ' + SP.formatMoney(dp.pay) +
        (tags.length ? '｜' + tags.join('・') : '')
      );
    }
    return lines.join('\n');
  }

  function askSalaryAssistant(question, monthRecord) {
    var rec = monthRecord || SP.getCurrentMonth();
    var st = SP.calcMonthStats(rec);
    var q = String(question || '').trim();
    if (!q) return Promise.reject(new Error('請輸入問題或點選上方快速提問。'));

    if (!(aiCfg.apiKey || '').trim()) {
      // Useful instant offline answer!
      if (/對帳|總結|明細/.test(q)) {
        return Promise.resolve({ text: buildReconciliationText(rec), source: 'local' });
      }
      var moneyM = /(\d[\d,]*)/.exec(q);
      if (moneyM && /多賺|目標|還需|還差/.test(q) && st.hourlyRate > 0) {
        var extra = SP.safeNonNeg(moneyM[1].replace(/,/g, ''), 0);
        var normH = Math.ceil((extra / st.hourlyRate) * 2) / 2;
        var dblH = Math.ceil((extra / (st.hourlyRate * 2)) * 2) / 2;
        return Promise.resolve({
          text:
            '（離線速算）以本月時薪 ' + SP.formatMoney(st.hourlyRate) + '/h 計算：\n' +
            '想多賺 ' + SP.formatMoney(extra) + '：\n' +
            '• 一般日約需再上 ' + normH + ' 小時\n' +
            '• 若排雙薪日約需再上 ' + dblH + ' 小時\n' +
            '（填入 Gemini API Key 可享完整 AI 對話分析）',
          source: 'local'
        });
      }
      return Promise.resolve({
        text:
          '（離線總結）' + rec.ym + ' 目前上班 ' + st.workDays + ' 天、總工時 ' + SP.formatHours(st.totalHours) +
          'h（含雙薪 ' + st.doubleDays + ' 天），預估薪資 ' + SP.formatMoney(st.totalPay) + '。\n\n' +
          '提示：至右上角 ⚙️ 設定填入 Gemini API Key，即可自由提問任何排班與薪資規劃問題！',
        source: 'local'
      });
    }

    var context = buildReconciliationText(rec);
    var prompt = [
      '你是親切簡潔的個人工時薪資小幫手，請用繁體中文回答，內容精簡清晰適合手機閱讀。',
      '以下是使用者的本月數據：',
      context,
      '',
      '使用者提問：' + q
    ].join('\n');

    return callGemini(prompt, null).then(function (text) {
      return { text: text, source: 'gemini' };
    });
  }

  function applyPreviewItems(items) {
    var rec = SP.getCurrentMonth();
    var selected = (items || []).filter(function (it) { return it && it.checked; });
    if (selected.length === 0) return 0;
    SP.pushUndo('AI 匯入 ' + selected.length + ' 天');
    selected.forEach(function (it) {
      var dobj = rec.days[it.day];
      if (!dobj) return;
      dobj.hours = Math.round(SP.safeNonNeg(it.hours, 0) * 100) / 100;
      if (it.doublePay === true) dobj.doublePayOverride = true;
      else if (it.doublePay === false) dobj.doublePayOverride = false;
      if (it.note) dobj.note = String(it.note);
    });
    SP.saveState();
    return selected.length;
  }

  SP.ai = {
    cfg: aiCfg,
    loadConfig: loadAiConfig,
    saveConfig: saveAiConfig,
    buildOcrPrompt: buildOcrPrompt,
    parseShiftJsonPayload: parseShiftJsonPayload,
    parseNaturalLanguage: parseNaturalLanguage,
    compressPhotoFile: compressPhotoFile,
    recognizePhoto: recognizePhoto,
    buildReconciliationText: buildReconciliationText,
    askSalaryAssistant: askSalaryAssistant,
    applyPreviewItems: applyPreviewItems,
    testConnection: testConnection
  };
})();
