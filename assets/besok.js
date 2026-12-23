/* Halkvakt besöksräknare: en rad per sidvisning, utan kakor, IP eller användar-id.
   Skickar bara sidans sökväg, varifrån besökaren kom (domänen), en eventuell ?r=-kod och mobil/dator.
   Servern räknar en anonym dagsbesökare (hash med dagligt salt som slängs, IP:n sparas aldrig).

   28/10: klick på App Store- och Play-länkar räknas som "appklick".
   18/11 (Halkvakt DECISIONS #900, dataskyddet): skriptet läser och skriver ingenting i besökarens webbläsare. Markeringen
   för våra egna enheter (?oss=1) är borttagen, så våra egna besök räknas med.
   22/12 (Halkvakt DECISIONS #1174, Bengt: våra besök ska inte räknas): en visning av /oss.html (adminen laddar den dold när någon
   har loggat in) och varje visning i Claude-appens webbläsare skickas märkt som vår, och databasen märker då samma dagsbesökares
   alla visningar det dygnet (sql/210). Inget läses eller skrivs i webbläsaren. */
(function () {
  try {
    if (location.hostname !== "halkvakt.se" || navigator.webdriver) return;
    var q = new URLSearchParams(location.search);
    var ref = "";
    if (document.referrer) {
      var h = new URL(document.referrer).hostname;
      ref = h === location.hostname ? "(intern)" : h;
    }
    var kod = q.get("r") || q.get("utm_source") || "";
    var mobil = /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "m" : "d";
    var url = "https://xmpfztykhyvhmrzsnjrc.supabase.co/functions/v1/besok";
    function skicka(o) {
      var d = JSON.stringify(o);
      if (!(navigator.sendBeacon && navigator.sendBeacon(url, d))) {
        fetch(url, { method: "POST", body: d, keepalive: true, mode: "no-cors" });
      }
    }
    var bas = { p: location.pathname, r: ref, k: kod, m: mobil };
    if (location.pathname === "/oss.html" || /\bClaude\//.test(navigator.userAgent)) bas.o = 1;
    skicka(bas);

    // Klick till App Store eller Play (även länkar som läggs in senare på sidan).
    document.addEventListener("click", function (e) {
      try {
        var a = e.target && e.target.closest && e.target.closest("a[href]");
        if (!a) return;
        var g = /apps\.apple\.com/.test(a.href) ? "ios" : /play\.google\.com/.test(a.href) ? "android" : "";
        if (!g) return;
        // 8/12: knappens spårkod följer med klicket (ct= i App Store-länken, data-ct på Play), efter sidans egen kod.
        var ct = a.getAttribute("data-ct") || (a.href.match(/[?&]ct=([^&]+)/) || [])[1] || "";
        var o = { p: location.pathname, r: ref, k: ct ? (kod ? kod + "|" : "") + ct : kod, m: mobil, t: "k", g: g };
        skicka(o);
      } catch (x) {}
    }, true);
  } catch (e) {}
})();

/* 8/12 (Halkvakt DECISIONS #1077): rätt butik för rätt telefon, och listen längst ned på mobilen.
   - .appval: HTML:en bär App Store som stor knapp och Google Play som liten länk. På Android byts de, så att besökaren
     får sin egen butik först. Utan skript står App Store kvar, och länken till Google Play finns alltid.
   - Listen: på läns-, väg- och ortssidorna, på en smal skärm, glider en list upp när svaret har rullat ur bild. En knapp,
     besökarens butik, och ett kryss. Den ligger ovanpå sidan och knuffar inget. Krysset gäller sidan: sajten sparar
     ingenting i webbläsaren (integritetspolicyn), så listen kan komma igen på nästa sida. */
(function () {
  try {
    var PLAY = "https://play.google.com/store/apps/details?id=se.halkvakt.app";
    var APP = "https://apps.apple.com/se/app/halkvakt/id6806939784";
    var android = /Android/i.test(navigator.userAgent);
    var sida = (location.pathname.split("/")[1] || "start").replace(/\.html$/, "");
    function playUrl(ct) { return PLAY + "&referrer=" + encodeURIComponent("utm_source=halkvakt.se&utm_content=" + ct); }
    if (android) {
      var rutor = document.querySelectorAll(".appval");
      for (var i = 0; i < rutor.length; i++) {
        var k = rutor[i].querySelector(".appval-knapp"), l = rutor[i].querySelector(".appval-annan");
        if (!k || !l) continue;
        var ct = (k.href.match(/[?&]ct=([^&]+)/) || [])[1] || sida;
        k.href = playUrl(ct); k.setAttribute("data-ct", ct); k.setAttribute("data-plattform", "android"); k.textContent = "Hämta i Google Play";
        l.href = APP + "?ct=" + ct; l.textContent = "Har du iPhone? App Store";
      }
    }
    // Knappar i par på mobilen (.per-enhet, t.ex. startsidans gula band): bara besökarens butik som knapp, den andra som
    // en liten länk under. På datorn och i okända webbläsare står båda kvar.
    var ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (ios || android) {
      var par = document.querySelectorAll(".per-enhet");
      for (var j = 0; j < par.length; j++) {
        var egen = par[j].querySelector(android ? 'a[href*="play.google.com"]' : 'a[href*="apps.apple.com"]');
        var annan = par[j].querySelector(android ? 'a[href*="apps.apple.com"]' : 'a[href*="play.google.com"]');
        if (!egen || !annan) continue;
        annan.style.display = "none";
        var lp = document.createElement("p"); lp.className = "per-enhet-annan";
        var la = document.createElement("a"); la.href = annan.href; la.textContent = android ? "Har du iPhone? App Store" : "Har du Android? Google Play";
        lp.appendChild(la); par[j].appendChild(lp);
      }
    }
    var svar = document.querySelector(".dok .svar");
    if (!svar || !("IntersectionObserver" in window)) return;
    var ctL = "lista-" + sida;
    var st = document.createElement("style");
    st.textContent = ".hvlist{position:fixed;left:10px;right:10px;bottom:max(12px,env(safe-area-inset-bottom));z-index:50;display:flex;align-items:center;gap:10px;" +
      "padding:10px 8px 10px 12px;border-radius:18px;background:rgba(15,21,24,.97);border:1px solid #FFC94A;box-shadow:0 12px 30px rgba(0,0,0,.5);" +
      "transform:translateY(150%);transition:transform .45s cubic-bezier(.34,1.56,.64,1);font-family:inherit}" +
      ".hvlist.syns{transform:none}.hvlist .i{flex:none;width:36px;height:36px;border-radius:9px;background:#FFC94A;display:grid;place-items:center}" +
      ".hvlist .i svg{width:20px}.hvlist .t{flex:1;min-width:0;font-size:13px;line-height:1.25;color:#8FA0A9}.hvlist .t b{display:block;font-size:14px;color:#E9EFF2}" +
      ".hvlist a.k{flex:none;background:#FFC94A;color:#080B0D;font-weight:600;font-size:14px;border-radius:14px;padding:10px 14px;text-decoration:none}" +
      ".hvlist button{flex:none;background:none;border:0;color:#8FA0A9;font-size:22px;line-height:1;width:32px;height:40px;cursor:pointer}" +
      "@media (min-width:760px){.hvlist{display:none}}@media (prefers-reduced-motion:reduce){.hvlist{transition:none}}";
    document.head.appendChild(st);
    var bar = document.createElement("div");
    bar.className = "hvlist"; bar.setAttribute("role", "complementary"); bar.setAttribute("aria-label", "Appen Halkvakt");
    bar.innerHTML = '<span class="i"><svg viewBox="3 3 94 83" aria-hidden="true"><path fill-rule="evenodd" fill="#080B0D" d="M55.196 6 L96.196 77 A6 6 0 0 1 91 86 L9 86 A6 6 0 0 1 3.804 77 L44.804 6 A6 6 0 0 1 55.196 6 Z M46.4 32 L53.6 32 L52 58 L48 58 Z M45.6 68 A4.4 4.4 0 1 0 54.4 68 A4.4 4.4 0 1 0 45.6 68 Z"/></svg></span>' +
      '<span class="t"><b>Få väglaget i bilen</b>Gratis · rösten varnar</span><a class="k"></a><button type="button" aria-label="Stäng">×</button>';
    var a = bar.querySelector("a.k");
    a.textContent = "Hämta"; a.href = android ? playUrl(ctL) : APP + "?ct=" + ctL; a.setAttribute("data-ct", ctL);
    a.setAttribute("aria-label", android ? "Hämta Halkvakt i Google Play" : "Hämta Halkvakt i App Store");
    document.body.appendChild(bar);
    var stangd = false, forbi = false, rutaSyns = false;
    function visa() { bar.classList.toggle("syns", !stangd && forbi && !rutaSyns); }
    bar.querySelector("button").addEventListener("click", function () { stangd = true; visa(); });
    // Svaret ovanför skärmen: besökaren har läst det och rullar vidare.
    var svarObs = new IntersectionObserver(function (e) { forbi = !e[0].isIntersecting && e[0].boundingClientRect.top < 0; visa(); });
    svarObs.observe(svar);
    // Medan appens ruta själv syns behövs inte listen.
    var rutor2 = document.querySelectorAll(".appval"), synliga = new Set();
    var rutaObs = new IntersectionObserver(function (e) {
      e.forEach(function (x) { if (x.isIntersecting) synliga.add(x.target); else synliga.delete(x.target); });
      rutaSyns = synliga.size > 0; visa();
    });
    for (var r = 0; r < rutor2.length; r++) rutaObs.observe(rutor2[r]);
  } catch (e) {}
})();

/* 13/11: appknapparna. Halkvakt finns för iPhone och Android, och alla sidor laddar den här filen.
   Regeln: det är alltid två knappar, en till App Store och en till Google Play.
   Varje allmän knapp ("Hämta appen", "Få varningar i appen") byts mot ett par (.apppar). Båda är gula
   (varumärkesguiden: gult = knapp som gör något). Besökarens egen butik står först (Android: Google Play).
   Knappar som redan gäller en butik ("Ladda ner för iPhone/Android") får bara butikens ikon.
   Utsidan ser stilen i assets/hv.css (.apppar). Utan skript står App Store-knappen kvar som förut. */
(function () {
  try {
    var PLAY = "https://play.google.com/store/apps/details?id=se.halkvakt.app";
    var android = /Android/i.test(navigator.userAgent);
    var P = {
      ios: "M16.4 1.4c0 1.1-.4 2.2-1.1 3-.8.9-2 1.5-3.1 1.4-.1-1.1.4-2.3 1.1-3 .8-.8 2.1-1.4 3.1-1.4zM20.5 17.2c-.6 1.2-.8 1.8-1.6 2.9-1 1.5-2.4 3.4-4.2 3.4-1.6 0-2-1-4.1-1s-2.6 1-4.1 1c-1.8 0-3.1-1.7-4.1-3.3C-.3 16-.6 11.1 1.1 8.4c1.2-1.9 3.1-3 4.9-3 1.8 0 3 1 4.5 1s2.4-1 4.5-1c1.6 0 3.3.9 4.5 2.4-4 2.2-3.3 7.8 1 9.4z",
      android: "M3.6 1.3c-.2.2-.3.6-.3 1v19.4c0 .4.1.8.3 1l.1.1L14.6 12v-.2L3.7 1.2l-.1.1zM18.2 15.6l-3.6-3.6v-.2l3.6-3.6h.1l4.3 2.4c1.2.7 1.2 1.8 0 2.5l-4.3 2.4h-.1zM18.3 15.6L14.6 12 3.6 22.9c.4.4 1.1.5 1.8.1l12.9-7.4M18.3 8.4L5.4 1c-.7-.4-1.4-.4-1.8.1L14.6 12l3.7-3.6z"
    };
    function ikon(g) {
      return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="' + P[g] + '"/></svg>';
    }
    function knapp(g, href, gul) {
      var a = document.createElement("a");
      a.className = "knapp";
      a.href = href;
      a.innerHTML = ikon(g) + '<span class="butik-namn">' + (g === "ios" ? "App Store" : "Google Play") + "</span>";
      a.setAttribute("aria-label", "Hämta Halkvakt i " + (g === "ios" ? "App Store för iPhone" : "Google Play för Android"));
      return a;
    }
    var knappar = document.querySelectorAll('a.knapp[href*="apps.apple.com"], a.knapp[href*="play.google.com"]');
    for (var i = 0; i < knappar.length; i++) {
      var a = knappar[i];
      if (a.closest(".apppar") || a.querySelector("svg")) continue;
      var text = a.textContent;
      var g = a.getAttribute("data-plattform") || (/play\.google\.com/.test(a.href) || /Android/.test(text) ? "android" : /iPhone/.test(text) ? "ios" : "");
      if (g) { a.insertAdjacentHTML("afterbegin", ikon(g)); a.classList.add("butik"); continue; }
      var kod = (a.href.match(/[?&]ct=([^&]+)/) || [])[1] || "knapp";
      var playUrl = PLAY + "&referrer=" + encodeURIComponent("utm_source=halkvakt.se&utm_content=" + kod);
      var par = document.createElement("span");
      par.className = "apppar";
      var ios = knapp("ios", a.href, !android), and = knapp("android", playUrl, android);
      if (android) { par.appendChild(and); par.appendChild(ios); } else { par.appendChild(ios); par.appendChild(and); }
      a.parentNode.replaceChild(par, a);
    }
    // Tills sidmotorn skriver det själv: rutan bredvid knapparna ska inte säga bara iPhone.
    var rutor = document.querySelectorAll(".ladda p");
    for (var j = 0; j < rutor.length; j++) {
      if (/Gratis för iPhone(?! och Android)/.test(rutor[j].textContent))
        rutor[j].innerHTML = rutor[j].innerHTML.replace(/Gratis för iPhone(?! och Android)/, "Gratis för iPhone och Android");
    }
  } catch (e) {}
})();
