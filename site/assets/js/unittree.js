/* 樹狀章節選單：全站選單元都用這一個（學員專區的模擬卷、列印練習卷、五步驟出卷，老師後台的派卷）。

   長相：〔版本〕→ 冊（六上）→ 章（第一章 最大公因數與最小公倍數）→ 節（1.1 質數和合數）
   每一列前面有展開箭頭和方框，後面括號是題庫的題數；勾上層＝勾下面全部，下面只勾一部分時上層是「半選」。

   版本：
   - 傳進來的單元只屬於一個版本：最上層直接是「冊」。
   - 有兩個以上版本（同時有適康、適翰的帳號，或還沒設定版本、題庫三版都看得到）：
     最上層先分版本，「目前在看的版本」排最前面而且先展開，其他版本收起來。
     以前是把各版本的節全部混在同一個年級底下又沒有標版本，看起來就是章節重複、順序亂掉。

   NB.utree({ids, counts, mine, note}) → {el, get(), visible(), filter(grades, sem), set(ids)}
     ids     可以選的單元代號（伺服器給的 units／gens）
     counts  {單元代號: 固定題數}（沒有的單元不顯示數字——那是系統自動出題的單元）
     mine    使用者的年級（理化是冊別），用來決定預設展開哪一冊、「只選我的年級」選哪些
   el 是原本的 <details class="upick">，裡面勾選有變動時會冒出 change 事件，外面的寫法不用改。 */
