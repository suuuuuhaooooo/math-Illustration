/* 考古組卷：在瀏覽器把「每題的小 PDF」排成 A4 考卷（pdf-lib）。
   - 小 PDF 由後端離線用 LaTeX 編好（字型、公式、圖都在裡面），這裡只負責排版、題號、大題標題、浮水印。
   - 中文字不用載入字型：卷頭和大題標題用的字都預先編成「字片」（assets/kg/kit.pdf），直接拼上去。
   - 浮水印只用英數字（Email、日期、卷號），用 PDF 內建的 Helvetica。 */
(function () {
  "use strict";
  var MM = 72 / 25.4, PW = 595.28, PH = 841.89;
  var CN = "一二三四五六七八九十";
  var KIT = null;

  function loadKit(root) {
    if (KIT) return Promise.resolve(KIT);
    return Promise.all([
      fetch(root + "assets/kg/kit.pdf").then(function (r) { if (!r.ok) throw new Error("kit"); return r.arrayBuffer(); }),
      fetch(root + "assets/kg/kit.json").then(function (r) { if (!r.ok) throw new Error("kit"); return r.json(); })
    ]).then(function (a) { KIT = { bytes: a[0], meta: a[1] }; return KIT; });
  }

  /* opt: { root, vol, layout:"1"|"2", kind:"q"|"s", secs:[{title, per:"q"|"a", pts}], items:[{bytes, sec, na}], wm:{email, date, bid} } */
  function assemble(opt) {
    var PDF = window.PDFLib, layout = opt.layout === "2" ? "2" : "1";
    return loadKit(opt.root || "./").then(function (kit) {
      return PDF.PDFDocument.create().then(function (doc) {
        doc.setTitle(opt.title || "考古組卷"); doc.setCreator("數光島筆記本"); doc.setProducer("數光島筆記本");
        /* 用得到的字片：卷頭＋大題標題的字＋題號的字 */
        var M = kit.meta, secTexts = [], need = {};
        var hdr = M.headers[String(opt.vol)] || M.headers["1"]; need[hdr[0]] = 1;
        opt.secs.forEach(function (s, i) {
          var t1 = CN[i] + "、" + s.title, t2 = "（" + (s.per === "a" ? "每答" : "每題") + " " + fmt(s.pts) + " 分，共 " + fmt(s.total) + " 分）";
          secTexts.push([t1, t2]);
          (t1 + t2).split("").forEach(function (c) { if (M.h[c]) need[M.h[c][0]] = 1; });
        });
        for (var d = 0; d <= 9; d++) need[M.n[String(d)][0]] = 1; need[M.n["."][0]] = 1;
        var idx = Object.keys(need).map(Number);
        return doc.embedPdf(kit.bytes, idx).then(function (emb) {
          var G = {}; idx.forEach(function (k, i) { G[k] = emb[i]; });
          return Promise.all(opt.items.map(function (it) { return doc.embedPdf(it.bytes).then(function (e) { return e[0]; }); })).then(function (frs) {
            return doc.embedFont(PDF.StandardFonts.Helvetica).then(function (helv) {
              layoutPages(doc, PDF, kit.meta, G, hdr, secTexts, frs, opt, layout, helv);
              return doc.save();
            });
          });
        });
      });
    });
  }

  function fmt(x) { return (Math.round(x * 10) / 10).toString(); }

  function layoutPages(doc, PDF, M, G, hdr, secTexts, frs, opt, layout, helv) {
    var MARGIN = 15 * MM, TOP = 14 * MM, BOT = 16 * MM, NUMW = 8 * MM;
    var COLW = (layout === "1" ? 180 : 87) * MM, cols = layout === "1" ? [MARGIN] : [MARGIN, MARGIN + COLW + 6 * MM];
    var GAP = (opt.kind === "q" ? 3.2 : 5) * MM, BASE_FIX = 14 - 9.8;   /* 小 PDF 第一行基線固定在框頂下 14pt（texlib.FIRST_BASE），題號字片的基線在字片頂下 9.8pt */
    var st = { page: null, col: 0, y: 0, top: 0, pages: [] };

    function newPage(first) {
      var p = doc.addPage([PW, PH]); st.page = p; st.col = 0; st.y = PH - TOP; st.top = st.y;
      st.pages.push({ p: p, top: st.y }); return p;
    }
    function text(set, s, x, yTop) { /* 用字片拼一串字；回傳寬度 */
      var w = 0;
      s.split("").forEach(function (c) {
        var g = M[set][c]; if (!g) return;
        st.page.drawPage(G[g[0]], { x: x + w, y: yTop - g[2] }); w += g[1];
      });
      return w;
    }
    function textW(set, s) { return s.split("").reduce(function (a, c) { var g = M[set][c]; return a + (g ? g[1] : 0); }, 0); }
    function nextCol() { if (st.col + 1 < cols.length) { st.col++; st.y = st.top; } else { newPage(); } }

    newPage(true);
    /* 卷頭 */
    var H = G[hdr[0]];
    st.page.drawPage(H, { x: MARGIN, y: st.y - hdr[2] });
    st.y -= hdr[2] + 4 * MM; st.top = st.y; st.pages[0].top = st.y;

    var n = 0, si = -1;
    frs.forEach(function (fr, i) {
      var it = opt.items[i];
      if (it.sec !== si) { /* 新的大題：標題不要孤零零留在欄底 */
        si = it.sec; var t = secTexts[si], th = M.h["一"][2];
        if (n) st.y -= 2 * MM;
        if (st.y - th - fr.height - 2 * MM < BOT) nextCol();
        var x = cols[st.col], w1 = text("h", t[0], x, st.y);
        text("h", t[1], x + w1 + 2 * MM, st.y);
        st.y -= th + 1.8 * MM;
      }
      if (st.y - fr.height < BOT) nextCol();
      n++;
      var label = n + ".", x0 = cols[st.col], lw = textW("n", label);
      text("n", label, x0 + NUMW - 1.5 * MM - lw, st.y - BASE_FIX);
      st.page.drawPage(fr, { x: x0 + NUMW, y: st.y - fr.height });
      st.y -= fr.height + GAP;
    });

    /* 雙欄中線、浮水印、頁碼 */
    var wm = opt.wm || {}, mark = [wm.email, wm.date, wm.bid ? "#" + wm.bid : ""].filter(Boolean).join("  ·  ");
    var total = st.pages.length;
    st.pages.forEach(function (o, i) {
      var p = o.p;
      if (layout === "2") p.drawLine({ start: { x: MARGIN + COLW + 3 * MM, y: o.top }, end: { x: MARGIN + COLW + 3 * MM, y: BOT }, thickness: 0.3, color: PDF.rgb(0.65, 0.65, 0.65) });
      if (mark) {
        [0.22, 0.5, 0.78].forEach(function (f) {
          var w = helv.widthOfTextAtSize(mark, 13);
          p.drawText(mark, { x: PW / 2 - w / 2 * Math.cos(Math.PI / 6), y: PH * (1 - f) - w / 2 * Math.sin(Math.PI / 6), size: 13, font: helv, color: PDF.rgb(0.5, 0.5, 0.5), opacity: 0.12, rotate: PDF.degrees(30) });
        });
        var foot = mark + "    " + (i + 1) + " / " + total;
        p.drawText(foot, { x: PW / 2 - helv.widthOfTextAtSize(foot, 6.5) / 2, y: 8 * MM, size: 6.5, font: helv, color: PDF.rgb(0.45, 0.45, 0.45) });
      }
    });
  }

  window.KGPDF = { assemble: assemble, loadKit: loadKit };
})();
