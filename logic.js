var LOGIC_VERSION = 2;
var DIST = /(\d+(?:[.,]\d+)?)\s*(km|mi|ft|yd|m)\b/i;
var START_DIST = /^\s*\d+(?:[.,]\d+)?\s*(km|mi|ft|yd|m)\b/i;
var ETA = /(phút|giờ|\bmin\b|\bhrs?\b|\d{1,2}:\d{2}|ETA)/i;

// Chỉ giữ ký tự band hiển thị được (chữ Latin + tiếng Việt), bỏ mũi tên/emoji gây ô vuông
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
  var cfg = JSON.parse(cfgStr);
  var st = JSON.parse(stateStr) || {};
  var lastInstr = st.lastInstr || '';
  var lastStreet = st.lastStreet || '';
  var road = st.road || '';
  var lastBucket = st.lastBucket === undefined ? 1e9 : st.lastBucket;
  var lastFar = st.lastFar === undefined ? 1e9 : st.lastFar;
  var lastDist = st.lastDist === undefined ? 1e9 : st.lastDist;

  function result(alert) {
    return JSON.stringify({ alert: alert, state: {
      lastInstr: lastInstr, lastStreet: lastStreet, road: road,
      lastBucket: lastBucket, lastFar: lastFar, lastDist: lastDist } });
  }

  var distItem = null, i;
  for (i = 0; i < items.length; i++) if (START_DIST.test(items[i])) { distItem = items[i]; break; }
  if (distItem === null) for (i = 0; i < items.length; i++) if (parseDist(items[i]) !== null) { distItem = items[i]; break; }
  if (distItem === null) return result(null);
  var d = parseDist(distItem);

  var rest = items.filter(function (x) { return x !== distItem; });
  var cand = rest.filter(function (x) { return !ETA.test(x); });
  var instr = (cand.length ? cand[0] : rest.join(' ')).trim();
  if (instr === '' && lastInstr === '') return result(null);

  var step = Math.max(10, cfg.step || 50);
  var range = cfg.range || 300;
  var farStep = cfg.farStep || 500;
  var bucket = d <= 25 ? 0 : (d <= range ? Math.ceil(d / step) * step : 1e9);
  var far = d > range ? Math.floor(d / farStep) * farStep : 1e9;
  var street = streetOf(instr);
  var action = actionOf(instr);
  if (action === 'Đi thẳng' && street) road = street; // đi thẳng trên đường nào thì đang ở đường đó
  var isNew = instr !== lastInstr || d > lastDist + 60;
  var alert = null;

  function nearAlert(dist, now) {
    var lines = [instr];
    if (road && road !== street) lines.push('Đang ở: ' + road);
    return { title: action + ' ' + (now ? 'ngay!' : fmtDist(dist)), text: lines.join('\n') };
  }

  if (isNew) {
    // Đã qua ngã rẽ trước đó -> đường hiện tại là đường của chỉ dẫn trước
    if (instr !== lastInstr && lastStreet && lastDist <= 150) road = lastStreet;
    lastInstr = instr; lastStreet = street; lastBucket = bucket; lastFar = far;
    alert = nearAlert(bucket > 0 && bucket < 1e9 ? bucket : d, bucket === 0);
  } else if (bucket < lastBucket) {
    lastBucket = bucket;
    alert = nearAlert(bucket, bucket === 0);
  } else if (far < lastFar) {
    lastFar = far;
    if (road) alert = { title: road, text: 'Còn ' + fmtDist(d) + ': ' + instr };
  }
  lastDist = d;
  return result(alert);
}
