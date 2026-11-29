/* 問題回報：右下角按鈕 → 選類型、寫說明、可附截圖 → 存進後台，並寄信給管理員。
   只有登入的人看得到按鈕（防濫用）。會自動附上頁面、裝置、最近的程式錯誤，不含密碼或其他個資。 */
(function () {
  "use strict";
  var errs = [];
  window.addEventListener("error", function (e) { errs.push(String(e.message || "error").slice(0, 160) + (e.filename ? " @" + String(e.filename).split("/").pop() + ":" + (e.lineno || 0) : "")); if (errs.length > 5) errs.shift(); });
  window.addEventListener("unhandledrejection", function (e) { errs.push("promise: " + String(e.reason && (e.reason.message || e.reason.code) || e.reason).slice(0, 160)); if (errs.length > 5) errs.shift(); });
  var CATS = ["題目或答案有誤", "注音標錯（破音字）", "畫面或功能壞掉", "登入或權限問題", "建議", "其他"];
  function el(t, c, h) { var e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  /* 圖片縮到最長 1280px、轉成 JPEG，確保每張不超過約 400KB（手機截圖原檔常常好幾 MB） */
  function shrink(file) {
    return new Promise(function (ok, no) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        var q = .75, d; do { d = c.toDataURL("image/jpeg", q); q -= .1; } while (d.length > 520000 && q > .2);
        if (d.length > 560000) return no(new Error("big"));
        ok({ name: (file.name || "截圖").replace(/\.[^.]+$/, "") + ".jpg", mime: "image/jpeg", data: d.split(",")[1] });
      };
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error("img")); }; img.src = u;
    });
  }
  /* 從見微理畫（國中理化網站）按「回報問題」過來：網址帶 rp=1&from=頁面，登入後自動打開回報視窗並記下原本的頁面 */
  var Q = new URLSearchParams(location.search), FROM = Q.get("rp") === "1" ? String(Q.get("from") || "").slice(0, 160) : "";
  function open() {
    if (document.getElementById("rpov")) return;
    var M = window.NB && NB.member, files = [], busy = false;
    var ov = el("div", "rpov"), box = el("div", "rpbox"); ov.id = "rpov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "回報問題");
    box.innerHTML = '<h3>回報問題</h3><p class="meta">遇到錯誤、題目怪怪的、或有想法，都可以告訴管理員。系統會自動附上你目前看的頁面和裝置資訊，方便查原因。</p>' +
      '<label>類型<select id="rp-cat">' + CATS.map(function (c) { return "<option>" + c + "</option>"; }).join("") + "</select></label>" +
      '<label>題目ID（選填；錯題本或列印卷上的小字，多題用逗號分隔）<input id="rp-qid" type="text" maxlength="80" placeholder="例如 5u-9.2-003"></label>' +
      '<div id="rp-zy" hidden class="rpzy"><label>哪一個字的注音錯了？<input id="rp-zych" type="text" maxlength="12" placeholder="例如：還（可以填好幾個字）"></label>' +
      '<label>應該唸成？（注音或用例句說明都可以）<input id="rp-zyok" type="text" maxlength="40" placeholder="例如：ㄏㄞˊ，「還有」的還"></label></div>' +
      '<label>發生了什麼事？（請寫是哪個單元、哪一題、你按了什麼）<textarea id="rp-msg" rows="5" maxlength="2000" placeholder="例如：三上 2-1 的第 3 題，我選的答案是對的但顯示錯"></textarea></label>' +
      '<div class="rpfiles"><label class="pen rpadd">附上截圖（最多 3 張）<input type="file" accept="image/*" multiple hidden id="rp-file"></label><span id="rp-names" class="meta"></span></div>' +
      '<div class="rpcap" id="rp-cap"><span class="meta">驗證載入中…</span></div>' +
      '<div class="fb" id="rp-fb" role="status"></div><div class="ctl"><button class="pen go" id="rp-send">送出</button><button class="pen" id="rp-x">取消</button></div>';
    ov.appendChild(box); document.body.appendChild(ov);
    var $ = function (i) { return box.querySelector("#" + i); }, fb = $("rp-fb");
    function say(t, ok) { fb.className = "fb " + (ok ? "ok" : "no"); fb.textContent = t; }
    function close() { document.removeEventListener("keydown", key); ov.remove(); }
    function key(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", key); ov.addEventListener("mousedown", function (e) { if (e.target === ov && !busy) close(); });
    $("rp-x").onclick = close; $("rp-msg").focus();
    /* 選「注音標錯」時多兩格：哪個字、應該唸什麼，送出時併進內容，管理員一眼就知道要改哪裡 */
    $("rp-cat").onchange = function () { $("rp-zy").hidden = this.value !== "注音標錯（破音字）"; };
    /* 不是機器人驗證：一題隨機題型（注音、算術、找規律…，難度看後台 CAPTCHA_LEVEL）＋ Turnstile（有設定時）；防止回報被灌爆 */
    var cap = { mode: "" }, tsId = null;
    /* 兩層：注音題或算術題（一定有）＋Cloudflare Turnstile（後台有設定才出現）。換一題只換上面那題，Turnstile 不用重做 */
    var tsTok = "";
    function loadCap() {
      if (!M || !M.api) { $("rp-cap").innerHTML = ""; return; }
      M.api("GET", "/api/report/challenge").then(function (c) {
        cap = c; var box2 = $("rp-cap"); if (!box2) return;
        if (!$("rp-capq")) box2.innerHTML = '<div id="rp-capq"></div><div id="rp-ts" style="margin-top:8px"></div>';
        var qb = $("rp-capq");
        if (c.mode === "pick") {
          qb.innerHTML = '<div class="meta">我不是機器人，' + esc(c.lead || "請選一選：") + '</div><div class="rpq rpzyq">' + esc(c.q).replace(/「(.+?)」/, '「<span class="nowrap">$1</span>」') + '</div><div class="rpopts">' +
            c.opts.map(function (o) { return '<label class="rpopt"><input type="radio" name="rp-pick" value="' + esc(o) + '"><span>' + esc(o) + "</span></label>"; }).join("") +
            '</div><button type="button" class="pen" id="rp-new" style="font-size:.85em">換一題</button>';
        } else {
          qb.innerHTML = '<label>我不是機器人，' + esc(c.lead || "請算算看：") + '<b class="rpq">' + esc(c.q) + '</b> <input id="rp-ans" type="text" inputmode="numeric" maxlength="4" autocomplete="off" style="width:5em"></label> <button type="button" class="pen" id="rp-new" style="font-size:.85em">換一題</button>';
        }
        $("rp-new").onclick = loadCap;
        if (c.site && tsId == null) {
          var go = function () { tsId = window.turnstile.render("#rp-ts", { sitekey: c.site, language: "zh-tw", theme: "auto", callback: function (t) { tsTok = t; }, "expired-callback": function () { tsTok = ""; }, "error-callback": function () { tsTok = ""; } }); };
          if (window.turnstile) go(); else { var sc = document.createElement("script"); sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; sc.async = true; sc.onload = go; document.head.appendChild(sc); }
        }
      }, function () { $("rp-cap").innerHTML = '<span class="meta">驗證載入失敗，請關掉視窗再開一次。</span>'; });
    }
    loadCap();
    function picked() { var r = box.querySelector('input[name="rp-pick"]:checked'); return r ? r.value : ""; }
    function capData() { return { t: cap.t, a: cap.mode === "pick" ? picked() : (($("rp-ans") || {}).value || ""), token: tsTok }; }
    function names() { $("rp-names").textContent = files.map(function (f) { return f.name; }).join("、"); }
    $("rp-file").onchange = function () {
      var list = Array.prototype.slice.call(this.files).slice(0, 3 - files.length); this.value = "";
      Promise.all(list.map(function (f) { return shrink(f).catch(function () { return null; }); })).then(function (r) {
        r.forEach(function (x) { if (x) files.push(x); }); if (r.some(function (x) { return !x; })) say("有一張圖片太大或無法讀取，已略過。", 0); names();
      });
    };
    $("rp-send").onclick = function () {
      var msg = $("rp-msg").value.trim(); if (busy) return;
      if ($("rp-cat").value === "注音標錯（破音字）") {
        var zc = $("rp-zych").value.trim(), zo = $("rp-zyok").value.trim();
        if (!zc) return say("請填是哪一個字的注音錯了。", 0);
        msg = "【注音】字：" + zc + (zo ? "　應唸：" + zo : "") + (msg ? "\n" + msg : "");
      }
      if (msg.length < 5) return say("請至少寫幾個字說明問題。", 0);
      if (!M || !M.api) return say("請先登入再回報。", 0);
      if (cap.site && !tsTok) return say("請先完成下面 Cloudflare 的「我不是機器人」驗證。", 0);
      if (cap.mode === "math" && !String(($("rp-ans") || {}).value || "").trim()) return say("請先回答上面的驗證題。", 0);
      if (cap.mode === "pick" && !picked()) return say("請先回答上面的驗證題。", 0);
      busy = true; $("rp-send").disabled = true; say("送出中…", 1);
      M.api("POST", "/api/report", { cat: $("rp-cat").value, msg: msg, qid: $("rp-qid").value.trim(), files: files, captcha: capData(), ctx: { page: (FROM ? "見微理畫 " + FROM + "（經由 " : "") + location.pathname.split("/").pop() + location.hash + (FROM ? "）" : ""), ua: navigator.userAgent, screen: innerWidth + "x" + innerHeight, errs: errs } }).then(function (r) {
        box.innerHTML = '<h3>已送出</h3><p>謝謝你的回報（編號 ' + esc(r.id) + '）。老師看到後會處理。</p><div class="ctl"><button class="pen go" id="rp-ok">關閉</button></div>'; box.querySelector("#rp-ok").onclick = close;
      }, function (e) {
        busy = false; $("rp-send").disabled = false;
        var T = {
          captcha_ts: "Cloudflare 的「我不是機器人」驗證沒有通過或已過期，請再驗證一次。",
          captcha: "驗證題答錯了（或放太久過期），已換一題，請再試一次。",
          rate_limited: "今天已經回報 " + ((e.extra && e.extra.max) || (e.max) || 5) + " 次了，明天再試，或直接告訴管理員。",
          too_fast: "送得太快了，請等一分鐘再送下一則。", dup_report: "這則內容今天已經送過了，管理員會處理，不用重複送。",
          reports_full: "今天全站的回報已經達到上限，暫停收件，明天再試。", files_full: "今天全站的截圖附件已經達到上限，請先不要附圖再送一次。",
          too_big: "附件太大，請少附幾張圖。", nologin: "請先登入再回報。"
        };
        say(T[e.code] || "送出失敗（" + (e.code || "net") + "），請稍後再試。", 0);
        if (e.code === "captcha" || e.code === "captcha_ts") loadCap();   /* 題目是一次性的，送過就換新的 */
        /* Turnstile 的通行證只能用一次：題目答錯時伺服器還沒用到它，可以留著；其他情況都已經用掉，要重驗 */
        if (e.code !== "captcha" && window.turnstile && tsId != null) { tsTok = ""; window.turnstile.reset(tsId); }
      });
    };
  }
  function mount() {
    var b = el("button", "rpbtn nozy noprint", "回報問題"); b.type = "button"; b.hidden = true; b.setAttribute("aria-label", "回報問題"); b.onclick = open; document.body.appendChild(b);
    var auto = !!FROM; setInterval(function () { var on = !!(window.NB && NB.member && NB.member.U); if (b.hidden === on) b.hidden = !on; if (on && auto) { auto = false; open(); var m = document.getElementById("rp-msg"); if (m && !m.value) m.value = "（我在見微理畫的「" + FROM + "」遇到的問題）\n"; } }, 1200);
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
  window.NB = window.NB || {}; NB.report = { open: open };
})();
