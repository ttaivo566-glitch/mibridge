var LOGIC_VERSION = 10;
var DEBUG = false;        // true: thêm dòng dữ liệu gốc của Maps vào thông báo
var TURN_AT = 50;         // mặc định: báo "còn ... m nữa rẽ" khi còn <= 50 m (chỉnh trong app)
var DEST_AT = 20;
var EARLY_AT = 150;       // báo sớm 1 lần ở 150 m (0 = tắt) để không lỡ khi Maps cập nhật thưa         // mặc định: báo sắp đến nơi khi còn <= 20 m (chỉnh trong app)
var SPEED_AT = 50;        // mặc định: cảnh báo khi tốc độ trên 50 km/h (chỉnh trong app)
var SHORTEN = true;       // rút gọn tên đường
var DIST = /(\d+(?:[.,]\d+)?)\s*(km|mi|ft|yd|m)\b/i;
var START_DIST = /^\s*\d+(?:[.,]\d+)?\s*(km|mi|ft|yd|m)\b/i;
var ETA = /(phút|giờ|\bmin\b|\bhrs?\b|\d{1,2}:\d{2}|ETA)/i;
var DEST = /(đã đến|đến nơi|điểm đến|đích|arrived|destination)/i;
var ARRIVED = /(bạn đã đến|đã đến nơi|đã đến đích|bạn đã tới|you have arrived|you've arrived|\barrived\b)/i;
var REROUTE = /(tính (?:toán )?lại|tìm (?:một )?(?:tuyến|lộ trình|đường)|(?:lộ trình|tuyến đường) mới|reroute|rerouting|recalculat|finding (?:a )?(?:new|faster)? ?route)/i;

// Chỉ giữ ký tự band hiển thị được (chữ Latin + tiếng Việt)
function clean(s) {
  return String(s).replace(/[^\u0020-\u024F\u0300-\u036F\u1E00-\u1EFF\u2013\u2014\u2018-\u201D]/g, '')
    .replace(/\s+/g, ' ').trim();
}

function abbr(n) {
  var s = clean(n), m;
  if ((m = /^quốc lộ\s+(.+)$/i.exec(s))) return 'QL' + m[1];
  if ((m = /^tỉnh lộ\s+(.+)$/i.exec(s))) return 'TL' + m[1];
  if ((m = /^đại lộ\s+(.+)$/i.exec(s))) return 'ĐL ' + m[1];
  if ((m = /^đường\s+(số\s+.+)$/i.exec(s))) return 'Đ. ' + m[1];
  if ((m = /^(?:đường|phố)\s+(.+)$/i.exec(s))) return m[1];
  return s.replace(/\bStreet\b/i, 'St').replace(/\bRoad\b/i, 'Rd').replace(/\bAvenue\b/i, 'Ave');
}
function shortStreet(n) { return SHORTEN ? abbr(n) : clean(n); }
function norm(n) { return abbr(n).toLowerCase(); }

function parseDist(s) {
  var m = DIST.exec(s);
  if (!m) return null;
  var v = parseFloat(m[1].replace(',', '.'));
  if (isNaN(v)) return null;
  var u = m[2].toLowerCase();
  var k = u === 'km' ? 1000 : u === 'mi' ? 1609.34 : u === 'ft' ? 0.3048 : u === 'yd' ? 0.9144 : 1;
  return Math.floor(v * k);
}

function actionOf(s) {
  var l = s.toLowerCase();
  var right = /phải|right/.test(l), left = /trái|left/.test(l);
  if (/đích|điểm đến|destination|arrive/.test(l)) return 'Đến nơi';
  if (/quay đầu|u-turn/.test(l)) return 'Quay đầu';
  if (/vòng xuyến|roundabout/.test(l)) return 'Vòng xuyến';
  if (/nhẹ|chếch|slight|bear/.test(l) && (right || left)) return right ? 'Chếch phải' : 'Chếch trái';
  if (right) return 'Rẽ phải';
  if (left) return 'Rẽ trái';
  if (/thẳng|straight|continue|head|tiếp tục/.test(l)) return 'Đi thẳng';
  return 'Chỉ đường';
}

// Lấy tên đường sau "vào / trên / onto / on / into / theo"
function streetOf(s) {
  var m = /^.*\b(?:vào|trên|onto|on|into|theo)\s+(.+)$/i.exec(s);
  if (!m) return '';
  var t = m[1].replace(/\s*\(.*$/, '').replace(/[.,;]+$/, '').trim();
  return t.length > 1 ? t : '';
}

function fmtDist(m) {
  return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m';
}

function onNav(itemsStr, cfgStr, stateStr) {
  var items = JSON.parse(itemsStr).map(clean).filter(function (x) { return x; });
  var cfg = JSON.parse(cfgStr);
  var st = JSON.parse(stateStr) || {};
  var lastInstr = st.lastInstr || '';
  var lastStreet = st.lastStreet || '';
  var lastAction = st.lastAction || '';
  var road = st.road || '';
  var lastDist = st.lastDist === undefined ? 1e9 : st.lastDist;
  var nearDone = !!st.nearDone;
  var earlyDone = !!st.earlyDone;
  var destDone = !!st.destDone;
  var rerouting = !!st.rerouting;
  var walk = !!cfg.walk;
  var turnAt = cfg.turnAt || TURN_AT;
  var destAt = cfg.destAt || DEST_AT;
  var earlyAt = cfg.earlyAt === undefined ? EARLY_AT : cfg.earlyAt;
  if (walk) {
    turnAt = Math.max(10, Math.round(turnAt / 2));
    destAt = Math.max(5, Math.round(destAt / 2));
    earlyAt = Math.round(earlyAt / 2);
  }
  var dbg = { turnAt: turnAt, earlyAt: earlyAt, destAt: destAt };

  function result(alert) {
    if (alert && DEBUG) alert.text += '\n#' + items.join(' | ');
    return JSON.stringify({ alert: alert, dbg: dbg, state: {
      lastInstr: lastInstr, lastStreet: lastStreet, lastAction: lastAction, road: road,
      lastDist: lastDist, nearDone: nearDone, earlyDone: earlyDone, destDone: destDone, rerouting: rerouting } });
  }

  var joined = items.join(' ');

  // Maps đang tính lại lộ trình
  if (REROUTE.test(joined)) {
    dbg.note = 'chữ tính lại lộ trình';
    if (!rerouting) {
      rerouting = true;
      return result({ title: 'Đi lệch đường', text: 'Đang tìm đường mới', feature: 'reroute' });
    }
    return result(null);
  }

  var distItem = null, i;
  for (i = 0; i < items.length; i++) if (START_DIST.test(items[i])) { distItem = items[i]; break; }
  if (distItem === null) for (i = 0; i < items.length; i++) if (parseDist(items[i]) !== null) { distItem = items[i]; break; }

  var d, rest, cand;
  if (distItem === null) {
    // Không có khoảng cách: có thể là "đã đến nơi", hoặc Maps bỏ số khi tới đúng ngã rẽ
    var arrived = ARRIVED.test(joined) && !/\d{1,2}:\d{2}/.test(joined);
    var closeBefore = (lastAction === 'Đến nơi' && lastDist <= 100) || lastDist <= 30;
    dbg.note = 'không có khoảng cách; arrived=' + arrived + '; gầnTrước=' + closeBefore;
    if (!destDone && arrived && closeBefore) {
      destDone = true;
      return result({ title: 'Đã đến nơi', text: 'Bạn đã tới điểm đến', feature: 'dest' });
    }
    var candNo = items.filter(function (x) { return !ETA.test(x); });
    if (!candNo.length || candNo[0] !== lastInstr) return result(null);
    d = 0; rest = items; cand = candNo; dbg.noDist = true;   // coi như đang ở ngã rẽ
  } else {
    d = parseDist(distItem);
    rest = items.filter(function (x) { return x !== distItem; });
    cand = rest.filter(function (x) { return !ETA.test(x); });
    var remainder = distItem.replace(DIST, ' ').replace(/^[\s·•|:,\-\u2013\u2014]+|[\s·•|:,\-\u2013\u2014]+$/g, '').replace(/\s+/g, ' ').trim();
    if (remainder.length > 2 && !ETA.test(remainder)) cand.unshift(remainder);
  }
  var instr = cand.length ? cand[0].trim() : lastInstr;
  if (instr === '') { dbg.note = 'không có chỉ dẫn'; return result(null); }

  var action = actionOf(instr);
  var street = streetOf(instr);
  if (!street && action === 'Chỉ đường' && instr.length > 1 && instr.length < 60) street = instr;
  dbg.d = d; dbg.instr = instr; dbg.action = action; dbg.street = street;

  var wasRerouting = rerouting;
  var changed = instr !== lastInstr;
  var farJump = !changed && lastInstr !== '' && d > lastDist + 100;
  var routeChanged = !wasRerouting && lastInstr !== '' && ((changed && lastDist > 300) || farJump);
  if (wasRerouting) rerouting = false;
  if (wasRerouting || routeChanged) { lastStreet = ''; road = ''; }
  if (routeChanged) dbg.note = changed ? 'chỉ dẫn đổi khi còn xa' : 'khoảng cách tăng vọt';

  var roadAlert = null, nearAlert = null, routeAlert = null;
  var isNew = changed || d > lastDist + 60;

  if (isNew) {
    var newRoad = false;
    if (changed && lastStreet && lastDist <= 150) {
      road = lastStreet; newRoad = true;     // vừa qua ngã rẽ -> đang đi trên đường của chỉ dẫn trước
    } else if (action === 'Đi thẳng' && street && street !== road) {
      road = street; newRoad = true;
    }
    if (changed && !nearDone && lastDist <= 150 && lastInstr !== '' && !wasRerouting && !routeChanged) dbg.missed = 'qua ngã rẽ mà chưa báo';
    lastInstr = instr; lastStreet = street; nearDone = false; earlyDone = false;
    if (action !== 'Đến nơi') destDone = false;
    if (newRoad && road) roadAlert = { title: 'Đang đi', text: shortStreet(road) + ' (' + fmtDist(d) + ')', slot: 'road', feature: 'road' };
  }
  lastDist = d;
  lastAction = action;

  function turnAlert(dist, now) {
    var what = action === 'Chỉ đường' ? '' : ' ' + action.toLowerCase();
    var txt = street ? (action === 'Đi thẳng' ? 'trên ' : 'vào ') + shortStreet(street) : '';
    var title = now ? (action === 'Chỉ đường' ? 'Rẽ' : action) + ' ngay!' : 'Còn ' + dist + ' m nữa' + what;
    return { title: title, text: txt || 'Chú ý ngã rẽ', feature: 'turn' };
  }

  if (!nearDone) {
    if (action === 'Đến nơi') {
      if (d <= destAt && !destDone) {
        destDone = true; nearDone = true;
        nearAlert = { title: 'Sắp đến nơi', text: 'Còn ' + fmtDist(d), feature: 'dest' };
      }
    } else if (d <= turnAt) {
      nearDone = true; earlyDone = true;
      nearAlert = turnAlert(Math.max(5, Math.round(d / 5) * 5), d <= 10);
    } else if (earlyAt > turnAt && d <= earlyAt && !earlyDone && action !== 'Đi thẳng' && action !== 'Chỉ đường') {
      earlyDone = true;     // báo sớm: dự phòng khi Maps cập nhật thưa, không kịp tới mốc gần
      nearAlert = turnAlert(Math.round(d / 10) * 10, false);
    }
  }

  if (wasRerouting || routeChanged) {
    var tail = street ? (action === 'Đi thẳng' ? ' trên ' : ' vào ') + shortStreet(street) : '';
    var body = (action === 'Chỉ đường' ? '' : action) + tail + ', ' + fmtDist(d);
    routeAlert = { title: wasRerouting ? 'Có đường mới' : 'Lộ trình thay đổi', text: body, feature: 'reroute' };
  }
  return result(nearAlert || routeAlert || roadAlert);
}

// GPS: info = {road, cross[], t}; trả về {alerts:[...], state}
function onGps(infoStr, cfgStr, gstStr, navStr) {
  var info = JSON.parse(infoStr), cfg = JSON.parse(cfgStr);
  var g = JSON.parse(gstStr) || {}, nav = JSON.parse(navStr) || {};
  var now = info.t || 0;
  var cur = clean(info.road || '');
  var curN = norm(cur);
  var navN = norm(nav.road || '');
  var alerts = [];

  if (curN) {
    if (g.cand === curN) g.candCount = (g.candCount || 0) + 1; else { g.cand = curN; g.candCount = 1; }
    if (g.candCount >= 2 && g.roadN !== curN) {
      g.roadN = curN;
      if (curN !== navN) alerts.push({ title: 'Đang đi', text: shortStreet(cur), slot: 'road', feature: 'road' });
    }
  }

  if (cfg.cross !== false) {
    var seen = g.seen || {};
    var cands = [];
    (info.cross || []).forEach(function (c) {
      var cn = norm(c);
      if (!cn || cn === curN || cn === navN) return;
      if (seen[cn] && now - seen[cn] < 90000) return;
      cands.push({ key: cn, name: shortStreet(c) });
    });
    if (cands.length && now - (g.lastCross || 0) > 6000) {
      cands = cands.slice(0, 2);
      cands.forEach(function (c) { seen[c.key] = now; });
      g.lastCross = now;
      alerts.push({ title: 'Qua đường', text: cands.map(function (c) { return c.name; }).join(', '), slot: 'cross', feature: 'cross' });
    }
    for (var k in seen) if (now - seen[k] > 300000) delete seen[k];
    g.seen = seen;
  }
  return JSON.stringify({ alerts: alerts, state: g });
}

// Tốc độ: info = {kmh, t}. Chỉ báo khi vượt ngưỡng (2 lần đọc liên tiếp), tối đa 1 lần mỗi 30 giây.
function onSpeed(infoStr, cfgStr, sstStr) {
  var info = JSON.parse(infoStr), cfg = JSON.parse(cfgStr);
  var s = JSON.parse(sstStr) || {};
  var thr = cfg.speedAt || SPEED_AT;
  var kmh = info.kmh || 0, now = info.t || 0;
  var alert = null;
  if (cfg.walk) { s.cnt = 0; return JSON.stringify({ alert: null, state: s }); }
  if (kmh > thr) {
    s.cnt = (s.cnt || 0) + 1;
    if (s.cnt >= 2 && now - (s.last || 0) > 30000) {
      s.last = now;
      alert = { title: 'Tốc độ hiện tại: ' + Math.round(kmh) + ' km/h', text: 'Ngưỡng ' + thr + ' km/h', slot: 'speed', feature: 'speed' };
    }
  } else if (kmh <= thr - 2) {
    s.cnt = 0;
  }
  return JSON.stringify({ alert: alert, state: s });
}
