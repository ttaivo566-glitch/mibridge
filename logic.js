var LOGIC_VERSION = 6;
var DEBUG = false;        // true: thêm dòng dữ liệu gốc của Maps vào thông báo để kiểm tra
var TURN_AT = 20;         // xe: báo "còn 20 m nữa rẽ..."
var DEST_AT = 10;         // xe: báo sắp đến nơi
var WALK_TURN_AT = 10;    // đi bộ
var WALK_DEST_AT = 5;
var SHORTEN = true;       // rút gọn tên đường
var DIST = /(\d+(?:[.,]\d+)?)\s*(km|mi|ft|yd|m)\b/i;
var START_DIST = /^\s*\d+(?:[.,]\d+)?\s*(km|mi|ft|yd|m)\b/i;
var ETA = /(phút|giờ|\bmin\b|\bhrs?\b|\d{1,2}:\d{2}|ETA)/i;
var DEST = /(đã đến|đến nơi|điểm đến|đích|arrived|destination)/i;
var REROUTE = /(tính lại|tìm (?:tuyến|lộ trình|đường)|reroute|rerouting|recalculat|finding (?:a )?(?:new|faster)? ?route)/i;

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
  var road = st.road || '';
  var lastDist = st.lastDist === undefined ? 1e9 : st.lastDist;
  var nearDone = !!st.nearDone;
  var destDone = !!st.destDone;
  var rerouting = !!st.rerouting;
  var walk = !!cfg.walk;
  var turnAt = walk ? WALK_TURN_AT : TURN_AT;
  var destAt = walk ? WALK_DEST_AT : DEST_AT;

  function result(alert) {
    if (alert && DEBUG) alert.text += '\n#' + items.join(' | ');
    return JSON.stringify({ alert: alert, state: {
      lastInstr: lastInstr, lastStreet: lastStreet, road: road,
      lastDist: lastDist, nearDone: nearDone, destDone: destDone, rerouting: rerouting } });
  }

  // Đi lệch đường: Maps đang tính lại lộ trình
  if (REROUTE.test(items.join(' '))) {
    if (!rerouting) {
      rerouting = true;
      return result({ title: 'Đi lệch đường', text: 'Đang tìm đường mới' });
    }
    return result(null);
  }

  var distItem = null, i;
  for (i = 0; i < items.length; i++) if (START_DIST.test(items[i])) { distItem = items[i]; break; }
  if (distItem === null) for (i = 0; i < items.length; i++) if (parseDist(items[i]) !== null) { distItem = items[i]; break; }

  // Không còn khoảng cách nhưng Maps báo đã đến nơi
  if (distItem === null) {
    if (!destDone && DEST.test(items.join(' '))) {
      destDone = true;
      return result({ title: 'Đã đến nơi', text: '' });
    }
    return result(null);
  }
  var d = parseDist(distItem);

  var rest = items.filter(function (x) { return x !== distItem; });
  var cand = rest.filter(function (x) { return !ETA.test(x); });
  var remainder = distItem.replace(DIST, ' ').replace(/^[\s·•|:,\-\u2013\u2014]+|[\s·•|:,\-\u2013\u2014]+$/g, '').replace(/\s+/g, ' ').trim();
  if (remainder.length > 2 && !ETA.test(remainder)) cand.unshift(remainder);
  var instr = (cand.length ? cand[0] : rest.join(' ')).trim();
  if (instr === '' && lastInstr === '') return result(null);

  var action = actionOf(instr);
  var street = streetOf(instr);
  if (!street && action === 'Chỉ đường' && instr.length > 1 && instr.length < 60) street = instr;

  var wasRerouting = rerouting;
  if (wasRerouting) { rerouting = false; lastInstr = ''; lastStreet = ''; road = ''; }

  var alert = null;
  var isNew = instr !== lastInstr || d > lastDist + 60;

  if (isNew) {
    var newRoad = false;
    if (instr !== lastInstr && lastStreet && lastDist <= 150) {
      road = lastStreet; newRoad = true;     // vừa qua ngã rẽ -> đang đi trên đường của chỉ dẫn trước
    } else if (action === 'Đi thẳng' && street && street !== road) {
      road = street; newRoad = true;
    }
    lastInstr = instr; lastStreet = street; nearDone = false;
    if (action !== 'Đến nơi') destDone = false;
    if (newRoad && road) alert = { title: 'Đang đi', text: shortStreet(road) + ' (' + fmtDist(d) + ')', slot: 'road' };
  }
  lastDist = d;

  if (!nearDone) {
    if (action === 'Đến nơi') {
      if (d <= destAt && !destDone) {
        destDone = true; nearDone = true;
        alert = { title: 'Sắp đến nơi', text: 'Còn ' + fmtDist(d) };
      }
    } else if (d <= turnAt) {
      nearDone = true;
      var what = action === 'Chỉ đường' ? '' : ' ' + action.toLowerCase();
      var txt = street ? (action === 'Đi thẳng' ? 'trên ' : 'vào ') + shortStreet(street) : '';
      alert = { title: 'Còn ' + turnAt + ' m nữa' + what, text: txt };
    }
  }

  if (wasRerouting && !alert) {
    var tail = street ? (action === 'Đi thẳng' ? ' trên ' : ' vào ') + shortStreet(street) : '';
    alert = { title: 'Có đường mới', text: (action === 'Chỉ đường' ? '' : action) + tail + ', ' + fmtDist(d) };
  }
  return result(alert);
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

  // Tên đường đang đi: cần thấy 2 lần liên tiếp để tránh nhiễu
  if (curN) {
    if (g.cand === curN) g.candCount = (g.candCount || 0) + 1; else { g.cand = curN; g.candCount = 1; }
    if (g.candCount >= 2 && g.roadN !== curN) {
      g.roadN = curN;
      if (curN !== navN) alerts.push({ title: 'Đang đi', text: shortStreet(cur), slot: 'road' });
    }
  }

  // Đường cắt ngang (đang ở ngã giao)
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
      alerts.push({ title: 'Qua đường', text: cands.map(function (c) { return c.name; }).join(', '), slot: 'cross' });
    }
    for (var k in seen) if (now - seen[k] > 300000) delete seen[k];
    g.seen = seen;
  }
  return JSON.stringify({ alerts: alerts, state: g });
}
