/* 考古組卷：版本單元目錄（讀 catalog.js＝康軒／通用、editions.js＝翰林、南一，和數光島同一套代號）
   KGU.vol(v)      → { k:[章…], h:[章…], n:[章…] }，章＝{ no, name, secs:[{ u:"1un-8.2", t:"熟練10以內的減法心算" }] }
   KGU.name(u)     → "南一・第8單元 減一減與加減應用・8.2 熟練10以內的減法心算"
   KGU.ED          → { k:"康軒", h:"翰林", n:"南一" } */
(function () {
  "use strict";
  var SEM = ["一上", "一下", "二上", "二下", "三上", "三下", "四上", "四下", "五上", "五下", "六上", "六下"];
  var ED = { k: "康軒", h: "翰林", n: "南一" }, BY = null, IDX = {};
  function build() {
    if (BY) return BY; BY = {};
    var src = { k: window.CATALOG || [], h: (window.EDITIONS && EDITIONS.han && EDITIONS.han.cat) || [], n: (window.EDITIONS && EDITIONS.nan && EDITIONS.nan.cat) || [] };
    Object.keys(src).forEach(function (ed) {
      src[ed].forEach(function (S) {
        var v = SEM.indexOf(S.sem) + 1; if (!v) return;
        var n = S.start === undefined ? 1 : S.start, id = String(S.id).replace(/[khn]$/, "") + ed;
        (BY[v] = BY[v] || {})[ed] = S.ch.map(function (row) {
          var a = row.split("|"), no = n++, c = { no: no, name: a[0], secs: [] };
          a.slice(1).forEach(function (t, j) { var u = id + "-" + no + "." + (j + 1); c.secs.push({ u: u, t: t }); IDX[u] = ED[ed] + "・第" + no + "單元 " + a[0] + "・" + no + "." + (j + 1) + " " + t; });
          return c;
        });
      });
    });
    return BY;
  }
  var esc = function (x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  /* 題目預覽：LaTeX 片段 → HTML（$…$ 交給 KaTeX；圖用 figs[i]：網址或 {key} 物件，由呼叫端決定） */
  function tex(s, figs, figHtml) {
    var out = "";
    String(s || "").split(/(\$[^$]+\$)/).forEach(function (p) {
      if (/^\$[^$]+\$$/.test(p)) { try { out += window.katex ? katex.renderToString(p.slice(1, -1), { throwOnError: false }) : esc(p); } catch (e) { out += esc(p); } return; }
      out += esc(p).replace(/\\fig\{(\d+)\}\{([\d.]+)\}/g, function (m, i, w) { var f = (figs || [])[+i - 1]; return f ? (figHtml ? figHtml(f, +w) : '<img src="' + esc(f) + '" style="width:' + Math.min(+w * 3.2, 520) + 'px;max-width:100%">') : "[圖" + i + "]"; })
        .replace(/\\\\(\[[^\]]*\])?/g, "<br>").replace(/\\blank/g, '<span class="blank"></span>').replace(/\\fbox\{\\phantom\{0\}\}/g, "□")
        .replace(/\\underline\{\\hspace\{[^}]*\}\}/g, "＿＿＿＿").replace(/\\(qquad|quad)/g, "　").replace(/\\textbf\{([^}]*)\}/g, "<b>$1</b>");
    });
    return out;
  }
  window.KGU = {
    tex: tex, esc: esc,
    ED: ED,
    vol: function (v) { return build()[v] || {}; },
    name: function (u) { build(); return IDX[u] || u; }
  };
})();
