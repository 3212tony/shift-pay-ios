/* ShiftPay iOS — Built-in Taiwan Statutory National Holidays (2025–2028 + solar fallback) */
(function () {
  'use strict';

  var SP = (window.SP = window.SP || {});

  var FIXED_SOLAR = {
    '01-01': '元旦',
    '02-28': '和平紀念',
    '04-04': '兒童節',
    '05-01': '勞動節',
    '09-28': '教師節',
    '10-10': '國慶日',
    '10-25': '光復節',
    '12-25': '行憲'
  };

  var YEAR_MAP = {
    '2025': {
      '01-01': '元旦',
      '01-27': '小年夜',
      '01-28': '除夕',
      '01-29': '初一',
      '01-30': '初二',
      '01-31': '初三',
      '02-28': '和平紀念',
      '04-04': '兒童/清明',
      '05-01': '勞動節',
      '05-31': '端午節',
      '09-28': '教師節',
      '10-06': '中秋節',
      '10-10': '國慶日',
      '10-25': '光復節',
      '12-25': '行憲'
    },
    '2026': {
      '01-01': '元旦',
      '02-15': '小年夜',
      '02-16': '除夕',
      '02-17': '初一',
      '02-18': '初二',
      '02-19': '初三',
      '02-28': '和平紀念',
      '04-04': '兒童節',
      '04-05': '清明節',
      '05-01': '勞動節',
      '06-19': '端午節',
      '09-25': '中秋節',
      '09-28': '教師節',
      '10-10': '國慶日',
      '10-25': '光復節',
      '12-25': '行憲'
    },
    '2027': {
      '01-01': '元旦',
      '02-04': '小年夜',
      '02-05': '除夕',
      '02-06': '初一',
      '02-07': '初二',
      '02-08': '初三',
      '02-28': '和平紀念',
      '04-04': '兒童節',
      '04-05': '清明節',
      '05-01': '勞動節',
      '06-09': '端午節',
      '09-15': '中秋節',
      '09-28': '教師節',
      '10-10': '國慶日',
      '10-25': '光復節',
      '12-25': '行憲'
    },
    '2028': {
      '01-01': '元旦',
      '01-24': '小年夜',
      '01-25': '除夕',
      '01-26': '初一',
      '01-27': '初二',
      '01-28': '初三',
      '02-28': '和平紀念',
      '04-04': '兒童/清明',
      '05-01': '勞動節',
      '05-28': '端午節',
      '09-28': '教師節',
      '10-03': '中秋節',
      '10-10': '國慶日',
      '10-25': '光復節',
      '12-25': '行憲'
    }
  };

  function getTaiwanHoliday(ymd) {
    var m = /^(\d{4})-(\d{2}-\d{2})$/.exec(String(ymd || ''));
    if (!m) return null;
    var year = m[1];
    var md = m[2];
    if (YEAR_MAP[year]) {
      return YEAR_MAP[year][md] || null;
    }
    return FIXED_SOLAR[md] || null;
  }

  function getHolidaysInMonth(ym) {
    var parts = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if (!parts) return [];
    var year = parseInt(parts[1], 10);
    var month = parseInt(parts[2], 10);
    var total = new Date(year, month, 0).getDate();
    var list = [];
    for (var d = 1; d <= total; d++) {
      var ymd = parts[1] + '-' + parts[2] + '-' + String(d).padStart(2, '0');
      var name = getTaiwanHoliday(ymd);
      if (name) {
        list.push({ day: d, ymd: ymd, name: name });
      }
    }
    return list;
  }

  SP.getTaiwanHoliday = getTaiwanHoliday;
  SP.getHolidaysInMonth = getHolidaysInMonth;
})();
