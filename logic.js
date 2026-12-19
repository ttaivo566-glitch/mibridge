var LOGIC_VERSION = 4;
var DEBUG = false;   // true: thêm dòng dữ liệu gốc của Maps vào thông báo để kiểm tra
var TURN_AT = 20;    // báo "còn 20 m nữa rẽ..." khi còn <= 20 m tới ngã rẽ
var DEST_AT = 10;    // báo sắp đến nơi khi còn <= 10 m
var DIST = /(\d+(?:[.,]\d+)?)\s*(km|mi|ft|yd|m)\b/i;
var START_DIST = /^\s*\d+(?:[.,]\d+)?\s*(km|mi|ft|yd|m)\b/i;
var ETA = /(phút|giờ|\bmin\b|\bhrs?\b|\d{1,2}:\d{2}|ETA)/i;
var DEST = /(đã đến|đến nơi|điểm đến|đích|arrived|destination)/i;

// Chỉ giữ ký tự band hiển thị được (chữ Latin + tiếng Việt)
function clean(s) {
  return String(s).replace(/[^\u0020-\u024F\u0300-\u036F\u1E00-\u1EFF\u2013\u2014\u2018-\u201D]/g, '')
    .replace(/\s+/g, ' ').trim();
}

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
  var st = JSON.parse(stateStr) || {};
  var lastInstr = st.lastInstr || '';
  var lastStreet = st.lastStreet || '';
  var road = st.road || '';
  var lastDist = st.lastDist === undefined ? 1e9 : st.lastDist;
  var nearDone = !!st.nearDone;
  var destDone = !!st.destDone;

  function result(alert) {
    if (alert && DEBUG) alert.text += '\n#' + items.join(' | ');
    return JSON.stringify({ alert: alert, state: {
      lastInstr: lastInstr, lastStreet: lastStreet, road: road,
      lastDist: lastDist, nearDone: nearDone, destDone: destDone } });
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

  var alert = null;
  var isNew = instr !== lastInstr || d > lastDist + 60;

  if (isNew) {
    var newRoad = false;
    if (instr !== lastInstr && lastStreet && lastDist <= 150) {
      // Vừa qua ngã rẽ -> đang đi trên đường của chỉ dẫn trước
      road = lastStreet; newRoad = true;
    } else if (action === 'Đi thẳng' && street && street !== road) {
      road = street; newRoad = true;
    }
    lastInstr = instr; lastStreet = street; nearDone = false;
    if (action !== 'Đến nơi') destDone = false;
    // d lúc này = quãng đường còn phải đi trên đường hiện tại theo lộ trình
    if (newRoad && road) alert = { title: 'Đang đi', text: road + ' (' + fmtDist(d) + ')' };
  }
  lastDist = d;

  if (!nearDone) {
    if (action === 'Đến nơi') {
      if (d <= DEST_AT && !destDone) {
        destDone = true; nearDone = true;
        alert = { title: 'Sắp đến nơi', text: 'Còn ' + fmtDist(d) };
      }
    } else if (d <= TURN_AT) {
      nearDone = true;
      var what = action === 'Chỉ đường' ? '' : ' ' + action.toLowerCase();
      var txt = street ? (action === 'Đi thẳng' ? 'trên ' : 'vào ') + street : '';
      alert = { title: 'Còn ' + TURN_AT + ' m nữa' + what, text: txt };
    }
  }
  return result(alert);
}
