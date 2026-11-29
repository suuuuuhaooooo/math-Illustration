/* 考古題後台：總覽、審核（對照原卷、修改、重新裁圖、通過發題號）、匯入、加碼次數 */
(function () {
  "use strict";
  var CFG = window.NB_CONFIG || {}, A = null, $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var TYPES = { choice: "單選", multi: "複選", tf: "是非", fill: "填充", calc: "計算", word: "應用", draw: "作圖", match: "連連看" };
  var STAT = { draft: "待審", ok: "已上架", off: "下架", dup: "重複" };
  var VOLN = function (v) { return "第" + v + "冊（" + "一二三四五六"[Math.floor((v - 1) / 2)] + ((v % 2) ? "上" : "下") + "）"; };
  var FIELDS = [["diff", "難易度（易／中／難）"], ["know", "知識向度"], ["cog_dim", "認知向度"], ["cog_lv", "認知層次"], ["ktype", "知識類型"], ["perf", "學習表現"], ["content", "學習內容"], ["core", "核心素養"], ["src", "出處"], ["note", "備註（不會印出）"]];
  var LET = "ㄅㄆㄇㄈㄉㄊ";
  var POLY = {}; fetch("assets/kg/bpmf-poly.json").then(function (r) { return r.json(); }).then(function (j) { POLY = j; }, function () {});
  var VS = function (k) { return String.fromCodePoint(0xE01E0 + k); };
  var BLOB = {}, ST = { tab: "stats", vol: 0, paper: "", status: "draft", off: 0, rows: [], papers: {}, crop: null };

  /* ---------- API ---------- */
  function call(method, path, body, raw) {
    return A.token().then(function (tok) {
      var o = { method: method, headers: { Authorization: "Bearer " + tok } };
      if (raw) { o.headers["Content-Type"] = raw.type || "application/octet-stream"; o.body = raw; }
      else if (body) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch(CFG.api + path, o);
    });
  }
  function api(method, path, body) {
    return call(method, path, body).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.err || r.status); e.code = j.err || r.status; throw e; } return j; }); });
  }
  function put(key, blob) { return call("POST", "/api/kgbin/put?key=" + encodeURIComponent(key), null, blob).then(function (r) { if (!r.ok) throw new Error("上傳失敗 " + key + "（" + r.status + "）"); }); }
  function img(key) {
    if (!BLOB[key]) BLOB[key] = call("GET", "/api/kgbin/file?key=" + encodeURIComponent(key)).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) { return URL.createObjectURL(b); });
    return BLOB[key];
  }
  function fail(e) { alert("失敗：" + (e && (e.code || e.message))); }

  /* ---------- 預覽：把 LaTeX 片段轉成 HTML（只處理題目會用到的指令） ---------- */
  function tex2html(s, figs) {
    var parts = String(s || "").split(/(\$[^$]+\$)/), out = "";
    parts.forEach(function (p) {
      if (/^\$[^$]+\$$/.test(p)) { try { out += katex.renderToString(p.slice(1, -1), { throwOnError: false }); } catch (e) { out += esc(p); } return; }
      var h = esc(p);
      h = h.replace(/\\fig\{(\d+)\}\{([\d.]+)\}/g, function (m, i, w) { var k = (figs || [])[+i - 1]; return k ? '<img data-key="' + esc(k) + '" style="width:' + Math.min(+w * 3.2, 560) + 'px" alt="圖' + i + '">' : '<span class="chip bad">缺圖' + i + "</span>"; })
        .replace(/\\\\(\[[^\]]*\])?/g, "<br>").replace(/\\blank/g, '<span class="blank"></span>').replace(/\\fbox\{\\phantom\{0\}\}/g, "□")
        .replace(/\\underline\{\\hspace\{[^}]*\}\}/g, "＿＿＿＿").replace(/\\(qquad|quad)/g, "　").replace(/\\textbf\{([^}]*)\}/g, "<b>$1</b>").replace(/\\vcalc\{([^}]*)\}\{([^}]*)\}\{([^}]*)\}/g, "（直式 $1 $2 $3）");
      out += h;
    });
    return out;
  }
  function loadImgs(root) { root.querySelectorAll("img[data-key]").forEach(function (im) { img(im.dataset.key).then(function (u) { im.src = u; }, function () { im.alt = "（讀不到圖）"; }); }); }

  /* ---------- 分頁 ---------- */
  function tab(t) {
    ST.tab = t; document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.t === t); });
    ({ stats: stats, review: review, import: importPane, bonus: bonus, usage: usage, tidy: tidy })[t]();
  }

  function stats() {
    var p = $("pane"); p.innerHTML = "載入中…";
    api("GET", "/api/admin/kg/stats").then(function (r) {
      var by = {};
      r.rows.forEach(function (x) { var k = x.vol; by[k] = by[k] || { draft: 0, ok: 0, off: 0, dup: 0 }; by[k][x.status] = x.n; });
      p.innerHTML = "<h3>題庫狀態</h3>" +
        (!r.svc ? '<p class="chip bad">Worker 還沒設定密鑰 KG_SVC：審核通過的題目沒辦法自動編成 PDF。</p>' : "") +
        "<p>原卷 " + r.papers + " 份；已上架但還沒編好 PDF 的題目：<b>" + r.pendingFrag + "</b> 題" + (r.pendingFrag ? "（GitHub Actions「考古題編 PDF」每 6 小時自動跑一次，也可以到 Actions 手動按 Run workflow）" : "") + "</p>" +
        '<p><button class="pen" id="refrag">全部重編 PDF</button> <small class="soft">換了字型、版面或注音設定後按一次；重編好之前照樣用舊的 PDF 組卷。按完到 GitHub Actions 跑「考古題編 PDF」。</small></p>' +
        "<table><tr><th>冊次</th><th>待審</th><th>已上架</th><th>重複</th><th>下架</th></tr>" +
        Object.keys(by).sort(function (a, b) { return a - b; }).map(function (v) { var x = by[v]; return "<tr><td>" + VOLN(+v) + "</td><td>" + x.draft + "</td><td>" + x.ok + "</td><td>" + x.dup + "</td><td>" + x.off + "</td></tr>"; }).join("") + "</table>" +
        ((r.fragFail || []).length ? '<h3 style="margin-top:18px">編 PDF 失敗的題目（' + r.fragFail.length + (r.fragFail.length >= 30 ? "＋" : "") + " 題）</h3><p>到「審核」改好題目後會自動重編；下面是 LaTeX 的錯誤訊息最後幾行。</p>" +
          r.fragFail.map(function (x) { return '<details style="margin:6px 0"><summary><b>' + esc(x.id) + "</b>　" + esc(x.src || "") + '</summary><pre style="white-space:pre-wrap;font-size:12px;opacity:.85">' + esc(x.ferr || "") + "</pre></details>"; }).join("") : "");
      $("refrag").onclick = function () {
        if (!confirm("把所有已上架的題目排進重編？（一、二年級會一律加上注音）")) return;
        api("POST", "/api/admin/kg/refrag", {}).then(function (x) { alert("已排進重編：" + x.n + " 題。請到 GitHub Actions 手動跑「考古題編 PDF」。"); stats(); }, function (e) { alert("失敗：" + e.code); });
      };
    }).catch(function (e) { p.innerHTML = '<p class="chip bad">讀取失敗：' + esc(e.code) + "</p>"; });
  }

  /* ---------- 審核 ---------- */
  function review() {
    var p = $("pane");
    p.innerHTML = '<div class="row"><select id="fv"><option value="0">全部冊次</option>' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (v) { return '<option value="' + v + '"' + (ST.vol === v ? " selected" : "") + ">" + VOLN(v) + "</option>"; }).join("") +
      '</select><select id="fp"><option value="">全部原卷</option></select><select id="fs">' + Object.keys(STAT).map(function (k) { return '<option value="' + k + '"' + (ST.status === k ? " selected" : "") + ">" + STAT[k] + "</option>"; }).join("") +
      '</select><input id="fid" placeholder="題號或 tmp 編號" size="16"><button class="pen" id="fgo">查詢</button></div><div id="pgs"></div><div id="list"></div>';
    $("fv").onchange = function () { ST.vol = +this.value; ST.paper = ""; ST.off = 0; papers().then(list); };
    $("fp").onchange = function () { ST.paper = this.value; ST.off = 0; list(); };
    $("fs").onchange = function () { ST.status = this.value; ST.off = 0; list(); };
    $("fgo").onclick = function () { ST.off = 0; list($("fid").value.trim()); };
    papers().then(list);
  }
  function papers() {
    return api("GET", "/api/admin/kg/papers" + (ST.vol ? "?vol=" + ST.vol : "")).then(function (r) {
      $("fp").innerHTML = '<option value="">全部原卷（' + r.rows.length + "）</option>" + r.rows.map(function (x) { return '<option value="' + x.id + '"' + (ST.paper === x.id ? " selected" : "") + ">" + esc(x.label || x.id) + "（待審 " + x.nd + "／" + x.nq + "）</option>"; }).join("");
    });
  }
  function list(id) {
    var L = $("list"); L.innerHTML = "載入中…"; $("pgs").innerHTML = "";
    var q = "?status=" + ST.status + "&limit=100&offset=" + ST.off + (ST.vol ? "&vol=" + ST.vol : "") + (ST.paper ? "&paper=" + ST.paper : "") + (id ? "&id=" + encodeURIComponent(id) : "");
    api("GET", "/api/admin/kg/list" + q).then(function (r) {
      ST.rows = r.rows; ST.papers = r.papers;
      if (ST.paper && r.papers[ST.paper]) pages(ST.paper);
      L.innerHTML = '<p class="soft">共 ' + r.total + " 題，顯示第 " + (ST.off + 1) + "～" + (ST.off + r.rows.length) + " 題" + (ST.paper ? "" : "（選一份原卷可以在上方看原卷、重新裁圖）") + "</p>";
      ST.sel = new Set();
      var tb = document.createElement("div"); tb.className = "batch";
      tb.innerHTML = '<label><input type="checkbox" id="selAll"> 全選這一頁</label><button class="pen" id="selClean">只選沒有紅色提醒的</button><span class="soft" id="selN">已選 0 題</span>' +
        '<button class="pen go" data-b="approve">勾選的全部通過</button><button class="pen" data-b="dup">勾選的標為重複</button><button class="pen warn" data-b="off">勾選的下架</button>';
      L.appendChild(tb);
      var cards = r.rows.map(function (row) { var c = card(row); L.appendChild(c); return c; });
      var sync = function () { $("selN").textContent = "已選 " + ST.sel.size + " 題"; cards.forEach(function (c) { var x = c.querySelector(".pick"); if (x) x.checked = ST.sel.has(c._row()); }); $("selAll").checked = ST.sel.size && ST.sel.size === cards.length; };
      ST.syncSel = sync;
      $("selAll").onchange = function () { var on = this.checked; cards.forEach(function (c) { if (on) ST.sel.add(c._row()); else ST.sel.delete(c._row()); }); sync(); };
      $("selClean").onclick = function () { ST.sel.clear(); cards.forEach(function (c) { var q = c._row(); if (!parse(q.issues, []).length && q.ans_src !== "ai" && q.units) ST.sel.add(q); }); sync(); };
      tb.querySelectorAll("[data-b]").forEach(function (b) {
        b.onclick = function () {
          var list = [].concat(Array.from(ST.sel)); if (!list.length) { alert("先勾選題目"); return; }
          var act = b.dataset.b, name = { approve: "通過", dup: "標為重複", off: "下架" }[act];
          if (!confirm("確定要把 " + list.length + " 題" + name + "？" + (act === "approve" ? "（還沒發題號的會依順序發號）" : ""))) return;
          b.disabled = true;
          api("POST", "/api/admin/kg/batch", { ids: list.map(function (q) { return q.id; }), action: act }).then(function (res) {
            var map = {}; res.done.forEach(function (d) { map[d.from] = d.id; });
            cards.forEach(function (c) { var q = c._row(); if (map[q.id]) { q.id = map[q.id]; q.status = act === "approve" ? "ok" : act; c.classList.add("done"); c._render(); } });
            ST.sel.clear(); sync(); alert("完成 " + res.done.length + " 題");
          }).catch(fail).then(function () { b.disabled = false; });
        };
      });
      var nav = document.createElement("div"); nav.className = "row";
      if (ST.off > 0) nav.insertAdjacentHTML("beforeend", '<button class="pen" id="prev">上一頁</button>');
      if (ST.off + r.rows.length < r.total) nav.insertAdjacentHTML("beforeend", '<button class="pen" id="next">下一頁</button>');
      L.appendChild(nav);
      if ($("prev")) $("prev").onclick = function () { ST.off = Math.max(0, ST.off - 100); list(); };
      if ($("next")) $("next").onclick = function () { ST.off += 100; list(); };
    }).catch(function (e) { L.innerHTML = '<p class="chip bad">讀取失敗：' + esc(e.code) + "</p>"; });
  }
  function parse(v, d) { try { return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  function card(row) {
    var el = document.createElement("div"); el.className = "card";
    var figs = parse(row.figs, []), opts = parse(row.options, []), issues = parse(row.issues, []);
    function render() {
      el.innerHTML = '<div class="hd"><input type="checkbox" class="pick" aria-label="選取"' + (ST.sel && ST.sel.has(row) ? " checked" : "") + '><b>' + esc(row.id) + '</b><span class="chip">' + (TYPES[row.type] || row.type) + '</span><span class="chip">' + STAT[row.status] + "</span>" + (row.ans_src === "ai" ? '<span class="chip bad">AI 解答待確認</span>' : "") +
        (row.zy ? '<span class="chip">注音</span>' : "") + '<span class="soft">' + esc(row.src || "") + "</span></div>" +
        issues.map(function (s) { return '<div class="chip bad" style="margin:.2rem 0">' + esc(s) + "</div>"; }).join("") +
        (row.units ? '<div class="soft" style="font-size:.85rem">' + String(row.units).replace(/^,|,$/g, "").split(",").map(function (u) { return esc(window.KGU ? KGU.name(u) : u); }).join("<br>") + "</div>" : '<div class="chip bad">還沒標版本單元</div>') +
        '<div class="pv">' + tex2html(row.stem, figs) + (opts.length ? "<ol type=\"1\">" + opts.map(function (o, i) { return "<li>" + LET[i] + ". " + tex2html(o) + "</li>"; }).join("") + "</ol>" : "") +
        '<div class="ans">《答案》' + tex2html(row.answer) + '</div><div class="sol">《詳解》' + tex2html(row.solution) + "</div></div>" +
        (row.zy ? zyPanel() : "") +
        '<details><summary>修改題目與分類</summary>' +
        '<div class="row"><label>題型 <select data-f="type">' + Object.keys(TYPES).map(function (k) { return '<option value="' + k + '"' + (row.type === k ? " selected" : "") + ">" + TYPES[k] + "</option>"; }).join("") + "</select></label>" +
        '<label><input type="checkbox" data-f="zy"' + (row.zy ? " checked" : "") + "> 加注音</label></div>" +
        "<label>題幹（LaTeX：$算式$、\\blank 空格、\\fig{1}{30} 第 1 張圖寬 30mm）<textarea data-f=\"stem\">" + esc(row.stem) + "</textarea></label>" +
        "<label>選項（一行一個）<textarea data-f=\"options\">" + esc(opts.join("\n")) + "</textarea></label>" +
        '<label>簡答<textarea data-f="answer" style="min-height:2.2rem">' + esc(row.answer) + "</textarea></label>" +
        "<label>詳解<textarea data-f=\"solution\">" + esc(row.solution || "") + "</textarea></label>" +
        '<label>版本單元（代號用逗號分開，例：1un-8.2, 1uh-7.1, 1uk-8.2）<input data-f="units" value="' + esc(String(row.units || "").replace(/^,|,$/g, "").split(",").join(", ")) + '" style="width:100%"></label>' +
        '<div class="grid">' + FIELDS.map(function (f) { return "<label>" + f[1] + '<input data-f="' + f[0] + '" value="' + esc(row[f[0]] || "") + '"></label>'; }).join("") + "</div>" +
        '<div class="row soft">圖片：' + (figs.length ? figs.map(function (k, i) { return "第 " + (i + 1) + " 張 <button class=\"pen\" data-crop=\"" + i + "\">重新裁切</button>"; }).join(" ") : "沒有") + ' <button class="pen" data-crop="' + figs.length + '">新增一張圖</button></div>' +
        '<div class="row"><button class="pen go" data-a="save">儲存</button></div></details>' +
        '<div class="row">' + (row.status !== "ok" ? '<button class="pen go" data-a="approve">' + (row.id.indexOf("tmp:") === 0 ? "通過（發題號）" : "重新上架") + "</button>" : "") +
        (row.status !== "dup" ? '<button class="pen" data-a="dup">標為重複</button>' : "") + (row.status !== "off" ? '<button class="pen warn" data-a="off">下架／不收</button>' : "") +
        (row.status !== "draft" && row.id.indexOf("tmp:") === 0 ? '<button class="pen" data-a="draft">改回待審</button>' : "") + "</div>";
      loadImgs(el);
      el.querySelectorAll("[data-a]").forEach(function (b) { b.onclick = function () { act(b.dataset.a, b); }; });
      if (el._row) bindPickLater();
      bindZy();
      el.querySelectorAll("[data-crop]").forEach(function (b) { b.onclick = function () { startCrop(row, +b.dataset.crop, function () { render(); }); }; });
    }
    /* 注音破音字：題目裡有多種讀音的字，列出每個讀音（用注音字型顯示）讓你點選 */
    function zyFix() { return parse(row.zy_fix, {}) || {}; }
    function plain(t) { return String(t || "").replace(/\$[^$]*\$/g, " ").replace(/\\[a-zA-Z]+(\{[^}]*\})*/g, " ").replace(/[{}\\]/g, ""); }
    function zyPanel() {
      var txt = plain(row.stem) + plain(opts.join(" ")) + plain(row.answer) + plain(row.solution), seen = {}, fix = zyFix(), out = "";
      Array.from(txt).forEach(function (c) {
        if (seen[c] || !POLY[c]) return; seen[c] = 1;
        var btns = ""; for (var k = 0; k < POLY[c]; k++) btns += '<button type="button" class="pen zyv' + ((fix[c] || 0) === k ? " on" : "") + '" data-c="' + c + '" data-k="' + k + '"><span class="bpmf">' + c + (k ? VS(k) : "") + "</span></button>";   /* k=0：字型預設讀音；k≥1：第 k 個異讀（U+E01E0+k） */
        out += '<div class="zyr"><span class="soft">「' + c + "」</span>" + btns + "</div>";
      });
      var prev = Array.from(plain(row.stem)).map(function (c) { return fix[c] ? c + VS(fix[c]) : c; }).join("");
      return '<div class="zyp"><div class="soft">注音預覽（點選破音字的正確讀音，會自動存檔、重編 PDF）</div><div class="bpmf prev">' + esc(prev) + "</div>" + (out || '<div class="soft">這題沒有破音字。</div>') + "</div>";
    }
    function bindZy() {
      el.querySelectorAll(".zyv").forEach(function (b) {
        b.onclick = function () {
          var fix = zyFix(); fix[b.dataset.c] = +b.dataset.k; if (!fix[b.dataset.c]) delete fix[b.dataset.c];
          api("POST", "/api/admin/kg/save", { id: row.id, zy_fix: fix }).then(function (r) { row = r.row; render(); bindPickLater(); }, fail);
        };
      });
    }
    function bindPickLater() { var x = el.querySelector(".pick"); if (x) x.onchange = function () { if (x.checked) ST.sel.add(row); else ST.sel.delete(row); if (ST.syncSel) ST.syncSel(); }; }
    function collect() {
      var o = { id: row.id };
      el.querySelectorAll("[data-f]").forEach(function (f) {
        var k = f.dataset.f;
        o[k] = k === "zy" ? f.checked : k === "options" ? f.value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean) : f.value;
      });
      return o;
    }
    function act(a, btn) {
      btn.disabled = true;
      var p = a === "save" ? api("POST", "/api/admin/kg/save", collect()).then(function (r) { row = r.row; figs = parse(row.figs, []); opts = parse(row.options, []); render(); })
        : a === "approve" ? (el.querySelector("details[open]") ? api("POST", "/api/admin/kg/save", collect()) : Promise.resolve()).then(function () { return api("POST", "/api/admin/kg/approve", { id: row.id }); }).then(function (r) { row.id = r.id; row.status = "ok"; el.classList.add("done"); render(); })
        : api("POST", "/api/admin/kg/status", { id: row.id, status: a }).then(function () { row.status = a; el.classList.add("done"); render(); });
      p.catch(fail).then(function () { btn.disabled = false; });
    }
    render(); row._render = render; el._row = function () { return row; }; el._render = function () { render(); bindPick(); };
    function bindPick() { var x = el.querySelector(".pick"); if (x) x.onchange = function () { if (x.checked) ST.sel.add(row); else ST.sel.delete(row); if (ST.syncSel) ST.syncSel(); }; }
    bindPick(); return el;
  }

  /* ---------- 原卷頁面＋裁圖 ---------- */
  function pages(pid) {
    var P = ST.papers[pid]; if (!P) return;
    var box = $("pgs");
    box.innerHTML = '<details open><summary>原卷：' + esc(P.label || pid) + '</summary><div id="cropHint"></div><div class="pages">' + P.pages.map(function (k, i) { return '<div class="pg" data-i="' + i + '"><img data-key="' + esc(k) + '" alt="第' + (i + 1) + '頁"></div>'; }).join("") + "</div></details>";
    loadImgs(box);
    box.querySelectorAll(".pg").forEach(function (pg) { bindDrag(pg); });
  }
  function startCrop(row, fi, done) {
    if (!row.paper || !ST.papers[row.paper]) { alert("請先在上方選擇這題的原卷，才能從原卷裁圖。"); return; }
    if (ST.paper !== row.paper) { ST.paper = row.paper; $("fp").value = row.paper; pages(row.paper); }
    ST.crop = { row: row, fi: fi, done: done };
    $("cropHint").innerHTML = '<div class="crop-hint">在下面的原卷上拖曳框出「' + esc(row.id) + "」第 " + (fi + 1) + ' 張圖　<button class="pen" id="cropX" >取消</button></div>';
    $("cropX").onclick = function () { ST.crop = null; $("cropHint").innerHTML = ""; };
    $("pgs").scrollIntoView({ behavior: "smooth" });
  }
  function bindDrag(pg) {
    var im = pg.querySelector("img"), sel = null, x0, y0;
    function pos(e) { var r = im.getBoundingClientRect(), t = e.touches ? e.touches[0] : e; return [Math.max(0, Math.min(r.width, t.clientX - r.left)), Math.max(0, Math.min(r.height, t.clientY - r.top))]; }
    function down(e) { if (!ST.crop) return; e.preventDefault(); var p = pos(e); x0 = p[0]; y0 = p[1]; sel = document.createElement("div"); sel.className = "sel"; pg.appendChild(sel); move(e); }
    function move(e) { if (!sel) return; e.preventDefault(); var p = pos(e); sel.style.left = Math.min(x0, p[0]) + "px"; sel.style.top = Math.min(y0, p[1]) + "px"; sel.style.width = Math.abs(p[0] - x0) + "px"; sel.style.height = Math.abs(p[1] - y0) + "px"; }
    function up(e) {
      if (!sel) return; var r = im.getBoundingClientRect(), s = sel.getBoundingClientRect(); sel.remove(); sel = null;
      if (s.width < 8 || s.height < 8) return;
      var k = im.naturalWidth / r.width, c = document.createElement("canvas");
      c.width = Math.round(s.width * k); c.height = Math.round(s.height * k);
      c.getContext("2d").drawImage(im, (s.left - r.left) * k, (s.top - r.top) * k, c.width, c.height, 0, 0, c.width, c.height);
      var job = ST.crop; if (!job) return;
      c.toBlob(function (blob) {
        var row = job.row, figs = parse(row.figs, []), key = "src/" + row.paper + "/crop-" + Date.now().toString(36) + ".png";
        put(key, blob).then(function () { figs[job.fi] = key; return api("POST", "/api/admin/kg/save", { id: row.id, figs: figs }); })
          .then(function (r) { Object.assign(row, r.row); ST.crop = null; $("cropHint").innerHTML = ""; job.done(); })
          .catch(fail);
      }, "image/png");
    }
    im.addEventListener("mousedown", down); window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
    im.addEventListener("touchstart", down, { passive: false }); im.addEventListener("touchmove", move, { passive: false }); im.addEventListener("touchend", up);
  }

  /* ---------- 匯入 ---------- */
  function importPane() {
    $("pane").innerHTML = "<h3>匯入題目包</h3><p>選擇整理好的題目包（.json，可以一次選好幾個）。圖片會先上傳，再匯入題目；重複匯入不會蓋掉已經審過或改過的題目。</p>" +
      '<div class="row"><input type="file" id="pk" accept=".json,application/json" multiple><button class="pen go" id="pkgo">開始匯入</button></div><div class="log" id="plog"></div>';
    $("pkgo").onclick = function () {
      var files = [].slice.call($("pk").files), log = $("plog"), say = function (s) { log.textContent += s + "\n"; log.scrollTop = 1e9; };
      if (!files.length) return;
      this.disabled = true; var me = this;
      files.reduce(function (p, f) {
        return p.then(function () { return f.text(); }).then(function (t) {
          var pack = JSON.parse(t), list = pack.papers || [pack];
          return list.reduce(function (p2, P) {
            return p2.then(function () {
              var pid = P.paper.id, names = Object.keys(P.files || {}); say("▶ " + (P.label || pid) + "：" + names.length + " 個圖檔、" + P.questions.length + " 題");
              return names.reduce(function (p3, n) {
                return p3.then(function () { var bin = Uint8Array.from(atob(P.files[n]), function (c) { return c.charCodeAt(0); }); return put("src/" + pid + "/" + n, new Blob([bin], { type: n.endsWith(".png") ? "image/png" : "image/jpeg" })); });
              }, Promise.resolve()).then(function () {
                return api("POST", "/api/admin/kg/import", { paper: P.paper, label: P.label, pages: P.pages, questions: P.questions });
              }).then(function (r) { say("  ✓ 匯入 " + r.n + " 題"); }, function (e) { say("  ✗ " + (e.code || e.message)); });
            });
          }, Promise.resolve());
        }).catch(function (e) { say("✗ " + f.name + "：" + e.message); });
      }, Promise.resolve()).then(function () { say("完成。到「審核」分頁開始審題。"); me.disabled = false; });
    };
  }

  /* ---------- 重複題目、匯出題目包 ---------- */
  function tidy() {
    var p = $("pane");
    p.innerHTML = '<h3>重複的題目</h3><p class="soft">同一份卷、同一個題號出現兩題以上就算重複（例如同一份卷匯入過兩次）。每組選一題留下，其他會標成「重複」（不會刪掉，之後在審核的「重複」裡還找得到）。</p>' +
      '<p><button class="pen" id="dauto">每組自動只留最新的一題</button> <small class="soft">最新的若還在待審、舊的已上架，就留舊的上架題。</small></p><div id="dlist">讀取中…</div>' +
      '<h3 style="margin-top:22px">匯出題目包</h3><p class="soft">把一份卷目前在資料庫裡的內容（含你在後台改過的地方和圖片）匯出成題目包 .json，格式和匯入的一樣，可以備份、拿去修改後再匯入（同題號會直接更新）。</p>' +
      '<p><select id="xpaper" style="max-width:100%"><option value="">讀取中…</option></select> <button class="pen" id="xgo">匯出</button> <span id="xmsg" class="soft"></span></p>';
    loadDups();
    $("dauto").onclick = function () {
      if (!confirm("每組只留一題，其他標成「重複」？")) return;
      api("POST", "/api/admin/kg/dups/auto", {}).then(function (x) { alert("整理了 " + x.groups + " 組，標成重複 " + x.dropped + " 題。"); loadDups(); }, function (e) { alert("失敗：" + e.code); });
    };
    api("GET", "/api/admin/kg/papers").then(function (r) {
      $("xpaper").innerHTML = '<option value="">選一份卷…</option>' + r.rows.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.label || x.id) + "（" + x.nq + " 題）</option>"; }).join("");
    });
    $("xgo").onclick = function () { var id = $("xpaper").value; if (id) exportPaper(id); };
  }
  function loadDups() {
    var box = $("dlist");
    api("GET", "/api/admin/kg/dups").then(function (r) {
      if (!r.groups.length) { box.innerHTML = '<p class="chip">沒有重複的題目 👍</p>'; return; }
      var J = function (x, d) { try { return JSON.parse(x || ""); } catch (e) { return d; } };
      var ST = { ok: "已上架", draft: "待審", off: "下架" };
      box.innerHTML = "<p>共 " + r.total + " 組" + (r.total > r.groups.length ? "（先顯示前 " + r.groups.length + " 組）" : "") + "。</p>" +
        r.groups.map(function (g, gi) {
          return '<div class="kg-dup" style="border:1px dashed var(--line,#888);border-radius:10px;padding:10px;margin:10px 0"><b>' + esc(r.labels[g.paper] || g.paper) + "　第 " + esc(g.src_no) + ' 題</b><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin-top:8px">' +
            g.rows.map(function (q, i) {
              var figs = J(q.figs, []);
              return '<label style="display:block;border:1px solid var(--line,#888);border-radius:8px;padding:8px;cursor:pointer"><input type="radio" name="dg' + gi + '" value="' + esc(q.id) + '"' + (i === 0 ? " checked" : "") + "> 留這題　<small>" +
                esc(ST[q.status] || q.status) + "・" + esc(q.id) + "・" + new Date(q.created).toLocaleString("zh-TW") + (q.edited ? "・後台改過" : "") + "</small>" +
                '<div class="kq-prev" data-tex="' + esc(q.stem) + '" style="margin:6px 0"></div><div><small>答案：' + esc(q.answer) + "</small></div>" +
                figs.map(function (k) { return '<img data-key="' + esc(k) + '" style="max-width:100%;max-height:140px;display:block;margin-top:4px">'; }).join("") + "</label>";
            }).join("") + '</div><button class="pen dkeep" data-g="' + gi + '" style="margin-top:8px">這組照選的處理</button></div>';
        }).join("");
      box.querySelectorAll("img[data-key]").forEach(function (im) { img(im.getAttribute("data-key")).then(function (u) { im.src = u; }, function () {}); });
      box.querySelectorAll(".kq-prev").forEach(function (d) { d.textContent = d.getAttribute("data-tex").replace(/\\\\/g, " ").replace(/\\fig\{\d+\}\{\d+\}/g, "［圖］").replace(/\\blank/g, "（　）"); });
      box.querySelectorAll(".dkeep").forEach(function (b) {
        b.onclick = function () {
          var g = r.groups[+b.getAttribute("data-g")], keep = (box.querySelector('input[name="dg' + b.getAttribute("data-g") + '"]:checked') || {}).value;
          var drop = g.rows.map(function (q) { return q.id; }).filter(function (id) { return id !== keep; });
          api("POST", "/api/admin/kg/batch", { ids: drop, action: "dup" }).then(function () { loadDups(); }, function (e) { alert("失敗：" + e.code); });
        };
      });
    }, function (e) { box.innerHTML = '<p class="chip bad">讀取失敗：' + esc(e.code) + "</p>"; });
  }
  /* 匯出：先拿題目，再把用到的圖一張張下載轉成 base64，打包成和匯入一樣的題目包 */
  function exportPaper(id) {
    var msg = $("xmsg"); msg.textContent = "讀取題目…";
    api("GET", "/api/admin/kg/export?paper=" + encodeURIComponent(id)).then(function (x) {
      var keys = [], name = function (k) { return String(k).split("/").pop(); };
      x.pages.concat.apply(x.pages, x.questions.map(function (q) { return q.figs; })).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
      var files = {}, done = 0;
      var b64 = function (blob) { return new Promise(function (ok) { var fr = new FileReader(); fr.onload = function () { ok(String(fr.result).split(",")[1]); }; fr.readAsDataURL(blob); }); };
      var next = function (i) {
        if (i >= keys.length) return Promise.resolve();
        msg.textContent = "下載圖片 " + (i + 1) + " / " + keys.length + "…";
        return call("GET", "/api/kgbin/file?key=" + encodeURIComponent(keys[i])).then(function (r) { return r.ok ? r.blob().then(b64).then(function (s) { files[name(keys[i])] = s; }) : null; }).then(function () { return next(i + 1); });
      };
      return next(0).then(function () {
        var pack = { v: 1, papers: [{ paper: x.paper, label: x.label, pages: x.pages.map(name), files: files,
          questions: x.questions.map(function (q) { var o = Object.assign({}, q); o.figs = q.figs.map(name); delete o.id; delete o.status; return o; }) }] };
        var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(pack)], { type: "application/json" }));
        a.download = "題目包_" + (x.label || id).replace(/[\\/:*?"<>|\s]+/g, "_") + ".json"; document.body.appendChild(a); a.click(); a.remove();
        msg.textContent = "已匯出 " + x.questions.length + " 題、" + Object.keys(files).length + " 張圖。";
      });
    }).catch(function (e) { msg.textContent = "匯出失敗：" + (e.code || e.message); });
  }

  /* ---------- 免費額度（Cloudflare 全帳號，主站和考古共用） ---------- */
  function usage(force) {
    var p = $("pane"); p.innerHTML = "讀取中…";
    api("GET", "/api/admin/kg/usage" + (force ? "?refresh=1" : "")).then(function (u) {
      if (!u.configured) {
        p.innerHTML = '<h3>免費額度</h3><p class="chip bad">還沒啟用（缺：' + esc((u.missing || []).join("、")) + "）</p>" +
          "<ol><li>Cloudflare 後台 → 右上角頭像 → My Profile → API Tokens → Create Token → Create Custom Token，權限選「Account → Account Analytics → Read」，建立後複製 token。</li>" +
          "<li>Workers → math-illustration-api → Settings → Variables and Secrets → Add：類型選 <b>Secret</b>，名稱 <code>CF_API_TOKEN</code>，值貼上 token。</li>" +
          "<li>同一個地方再加一個 Secret：名稱 <code>CF_ACCOUNT_ID</code>，值是 Cloudflare 後台首頁右側的「Account ID」。</li></ol>" +
          "<p>設好之後重新整理這頁就會顯示。主站老師後台的「Cloudflare 用量儀表板」也會一起啟用。</p>";
        return;
      }
      var pct = function (a, b) { return a == null || !b ? 0 : Math.min(100, Math.round(a / b * 100)); };
      var num = function (n) { return n == null ? "—" : Math.round(+n).toLocaleString(); };
      var mb = function (b) { return b == null ? "—" : b >= 1073741824 ? (b / 1073741824).toFixed(2) + " GB" : (b / 1048576).toFixed(1) + " MB"; };
      var meter = function (name, val, lim, fmt, note) {
        var q = pct(val, lim), lv = q >= 80 ? "bad" : q >= 50 ? "warn" : "";
        return '<div class="um ' + lv + '"><div class="ut"><b>' + esc(name) + "</b><span>" + (val == null ? "—" : q + "%") + '</span></div><div class="ub"><i style="width:' + Math.max(q, val > 0 ? 2 : 0) + '%"></i></div><div class="uv">' +
          (val == null ? "讀不到" : fmt(val) + " / " + fmt(lim)) + (note ? '<br><small class="soft">' + note + "</small>" : "") + "</div></div>";
      };
      var L = u.limits, tw = new Date(u.asof + 288e5).toISOString().slice(11, 16);
      p.innerHTML = "<h3>免費額度（整個 Cloudflare 帳號，主站和考古一起算）</h3>" +
        (u.busy && u.busy.length ? '<p class="chip bad">今天有額度用到 95% 以上：一般帳號暫時不能組卷（管理員照常），台灣時間早上 8 點恢復。</p>' : "") +
        "<p><b>每天</b>（台灣早上 8 點歸零）</p><div class=\"ugrid\">" +
        meter("Workers 請求數", u.requests, L.reqDay, num, "開頁、組卷、下載都算；用完整個網站會停到早上 8 點") +
        meter("資料庫讀取列數", u.rowsRead, L.rowsReadDay, num, "其中考古題庫 " + num(u.rowsReadKg) + " 列") +
        meter("資料庫寫入列數", u.rowsWritten, L.rowsWrittenDay, num, "其中考古題庫 " + num(u.rowsWrittenKg) + " 列") +
        "</div><p><b>每月</b>（每月 1 日歸零）</p><div class=\"ugrid\">" +
        meter("R2 讀取（B 類）", u.r2B, L.r2B, num, "其中考古小 PDF／圖片 " + num(u.r2BKg) + " 次") +
        meter("R2 寫入（A 類）", u.r2A, L.r2A, num, "其中考古 " + num(u.r2AKg) + " 次（編 PDF、匯入卷）") +
        "</div><p><b>容量</b></p><div class=\"ugrid\">" +
        meter("考古題庫資料庫", u.d1BytesKg, L.d1DbBytes, mb, "單一資料庫上限 500 MB") +
        meter("全部資料庫", u.d1Bytes, L.d1Bytes, mb, "整個帳號上限 5 GB") +
        meter("R2 檔案", u.r2Bytes, L.r2Bytes, mb, "其中考古 " + mb(u.r2BytesKg) + "（" + num(u.r2ObjectsKg) + " 個檔）") +
        "</div><p class=\"soft\">資料時間：台灣 " + tw + (u.cached ? "（2 分鐘內的暫存）" : "") + "。Cloudflare 的統計會晚幾分鐘。看這頁不會用到資料庫額度。" +
        (Object.keys(u.errors || {}).length ? "<br>有幾項讀不到：" + esc(Object.keys(u.errors).map(function (k) { return k + "：" + u.errors[k]; }).join("；")) : "") +
        '</p><button class="pen" id="ure">重新整理</button>' +
        "<h3 style=\"margin-top:18px\">額度用完時會怎樣</h3><ul>" +
        "<li>用到 95%：一般帳號按「組卷」會看到「今天的免費用量快用完，先暫停組卷，台灣時間早上 8 點恢復」，管理員照常。</li>" +
        "<li>真的用完：頁面會顯示「系統今天的免費用量已經用完，台灣時間早上 8 點會自動恢復」，不會只寫「連線失敗」。</li>" +
        "<li>使用者自己的網路斷掉：會顯示「你的裝置現在連不上網路」，和系統用完分開說明。</li></ul>" +
        "<p class=\"soft\">GitHub Actions（編 PDF）的分鐘數不在這裡：到 GitHub 右上角頭像 → Settings → Billing and plans 看，私人 repo 每月免費 2000 分鐘。</p>";
      $("ure").onclick = function () { usage(true); };
    }).catch(function (e) { p.innerHTML = '<p class="chip bad">讀取失敗：' + esc(e.code) + "</p>"; });
  }

  /* ---------- 加碼次數 ---------- */
  function bonus() {
    var p = $("pane"); p.innerHTML = "載入中…";
    Promise.all([api("GET", "/api/admin/kg/bonus"), api("GET", "/api/admin/reports").catch(function () { return { rows: [] }; })]).then(function (r) {
      var B = r[0], R = (r[1].rows || []).slice(0, 40);
      p.innerHTML = "<h3>發加碼次數</h3><div class=\"row\"><input id=\"be\" placeholder=\"Email\" size=\"28\"><input id=\"bd\" type=\"number\" value=\"1\" style=\"width:4rem\"><input id=\"bw\" placeholder=\"原因（例：回報錯誤）\"><button class=\"btn pri\" id=\"bgo\">送出</button></div>" +
        "<h3>最近的問題回報</h3><table><tr><th>時間</th><th>帳號</th><th>內容</th><th></th></tr>" + R.map(function (x) {
          return "<tr><td>" + new Date(x.ts).toLocaleString("zh-TW", { hour12: false }) + "</td><td>" + esc(x.email || "") + "</td><td>" + esc(String(x.msg || "").slice(0, 80)) + '</td><td><button class="pen" data-e="' + esc(x.email || "") + '">＋1 組卷</button></td></tr>';
        }).join("") + "</table>" +
        "<h3>目前有加碼次數的帳號</h3><table><tr><th>帳號</th><th>剩餘</th></tr>" + B.rows.map(function (x) { return "<tr><td>" + esc(x.email) + "</td><td>" + x.n + "</td></tr>"; }).join("") + "</table>" +
        "<h3>紀錄</h3><table>" + B.log.map(function (x) { return "<tr><td>" + new Date(x.ts).toLocaleString("zh-TW", { hour12: false }) + "</td><td>" + esc(x.email) + "</td><td>" + (x.delta > 0 ? "+" : "") + x.delta + "</td><td>" + esc(x.why || "") + "</td></tr>"; }).join("") + "</table>";
      var send = function (email, d, why) { return api("POST", "/api/admin/kg/bonus", { email: email, delta: d, why: why }).then(function (r) { alert(email + " 現在有 " + r.n + " 次加碼"); bonus(); }, fail); };
      $("bgo").onclick = function () { send($("be").value.trim(), +$("bd").value, $("bw").value); };
      p.querySelectorAll("[data-e]").forEach(function (b) { b.onclick = function () { if (b.dataset.e) send(b.dataset.e, 1, "回報錯誤"); }; });
    }).catch(function (e) { p.innerHTML = '<p class="chip bad">讀取失敗：' + esc(e.code) + "</p>"; });
  }

  /* ---------- 上方列（和全站一樣：回到目錄、主題、選單） ---------- */
  (function () {
    var NB = window.NB, bar = NB.h('<nav class="bar"><a class="back" href="kaogu.html">← 考古組卷</a></nav>'), r = NB.h('<div class="bar-r"></div>');
    r.appendChild(NB.themeBar()); if (NB.menu) r.appendChild(NB.menu({ cur: "kaogu" })); bar.appendChild(r);
    var app = document.getElementById("app"); app.insertBefore(NB.h('<div class="ruler"></div>'), app.firstChild); app.insertBefore(bar, app.firstChild);
  })();

  /* ---------- 啟動 ---------- */
  window.KG_READY.then(function (a) {
    A = a; var w = $("who");
    if (!A) { w.textContent = "登入功能載入失敗"; return; }
    if (!A.user()) { w.innerHTML = '<button class="pen go" id="li">用 Google 登入</button>'; $("li").onclick = function () { A.signIn().then(function () { location.reload(); }); }; return; }
    api("GET", "/api/kg/me").then(function (me) {
      if (!me.admin) { w.innerHTML = '<span class="chip bad">這個帳號（' + esc(me.email) + "）不是管理員。</span>"; return; }
      w.innerHTML = '<span class="chip">' + esc(me.email) + "・管理員</span>";
      $("tabs").hidden = false; document.querySelectorAll("#tabs button").forEach(function (b) { b.onclick = function () { tab(b.dataset.t); }; });
      tab("stats");
    }).catch(function (e) { w.innerHTML = '<span class="chip bad">' + (e.code === "no_kdb" ? "Worker 還沒綁定考古資料庫（KDB）" : "讀取失敗：" + esc(e.code)) + "</span>"; });
  });
})();