(function () {
  "use strict";
  var NB = window.NB = window.NB || {};
  var CN = "一二三四五六七八九十".split("").concat(["十一", "十二", "十三", "十四", "十五", "十六"]);
  var MAX = 240; /* 一次最多幾個單元（跟伺服器的上限一樣） */

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function h(s) { var d = document.createElement("div"); d.innerHTML = s.trim(); return d.firstChild; }

  var styled = false;
  function style() {
    if (styled) return; styled = true;
    var css =
      ".upick .ut-bar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 6px}" +
      ".upick .ut-bar .pen{padding:3px 12px;font-size:.88rem}" +
      ".upick .ut-bar .ut-sp{flex:1 1 12px}" +
      ".ut{max-height:min(62vh,640px);overflow-y:auto;overscroll-behavior:contain;border:1.5px solid var(--line);border-radius:12px;background:var(--paper);padding:4px 0}" +
      ".ut-r{display:flex;align-items:center;gap:6px;min-height:44px;padding:2px 12px 2px calc(8px + var(--ut-d,0) * 30px);border-radius:8px;margin:0 4px}" +
      ".ut-r:hover{background:var(--paper2)}" +
      ".ut-tw{flex:none;width:32px;height:32px;border:0;background:none;color:var(--ink);cursor:pointer;border-radius:8px;display:grid;place-items:center;padding:0}" +
      ".ut-tw:hover{background:var(--line)}.ut-tw:focus-visible,.ut-r input:focus-visible{outline:2px solid var(--p1);outline-offset:2px}" +
      ".ut-tw svg{width:16px;height:16px;transition:transform .15s}.ut-tw[aria-expanded=true] svg{transform:rotate(90deg)}" +
      ".ut-tw[disabled]{visibility:hidden}" +
      ".ut-r label{display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer;padding:6px 0;line-height:1.35}" +
      ".ut-r input{flex:none;width:20px;height:20px;margin:0;accent-color:var(--p1);cursor:pointer}" +
      ".ut-t{min-width:0;overflow-wrap:anywhere}.ut-c{color:var(--soft);font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:400;margin-left:.55em}" +
      ".ut-n[data-lv=ed]>.ut-r .ut-t,.ut-n[data-lv=sem]>.ut-r .ut-t{font-weight:700}" +
      ".ut-n[data-lv=ch]>.ut-r .ut-t b{font-weight:400;color:var(--p1);margin-right:.5em}" +
      ".ut-now{font-size:.8rem;color:var(--soft);border:1px solid var(--line);border-radius:999px;padding:0 8px;margin-left:8px;white-space:nowrap;font-weight:400}" +
      ".ut-k[hidden]{display:none}.upick .ut-note{font-size:.85rem;color:var(--soft);margin:6px 2px 0}.upick .ut-note.warn{color:var(--p1)}" +
      "@media(max-width:560px){.ut-r{padding-left:calc(2px + var(--ut-d,0) * 18px);padding-right:6px;gap:2px}.ut-r label{gap:8px}}" +
      "@media(prefers-reduced-motion:reduce){.ut-tw svg{transition:none}}";
    var el = document.createElement("style"); el.textContent = css; document.head.appendChild(el);
  }

  var ARROW = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2.5 11 8l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function isSci() { var M = NB.member; return !!(M && M.subj === "sci"); }
  function byId(id) {
    if (NB.ed && NB.ed.byId) return NB.ed.byId(id);
    var f = NB.flat || []; for (var i = 0; i < f.length; i++) if (f[i].id === id) return f[i];
    return null;
  }
  function cmp(a, b) { return NB.ed && NB.ed.cmp ? NB.ed.cmp(a, b) : (a < b ? -1 : a > b ? 1 : 0); }
  function edOf(id) { return NB.ed && NB.ed.edOf ? NB.ed.edOf(id) || "" : ""; }
  function edName(k) { return k ? (NB.ed && NB.ed.name ? NB.ed.name(k) : k) : "通用目錄"; }
  function curEd() { return NB.ed && NB.ed.on && NB.ed.on() ? NB.ed.cur() : ""; }
  /* 冊的代號：6uk-1.3 → 6uk；理化 v3-4.2 → v3。年級：數學第 1 個字，理化第 2 個字 */
  function semKey(id) { return String(id).replace(/-.*$/, ""); }
  function gradeOf(k) { return String(k).charAt(isSci() ? 1 : 0); }
  function chLabel(c) {
    if (!c) return "";
    if (c.no === "跨科" || c.cross) return "跨科";
    var n = +c.no; return "第" + (CN[n - 1] || c.no) + "章";
  }

  NB.utree = function (o) {
    style(); o = o || {};
    var counts = o.counts || {}, mine = String(o.mine == null ? "" : o.mine);
    var el = h('<details class="upick"><summary>自選單元（<b class="cnt">0</b> 個）</summary>' +
      '<div class="ut-bar"><button type="button" class="pen" data-a="all">全選</button><button type="button" class="pen" data-a="none">全不選</button>' +
      '<button type="button" class="pen" data-a="mine">' + (isSci() ? "只選我的冊別" : "只選我的年級") + '</button><span class="ut-sp"></span>' +
      '<button type="button" class="pen" data-a="open">全部展開</button><button type="button" class="pen" data-a="shut">全部收合</button></div>' +
      '<div class="ut" role="tree"></div><p class="ut-note"></p></details>');
    var box = el.querySelector(".ut"), note = el.querySelector(".ut-note"), leaves = [], nodes = [];

    /* ---- 整理成 版本 → 冊 → 章 → 節 ---- */
    var eds = {}, seen = {};
    (o.ids || []).forEach(function (id) {
      if (seen[id]) return; seen[id] = 1;
      var u = byId(id); if (!u) return;
      var e = isSci() ? "" : edOf(id), E = eds[e] = eds[e] || { sems: {} }, sk = semKey(id);
      var S = E.sems[sk] = E.sems[sk] || { label: u.sem, chs: {}, first: id };
      var ck = u.ch ? String(u.ch.no) : "?", C = S.chs[ck] = S.chs[ck] || { ch: u.ch, secs: [], first: id };
      C.secs.push({ id: id, u: u });
    });
    var cur = curEd(), order = Object.keys(eds).sort(function (a, b) {
      var K = (NB.ed && NB.ed.KEYS) || [], ia = a === cur ? -1 : a ? K.indexOf(a) : 99, ib = b === cur ? -1 : b ? K.indexOf(b) : 99; return ia - ib;
    });
    var multi = order.length > 1;

    /* ---- 一個節點：箭頭＋方框＋名稱＋(題數) ---- */
    function node(lv, depth, html, kids) {
      var n = h('<div class="ut-n" data-lv="' + lv + '" role="treeitem"><div class="ut-r" style="--ut-d:' + depth + '">' +
        '<button type="button" class="ut-tw" aria-expanded="false" aria-label="展開或收合"' + (kids ? "" : " disabled") + ">" + ARROW + "</button>" +
        '<label><input type="checkbox"><span class="ut-t">' + html + '<span class="ut-c"></span></span></label></div>' + (kids ? '<div class="ut-k" role="group" hidden></div>' : "") + "</div>");
      var N = { el: n, cb: n.querySelector("input"), tw: n.querySelector(".ut-tw"), kids: n.querySelector(".ut-k"), cnt: n.querySelector(".ut-c"), sub: [], leaves: [], up: null, lv: lv };
      nodes.push(N); return N;
    }
    function add(P, N) { N.up = P; P.sub.push(N); P.kids.appendChild(N.el); }
    function open(N, on) { if (!N.kids) return; N.kids.hidden = !on; N.tw.setAttribute("aria-expanded", on ? "true" : "false"); }

    var tops = [];
    order.forEach(function (e) {
      var E = eds[e], EN = null, d0 = 0;
      if (multi) {
        EN = node("ed", 0, esc(edName(e)) + (e && e === cur ? '<span class="ut-now">目前的版本</span>' : ""), true);
        box.appendChild(EN.el); tops.push(EN); d0 = 1;
      }
      Object.keys(E.sems).sort(function (a, b) { return cmp(E.sems[a].first, E.sems[b].first); }).forEach(function (sk) {
        var S = E.sems[sk], SN = node("sem", d0, esc(S.label), true); SN.key = sk;
        if (EN) add(EN, SN); else { box.appendChild(SN.el); tops.push(SN); }
        Object.keys(S.chs).sort(function (a, b) { return cmp(S.chs[a].first, S.chs[b].first); }).forEach(function (ck) {
          var C = S.chs[ck], lab = chLabel(C.ch), CN2 = node("ch", d0 + 1, (lab ? "<b>" + esc(lab) + "</b>" : "") + esc(C.ch ? C.ch.name : ""), true);
          add(SN, CN2);
          C.secs.sort(function (a, b) { return cmp(a.id, b.id); }).forEach(function (x) {
            var L = node("sec", d0 + 2, esc(x.u.num + " " + x.u.title), false);
            L.id = x.id; L.cb.value = x.id; L.n = +counts[x.id] || 0; L.sem = sk; add(CN2, L); leaves.push(L);
          });
        });
        /* 預設展開：我的年級那一冊（只有一冊時也展開） */
        if (mine && gradeOf(sk) === mine && (!EN || e === cur || !cur)) open(SN, true);
      });
      if (EN && (e === cur || (!cur && order[0] === e))) open(EN, true);
    });
    if (!leaves.length) box.appendChild(h('<p class="meta" style="margin:10px 14px">' + (isSci() ? "國中理化" : "這一科") + "的題庫還在準備中，題目上線後這裡就會出現可以選的單元。</p>"));
    var sems = nodes.filter(function (N) { return N.lv === "sem"; });
    if (sems.length === 1) open(sems[0], true);
    if (leaves.length && !sems.some(function (N) { return N.kids && !N.kids.hidden; }) && !multi) open(sems[0], true);

    /* 每個上層節點底下有哪些節（算題數、判斷全選／半選用） */
    nodes.forEach(function (N) { if (N.lv === "sec") for (var P = N.up; P; P = P.up) P.leaves.push(N); });
    function shown(L) { return !L.hide; }
    function sync() {
      nodes.forEach(function (N) {
        if (N.lv === "sec") return;
        var vs = N.leaves.filter(shown), on = vs.filter(function (L) { return L.cb.checked; }).length, q = 0;
        vs.forEach(function (L) { q += L.n; });
        N.cb.checked = vs.length > 0 && on === vs.length; N.cb.indeterminate = on > 0 && on < vs.length;
        N.cnt.textContent = q ? "(" + q + ")" : ""; N.el.hidden = !vs.length;
      });
      leaves.forEach(function (L) { L.cnt.textContent = L.n ? "(" + L.n + ")" : ""; L.el.hidden = !!L.hide; });
      var k = get().length; el.querySelector(".cnt").textContent = k;
      var auto = leaves.some(function (L) { return shown(L) && !L.n; }), over = k > MAX;
      note.className = "ut-note" + (over ? " warn" : "");
      note.textContent = over ? "一次最多 " + MAX + " 個單元，現在勾了 " + k + " 個，超過的部分不會出題。請少勾一些。"
        : leaves.length ? "括號裡是題庫的題數" + (auto ? "；沒有數字的單元由系統自動出題。" : "。") : "";
    }
    function get() { return leaves.filter(function (L) { return L.cb.checked && shown(L); }).map(function (L) { return L.id; }); }
    function fire() { sync(); el.dispatchEvent(new Event("change", { bubbles: true })); }

    box.addEventListener("click", function (e) {
      var t = e.target.closest(".ut-tw"); if (!t) return;
      var N = nodes.filter(function (x) { return x.tw === t; })[0]; if (N) open(N, N.kids.hidden);
    });
    /* 勾上層＝底下看得到的節全部跟著勾；勾單一節只要重算上層的狀態 */
    box.addEventListener("change", function (e) {
      var N = nodes.filter(function (x) { return x.cb === e.target; })[0]; if (!N) return;
      if (N.lv !== "sec") { var v = N.cb.checked; N.leaves.filter(shown).forEach(function (L) { L.cb.checked = v; }); if (v) open(N, true); }
      sync();
    });
    el.querySelector(".ut-bar").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var a = b.dataset.a;
      if (a === "open" || a === "shut") { nodes.forEach(function (N) { open(N, a === "open"); }); return; }
      /* 有分版本時，「全選／只選我的年級」只動目前的版本（不然三個版本同一節會各勾一次） */
      var scope = leaves.filter(function (L) { if (!shown(L)) return false; if (!multi || a === "none") return true; var top = L.up.up.up; return !cur ? top === tops[0] : edOf(L.id) === cur; });
      if (a === "none") leaves.forEach(function (L) { L.cb.checked = false; });
      else { leaves.forEach(function (L) { L.cb.checked = false; }); scope.forEach(function (L) { L.cb.checked = a === "all" || gradeOf(L.sem) === mine; }); }
      fire();
    });

    sync();
    return {
      el: el, get: get,
      visible: function () { return leaves.filter(shown).map(function (L) { return L.id; }); },
      /* 只留某些年級／學期（五步驟出卷第 2 步的篩選）：被藏起來的節不算勾選 */
      filter: function (gr, sem) {
        leaves.forEach(function (L) { L.hide = !!((gr && gr.length && gr.indexOf(gradeOf(L.sem)) < 0) || (!isSci() && sem && L.sem.charAt(1) !== sem)); });
        sync();
      },
      set: function (ids) { var S = {}; (ids || []).forEach(function (i) { S[i] = 1; }); leaves.forEach(function (L) { L.cb.checked = !!S[L.id]; }); sync(); }
    };
  };
})();
