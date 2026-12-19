var LOGIC_VERSION = 1;
var DIST = /(\d+(?:[.,]\d+)?)\s*(km|mi|ft|yd|m)\b/i;
var START_DIST = /^\s*\d+(?:[.,]\d+)?\s*(km|mi|ft|yd|m)\b/i;
var ETA = /(phút|giờ|\bmin\b|\bhrs?\b|\d{1,2}:\d{2}|ETA)/i;

function parseDist(s) {
  var m = DIST.exec(s);
  if (!m) return null;
  var v = parseFloat(m[1].replace(',', '.'));
  if (isNaN(v)) return null;
  var u = m[2].toLowerCase();
  var k = u === 'km' ? 1000 : u === 'mi' ? 1609.34 : u === 'ft' ? 0.3048 : u === 'yd' ? 0.9144 : 1;
  return Math.floor(v * k);
}

function arrowOf(s) {
  var l = s.toLowerCase();
  if (l.indexOf('quay đầu') >= 0 || l.indexOf('u-turn') >= 0) return '↩';
  if (l.indexOf('vòng xuyến') >= 0 || l.indexOf('roundabout') >= 0) return '⟳';
  if (l.indexOf('phải') >= 0 || l.indexOf('right') >= 0) return '➡';
  if (l.indexOf('trái') >= 0 || l.indexOf('left') >= 0) return '⬅';
  if (l.indexOf('thẳng') >= 0 || l.indexOf('straight') >= 0 || l.indexOf('continue') >= 0) return '⬆';
  if (l.indexOf('đích') >= 0 || l.indexOf('destination') >= 0 || l.indexOf('arrive') >= 0) return '🏁';
  return '🧭';
}

function fmt(m, now) {
  if (now) return 'Rẽ ngay!';
  if (m >= 1000) return (m / 1000).toFixed(1) + ' km';
  return m + ' m';
}

// items: mảng chuỗi đọc từ thông báo Maps; cfg: {step, range}; state: trạng thái lần trước
function onNav(itemsStr, cfgStr, stateStr) {
  var items = JSON.parse(itemsStr);
  var cfg = JSON.parse(cfgStr);
  var st = JSON.parse(stateStr) || {};
  var lastInstr = st.lastInstr || '';
  var lastBucket = st.lastBucket === undefined ? 1e9 : st.lastBucket;
  var lastDist = st.lastDist === undefined ? 1e9 : st.lastDist;

  var distItem = null, i;
  for (i = 0; i < items.length; i++) if (START_DIST.test(items[i])) { distItem = items[i]; break; }
  if (distItem === null) for (i = 0; i < items.length; i++) if (parseDist(items[i]) !== null) { distItem = items[i]; break; }
  if (distItem === null) return JSON.stringify({ alert: null, state: st });
  var d = parseDist(distItem);

  var rest = items.filter(function (x) { return x !== distItem; });
  var cand = rest.filter(function (x) { return !ETA.test(x); });
  var instr = (cand.length ? cand[0] : rest.join(' ')).trim();
  if (instr === '' && lastInstr === '') return JSON.stringify({ alert: null, state: st });

  var step = Math.max(10, cfg.step || 50);
  var range = cfg.range || 300;
  var bucket = d <= 25 ? 0 : (d <= range ? Math.ceil(d / step) * step : 1e9);
  var isNew = instr !== lastInstr || d > lastDist + 60;
  var arrow = arrowOf(instr);
  var alert = null;

  if (isNew) {
    alert = { title: arrow + ' ' + fmt(bucket > 0 && bucket < 1e9 ? bucket : d, bucket === 0), text: instr };
    lastInstr = instr; lastBucket = bucket;
  } else if (bucket < lastBucket) {
    alert = { title: arrow + ' ' + fmt(bucket, bucket === 0), text: instr };
    lastBucket = bucket;
  }
  lastDist = d;
  return JSON.stringify({ alert: alert, state: { lastInstr: lastInstr, lastBucket: lastBucket, lastDist: lastDist } });
}
