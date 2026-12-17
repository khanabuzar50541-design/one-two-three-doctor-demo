(function () {
  'use strict';

  /* ================= SETTINGS ================= */
  var KEY = 'otd_demo_data_v1';          // all demo records
  var MYKEY = 'otd_my_patient_id';       // this phone's patient
  var SESS = 'otd_admin_ok';             // demo admin session
  var MIN_PER_PATIENT = 10;              // approximate minutes per patient (demo)
  var ADMIN_USER = 'admin';
  var ADMIN_PASS = '1234';

  var currentView = 'home';
  var currentTab = 'active';
  var lastSig = '';
  var mem = null; // fallback if localStorage is blocked

  var STATUS = {
    waiting:   ['प्रतीक्षा', 'Waiting'],
    called:    ['बुलाया गया', 'Called'],
    completed: ['पूर्ण', 'Completed'],
    skipped:   ['छोड़ा गया', 'Skipped'],
    missed:    ['छूटा', 'Missed']
  };

  /* ================= HELPERS ================= */
  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function timeStr(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function dateTimeStr(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + timeStr(ts);
  }
  function statusLabel(s) {
    var x = STATUS[s] || [s, s];
    return x[0] + ' | ' + x[1];
  }
  function getMy() { try { return localStorage.getItem(MYKEY); } catch (e) { return null; } }
  function setMy(id) { try { localStorage.setItem(MYKEY, id); } catch (e) {} }
  function clearMy() { try { localStorage.removeItem(MYKEY); } catch (e) {} }
  function isAdmin() { try { return sessionStorage.getItem(SESS) === '1'; } catch (e) { return false; } }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.innerHTML = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  /* ================= DATA ================= */
  function sampleData() {
    var t = todayStr(), now = Date.now();
    var list = [
      ['Ramesh Kumar', 'Nanded', '9000000001', 'completed'],
      ['Sunita Devi', 'Latur', '9000000002', 'called'],
      ['Amit Sharma', 'Pune', '9000000003', 'waiting'],
      ['Priya Verma', 'Nashik', '9000000004', 'waiting'],
      ['Mohan Lal', 'Nagpur', '9000000005', 'waiting'],
      ['Kavita Singh', 'Jalna', '9000000006', 'waiting']
    ];
    var patients = list.map(function (r, i) {
      var st = r[3];
      return {
        id: 'sample' + (i + 1),
        token: i + 1,
        name: r[0], city: r[1], mobile: r[2],
        status: st,
        date: t,
        bookedAt: now - (list.length - i) * 600000,
        calledAt: (st === 'called' || st === 'completed') ? now - (list.length - i) * 300000 : null,
        completedAt: st === 'completed' ? now - 900000 : null,
        notifiedNear: st !== 'waiting',
        notifiedCalled: st === 'called' || st === 'completed'
      };
    });
    var counters = {};
    counters[t] = list.length;
    return { patients: patients, counters: counters };
  }

  function save(d) {
    var s = JSON.stringify(d);
    mem = s;
    try { localStorage.setItem(KEY, s); } catch (e) {}
  }
  function rawData() {
    var r = null;
    try { r = localStorage.getItem(KEY); } catch (e) { r = null; }
    return r || mem;
  }
  function load() {
    var d = null;
    try { d = JSON.parse(rawData()); } catch (e) { d = null; }
    if (!d || !Array.isArray(d.patients)) {
      d = sampleData();
      save(d);
      return d;
    }
    if (!d.counters) d.counters = {};
    var t = todayStr(), changed = false;
    d.patients.forEach(function (p) {
      // Old-day patients who never finished become "missed" (kept in history, never deleted)
      if (p.date !== t && (p.status === 'waiting' || p.status === 'called' || p.status === 'skipped')) {
        p.status = 'missed';
        changed = true;
      }
    });
    if (changed) save(d);
    return d;
  }

  function findById(d, id) {
    for (var i = 0; i < d.patients.length; i++) if (d.patients[i].id === id) return d.patients[i];
    return null;
  }
  function todays(d) {
    var t = todayStr();
    return d.patients.filter(function (p) { return p.date === t; });
  }
  function isActiveStatus(s) { return s === 'waiting' || s === 'called' || s === 'skipped'; }
  function aheadCount(d, p) {
    return todays(d).filter(function (q) {
      return q.token < p.token && (q.status === 'waiting' || q.status === 'called');
    }).length;
  }
  function findActiveByMobile(d, mobile) {
    var list = todays(d).filter(function (p) { return p.mobile === mobile && isActiveStatus(p.status); });
    return list.length ? list[list.length - 1] : null;
  }

  // Next token is always max(counter, highest token today) + 1 -> never duplicates
  function nextToken(d) {
    var t = todayStr();
    var max = d.counters[t] || 0;
    todays(d).forEach(function (p) { if (p.token > max) max = p.token; });
    var n = max + 1;
    d.counters[t] = n;
    return n;
  }

  function bookPatient(name, city, mobile) {
    var d = load();
    var dup = findActiveByMobile(d, mobile);
    if (dup) return { dup: dup };
    var p = {
      id: 'p' + Date.now() + '_' + Math.floor(Math.random() * 100000),
      token: nextToken(d),
      name: name, city: city, mobile: mobile,
      status: 'waiting',
      date: todayStr(),
      bookedAt: Date.now(),
      calledAt: null, completedAt: null,
      notifiedNear: false, notifiedCalled: false
    };
    d.patients.push(p);
    save(d);
    return { patient: p };
  }

  /* ================= VALIDATION ================= */
  function cleanMobile(v) {
    var s = String(v).replace(/[\s\-()]/g, '');
    if (s.indexOf('+91') === 0) s = s.slice(3);
    else if (s.length === 12 && s.indexOf('91') === 0) s = s.slice(2);
    else if (s.length === 11 && s.charAt(0) === '0') s = s.slice(1);
    return s;
  }
  function validMobile(s) { return /^[6-9][0-9]{9}$/.test(s); }
  function validText(s) { return /^[A-Za-z\u0900-\u097F][A-Za-z\u0900-\u097F\s.'\-]{1,49}$/.test(s); }
  function tidy(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  function setErr(inputId, errId, msg) {
    $(errId).innerHTML = msg || '';
    if (inputId) { if (msg) $(inputId).classList.add('bad'); else $(inputId).classList.remove('bad'); }
  }

  /* ================= NAVIGATION ================= */
  function show(name) {
    if (name === 'admin' && !isAdmin()) name = 'login';
    var views = document.querySelectorAll('.view');
    for (var i = 0; i < views.length; i++) views[i].classList.remove('active');
    $('v-' + name).classList.add('active');
    currentView = name;
    window.scrollTo(0, 0);
    if (name === 'form') {
      $('f-name').value = ''; $('f-city').value = ''; $('f-mobile').value = '';
      setErr('f-name', 'e-name'); setErr('f-city', 'e-city'); setErr('f-mobile', 'e-mobile'); setErr(null, 'e-form');
    }
    if (name === 'track') { $('tr-mobile').value = ''; setErr('tr-mobile', 'e-track'); }
    if (name === 'login') { $('l-user').value = ''; $('l-pass').value = ''; setErr(null, 'e-login'); }
    lastSig = '';
    render();
  }

  function go(name) {
    if (name === 'doctor') name = isAdmin() ? 'admin' : 'login';
    if (name === 'mytoken') {
      var d = load(), id = getMy(), p = id ? findById(d, id) : null;
      name = p ? 'ticket' : 'track';
    }
    show(name);
  }

  /* ================= RENDER: TICKET ================= */
  function infoRow(hi, en, val) {
    return '<div class="info-row"><div class="k">' + hi + '<br>' + en + '</div><div class="v">' + val + '</div></div>';
  }

  function renderTicket() {
    var box = $('t-content');
    var d = load(), id = getMy(), p = id ? findById(d, id) : null;
    if (!p) {
      box.innerHTML = '<div class="card center"><p>कोई टोकन नहीं मिला।<br>No token found.</p>' +
        '<button class="btn" data-go="form">📅 अपॉइंटमेंट लें | Book Appointment</button></div>';
      return;
    }
    var ahead = aheadCount(d, p);
    var position = '-', wait = '-', extra = '';
    if (p.date !== todayStr()) {
      position = '-'; wait = '-';
      extra = '<div class="turn-now" style="background:#eee;color:#555">यह टोकन पुराने दिन का है।<br>This token is from an earlier day.</div>';
    } else if (p.status === 'called') {
      position = 'अभी आपकी बारी<br>Your turn now';
      wait = '0 मिनट | 0 min';
      extra = '<div class="turn-now">📣 आपका टोकन बुलाया गया!<br>Your token is called!<br>कृपया डॉक्टर के पास जाएँ | Please go to the doctor</div>';
    } else if (p.status === 'waiting') {
      position = '#' + (ahead + 1) + (ahead === 0 ? '<br>आप अगले हैं | You are next' : '');
      wait = ahead === 0 ? 'बहुत कम | Very short' : 'लगभग ' + (ahead * MIN_PER_PATIENT) + ' मिनट<br>About ' + (ahead * MIN_PER_PATIENT) + ' min';
    } else if (p.status === 'skipped') {
      position = 'छोड़ा गया | Skipped';
      extra = '<div class="turn-now" style="background:#ffe3e3;color:#a12a2a">आपका नंबर छोड़ा गया। कृपया रिसेप्शन पर बताएँ।<br>Your turn was skipped. Please tell the reception.</div>';
    } else if (p.status === 'completed') {
      position = 'पूर्ण | Completed';
      extra = '<div class="turn-now" style="background:#d8f5e6;color:#14764b">✔ धन्यवाद! Thank you!</div>';
    } else {
      position = statusLabel(p.status);
    }

    box.innerHTML =
      '<div class="card ticket">' +
        '<div class="ok">✅ अपॉइंटमेंट पक्की | Appointment Confirmed</div>' +
        '<div class="token-label">आपका टोकन नंबर<br>Your Token Number</div>' +
        '<div class="token-num">' + p.token + '</div>' +
        '<span class="chip ' + p.status + '">' + statusLabel(p.status) + '</span>' +
        extra +
        '<div class="info-list">' +
          infoRow('मरीज का नाम', 'Patient', esc(p.name)) +
          infoRow('शहर', 'City', esc(p.city)) +
          infoRow('कतार में स्थान', 'Queue position', position) +
          infoRow('अनुमानित प्रतीक्षा', 'Estimated wait', wait) +
        '</div>' +
        '<p class="small">⏱ प्रतीक्षा समय केवल एक मोटा अनुमान है।<br>Waiting time is only an approximate estimate.</p>' +
      '</div>' +
      '<div class="card"><p class="small">🔔 यह पेज अपने आप अपडेट होता है। डेमो नोटिफिकेशन इसी ऐप में दिखेंगे।<br>' +
      'This page updates automatically. Demo notifications appear inside this app.</p></div>' +
      '<button class="btn" data-go="home">🏠 होम | Home</button>' +
      '<div class="gap"></div>' +
      '<button class="btn secondary" data-go="form">➕ दूसरा अपॉइंटमेंट | Book Another</button>';
  }

  /* ================= RENDER: ADMIN ================= */
  function rowActions(p, historyMode) {
    if (historyMode) return '';
    var h = '';
    if (p.status === 'called') {
      h += '<button class="btn good" data-act="complete" data-id="' + p.id + '">✔ पूर्ण | Complete</button>';
      h += '<button class="btn warn" data-act="skip" data-id="' + p.id + '">⏭ छोड़ें | Skip</button>';
    } else if (p.status === 'waiting') {
      h += '<button class="btn warn" data-act="skip" data-id="' + p.id + '">⏭ छोड़ें | Skip</button>';
    } else if (p.status === 'skipped') {
      h += '<button class="btn secondary" data-act="return" data-id="' + p.id + '">↩ कतार में लौटाएँ | Return to queue</button>';
    }
    return h ? '<div class="pacts">' + h + '</div>' : '';
  }

  function patientRow(p, historyMode) {
    var extra = '';
    if (historyMode) {
      extra = '<span>🗓 ' + dateTimeStr(p.completedAt || p.bookedAt) + '</span>';
    } else {
      extra = '<span>🕒 बुकिंग | Booked: ' + timeStr(p.bookedAt) + '</span>';
    }
    return '<div class="prow s-' + p.status + '">' +
      '<div class="prow-top">' +
        '<div class="ptoken">' + p.token + '</div>' +
        '<div class="pinfo"><b>' + esc(p.name) + '</b>' +
          '<span>📍 ' + esc(p.city) + '</span>' +
          '<span>📞 ' + esc(p.mobile) + '</span>' + extra +
        '</div>' +
        '<span class="chip ' + p.status + '">' + (STATUS[p.status] ? STATUS[p.status][0] + '<br>' + STATUS[p.status][1] : p.status) + '</span>' +
      '</div>' + rowActions(p, historyMode) + '</div>';
  }

  function renderAdmin() {
    var d = load(), list = todays(d);
    var w = list.filter(function (p) { return p.status === 'waiting'; }).length;
    var c = list.filter(function (p) { return p.status === 'called'; }).length;
    var done = list.filter(function (p) { return p.status === 'completed'; }).length;
    var sk = list.filter(function (p) { return p.status === 'skipped'; }).length;
    var now = new Date();
    $('a-date').textContent = '📅 ' + pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() + ' – आज | Today';

    $('a-stats').innerHTML =
      '<div class="stat"><b>' + w + '</b><span>प्रतीक्षा<br>Waiting</span></div>' +
      '<div class="stat"><b>' + c + '</b><span>बुलाया<br>Called</span></div>' +
      '<div class="stat"><b>' + done + '</b><span>पूर्ण<br>Done</span></div>' +
      '<div class="stat"><b>' + sk + '</b><span>छोड़ा<br>Skipped</span></div>';

    var cur = list.filter(function (p) { return p.status === 'called'; })[0];
    $('a-now').innerHTML = cur
      ? '<b>अभी देख रहे हैं | Now serving</b><br><span style="font-size:30px;font-weight:900;color:var(--mint-dark)">#' + cur.token + '</span> ' + esc(cur.name)
      : '<b>कोई मरीज नहीं बुलाया गया</b><br>No patient is being served now';

    $('a-callnext').disabled = !!cur || w === 0;
    $('a-complete').disabled = !cur;
    $('a-skip').disabled = !cur;

    $('a-tab-active').classList.toggle('active', currentTab === 'active');
    $('a-tab-history').classList.toggle('active', currentTab === 'history');

    var html = '';
    if (currentTab === 'active') {
      var act = list.filter(function (p) { return isActiveStatus(p.status); });
      act.sort(function (a, b) {
        if (a.status === 'called' && b.status !== 'called') return -1;
        if (b.status === 'called' && a.status !== 'called') return 1;
        return a.token - b.token;
      });
      if (!act.length) html = '<div class="card empty">आज कोई सक्रिय मरीज नहीं।<br>No active patients today.</div>';
      act.forEach(function (p) { html += patientRow(p, false); });
    } else {
      var hist = d.patients.filter(function (p) { return p.status === 'completed' || p.status === 'missed'; });
      hist.sort(function (a, b) { return (b.completedAt || b.bookedAt) - (a.completedAt || a.bookedAt); });
      html = '<div class="small" style="padding:0 6px">📁 पूरे रिकॉर्ड सुरक्षित रहते हैं – कभी नहीं मिटते (केवल रीसेट पर)।<br>Records are kept permanently (only Reset clears the demo).</div>';
      if (!hist.length) html += '<div class="card empty">अभी इतिहास खाली है।<br>History is empty.</div>';
      hist.forEach(function (p) { html += patientRow(p, true); });
    }
    $('a-list').innerHTML = html;
  }

  function render() {
    if (currentView === 'ticket') renderTicket();
    else if (currentView === 'admin') renderAdmin();
  }

  /* ================= ADMIN ACTIONS ================= */
  function callNext() {
    var d = load(), list = todays(d);
    if (list.some(function (p) { return p.status === 'called'; })) {
      toast('पहले वर्तमान मरीज पूरा करें या छोड़ें<br>Complete or skip the current patient first'); return;
    }
    var waiting = list.filter(function (p) { return p.status === 'waiting'; }).sort(function (a, b) { return a.token - b.token; });
    if (!waiting.length) { toast('कतार में कोई मरीज नहीं<br>No waiting patients'); return; }
    waiting[0].status = 'called';
    waiting[0].calledAt = Date.now();
    save(d);
    toast('📣 टोकन ' + waiting[0].token + ' बुलाया गया<br>Token ' + waiting[0].token + ' called');
    lastSig = ''; render();
  }
  function changeStatus(id, action) {
    var d = load(), t = todayStr();
    var p = id ? findById(d, id) : todays(d).filter(function (x) { return x.status === 'called'; })[0];
    if (!p) { toast('कोई मरीज चुना नहीं गया<br>No patient selected'); return; }
    if (action === 'complete') {
      p.status = 'completed'; p.completedAt = Date.now();
      toast('✔ टोकन ' + p.token + ' पूर्ण – इतिहास में गया<br>Token ' + p.token + ' completed – moved to history');
    } else if (action === 'skip') {
      p.status = 'skipped';
      toast('⏭ टोकन ' + p.token + ' छोड़ा गया<br>Token ' + p.token + ' skipped');
    } else if (action === 'return') {
      p.status = 'waiting';
      p.notifiedCalled = false;
      toast('↩ टोकन ' + p.token + ' कतार में वापस<br>Token ' + p.token + ' back in queue');
    }
    save(d);
    lastSig = ''; render();
  }

  /* ================= DEMO NOTIFICATIONS ================= */
  function notify(kind, hi, en, body) {
    var box = $('notifs');
    var el = document.createElement('div');
    el.className = 'notif ' + kind;
    el.innerHTML =
      '<span class="tag">🧪 डेमो सिम्युलेटेड नोटिफिकेशन | DEMO simulated notification – not a real push</span>' +
      '<b>🔔 ' + hi + '<br>' + en + '</b><p>' + body + '</p>' +
      '<button type="button">ठीक है | OK</button>';
    el.querySelector('button').addEventListener('click', function () { if (el.parentNode) el.parentNode.removeChild(el); });
    box.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 25000);
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
  }

  function checkNotifications() {
    var id = getMy();
    if (!id) return;
    var d = load(), p = findById(d, id);
    if (!p || p.date !== todayStr()) return;
    var changed = false;
    if (p.status === 'called' && !p.notifiedCalled) {
      notify('called', 'आपका टोकन बुलाया गया!', 'Your token is called!',
        'टोकन #' + p.token + ' – कृपया अभी डॉक्टर के कमरे में जाएँ।<br>Token #' + p.token + ' – please go to the doctor\'s room now.');
      p.notifiedCalled = true; p.notifiedNear = true; changed = true;
    } else if (p.status === 'waiting' && !p.notifiedNear) {
      var ahead = aheadCount(d, p);
      if (ahead <= 2) {
        notify('near', 'आपकी बारी नज़दीक है', 'Your turn is approaching',
          'टोकन #' + p.token + ' – आपके आगे ' + ahead + ' मरीज हैं। कृपया तैयार रहें।<br>Token #' + p.token + ' – ' + ahead + ' patient(s) ahead. Please be ready.');
        p.notifiedNear = true; changed = true;
      }
    }
    if (changed) save(d);
  }

  /* ================= LIVE UPDATE ================= */
  function tick() {
    checkNotifications();
    var sig = (rawData() || '') + '|' + currentView + '|' + currentTab + '|' + todayStr();
    if (sig !== lastSig) { lastSig = sig; render(); }
  }

  /* ================= EVENTS ================= */
  function wire() {
    document.addEventListener('click', function (e) {
      var g = e.target.closest ? e.target.closest('[data-go]') : null;
      if (g) { go(g.getAttribute('data-go')); return; }
      var a = e.target.closest ? e.target.closest('[data-act]') : null;
      if (a) { changeStatus(a.getAttribute('data-id'), a.getAttribute('data-act')); }
    });

    // Booking form
    $('bookForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = tidy($('f-name').value), city = tidy($('f-city').value), mob = cleanMobile($('f-mobile').value);
      var ok = true;
      setErr(null, 'e-form');
      if (!validText(name)) { setErr('f-name', 'e-name', 'कृपया सही नाम लिखें (केवल अक्षर)।<br>Please enter a valid name (letters only).'); ok = false; } else setErr('f-name', 'e-name');
      if (!validText(city)) { setErr('f-city', 'e-city', 'कृपया सही शहर का नाम लिखें।<br>Please enter a valid city name.'); ok = false; } else setErr('f-city', 'e-city');
      if (!validMobile(mob)) { setEr
