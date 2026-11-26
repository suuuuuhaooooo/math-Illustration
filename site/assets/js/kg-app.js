/* 考古組卷頁：登入 → 選冊次 → 範圍（版本單元／學習內容／考點／難易度）→ 大題與配分（或老師手選題目）
   → 後端挑題（扣次數）→ 下載每題小 PDF → 瀏覽器排成考卷與詳解卷 */
(function () {
  "use strict";
  var CFG = window.NB_CONFIG || {}, A = null, ME = null, VOLS = {}, FAC = null, PICK = {};
  var $ = function (id) { return document.getElementById(id); }, esc = KGU.esc;
  var VOLNAME = function (v) { return "第" + v + "冊（" + "一二三四五六"[Math.floor((v - 1) / 2)] + "年級" + ((v % 2) ? "上" : "下") + "）"; };
  var DIFFS = ["易", "中", "難"], TYPES = { choice: "單選", multi: "複選", tf: "是非", fill: "填充", calc: "計算", word: "應用", draw: "作圖", match: "連連看" };
  var GROUPS = [
    { title: "選擇題", types: ["choice", "multi", "tf"], per: "q", pts: 3, n: 10 },
    { title: "填充題", types: ["fill"], per: "a", pts: 2, n: 8 },
    { title: "計算題", types: ["calc"], per: "q", pts: 2, n: 10 },
    { title: "應用題", types: ["word"], per: "q", pts: 5, n: 4 },
    { title: "連連看與作圖", types: ["match", "draw"], per: "q", pts: 4, n: 0 }
  ];
  var F = { ed: "", units: [], contents: [], ktypes: [], diffOn: false, diff: { "易": 50, "中": 30, "難": 20 } };
  var ERR = {
    kg_limit: "今天的組卷次數用完了。明天再來，或回報題目錯誤獲得加碼次數。",
    kg_empty: "符合條件的題目還沒有（題庫還在建置中），請放寬範圍再試。",
    no_kdb: "考古題庫還沒開通，請稍後再試。", net: "連線失敗，請檢查網路後再試一次。",
    bad_plan: "請至少選一個大題，總題數不超過 80 題。", expired: "下載連結過期了，請重新組卷。", forbidden: "這個功能只開放給老師。"
  };

  function api(method, path, body) {
    return A.token().then(function (tok) {
      var o = { method: method, headers: { Authorization: "Bearer " + tok } };
      if (body) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch(CFG.api + path, o);
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.err || "http"); e.code = j.err || "http"; throw e; } return j; });
    }, function (e) { if (e.code) throw e; var x = new Error("net"); x.code = "net"; throw x; });
  }
  function errText(e) { return ERR[e && e.code] || ("發生錯誤（" + esc(e && (e.code || e.message)) + "）"); }
  var staff = function () { return ME && (ME.admin || ME.role === "teacher"); };

  function showWho() {
    var w = $("who");
    if (!A) { w.innerHTML = '<span class="msg">登入功能載入失敗，請重新整理頁面。</span>'; return; }
    if (!A.user()) {
      w.innerHTML = '<button class="btn" id="login">用 Google 登入</button><span class="soft">登入只用來計算每天的組卷次數，不會寄信給你。</span>';
      $("login").onclick = function () { A.signIn().then(boot, function () {}); };
      return;
    }
    var role = ME.admin ? "管理員" : ME.guest ? "一般帳號" : ME.role === "teacher" ? "老師" : "班級學員";
    w.innerHTML = '<span class="pill">' + esc(A.user().email) + "・" + role + '</span><span class="pill">今天還可以組 <b>' + (ME.left >= 999 ? "不限" : ME.left) + "</b> 份" + (ME.bonus ? "（含加碼 " + ME.bonus + " 次）" : "") +
      '</span><button class="btn sec" id="logout">登出</button>' + (ME.admin ? ' <a class="btn sec" href="kaogu-admin.html">考古題後台</a>' : "");
    $("logout").onclick = function () { A.signOut().then(function () { location.reload(); }); };
    $("left").textContent = ME.left >= 999 ? "" : "今天剩 " + ME.left + " 次";
  }

  /* ---------- 篩選：瀏覽器用分類資料自己算有幾題 ---------- */
  function match(r, skip) { /* r = [type, diffIdx, ktIdx, content, units, na] */
    if (skip !== "units" && F.units.length) { var us = "," + r[4] + ","; if (!F.units.some(function (u) { return us.indexOf("," + u + ",") >= 0; })) return false; }
    if (skip !== "contents" && F.contents.length) { var cs = "," + r[3] + ","; if (!F.contents.some(function (c) { return cs.indexOf("," + c + ",") >= 0; })) return false; }
    if (skip !== "ktypes" && F.ktypes.length && F.ktypes.indexOf(FAC.kt[r[2]]) < 0) return false;
    return true;
  }
  function rows(skip) { return FAC ? FAC.rows.filter(function (r) { return match(r, skip); }) : []; }
  function avail(g) { return rows().filter(function (r) { return g.types.indexOf(r[0]) >= 0; }).length; }

  function renderScope() {
    var box = $("scope"), U = KGU.vol(+$("vol").value), all = FAC ? FAC.rows : [];
    var cnt = function (pred, skip) { return rows(skip).filter(pred).length; };
    var h = '<div class="row"><b>版本單元</b>' + ["", "k", "h", "n"].map(function (e) { return '<label><input type="radio" name="ed" value="' + e + '"' + (F.ed === e ? " checked" : "") + "> " + (e ? KGU.ED[e] : "不限") + "</label>"; }).join("") + "</div>";
    if (F.ed && U[F.ed]) {
      h += '<div class="units">' + U[F.ed].map(function (c) {
        var secs = c.secs.map(function (s) { var n = cnt(function (r) { return ("," + r[4] + ",").indexOf("," + s.u + ",") >= 0; }, "units"); return '<label class="u' + (n ? "" : " zero") + '"><input type="checkbox" data-u="' + s.u + '"' + (F.units.indexOf(s.u) >= 0 ? " checked" : "") + "> " + c.no + "." + s.u.split(".")[1] + " " + esc(s.t) + ' <span class="soft">' + n + "</span></label>"; }).join("");
        var on = c.secs.every(function (s) { return F.units.indexOf(s.u) >= 0; });
        return '<details><summary><label><input type="checkbox" data-ch="' + c.no + '"' + (on ? " checked" : "") + "> 第" + c.no + "單元 " + esc(c.name) + "</label></summary>" + secs + "</details>";
      }).join("") + "</div>";
    }
    var cc = {}; all.forEach(function (r) { (r[3] || "").split(",").filter(Boolean).forEach(function (c) { cc[c] = 1; }); });
    var codes = Object.keys(cc).sort();
    if (codes.length) h += '<div class="row"><b>學習內容</b>' + codes.map(function (c) { var n = cnt(function (r) { return ("," + r[3] + ",").indexOf("," + c + ",") >= 0; }, "contents"); return '<label class="chip' + (n ? "" : " zero") + '"><input type="checkbox" data-c="' + esc(c) + '"' + (F.contents.indexOf(c) >= 0 ? " checked" : "") + "> " + esc(c) + ' <span class="soft">' + n + "</span></label>"; }).join("") + "</div>";
    var kts = FAC ? FAC.kt.filter(Boolean).slice().sort() : [];
    if (kts.length) h += '<details class="kt"><summary><b>考點</b>' + (F.ktypes.length ? "（已選 " + F.ktypes.length + "）" : "（不限）") + '</summary><div class="row">' + kts.map(function (k) { var i = FAC.kt.indexOf(k), n = cnt(function (r) { return r[2] === i; }, "ktypes"); return '<label class="chip' + (n ? "" : " zero") + '"><input type="checkbox" data-k="' + esc(k) + '"' + (F.ktypes.indexOf(k) >= 0 ? " checked" : "") + "> " + esc(k) + ' <span class="soft">' + n + "</span></label>"; }).join("") + "</div></details>";
    h += '<div class="row"><label><b>難易度比例</b> <input type="checkbox" id="dOn"' + (F.diffOn ? " checked" : "") + "> 指定</label>" + DIFFS.map(function (d, i) { var n = rows().filter(function (r) { return r[1] === i; }).length; return '<label>' + d + ' <input type="number" min="0" max="100" step="10" data-d="' + d + '" value="' + F.diff[d] + '"' + (F.diffOn ? "" : " disabled") + '>% <span class="soft">' + n + "題</span></label>"; }).join("") + "</div>" +
      '<div class="row"><span class="soft" id="scopeN"></span>' + (F.ed || F.contents.length || F.ktypes.length ? ' <button class="btn sec" id="clr">清除範圍</button>' : "") + "</div>";
    box.innerHTML = h;
    box.querySelectorAll("input[name=ed]").forEach(function (x) { x.onchange = function () { F.ed = x.value; F.units = []; refresh(); }; });
    box.querySelectorAll("[data-u]").forEach(function (x) { x.onchange = function () { tog(F.units, x.dataset.u, x.checked); refresh(true); }; });
    box.querySelectorAll("[data-ch]").forEach(function (x) { x.onclick = function (e) { e.stopPropagation(); }; x.onchange = function () { var c = U[F.ed].filter(function (c) { return String(c.no) === x.dataset.ch; })[0]; c.secs.forEach(function (s) { tog(F.units, s.u, x.checked); }); refresh(true); }; });
    box.querySelectorAll("[data-c]").forEach(function (x) { x.onchange = function () { tog(F.contents, x.dataset.c, x.checked); refresh(true); }; });
    box.querySelectorAll("[data-k]").forEach(function (x) { x.onchange = function () { tog(F.ktypes, x.dataset.k, x.checked); refresh(true); }; });
    box.querySelectorAll("[data-d]").forEach(function (x) { x.onchange = function () { F.diff[x.dataset.d] = Math.max(0, +x.value || 0); }; });
    $("dOn").onchange = function () { F.diffOn = this.checked; refresh(true); };
    if ($("clr")) $("clr").onclick = function () { F.ed = ""; F.units = []; F.contents = []; F.ktypes = []; refresh(); };
    $("scopeN").textContent = "目前範圍內有 " + rows().length + " 題";
  }
  function tog(arr, v, on) { var i = arr.indexOf(v); if (on && i < 0) arr.push(v); if (!on && i >= 0) arr.splice(i, 1); }
  function refresh(keepOpen) {
    var open = keepOpen ? [].map.call(document.querySelectorAll("#scope details"), function (d) { return d.open; }) : [];
    renderScope(); renderSecs();
    if (keepOpen) document.querySelectorAll("#scope details").forEach(function (d, i) { if (open[i]) d.open = true; });
    if ($("hand").checked) pool(0);
  }

  function renderSecs() {
    var tb = $("secs"), hand = $("hand") && $("hand").checked;
    tb.innerHTML = GROUPS.map(function (g, i) {
      var a = avail(g), picked = hand ? Object.keys(PICK).filter(function (id) { return g.types.indexOf(PICK[id].type) >= 0; }).length : 0;
      return "<tr><td>" + g.title + '</td><td class="n">' + (hand ? "<b>" + picked + "</b> 題（手選）" : '<input type="number" min="0" max="40" data-i="' + i + '" data-k="n" value="' + Math.min(g.n, a) + '">') + "</td>" +
        '<td><select data-i="' + i + '" data-k="per"><option value="q"' + (g.per === "q" ? " selected" : "") + '>每題</option><option value="a"' + (g.per === "a" ? " selected" : "") + ">每答</option></select></td>" +
        '<td class="n"><input type="number" min="0" max="100" step="0.5" data-i="' + i + '" data-k="pts" value="' + g.pts + '"> 分</td><td class="soft">' + a + "</td></tr>";
    }).join("");
    tb.querySelectorAll("[data-i]").forEach(function (el) { el.onchange = function () { var g = GROUPS[+el.dataset.i]; g[el.dataset.k] = el.dataset.k === "per" ? el.value : Math.max(0, +el.value || 0); estimate(); }; });
    estimate();
  }
  function estimate() {
    var hand = $("hand").checked, n = 0;
    GROUPS.forEach(function (g) { n += hand ? Object.keys(PICK).filter(function (id) { return g.types.indexOf(PICK[id].type) >= 0; }).length : Math.min(g.n, avail(g)); });
    $("est").textContent = "共 " + n + " 題" + ($("to100").checked ? "，組好後依實際空格數調成 100 分" : "");
  }

  /* ---------- 老師手選題目 ---------- */
  function filt() {
    var f = { units: F.units, contents: F.contents, ktypes: F.ktypes };
    if (F.diffOn) f.diff = F.diff; return f;
  }
  function pool(off) {
    var box = $("pool"); box.innerHTML = '<p class="soft">載入題目…</p>';
    var types = GROUPS.reduce(function (a, g) { return a.concat(g.types); }, []);
    api("GET", "/api/kg/pool?vol=" + $("vol").value + "&offset=" + off + "&types=" + types.join(",") + "&f=" + encodeURIComponent(JSON.stringify({ units: F.units, contents: F.contents, ktypes: F.ktypes }))).then(function (r) {
      box.innerHTML = '<p class="soft">符合範圍的題目共 ' + r.total + " 題（第 " + (off + 1) + "～" + (off + r.rows.length) + " 題），已選 " + Object.keys(PICK).length + " 題。勾選的題目會依大題分組，照勾選順序排列。</p>" +
        r.rows.map(function (q) {
          var figs = q.figs.map(function (f) { return CFG.api + "/api/kgbin/img?key=" + encodeURIComponent(f.k) + "&e=" + f.e + "&s=" + encodeURIComponent(f.s); });
          var units = (q.units || "").split(",").filter(Boolean).filter(function (u) { return !F.ed || u.charAt(2) === F.ed; }).map(KGU.name).join("；");
          return '<label class="pq"><input type="checkbox" data-id="' + q.id + '" data-type="' + q.type + '"' + (PICK[q.id] ? " checked" : "") + '><div><div class="soft">' + q.id + "・" + (TYPES[q.type] || q.type) + "・" + esc(q.diff || "") + "・" + esc(q.ktype || "") + (units ? "<br>" + esc(units) : "") + '</div><div class="pv">' + KGU.tex(q.stem, figs) +
            (q.options ? "<div>" + q.options.map(function (o, i) { return "ㄅㄆㄇㄈㄉㄊ"[i] + ". " + KGU.tex(o); }).join("　") + "</div>" : "") + "</div></div></label>";
        }).join("") + '<div class="row">' + (off > 0 ? '<button class="btn sec" id="pp">上一頁</button>' : "") + (off + r.rows.length < r.total ? '<button class="btn sec" id="pn">下一頁</button>' : "") + "</div>";
      box.querySelectorAll("[data-id]").forEach(function (x) { x.onchange = function () { if (x.checked) PICK[x.dataset.id] = { type: x.dataset.type, t: Date.now() }; else delete PICK[x.dataset.id]; if ($("pickN")) $("pickN").textContent = Object.keys(PICK).length; renderSecs(); }; });
      if ($("pp")) $("pp").onclick = function () { pool(off - 30); };
      if ($("pn")) $("pn").onclick = function () { pool(off + 30); };
    }).catch(function (e) { box.innerHTML = '<div class="msg">' + errText(e) + "</div>"; });
  }

  /* ---------- 組卷 ---------- */
  function go() {
    var btn = $("go"), out = $("out"), vol = +$("vol").value, layout = document.querySelector("input[name=lay]:checked").value, hand = $("hand").checked;
    var wantQ = $("wantQ").checked, wantS = $("wantS").checked;
    if (!wantQ && !wantS) { out.innerHTML = '<div class="msg">請至少勾選試卷或詳解卷。</div>'; return; }
    var plan = GROUPS.map(function (g) {
      if (hand) { var ids = Object.keys(PICK).filter(function (id) { return g.types.indexOf(PICK[id].type) >= 0; }).sort(function (a, b) { return PICK[a].t - PICK[b].t; }); return { g: g, ids: ids, n: ids.length }; }
      return { g: g, n: Math.min(g.n, avail(g)) };
    }).filter(function (x) { return x.n > 0; });
    if (!plan.length) { out.innerHTML = '<div class="msg">' + ERR.bad_plan + "</div>"; return; }
    btn.disabled = true; out.innerHTML = '<p class="soft">挑題中…</p>';
    var B;
    api("POST", "/api/kg/build", { vol: vol, f: filt(), secs: plan.map(function (x) { return x.ids ? { types: x.g.types, ids: x.ids } : { types: x.g.types, n: x.n }; }) }).then(function (b) {
      B = b; ME.left = b.left; showWho();
      out.innerHTML = '<p class="soft">下載題目（共 ' + b.qs.length + " 題）…</p>";
      var secs = plan.map(function (x, i) {
        var qs = b.qs.filter(function (q) { return q.sec === i; }), units = qs.reduce(function (a, q) { return a + (x.g.per === "a" ? q.na : 1); }, 0);
        return { title: x.g.title, per: x.g.per, pts: x.g.pts, units: units };
      });
      var raw = secs.reduce(function (a, s) { return a + s.units * s.pts; }, 0);
      if ($("to100").checked && raw > 0) secs.forEach(function (s) { s.pts = Math.round(s.pts * 100 / raw * 10) / 10; });
      secs.forEach(function (s) { s.total = Math.round(s.units * s.pts * 10) / 10; });
      var kinds = (wantQ ? ["q"] : []).concat(wantS ? ["s"] : []), jobs = [];
      b.qs.forEach(function (q) { kinds.forEach(function (k) { jobs.push({ q: q, k: k }); }); });
      var done = 0;
      return poolRun(jobs, 6, function (j) {
        var u = CFG.api + "/api/kgbin/frag?q=" + j.q.id + "&v=" + j.q.v + "&k=" + j.k + layout + "&e=" + b.e + "&s=" + encodeURIComponent(j.q.sig);
        return fetch(u).then(function (r) { if (!r.ok) { var e = new Error("frag"); e.code = r.status === 403 ? "expired" : "net"; throw e; } return r.arrayBuffer(); })
          .then(function (ab) { j.bytes = ab; done++; out.innerHTML = '<p class="soft">下載題目 ' + done + " / " + jobs.length + "…</p>"; });
      }).then(function () {
        out.innerHTML = '<p class="soft">排版中…</p>';
        var date = new Date(B.ts + 288e5).toISOString().slice(0, 10), wm = { email: B.email, date: date, bid: B.bid }, res = {};
        return kinds.reduce(function (p, k) {
          return p.then(function () {
            var items = jobs.filter(function (j) { return j.k === k; }).map(function (j) { return { bytes: j.bytes, sec: j.q.sec, na: j.q.na }; });
            items.sort(function (a, b2) { return a.sec - b2.sec; });
            return KGPDF.assemble({ root: "./", vol: vol, layout: layout, kind: k, secs: secs, items: items, wm: wm, title: "考古組卷 " + VOLNAME(vol) + (k === "s" ? " 詳解" : "") })
              .then(function (bytes) { res[k] = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })); });
          });
        }, Promise.resolve()).then(function () {
          var name = "考古組卷_" + VOLNAME(vol).replace(/[（）]/g, "") + "_" + B.bid;
          out.innerHTML = '<div class="msg ok">組好了！卷號 ' + esc(B.bid) + "，共 " + B.qs.length + " 題。</div><div class=\"dl\">" +
            (res.q ? '<a class="btn" href="' + res.q + '" download="' + name + '.pdf">下載試卷</a>' : "") +
            (res.s ? '<a class="btn sec" href="' + res.s + '" download="' + name + '_詳解.pdf">下載詳解卷</a>' : "") + "</div>" +
            '<iframe title="預覽" src="' + (res.q || res.s) + '"></iframe>';
        });
      });
    }).catch(function (e) { out.innerHTML = '<div class="msg">' + errText(e) + "</div>"; }).then(function () { btn.disabled = false; });
  }
  function poolRun(list, n, fn) {
    var i = 0;
    function next() { if (i >= list.length) return Promise.resolve(); var it = list[i++]; return fn(it).then(next); }
    var w = []; for (var k = 0; k < Math.min(n, list.length); k++) w.push(next()); return Promise.all(w);
  }

  function loadVol() {
    FAC = null; PICK = {}; F.units = []; F.contents = []; F.ktypes = [];
    $("scope").innerHTML = '<p class="soft">載入範圍…</p>';
    return api("GET", "/api/kg/facets?vol=" + $("vol").value).then(function (f) { FAC = f; refresh(); }, function (e) { $("scope").innerHTML = '<div class="msg">' + errText(e) + "</div>"; });
  }

  function boot() {
    return (window.KG_READY || Promise.resolve(null)).then(function (a) {
      A = a; if (!A || !A.user()) { showWho(); return; }
      return Promise.all([api("GET", "/api/kg/me"), api("GET", "/api/kg/vols?subj=1")]).then(function (r) {
        ME = r[0]; VOLS = {};
        r[1].rows.forEach(function (x) { (VOLS[x.vol] = VOLS[x.vol] || {})[x.type] = { n: x.n, a: x.a }; });
        showWho();
        var sel = $("vol"), first = 0; sel.innerHTML = "";
        for (var v = 1; v <= 12; v++) {
          var cnt = Object.keys(VOLS[v] || {}).reduce(function (a, t) { return a + VOLS[v][t].n; }, 0);
          if (cnt && !first) first = v;
          sel.insertAdjacentHTML("beforeend", '<option value="' + v + '"' + (cnt ? "" : " disabled") + ">" + VOLNAME(v) + (cnt ? "（" + cnt + " 題）" : "（準備中）") + "</option>");
        }
        sel.value = first || 1; sel.onchange = loadVol;
        $("handRow").hidden = !staff();
        $("hand").onchange = function () { $("pool").hidden = !this.checked; if (this.checked) pool(0); renderSecs(); };
        $("form").hidden = false; $("go").onclick = go; $("to100").onchange = estimate;
        return loadVol();
      });
    }).catch(function (e) { $("who").innerHTML = '<div class="msg">' + errText(e) + "</div>"; });
  }
  boot();
})();
