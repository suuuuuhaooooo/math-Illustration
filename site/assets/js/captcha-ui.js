/* 「不是機器人」驗證的小元件（組卷用；回報視窗另有一份同樣的畫法）。
   兩層：一題隨機題型（一定有，難度看後台 CAPTCHA_LEVEL）＋ Cloudflare Turnstile（後台有設定才出現）。
   用法：var c = NB.captcha.mount(容器, function () { return api("GET", "/api/kg/challenge"); });
         c.check() → 還沒作答時回傳提示文字；c.data() → 送給伺服器的 captcha；c.reload() → 換新題目 */
(function () {
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var uid = 0;
  function mount(box, fetchQ) {
    var cap = {}, tsTok = "", tsId = null, n = ++uid, qb, tb;
    box.innerHTML = '<div class="kgcap-q"><span class="meta">驗證載入中…</span></div><div class="kgcap-ts" id="kgcap-ts' + n + '" style="margin-top:8px"></div>';
    qb = box.firstChild; tb = box.lastChild;
    function picked() { var r = box.querySelector('input[name="kgcap' + n + '"]:checked'); return r ? r.value : ""; }
    function ans() { var i = box.querySelector(".kgcap-ans"); return i ? i.value.trim() : ""; }
    function load() {
      return fetchQ().then(function (c) {
        cap = c || {};
        if (cap.mode === "pick") {
          qb.innerHTML = '<div class="meta">防止機器人，' + esc(cap.lead || "請選一選：") + '</div><div class="rpq rpzyq">' + esc(cap.q).replace(/「(.+?)」/, '「<span class="nowrap">$1</span>」') + '</div><div class="rpopts">' +
            cap.opts.map(function (o) { return '<label class="rpopt"><input type="radio" name="kgcap' + n + '" value="' + esc(o) + '"><span>' + esc(o) + "</span></label>"; }).join("") +
            '</div><button type="button" class="pen kgcap-new" style="font-size:.85em">換一題</button>';
        } else {
          qb.innerHTML = '<label class="meta">防止機器人，' + esc(cap.lead || "請算算看：") + '<b class="rpq">' + esc(cap.q) + '</b> <input class="kgcap-ans" type="text" inputmode="numeric" maxlength="4" autocomplete="off"></label> <button type="button" class="pen kgcap-new" style="font-size:.85em">換一題</button>';
        }
        qb.querySelector(".kgcap-new").onclick = function () { load(); };
        if (cap.site && tsId == null) {
          var go = function () { tsId = window.turnstile.render("#kgcap-ts" + n, { sitekey: cap.site, language: "zh-tw", theme: "auto", callback: function (t) { tsTok = t; }, "expired-callback": function () { tsTok = ""; }, "error-callback": function () { tsTok = ""; } }); };
          if (window.turnstile) go(); else { var sc = document.createElement("script"); sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; sc.async = true; sc.onload = go; document.head.appendChild(sc); }
        }
      }, function () { qb.innerHTML = '<span class="meta">驗證載入失敗，請重新整理頁面。</span>'; });
    }
    load();
    return {
      check: function () {
        if (!cap.t) return "驗證還沒載入好，請稍等一下。";
        if (cap.mode === "pick" && !picked()) return "請先回答下面的驗證題。";
        if (cap.mode !== "pick" && !ans()) return "請先回答下面的驗證題。";
        if (cap.site && !tsTok) return "請先完成下面 Cloudflare 的「我不是機器人」驗證。";
        return "";
      },
      data: function () { return { t: cap.t, a: cap.mode === "pick" ? picked() : ans(), token: tsTok }; },
      /* 送出後呼叫：題目一律換新；Turnstile 的通行證只能用一次，伺服器用過（除了題目答錯那種）就要重驗 */
      after: function (code) {
        load();
        if (code !== "captcha" && window.turnstile && tsId != null) { tsTok = ""; window.turnstile.reset(tsId); }
      }
    };
  }
  window.NB = window.NB || {}; NB.captcha = { mount: mount };
})();
