/* 考古組卷頁（版面沿用「無限出題」：左邊設定、右邊結果；上方列、選單、主題、頁尾、回報、防右鍵都和全站一樣）
   登入 → 選冊次 → 範圍（版本單元／學習內容／考點／難易度）→ 大題與配分（或老師手選題目）
   → 後端挑題（扣次數）→ 下載每題小 PDF → 瀏覽器排成考卷與詳解卷 */
(function () {
  "use strict";
  var NB = window.NB, h = NB.h, CFG = window.NB_CONFIG || {}, root = document.body.getAttribute("data-root") || "./";
  var CAPBOX = null, CAP = null;
  var esc = KGU.esc, A = null, ME = null, VOLS = {}, FAC = null, PICK = {}, PICKN = 0;
  var CN = "一二三四五六七八九十", DIFFS = ["易", "中", "難"];
  var TYPES = { choice: "單選", multi: "複選", tf: "是非", fill: "填充", calc: "計算", word: "應用", draw: "作圖", match: "連連看" };
  var GROUPS = [
    { title: "選擇題", types: ["choice", "multi", "tf"], per: "q", pts: 3, n: 10 },
    { title: "填充題", types: ["fill"], per: "a", pts: 2, n: 8 },
    { title: "計算題", types: ["calc"], per: "q", pts: 2, n: 10 },
    { title: "應用題", types: ["word"], per: "q", pts: 5, n: 4 },
    { title: "連連看與作圖", types: ["match", "draw"], per: "q", pts: 4, n: 0 }
  ];
  var S = { grade: 1, term: 1, ed: "", units: [], contents: [], ktypes: [], diffOn: false, diff: { "易": 50, "中": 30, "難": 20 }, to100: true, layout: "1", kinds: "qs", hand: false };
  var ERR = {
    kg_limit: "今天的組卷次數用完了。明天再來，或回報題目錯誤（右下角「回報問題」）獲得加碼次數。",
    kg_empty: "符合條件的題目還沒有（題庫還在建置中），請放寬範圍再試。",
    no_kdb: "考古題庫還沒開通，請稍後再試。", net: "連線失敗，請檢查網路後再試一次。",
    offline: "你的裝置現在連不上網路，請檢查 Wi-Fi 或行動網路後再試一次。",
    auth: "登入狀態失效了，請重新整理頁面；還是不行就從右上角選單登出再登入。", no_token: "請先登入。", bad_token: "登入狀態失效了，請重新整理頁面再試。",
    rate_limited: "操作太頻繁了，請等一分鐘再試。",
    server: "伺服器出了點問題（已自動記錄），請稍後再試；一直發生請按右下角「回報問題」。",
    captcha: "驗證題答錯了（或放太久過期），已換一題，請再作答一次。這次沒有用掉組卷次數。",
    captcha_ts: "Cloudflare 的「我不是機器人」驗證沒有通過或已過期，請再驗證一次。這次沒有用掉組卷次數。",
    bad_plan: "請至少選一個大題，總題數不超過 80 題。", expired: "下載連結過期了，請重新組卷。", forbidden: "這個功能只開放給老師。"
  };
  var vol = function () { return (S.grade - 1) * 2 + S.term; };
  var VOLNAME = function (v) { return "第" + v + "冊（" + "一二三四五六"[Math.floor((v - 1) / 2)] + "年級" + ((v % 2) ? "上" : "下") + "學期）"; };
  var staff = function () { return ME && (ME.admin || ME.role === "teacher"); };

  /* 每天的免費額度在 UTC 0 點＝台灣早上 8 點歸零 */
  function resetAt() { var tw = new Date(Date.now() + 8 * 36e5).getUTCHours(); return (tw < 8 ? "今天" : "明天") + "早上 8 點"; }
  function busyText(what) {
    return "系統今天的免費用量" + (what === "near" ? "快用完了，為了不讓整個網站停擺，先暫停組卷" : "已經用完（或伺服器暫時忙不過來）") +
      "。台灣時間" + resetAt() + "會自動恢復，到時候再來就可以了；如果幾分鐘後就好了，也可以先再試一次。造成不便很抱歉！";
  }
  function fail(code) { var x = new Error(code); x.code = code; return x; }
  /* fetch 失敗時分辨原因：裝置沒網路，還是伺服器連得到卻被 Cloudflare 擋下（每日額度用完、CPU 超時，回應沒有 CORS 標頭，瀏覽器看不到內容） */
  function diagnose() {
    if (navigator.onLine === false) return Promise.resolve(fail("offline"));
    return fetch(CFG.api + "/api/announce", { mode: "no-cors", cache: "no-store" }).then(function () { return fail("busy"); }, function () { return fail("offline"); });
  }
  function api(method, path, body) {
    return A.token().catch(function () { throw fail("auth"); }).then(function (tok) {
      var o = { method: method, headers: { Authorization: "Bearer " + tok } };
      if (body) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch(CFG.api + path, o).catch(function () { return diagnose().then(function (e) { throw e; }); });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = fail(j.err || (r.status === 429 || r.status === 503 ? "busy" : "http")); e.what = j.what; e.max = j.max; throw e; } return j; });
    });
  }
  function errText(e) {
    if (e && e.code === "busy") return busyText("full");
    if (e && e.code === "kg_busy") return busyText("near");
    return ERR[e && e.code] || ("發生錯誤（" + esc(e && (e.code || e.message)) + "）"); }

  /* ---------- 版面骨架（和無限出題同一套） ---------- */
  var app = document.getElementById("app");
  var bar = h('<nav class="bar"><a class="back" href="' + root + 'island.html">← 回到目錄</a></nav>'), right = h('<div class="bar-r"></div>');
  right.appendChild(NB.themeBar()); if (NB.menu) right.appendChild(NB.menu({ cur: "kaogu" })); bar.appendChild(right);
  app.appendChild(bar); app.appendChild(h('<div class="ruler"></div>'));
  var head = h('<header class="dr-head"><p class="eyebrow">數光島工具箱・考古組卷</p><h1 class="title">各校段考考古題，<mark>自動組成考卷</mark></h1>' +
    '<p class="lead">依冊次、版本單元、學習內容與考點挑題，排成 A4 試卷和詳解卷；每題都有詳解、學習表現與學習內容。Google 登入就能用：一般帳號每天 1 份、班級學員每天 3 份。</p><div class="kg-acct" id="acct"><span class="meta">載入中…</span></div></header>');
  app.appendChild(head);
  var lay = h('<div class="dr-layout"><aside class="dr-side"></aside><section class="dr-main" aria-live="polite"></section></div>');
  app.appendChild(lay);
  var side = lay.firstChild, main = lay.lastChild;
  var $ = function (sel, el) { return (el || document).querySelector(sel); };

  function acct() {
    var w = $("#acct"); w.innerHTML = "";
    if (!A) { w.appendChild(h('<span class="meta">登入功能載入失敗，請重新整理頁面。</span>')); return; }
    if (!A.user()) {
      var b = h('<button type="button" class="pen go">用 Google 登入</button>'); b.onclick = function () { A.signIn().then(boot, function () {}); };
      w.appendChild(b); w.appendChild(h('<span class="meta">登入只用來計算每天的組卷次數。</span>')); return;
    }
    var role = ME.admin ? "管理員" : ME.guest ? "一般帳號" : ME.role === "teacher" ? "老師" : "班級學員";
    w.appendChild(h('<span class="tag">' + esc(A.user().email) + "・" + role + "</span>"));
    w.appendChild(h('<span class="tag">今天還可以組 ' + (ME.left >= 999 ? "不限" : ME.left) + " 份" + (ME.bonus ? "（含加碼 " + ME.bonus + " 次）" : "") + "</span>"));
    if (ME.admin) w.appendChild(h('<a class="pen" href="' + root + 'kaogu-admin.html">考古題後台</a>'));
    var lo = h('<button type="button" class="pen">登出</button>'); lo.onclick = function () { A.signOut().then(function () { location.reload(); }); }; w.appendChild(lo);
  }

  /* ---------- 篩選：瀏覽器用分類資料（不含題目）自己算有幾題 ---------- */
  function match(r, skip) { /* r = [type, diffIdx, ktIdx, content, units, na] */
    if (skip !== "units" && S.units.length) { var us = "," + r[4] + ","; if (!S.units.some(function (u) { return us.indexOf("," + u + ",") >= 0; })) return false; }
    if (skip !== "contents" && S.contents.length) { var cs = "," + r[3] + ","; if (!S.contents.some(function (c) { return cs.indexOf("," + c + ",") >= 0; })) return false; }
    if (skip !== "ktypes" && S.ktypes.length && S.ktypes.indexOf(FAC.kt[r[2]]) < 0) return false;
    return true;
  }
  function rows(skip) { return FAC ? FAC.rows.filter(function (r) { return match(r, skip); }) : []; }
  function avail(g) { return rows().filter(function (r) { return g.types.indexOf(r[0]) >= 0; }).length; }
  function tog(arr, v, on) { var i = arr.indexOf(v); if (on && i < 0) arr.push(v); if (!on && i >= 0) arr.splice(i, 1); }
  function seg(opts, cur, cb, sm) {
    var d = h('<div class="dr-seg' + (sm ? " sm" : "") + '" role="group"></div>');
    opts.forEach(function (o) { var b = h('<button type="button">' + o[1] + "</button>"); if (o[0] === cur) b.className = "on"; b.onclick = function () { cb(o[0]); }; d.appendChild(b); });
    return d;
  }

  /* ---------- 左邊：設定 ---------- */
  function drawSide() {
    side.innerHTML = "";
    /* 1. 冊次 */
    var s1 = h('<section class="sheet"><h2><span class="dr-step">1</span>選冊次</h2><div class="dr-row dr-grades" role="group" aria-label="年級"></div><div class="dr-row" id="kgTerm"></div><p class="dr-note" id="kgVolN"></p></section>');
    var gr = $(".dr-grades", s1);
    [1, 2, 3, 4, 5, 6].forEach(function (g) {
      var n = [1, 2].reduce(function (a, t) { var v = (g - 1) * 2 + t; return a + Object.keys(VOLS[v] || {}).reduce(function (x, k) { return x + VOLS[v][k].n; }, 0); }, 0);
      var b = h('<button type="button" class="pen' + (S.grade === g ? " on" : "") + '">' + "一二三四五六"[g - 1] + "年級</button>");
      if (!n) b.style.opacity = ".45";
      b.onclick = function () { S.grade = g; loadVol(); }; gr.appendChild(b);
    });
    $("#kgTerm", s1).appendChild(seg([[1, "上學期"], [2, "下學期"]], S.term, function (t) { S.term = t; loadVol(); }));
    var vn = Object.keys(VOLS[vol()] || {}).reduce(function (x, k) { return x + VOLS[vol()][k].n; }, 0);
    $("#kgVolN", s1).textContent = VOLNAME(vol()) + (vn ? "：題庫有 " + vn + " 題" : "：題庫準備中");
    side.appendChild(s1);

    /* 2. 範圍 */
    var s2 = h('<section class="sheet"><h2><span class="dr-step">2</span>範圍<span class="meta" style="font-size:.8rem">都不選＝整冊</span></h2></section>');
    s2.appendChild(h('<span class="dr-lab">版本單元</span>'));
    s2.appendChild(seg([["", "不限"], ["k", "康軒"], ["h", "翰林"], ["n", "南一"]], S.ed, function (e) { S.ed = e; S.units = []; S.hand && (PICK = {}); refresh(); }, true));
    if (S.ed) {
      var U = KGU.vol(vol())[S.ed] || [], sem = h('<div class="dr-sem"></div>');
      U.forEach(function (c) {
        var ch = h('<div class="dr-chap"><button type="button" aria-expanded="false"><span class="no">第' + (CN[c.no - 1] || c.no) + '單元</span><b>' + esc(c.name) + '</b><span class="ct"></span></button><div class="dr-secs" hidden></div></div>');
        var btn = ch.firstChild, secs = ch.lastChild, ct = btn.querySelector(".ct");
        var sel = function () { return c.secs.filter(function (o) { return S.units.indexOf(o.u) >= 0; }).length; };
        var cnt = function (u) { return rows("units").filter(function (r) { return ("," + r[4] + ",").indexOf("," + u + ",") >= 0; }).length; };
        var total = c.secs.reduce(function (a, o) { return a + cnt(o.u); }, 0);
        ct.textContent = sel() ? "已選 " + sel() + "/" + c.secs.length : total + " 題"; ct.classList.toggle("on", !!sel());
        var all = h('<button type="button" class="dr-sec" aria-pressed="' + (sel() === c.secs.length) + '">整個單元</button>');
        all.onclick = function () { var on = sel() < c.secs.length; c.secs.forEach(function (o) { tog(S.units, o.u, on); }); refresh(); };
        secs.appendChild(all);
        c.secs.forEach(function (o) {
          var n = cnt(o.u), b = h('<button type="button" class="dr-sec" aria-pressed="' + (S.units.indexOf(o.u) >= 0) + '"><span class="n">' + o.u.split("-")[1] + "</span>" + esc(o.t) + '<span class="ct"> ' + n + "</span></button>");
          if (!n) b.style.opacity = ".45";
          b.onclick = function () { tog(S.units, o.u, S.units.indexOf(o.u) < 0); refresh(); };
          secs.appendChild(b);
        });
        btn.onclick = function () { var v = secs.hidden; secs.hidden = !v; btn.setAttribute("aria-expanded", v ? "true" : "false"); };
        if (sel()) { secs.hidden = false; btn.setAttribute("aria-expanded", "true"); }
        sem.appendChild(ch);
      });
      s2.appendChild(sem);
    }
    var codes = {}; (FAC ? FAC.rows : []).forEach(function (r) { (r[3] || "").split(",").filter(Boolean).forEach(function (c) { codes[c] = 1; }); });
    if (Object.keys(codes).length) {
      s2.appendChild(h('<span class="dr-lab">學習內容</span>'));
      var cc = h('<div class="kg-chips"></div>');
      Object.keys(codes).sort().forEach(function (c) {
        var n = rows("contents").filter(function (r) { return ("," + r[3] + ",").indexOf("," + c + ",") >= 0; }).length;
        var b = h('<button type="button" class="dr-sec' + (n ? "" : " zero") + '" aria-pressed="' + (S.contents.indexOf(c) >= 0) + '">' + esc(c) + '<span class="ct">' + n + "</span></button>");
        b.onclick = function () { tog(S.contents, c, S.contents.indexOf(c) < 0); refresh(); }; cc.appendChild(b);
      });
      s2.appendChild(cc);
    }
    var kts = FAC ? FAC.kt.filter(Boolean).slice().sort() : [];
    if (kts.length) {
      var kc = h('<div class="dr-chap"><button type="button" aria-expanded="false"><span class="no">考點</span><b>' + (S.ktypes.length ? "已選 " + S.ktypes.length + " 個" : "不限") + '</b><span class="ct"></span></button><div class="dr-secs" hidden></div></div>');
      var kb = kc.firstChild, ks = kc.lastChild;
      kts.forEach(function (k) {
        var i = FAC.kt.indexOf(k), n = rows("ktypes").filter(function (r) { return r[2] === i; }).length;
        var b = h('<button type="button" class="dr-sec" aria-pressed="' + (S.ktypes.indexOf(k) >= 0) + '">' + esc(k) + '<span class="ct"> ' + n + "</span></button>");
        if (!n) b.style.opacity = ".45";
        b.onclick = function () { tog(S.ktypes, k, S.ktypes.indexOf(k) < 0); refresh(true); }; ks.appendChild(b);
      });
      kb.onclick = function () { var v = ks.hidden; ks.hidden = !v; kb.setAttribute("aria-expanded", v ? "true" : "false"); };
      if (S._ktOpen) { ks.hidden = false; kb.setAttribute("aria-expanded", "true"); }
      s2.appendChild(h('<span class="dr-lab">考點（知識類型）</span>')); s2.appendChild(kc);
    }
    s2.appendChild(h('<span class="dr-lab">難易度比例</span>'));
    var dd = h('<div class="kg-diff"></div>');
    dd.appendChild(seg([[false, "不限"], [true, "指定比例"]], S.diffOn, function (v) { S.diffOn = v; refresh(); }, true));
    if (S.diffOn) DIFFS.forEach(function (d, i) {
      var n = rows().filter(function (r) { return r[1] === i; }).length;
      var l = h('<label>' + d + ' <input class="dr-in" type="number" min="0" max="100" step="10" value="' + S.diff[d] + '">%<span class="meta">（' + n + "題）</span></label>");
      l.querySelector("input").onchange = function () { S.diff[d] = Math.max(0, +this.value || 0); }; dd.appendChild(l);
    });
    s2.appendChild(dd);
    var pk = h('<div class="dr-picked"><span>目前範圍內有 ' + rows().length + " 題</span><button type=\"button\">清除範圍</button></div>");
    pk.lastChild.hidden = !(S.ed || S.contents.length || S.ktypes.length || S.diffOn);
    pk.lastChild.onclick = function () { S.ed = ""; S.units = []; S.contents = []; S.ktypes = []; S.diffOn = false; refresh(); };
    s2.appendChild(pk);
    side.appendChild(s2);

    /* 3. 大題與配分 */
    var s3 = h('<section class="sheet"><h2><span class="dr-step">3</span>大題與配分</h2></section>');
    if (staff()) {
      s3.appendChild(seg([[false, "隨機挑題"], [true, "手選題目（老師）"]], S.hand, function (v) { S.hand = v; draw(); }, true));
      if (S.hand) s3.appendChild(h('<p class="dr-note">在右邊勾選題目，會依題型自動分到各大題，照勾選順序排列。</p>'));
    }
    GROUPS.forEach(function (g) {
      var a = avail(g), picked = Object.keys(PICK).filter(function (id) { return g.types.indexOf(PICK[id].type) >= 0; }).length;
      var shown = Math.min(g.n, a);   /* g.n 是想要的題數；範圍內不夠就只顯示可用的（不改掉設定，換範圍後會恢復） */
      var r = h('<div class="kg-sec"><b class="nm">' + g.title + '</b>' + (S.hand ? "<b>" + picked + " 題</b>" : '<span class="dr-step2"><button type="button" aria-label="少一題">−</button><b>' + shown + '</b><button type="button" aria-label="多一題">＋</button></span>') +
        '<div class="sub"><select class="dr-sel"><option value="q">每題</option><option value="a">每答</option></select><input class="dr-in" type="number" min="0" max="100" step="0.5" value="' + g.pts + '">分<span>可用 ' + a + " 題</span></div></div>");
      var sl = r.querySelector("select"); sl.value = g.per; sl.onchange = function () { g.per = sl.value; est(); };
      r.querySelector("input").onchange = function () { g.pts = Math.max(0, +this.value || 0); est(); };
      if (!S.hand) { var bs = r.querySelectorAll(".dr-step2 button"); bs[0].onclick = function () { g.n = Math.max(0, shown - 1); draw(); }; bs[1].onclick = function () { g.n = Math.min(a, 40, shown + 1); draw(); }; }
      s3.appendChild(r);
    });
    var t100 = h('<label class="dr-chk" style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox"' + (S.to100 ? " checked" : "") + '> 自動調成 100 分（依實際空格數換算）</label>');
    t100.querySelector("input").onchange = function () { S.to100 = this.checked; est(); };
    s3.appendChild(t100); s3.appendChild(h('<p class="dr-note" id="kgEst"></p>'));
    side.appendChild(s3);

    /* 4. 卷面 */
    var s4 = h('<section class="sheet"><h2><span class="dr-step">4</span>卷面</h2></section>');
    s4.appendChild(h('<span class="dr-lab">版面</span>'));
    s4.appendChild(seg([["1", "單欄（出版社題庫風格）"], ["2", "雙欄（省紙）"]], S.layout, function (v) { S.layout = v; draw(); }, true));
    s4.appendChild(h('<span class="dr-lab">要產生</span>'));
    s4.appendChild(seg([["qs", "試卷＋詳解卷"], ["q", "只要試卷"], ["s", "只要詳解卷"]], S.kinds, function (v) { S.kinds = v; draw(); }, true));
    /* 一般帳號組卷前要過「不是機器人」驗證（元件只建一次，重畫左欄時搬過來，不會重抓題目） */
    if (ME && ME.human && window.NB && NB.captcha) {
      if (!CAPBOX) { CAPBOX = h('<div class="kgcap"></div>'); CAP = NB.captcha.mount(CAPBOX, function () { return api("GET", "/api/kg/challenge"); }); }
      s4.appendChild(CAPBOX);
    }
    var bt = h('<div class="dr-btns"><button type="button" class="pen go">組卷</button></div>'); bt.firstChild.onclick = go;
    s4.appendChild(bt);
    s4.appendChild(h('<p class="dr-note">每按一次「組卷」用掉今天 1 次。卷上會印你的帳號與卷號浮水印。列印時請選 A4、縮放 100%。</p>'));
    side.appendChild(s4);
    est();
  }
  function est() {
    var n = 0;
    GROUPS.forEach(function (g) { n += S.hand ? Object.keys(PICK).filter(function (id) { return g.types.indexOf(PICK[id].type) >= 0; }).length : Math.min(g.n, avail(g)); });
    var e = document.getElementById("kgEst"); if (e) e.textContent = "這份卷共 " + n + " 題" + (S.to100 ? "，總分調成 100 分。" : "。");
  }
  function refresh(keepKt) { S._ktOpen = !!keepKt; draw(); }

  /* ---------- 右邊：結果／手選題目 ---------- */
  var mainState = "empty", lastRes = null;
  function drawMain() {
    if (S.hand && staff()) return pool(0);
    if (lastRes) return;
    main.innerHTML = "";
    main.appendChild(h('<div class="dr-empty"><p>' + (A && A.user() ? "在左邊（手機在上方）選好冊次、範圍和大題，按「組卷」，試卷和詳解卷會出現在這裡。" : "先用 Google 登入，就可以開始組卷。") + "</p></div>"));
  }
  function draw() { drawSide(); drawMain(); }

  function pool(off) {
    main.innerHTML = '<section class="sheet"><h2>手選題目</h2><p class="meta">載入題目…</p></section>';
    var types = GROUPS.reduce(function (a, g) { return a.concat(g.types); }, []);
    api("GET", "/api/kg/pool?vol=" + vol() + "&offset=" + off + "&types=" + types.join(",") + "&f=" + encodeURIComponent(JSON.stringify({ units: S.units, contents: S.contents, ktypes: S.ktypes }))).then(function (r) {
      var sh = h('<section class="sheet"><h2>手選題目<span class="meta" style="font-size:.8rem">範圍內共 ' + r.total + " 題・已選 <b id=\"kgPickN\">" + Object.keys(PICK).length + "</b> 題</span></h2></section>");
      r.rows.forEach(function (q) {
        var figs = q.figs.map(function (f) { return CFG.api + "/api/kgbin/img?key=" + encodeURIComponent(f.k) + "&e=" + f.e + "&s=" + encodeURIComponent(f.s); });
        var units = (q.units || "").split(",").filter(Boolean).filter(function (u) { return !S.ed || u.charAt(2) === S.ed; }).map(KGU.name).join("；");
        var it = h('<label class="kg-pq"><input type="checkbox"' + (PICK[q.id] ? " checked" : "") + '><div style="flex:1"><div class="meta">' + q.id + "・" + (TYPES[q.type] || q.type) + "・" + esc(q.diff || "") + "・" + esc(q.ktype || "") + (units ? "<br>" + esc(units) : "") + '</div><div class="pv">' + KGU.tex(q.stem, figs) +
          (q.options ? "<div>" + q.options.map(function (o, i) { return "ㄅㄆㄇㄈㄉㄊ"[i] + ". " + KGU.tex(o); }).join("　") + "</div>" : "") + "</div></div></label>");
        it.querySelector("input").onchange = function () { if (this.checked) PICK[q.id] = { type: q.type, t: ++PICKN }; else delete PICK[q.id]; $("#kgPickN").textContent = Object.keys(PICK).length; drawSide(); };
        sh.appendChild(it);
      });
      var nav = h('<div class="dr-btns"></div>');
      if (off > 0) { var p = h('<button type="button" class="pen">上一頁</button>'); p.onclick = function () { pool(off - 30); }; nav.appendChild(p); }
      if (off + r.rows.length < r.total) { var n = h('<button type="button" class="pen">下一頁</button>'); n.onclick = function () { pool(off + 30); }; nav.appendChild(n); }
      sh.appendChild(nav); main.innerHTML = ""; main.appendChild(sh);
    }).catch(function (e) { main.innerHTML = '<div class="kg-msg">' + errText(e) + "</div>"; });
  }

  /* ---------- 組卷 ---------- */
  function go() {
    if (!A || !A.user()) { $("#acct .pen") && $("#acct .pen").click(); return; }
    var kinds = S.kinds === "qs" ? ["q", "s"] : [S.kinds];
    var plan = GROUPS.map(function (g) {
      if (S.hand) { var ids = Object.keys(PICK).filter(function (id) { return g.types.indexOf(PICK[id].type) >= 0; }).sort(function (a, b) { return PICK[a].t - PICK[b].t; }); return { g: g, ids: ids, n: ids.length }; }
      return { g: g, n: Math.min(g.n, avail(g)) };
    }).filter(function (x) { return x.n > 0; });
    var say = function (t) { main.innerHTML = '<section class="sheet kg-res">' + t + "</section>"; };
    if (!plan.length) { say('<div class="kg-msg">' + ERR.bad_plan + "</div>"); return; }
    if (CAP && ME && ME.human) { var cm = CAP.check(); if (cm) { say('<div class="kg-msg">' + esc(cm) + "</div>"); if (CAPBOX.scrollIntoView) CAPBOX.scrollIntoView({ block: "center", behavior: "smooth" }); return; } }
    var btn = side.querySelector(".dr-btns .pen.go"); btn.disabled = true; lastRes = null; say('<p class="meta">挑題中…</p>');
    var f = { units: S.units, contents: S.contents, ktypes: S.ktypes }; if (S.diffOn) f.diff = S.diff;
    var B;
    var capd = CAP && ME && ME.human ? CAP.data() : undefined;
    api("POST", "/api/kg/build", { vol: vol(), f: f, captcha: capd, secs: plan.map(function (x) { return x.ids ? { types: x.g.types, ids: x.ids } : { types: x.g.types, n: x.n }; }) }).then(function (b) {
      B = b; ME.left = b.left; acct(); if (capd) CAP.after();
      var secs = plan.map(function (x, i) {
        var qs = b.qs.filter(function (q) { return q.sec === i; }), units = qs.reduce(function (a, q) { return a + (x.g.per === "a" ? q.na : 1); }, 0);
        return { title: x.g.title, per: x.g.per, pts: x.g.pts, units: units };
      });
      var raw = secs.reduce(function (a, s) { return a + s.units * s.pts; }, 0);
      if (S.to100 && raw > 0) secs.forEach(function (s) { s.pts = Math.round(s.pts * 100 / raw * 10) / 10; });
      secs.forEach(function (s) { s.total = Math.round(s.units * s.pts * 10) / 10; });
      /* 每種卷（試卷／詳解）只發 1 次請求，整份卷的小 PDF 打包下載（省 Worker 每日請求額度） */
      var jobs = [];
      return kinds.reduce(function (p, k) {
        return p.then(function () {
          say('<p class="meta">下載' + (k === "q" ? "試卷" : "詳解") + "題目（共 " + b.qs.length + " 題）…</p>");
          return fetch(CFG.api + "/api/kgbin/bundle?l=" + b.list + "&k=" + k + S.layout + "&e=" + b.e + "&s=" + encodeURIComponent(b.bsig)).catch(function () { return diagnose().then(function (e) { throw e; }); }).then(function (r) {
            if (!r.ok) throw fail(r.status === 403 ? "expired" : r.status === 429 || r.status === 503 ? "busy" : "server"); return r.arrayBuffer();
          }).then(function (ab) {
            var dv = new DataView(ab), off = 0, i = 0;
            while (off + 4 <= ab.byteLength && i < b.qs.length) { var len = dv.getUint32(off); off += 4; if (len) jobs.push({ q: b.qs[i], k: k, bytes: ab.slice(off, off + len) }); off += len; i++; }
          });
        });
      }, Promise.resolve()).then(function () {
        say('<p class="meta">排版中…</p>');
        var wm = { email: B.email, date: new Date(B.ts + 288e5).toISOString().slice(0, 10), bid: B.bid }, res = {};
        return kinds.reduce(function (p, k) {
          return p.then(function () {
            var items = jobs.filter(function (j) { return j.k === k; }).map(function (j) { return { bytes: j.bytes, sec: j.q.sec, na: j.q.na }; }).sort(function (a, c) { return a.sec - c.sec; });
            return KGPDF.assemble({ root: root, vol: vol(), layout: S.layout, kind: k, secs: secs, items: items, wm: wm, title: "考古組卷 " + VOLNAME(vol()) + (k === "s" ? " 詳解" : "") })
              .then(function (bytes) { res[k] = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })); });
          });
        }, Promise.resolve()).then(function () {
          var name = "考古組卷_" + VOLNAME(vol()).replace(/[（）]/g, "") + "_" + B.bid;
          lastRes = res;
          say('<h2>組好了<span class="meta" style="font-size:.8rem">卷號 ' + esc(B.bid) + "・共 " + B.qs.length + " 題</span></h2>" +
            '<div class="dr-btns">' + (res.q ? '<a class="pen go" href="' + res.q + '" download="' + name + '.pdf">下載試卷</a>' : "") + (res.s ? '<a class="pen" href="' + res.s + '" download="' + name + '_詳解.pdf">下載詳解卷</a>' : "") + "</div>" +
            '<iframe title="預覽" src="' + (res.q || res.s) + '"></iframe>');
        });
      });
    }).catch(function (e) { if (capd && !B) CAP.after(e.code); say('<div class="kg-msg">' + errText(e) + "</div>"); }).then(function () { btn.disabled = false; });
  }
  function run(list, n, fn) {
    var i = 0; function next() { if (i >= list.length) return Promise.resolve(); var it = list[i++]; return fn(it).then(next); }
    var w = []; for (var k = 0; k < Math.min(n, list.length); k++) w.push(next()); return Promise.all(w);
  }

  function loadVol() {
    FAC = null; PICK = {}; S.units = []; S.contents = []; S.ktypes = []; lastRes = null;
    draw();
    if (!A || !A.user()) return;
    return api("GET", "/api/kg/facets?vol=" + vol()).then(function (f) { FAC = f; draw(); }, function (e) { main.innerHTML = '<div class="kg-msg">' + errText(e) + "</div>"; });
  }

  /* 讓全站共用的「回報問題」按鈕與閒置登出也能在這頁運作（它們讀 NB.member） */
  function shim() {
    NB.member = NB.member || {};
    NB.member.U = A && A.user() ? { email: A.user().email, name: "", role: ME && ME.guest ? "guest" : ME && ME.role } : null;
    NB.member.api = function (m, p, b) { return api(m, p.indexOf("/api/report") === 0 ? p.replace("/api/report", "/api/kg/report") : p, b); };
    NB.member.logout = function () { return A ? A.signOut() : Promise.resolve(); };
  }

  function boot() {
    return (window.KG_READY || Promise.resolve(null)).then(function (a) {
      A = a; if (!A || !A.user()) { acct(); draw(); return; }
      var init = function (n) { return api("GET", "/api/kg/init").catch(function (e) { /* 剛啟動的伺服器偶爾來不及回應：等一下自動再試，最多 2 次 */
        if (e.code !== "busy" || n >= 2) throw e; return new Promise(function (r) { setTimeout(r, 1500 * (n + 1)); }).then(function () { return init(n + 1); }); }); };
      return init(0).then(function (r) { /* 一次拿齊身分、各冊題數和第一個有題目的冊次的分類資料 */
        ME = r.me; VOLS = {}; shim();
        r.vols.rows.forEach(function (x) { (VOLS[x.vol] = VOLS[x.vol] || {})[x.type] = { n: x.n, a: x.a }; });
        S.grade = Math.ceil(r.vol / 2); S.term = r.vol % 2 ? 1 : 2;
        FAC = r.facets; PICK = {}; acct(); draw();
        if (r.busy && !staff()) { var n = document.createElement("p"); n.className = "kg-msg"; n.textContent = busyText("near"); $("#acct").appendChild(n); }
      });
    }).catch(function (e) { $("#acct").innerHTML = '<span class="kg-msg">' + errText(e) + "</span>"; });
  }
  draw(); boot();
})();
