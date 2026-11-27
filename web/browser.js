/*
 * Nuvio Web — ajustes para usar no navegador do PC com mouse e teclado.
 * Carregado pelo app.html (injetado no build por web/patch.mjs).
 *
 * O Nuvio foi feito para controle remoto de TV. Aqui o mouse e o teclado do
 * PC são "traduzidos" para as teclas do controle quando faz sentido, sem
 * mudar a aparência do app.
 */
(function () {
  "use strict";

  var KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, PLAY_PAUSE: 10252 };
  var KEY_NAMES = {
    13: "Enter",
    37: "ArrowLeft",
    38: "ArrowUp",
    39: "ArrowRight",
    40: "ArrowDown",
    10252: "MediaPlayPause"
  };

  function isEditable(target) {
    if (!target) return false;
    if (target.isContentEditable) return true;
    var tag = String(target.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select";
  }

  function inPlayer() {
    return Boolean(document.getElementById("playerUiRoot"));
  }

  function hasOpenDialog() {
    return Boolean(document.body && document.body.classList.contains("nuvio-modal-open"));
  }

  // Dispara uma tecla do controle como se tivesse sido apertada.
  function synthKey(type, keyCode, target) {
    var e = new KeyboardEvent(type, {
      bubbles: true,
      cancelable: true,
      key: KEY_NAMES[keyCode] || "",
      code: KEY_NAMES[keyCode] || ""
    });
    try {
      Object.defineProperty(e, "keyCode", {
        get: function () {
          return keyCode;
        }
      });
      Object.defineProperty(e, "which", {
        get: function () {
          return keyCode;
        }
      });
    } catch (err) {}
    var dest = target && document.contains(target) ? target : document.activeElement;
    if (!dest || !document.contains(dest)) dest = document.body;
    dest.dispatchEvent(e);
  }

  function pressKey(keyCode, target) {
    synthKey("keydown", keyCode, target);
    synthKey("keyup", keyCode, target);
  }

  function stop(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }

  /* ---------------------------------------------------------------- *
   * Estilo: cursor de "mãozinha" em tudo que é clicável e cursor que  *
   * some no player depois de 3 s parado.                              *
   * ---------------------------------------------------------------- */
  var style = document.createElement("style");
  style.textContent =
    "html.nv-cursor-idle, html.nv-cursor-idle * { cursor: none !important; }" +
    ".focusable, [data-action], .player-progress-shell { cursor: pointer; }" +
    // A barra de tempo do player herdava "pointer-events: none" do overlay (na TV
    // não se clica nela); os botões já tinham exceção, a barra não.
    "#playerUiRoot.controls-visible .player-progress-shell { pointer-events: auto; }" +
    "#nvVolumeToast { position: fixed; top: 5%; left: 50%; transform: translateX(-50%);" +
    " z-index: 2147483000; padding: 0.6vw 1.2vw; border-radius: 999px;" +
    " background: rgba(0,0,0,0.72); color: #fff; font: 600 1.05vw/1.2 Inter, system-ui, sans-serif;" +
    " opacity: 0; transition: opacity .2s; pointer-events: none; }" +
    // Área de clique maior na barra de tempo (invisível; o visual não muda).
    "#playerUiRoot.controls-visible .player-progress-shell { position: relative; }" +
    "#playerUiRoot.controls-visible .player-progress-shell::after { content: '';" +
    " position: absolute; left: 0; right: 0; top: -14px; bottom: -14px; }" +
    "#nvVolumeToast.show { opacity: 1; }";
  (document.head || document.documentElement).appendChild(style);

  var idleTimer = null;
  function wake() {
    document.documentElement.classList.remove("nv-cursor-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (inPlayer()) document.documentElement.classList.add("nv-cursor-idle");
    }, 3000);
  }
  ["mousemove", "mousedown", "wheel"].forEach(function (t) {
    document.addEventListener(t, wake, { capture: true, passive: true });
  });

  /* ---------------------------------------------------------------- *
   * Menu lateral: na TV ele abre quando o foco vai para ele e fecha    *
   * quando o foco volta para o conteúdo (seta →). Com mouse, ele abria *
   * ao passar por cima e ficava aberto, escurecendo tudo. Agora fecha  *
   * sozinho quando o mouse sai dele.                                   *
   * ---------------------------------------------------------------- */
  var SIDEBAR_SELECTOR =
    ".home-sidebar, .root-sidebar-legacy, .modern-sidebar-shell, .modern-sidebar-panel";

  function expandedSidebar() {
    return document.querySelector(
      ".has-expanded-sidebar, .root-sidebar-legacy.expanded, .modern-sidebar-shell.expanded, .home-sidebar.expanded"
    );
  }

  var collapseTimer = null;
  document.addEventListener(
    "mousemove",
    function (e) {
      if (inPlayer() || hasOpenDialog()) return;
      var target = e.target;
      var overSidebar = target && target.closest && target.closest(SIDEBAR_SELECTOR);
      if (overSidebar) {
        clearTimeout(collapseTimer);
        collapseTimer = null;
        return;
      }
      if (collapseTimer || !expandedSidebar()) return;
      // Pequena tolerância para quem passa o mouse rápido pela borda.
      collapseTimer = setTimeout(function () {
        collapseTimer = null;
        if (!expandedSidebar()) return;
        pressKey(KEY.RIGHT);
      }, 180);
    },
    { capture: true, passive: true }
  );

  /* ---------------------------------------------------------------- *
   * Rolagem lateral: Shift + rodinha ou touchpad para o lado viram as   *
   * setas ← → (passa os cards da fileira).                            *
   * ---------------------------------------------------------------- */
  var hAccum = 0;
  var hLast = 0;
  document.addEventListener(
    "wheel",
    function (e) {
      if (inPlayer() || hasOpenDialog() || e.ctrlKey) return;
      var dx = e.deltaX;
      if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(dx)) dx = e.deltaY;
      if (Math.abs(dx) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
      // Só onde existe uma fileira horizontal embaixo do mouse.
      var row =
        e.target &&
        e.target.closest &&
        e.target.closest(
          ".home-row, .home-track, [class*='-track'], [class*='-row'], [class*='rail']"
        );
      if (!row) return;
      stop(e);
      var now = Date.now();
      if (now - hLast > 400) hAccum = 0;
      hLast = now;
      hAccum += dx;
      var STEP = 90;
      while (Math.abs(hAccum) >= STEP) {
        pressKey(hAccum > 0 ? KEY.RIGHT : KEY.LEFT);
        hAccum -= hAccum > 0 ? STEP : -STEP;
      }
    },
    { capture: true, passive: false }
  );

  /* ---------------------------------------------------------------- *
   * Botão direito (ou clique segurado) num card = "segurar OK" do      *
   * controle: abre o menu de opções do item.                           *
   * ---------------------------------------------------------------- */
  var HOLD_MS = 800;

  /* ---------------------------------------------------------------- *
   * Card de stream: segurar o OK ali já dá play, então o clique       *
   * segurado / botão direito abre um menu próprio com o link.         *
   * ---------------------------------------------------------------- */
  function findStream(card) {
    var screen = window.__nvStreamScreen;
    var id = card && card.getAttribute("data-stream-id");
    if (!screen || !id || typeof screen.getFilteredStreams !== "function") return null;
    var list = screen.getFilteredStreams() || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }

  function streamLink(stream) {
    if (!stream) return "";
    var raw = stream.raw || {};
    var url = stream.url || stream.externalUrl || raw.url || raw.externalUrl || "";
    if (url) return String(url);
    var magnet = stream.magnetUri || raw.magnetUri || "";
    if (magnet) return String(magnet);
    var hash = stream.infoHash || raw.infoHash || "";
    return hash ? "magnet:?xt=urn:btih:" + hash : "";
  }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (err) {}
      ta.remove();
      return Promise.resolve(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () {
        return true;
      }, fallback);
    }
    return fallback();
  }

  function flash(message) {
    var el = document.createElement("div");
    el.className = "nv-web-toast";
    el.textContent = message;
    el.style.cssText =
      "position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:100001;" +
      "background:rgba(20,20,24,.95);color:#fff;padding:18px 32px;border-radius:999px;" +
      "font-size:26px;box-shadow:0 8px 32px rgba(0,0,0,.5);pointer-events:none";
    document.body.appendChild(el);
    setTimeout(function () {
      el.remove();
    }, 2200);
  }

  var streamMenuEl = null;
  function closeStreamMenu() {
    if (streamMenuEl) {
      streamMenuEl.remove();
      streamMenuEl = null;
    }
  }

  function openStreamMenu(card, x, y) {
    closeStreamMenu();
    var stream = findStream(card);
    var link = streamLink(stream);
    var items = [
      {
        label: "Reproduzir",
        run: function () {
          pressKey(KEY.ENTER, card);
        }
      },
      {
        label: "Copiar link da stream",
        disabled: !link,
        run: function () {
          copyText(link).then(function (ok) {
            flash(ok ? "Link copiado" : "Não consegui copiar o link");
          });
        }
      },
      {
        label: "Abrir no player novo (legendas do MKV)",
        disabled: !link || link.indexOf("magnet:") === 0,
        run: function () {
          var page = new URL("teste-player.html", location.href);
          page.searchParams.set("url", link);
          window.open(page.href, "_blank", "noopener");
        }
      },
      {
        label: "Abrir link em nova aba",
        disabled: !link || link.indexOf("magnet:") === 0,
        run: function () {
          window.open(link, "_blank", "noopener");
        }
      }
    ];

    var menu = document.createElement("div");
    menu.className = "nv-web-stream-menu";
    menu.style.cssText =
      "position:fixed;z-index:100000;min-width:420px;padding:12px;border-radius:20px;" +
      "background:rgba(22,22,28,.97);border:2px solid rgba(255,255,255,.08);" +
      "box-shadow:0 16px 48px rgba(0,0,0,.6);backdrop-filter:blur(12px)";
    items.forEach(function (item) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = item.label;
      b.disabled = Boolean(item.disabled);
      b.style.cssText =
        "display:block;width:100%;text-align:left;border:0;border-radius:12px;" +
        "background:transparent;color:" +
        (item.disabled ? "rgba(255,255,255,.35)" : "#fff") +
        ";" +
        "font:inherit;font-size:26px;padding:18px 24px;cursor:" +
        (item.disabled ? "default" : "pointer");
      b.addEventListener("mouseenter", function () {
        if (!item.disabled) b.style.background = "rgba(255,255,255,.1)";
      });
      b.addEventListener("mouseleave", function () {
        b.style.background = "transparent";
      });
      b.addEventListener("click", function (e) {
        stop(e);
        if (item.disabled) return;
        closeStreamMenu();
        item.run();
      });
      menu.appendChild(b);
    });
    if (!link) {
      var note = document.createElement("div");
      note.textContent = "Essa stream só gera o link na hora do play.";
      note.style.cssText = "color:rgba(255,255,255,.5);font-size:20px;padding:8px 24px 12px";
      menu.appendChild(note);
    }
    document.body.appendChild(menu);

    // Posiciona perto do mouse sem sair da tela.
    var w = menu.offsetWidth;
    var h = menu.offsetHeight;
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    menu.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(y, vh - h - 8)) + "px";
    streamMenuEl = menu;
  }

  function isStreamCard(card) {
    return Boolean(card && card.getAttribute && card.getAttribute("data-action") === "playStream");
  }

  // Fecha o menu ao clicar fora, rolar ou apertar Esc.
  document.addEventListener(
    "mousedown",
    function (e) {
      if (streamMenuEl && !streamMenuEl.contains(e.target)) closeStreamMenu();
    },
    true
  );
  document.addEventListener(
    "keydown",
    function (e) {
      if (!streamMenuEl) return;
      if (e.key === "Escape" || e.key === "Backspace") stop(e);
      closeStreamMenu();
    },
    true
  );
  document.addEventListener(
    "wheel",
    function () {
      closeStreamMenu();
    },
    { capture: true, passive: true }
  );

  function holdCard(card, x, y) {
    if (!card || !document.contains(card)) return;
    if (isStreamCard(card)) {
      var r = card.getBoundingClientRect();
      openStreamMenu(card, x == null ? r.left + 24 : x, y == null ? r.top + 24 : y);
      return;
    }
    synthKey("keydown", KEY.ENTER, card);
    setTimeout(function () {
      synthKey("keyup", KEY.ENTER, card);
    }, HOLD_MS);
  }
  function cardFrom(target) {
    return target && target.closest ? target.closest(".focusable") : null;
  }
  document.addEventListener(
    "contextmenu",
    function (e) {
      if (inPlayer()) {
        e.preventDefault();
        return;
      }
      var card = cardFrom(e.target);
      if (!card || isEditable(e.target)) return;
      e.preventDefault();
      holdCard(card, e.clientX, e.clientY);
    },
    true
  );

  var pressTimer = null;
  var pressFired = false;
  document.addEventListener(
    "mousedown",
    function (e) {
      pressFired = false;
      clearTimeout(pressTimer);
      if (e.button !== 0 || inPlayer()) return;
      var card = cardFrom(e.target);
      if (!card || isEditable(e.target)) return;
      var px = e.clientX;
      var py = e.clientY;
      pressTimer = setTimeout(function () {
        pressFired = true;
        holdCard(card, px, py);
      }, 600);
    },
    true
  );
  ["mouseup", "mouseleave", "dragstart"].forEach(function (t) {
    document.addEventListener(
      t,
      function () {
        clearTimeout(pressTimer);
      },
      true
    );
  });
  // Depois de um clique segurado, ignora o "clique" que vem ao soltar o botão.
  window.addEventListener(
    "click",
    function (e) {
      if (!pressFired) return;
      pressFired = false;
      stop(e);
    },
    true
  );

  /* ---------------------------------------------------------------- *
   * Player                                                            *
   *   Espaço / K  = play/pause        F / duplo clique = tela cheia    *
   *   M           = mudo              rodinha = volume                 *
   * ---------------------------------------------------------------- */
  function topDocument() {
    try {
      return window.top.document;
    } catch (err) {
      return document;
    }
  }

  function toggleFullscreen() {
    var doc = topDocument();
    try {
      if (doc.fullscreenElement) {
        doc.exitFullscreen();
      } else {
        doc.documentElement.requestFullscreen();
      }
    } catch (err) {}
  }

  function video() {
    return document.querySelector("#videoPlayer") || document.querySelector("video");
  }

  var toastTimer = null;
  function showVolume(v) {
    var el = document.getElementById("nvVolumeToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "nvVolumeToast";
      document.body.appendChild(el);
    }
    el.textContent =
      v.muted || v.volume === 0 ? "Sem som" : "Volume " + Math.round(v.volume * 100) + "%";
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("show");
    }, 900);
  }

  function changeVolume(delta) {
    var v = video();
    if (!v) return;
    v.muted = false;
    v.volume = Math.max(0, Math.min(1, Math.round((v.volume + delta) * 100) / 100));
    showVolume(v);
  }

  document.addEventListener(
    "keydown",
    function (e) {
      if (!inPlayer() || isEditable(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      var k = String(e.key || "").toLowerCase();
      if (e.code === "Space" || k === " " || k === "k") {
        stop(e);
        if (!e.repeat) pressKey(KEY.PLAY_PAUSE, e.target);
      } else if (k === "f") {
        stop(e);
        toggleFullscreen();
      } else if (k === "m") {
        stop(e);
        var v = video();
        if (v) {
          v.muted = !v.muted;
          showVolume(v);
        }
      }
    },
    true
  );
  document.addEventListener(
    "keyup",
    function (e) {
      if (!inPlayer() || isEditable(e.target)) return;
      var k = String(e.key || "").toLowerCase();
      if (e.code === "Space" || k === " " || k === "k" || k === "f" || k === "m" || k === "p")
        stop(e);
    },
    true
  );

  document.addEventListener(
    "dblclick",
    function (e) {
      if (!inPlayer()) return;
      var t = e.target;
      if (t && t.closest && t.closest(".focusable, button, [data-action], .player-progress-shell"))
        return;
      stop(e);
      toggleFullscreen();
    },
    true
  );

  document.addEventListener(
    "wheel",
    function (e) {
      if (!inPlayer() || hasOpenDialog() || e.ctrlKey) return;
      var t = e.target;
      // Deixa rolar normalmente listas dentro do player (episódios, fontes, legendas).
      if (
        t &&
        t.closest &&
        t.closest("[class*='panel'], [class*='dialog'], [class*='list'], [class*='menu']")
      )
        return;
      stop(e);
      changeVolume(e.deltaY < 0 ? 0.05 : -0.05);
    },
    { capture: true, passive: false }
  );

  /* ---------------------------------------------------------------- *
   * Tamanho da interface: + / - / 0 (e o controle no canto da tela)     *
   * avisam a página de fora (web/index.html), que reescala o app.      *
   * ---------------------------------------------------------------- */
  function toParent(msg) {
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage(msg, "*");
    } catch (err) {}
  }

  document.addEventListener(
    "keydown",
    function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target) || inPlayer()) return;
      if (e.key === "+" || e.key === "=") {
        stop(e);
        toParent({ nvUiSize: 1 });
      } else if (e.key === "-" || e.key === "_") {
        stop(e);
        toParent({ nvUiSize: -1 });
      } else if (e.key === "0") {
        stop(e);
        toParent({ nvUiSize: 0 });
      }
    },
    true
  );

  var cornerNear = false;
  document.addEventListener(
    "mousemove",
    function (e) {
      var z = 1;
      try {
        z = window.top.innerWidth / window.innerWidth || 1;
      } catch (err) {}
      var near = (innerWidth - e.clientX) * z < 220 && (innerHeight - e.clientY) * z < 90;
      if (near === cornerNear) return;
      cornerNear = near;
      toParent({ nvCorner: near });
    },
    { capture: true, passive: true }
  );

  /* ---------------------------------------------------------------- *
   * Luz ambiente: pega a arte do título em destaque (tela inicial ou   *
   * detalhes) e usa ela desfocada atrás da interface (web/theme.css).  *
   * ---------------------------------------------------------------- */
  var ambient = null;
  var ambientLayers = [];
  var ambientIndex = 0;
  var ambientUrl = "";

  function ensureAmbient() {
    if (ambient && document.body.contains(ambient)) return;
    ambient = document.createElement("div");
    ambient.id = "nvAmbient";
    ambient.setAttribute("aria-hidden", "true");
    ambientLayers = [document.createElement("i"), document.createElement("i")];
    ambientLayers.forEach(function (l) {
      ambient.appendChild(l);
    });
    document.body.insertBefore(ambient, document.body.firstChild);
  }

  function urlFromBackground(el) {
    var bg = el ? getComputedStyle(el).backgroundImage : "";
    var m = bg && bg.match(/url\(["']?([^"')]+)["']?\)/);
    return m ? m[1] : "";
  }

  function currentArtwork() {
    if (inPlayer()) return "";
    var img = document.querySelector(".home-hero-backdrop");
    if (img && img.currentSrc && img.offsetParent) return img.currentSrc;
    var detail = document.querySelector(".series-detail-backdrop");
    if (detail && detail.offsetParent) {
      var u = urlFromBackground(detail);
      if (u) return u;
      var di = detail.querySelector("img");
      if (di && di.currentSrc) return di.currentSrc;
    }
    return ambientUrl; // mantém a última nas outras telas
  }

  function updateAmbient() {
    if (!document.body) return;
    ensureAmbient();
    var url = currentArtwork();
    ambient.style.display = inPlayer() ? "none" : "";
    if (!url || url === ambientUrl) return;
    ambientUrl = url;
    var next = ambientLayers[ambientIndex];
    var prev = ambientLayers[1 - ambientIndex];
    var probe = new Image();
    probe.onload = function () {
      if (ambientUrl !== url) return;
      next.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
      next.classList.add("on");
      prev.classList.remove("on");
      ambientIndex = 1 - ambientIndex;
    };
    probe.src = url;
  }

  setInterval(updateAmbient, 700);

  /* ---------------------------------------------------------------- *
   * Picture-in-Picture (P), título da aba e atalhos globais (/ e ?).   *
   * ---------------------------------------------------------------- */
  function togglePiP() {
    var v = video();
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture();
      } else {
        v.requestPictureInPicture();
      }
    } catch (err) {}
  }

  // Título da aba: "▶ Nome do título · Nuvio" enquanto toca.
  var baseTitle = "Nuvio";
  function playerTitleText() {
    var el = document.querySelector("#playerUiRoot .player-title");
    return el
      ? String(el.textContent || "")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  }
  function updateTitle() {
    var title = baseTitle;
    if (inPlayer()) {
      var name = playerTitleText();
      var v = video();
      if (name) title = (v && !v.paused ? "▶ " : "❚❚ ") + name + " · Nuvio";
    }
    if (document.title !== title) document.title = title;
  }
  setInterval(updateTitle, 1000);

  // Janela de atalhos (?)
  var helpEl = null;
  var HELP_ROWS = [
    ["Clique", "Abrir"],
    ["Botão direito", "Opções do card (como segurar OK)"],
    ["Rodinha / Shift + rodinha", "Descer e subir / passar cards para o lado"],
    ["Setas + Enter", "Navegar como no controle"],
    ["Esc ou Backspace", "Voltar"],
    ["/", "Buscar"],
    ["Espaço ou K", "Pausar no player"],
    ["← →", "Voltar e avançar no player"],
    ["F ou duplo clique", "Tela cheia"],
    ["P", "Janela flutuante (Picture-in-Picture)"],
    ["M / rodinha no player", "Mudo / volume"],
    ["+ / - / 0", "Aumentar / diminuir / padrão do tamanho da interface"],
    ["?", "Mostrar ou esconder esta lista"]
  ];
  function toggleHelp(force) {
    var show = typeof force === "boolean" ? force : !(helpEl && helpEl.classList.contains("show"));
    if (!helpEl) {
      helpEl = document.createElement("div");
      helpEl.id = "nvHelp";
      helpEl.setAttribute("role", "dialog");
      helpEl.setAttribute("aria-label", "Atalhos");
      var html = '<div class="nv-help-panel"><h2>Atalhos</h2><dl>';
      HELP_ROWS.forEach(function (r) {
        html += "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>";
      });
      html += "</dl><p>Aperte ? ou Esc para fechar</p></div>";
      helpEl.innerHTML = html;
      helpEl.addEventListener("click", function (e) {
        if (e.target === helpEl) toggleHelp(false);
      });
      document.body.appendChild(helpEl);
    }
    helpEl.classList.toggle("show", show);
  }

  document.addEventListener(
    "keydown",
    function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var helpOpen = helpEl && helpEl.classList.contains("show");
      if (helpOpen && (e.key === "Escape" || e.key === "Backspace" || e.key === "?")) {
        stop(e);
        toggleHelp(false);
        return;
      }
      if (isEditable(e.target)) return;
      if (e.key === "?") {
        stop(e);
        toggleHelp();
        return;
      }
      if (e.key === "/" && !inPlayer() && !hasOpenDialog()) {
        var search = document.querySelector('[data-action="gotoSearch"]');
        if (search) {
          stop(e);
          search.click();
        }
        return;
      }
      if (inPlayer() && String(e.key).toLowerCase() === "p") {
        stop(e);
        togglePiP();
      }
    },
    true
  );

  /* ---------------------------------------------------------------- *
   * Hover não move o foco. As telas inicial, Descobrir e "Ver tudo"    *
   * têm seus próprios "mouseover/mouseenter" que focam o card (e rolam *
   * a página). Bloqueia esses eventos antes de chegarem nelas, menos   *
   * no player e em menus abertos. O destaque visual vem do CSS :hover. *
   * ---------------------------------------------------------------- */
  ["mouseover", "mouseenter", "pointerover", "pointerenter"].forEach(function (type) {
    window.addEventListener(
      type,
      function (e) {
        if (inPlayer() || hasOpenDialog()) return;
        e.stopPropagation();
      },
      true
    );
  });

  /* ---------------------------------------------------------------- *
   * Arrastar fileiras: clicar, segurar e arrastar para o lado rola a   *
   * fileira (com embalo ao soltar), como nos sites de streaming.       *
   * Funciona em qualquer lista horizontal com rolagem.                 *
   * ---------------------------------------------------------------- */
  var DRAG_THRESHOLD = 6;
  var drag = null;
  var dragJustEnded = false;

  function horizontalScroller(el) {
    while (el && el !== document.body && el.nodeType === 1) {
      if (el.scrollWidth > el.clientWidth + 2) {
        var ox = getComputedStyle(el).overflowX;
        if (ox === "auto" || ox === "scroll") return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  document.addEventListener(
    "mousedown",
    function (e) {
      if (e.button !== 0 || inPlayer() || isEditable(e.target)) return;
      var scroller = horizontalScroller(e.target);
      if (!scroller) return;
      drag = {
        el: scroller,
        startX: e.clientX,
        startScroll: scroller.scrollLeft,
        lastX: e.clientX,
        lastT: performance.now(),
        velocity: 0,
        active: false
      };
    },
    true
  );

  document.addEventListener(
    "mousemove",
    function (e) {
      if (!drag) return;
      if (!(e.buttons & 1)) {
        drag = null;
        return;
      }
      var dx = e.clientX - drag.startX;
      if (!drag.active) {
        if (Math.abs(dx) < DRAG_THRESHOLD) return;
        drag.active = true;
        clearTimeout(pressTimer); // não abre o menu de "segurar"
        document.documentElement.classList.add("nv-dragging");
      }
      e.preventDefault();
      drag.el.scrollLeft = drag.startScroll - dx;
      var now = performance.now();
      var dt = Math.max(1, now - drag.lastT);
      drag.velocity = (e.clientX - drag.lastX) / dt; // px por ms
      drag.lastX = e.clientX;
      drag.lastT = now;
    },
    true
  );

  function endDrag() {
    if (!drag) return;
    var d = drag;
    drag = null;
    document.documentElement.classList.remove("nv-dragging");
    if (!d.active) return;
    dragJustEnded = true;
    setTimeout(function () {
      dragJustEnded = false;
    }, 0);
    // Embalo: continua andando e vai freando.
    var v = d.velocity * 16; // px por quadro
    if (performance.now() - d.lastT > 80) v = 0;
    (function glide() {
      if (Math.abs(v) < 0.5) return;
      d.el.scrollLeft -= v;
      v *= 0.92;
      requestAnimationFrame(glide);
    })();
  }
  document.addEventListener("mouseup", endDrag, true);
  window.addEventListener("blur", endDrag);

  // Soltar depois de arrastar não conta como clique (não abre o card).
  window.addEventListener(
    "click",
    function (e) {
      if (!dragJustEnded) return;
      dragJustEnded = false;
      stop(e);
    },
    true
  );
  // Impede o "arrastar imagem" nativo do navegador.
  document.addEventListener(
    "dragstart",
    function (e) {
      if (horizontalScroller(e.target)) e.preventDefault();
    },
    true
  );

  /* ---------------------------------------------------------------- *
   * Setas ‹ › nas pontas das fileiras: aparecem com o mouse em cima e   *
   * avançam uma "página" de cards. Um par só, posicionado sobre a      *
   * fileira em foco do mouse (as fileiras são recriadas o tempo todo). *
   * ---------------------------------------------------------------- */
  var arrows = null;
  var arrowTarget = null;
  var arrowHideTimer = null;

  function makeArrow(dir) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "nv-row-arrow nv-row-arrow-" + dir;
    b.setAttribute("aria-label", dir === "left" ? "Anteriores" : "Próximos");
    b.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
      (dir === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7") +
      '" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.addEventListener("mousedown", function (e) {
      e.preventDefault();
      e.stopPropagation();
    });
    b.addEventListener("click", function (e) {
      stop(e);
      if (!arrowTarget || !document.contains(arrowTarget)) return;
      var step = Math.max(200, arrowTarget.clientWidth * 0.82);
      arrowTarget.scrollBy({ left: dir === "left" ? -step : step, behavior: "smooth" });
      setTimeout(placeArrows, 420);
    });
    return b;
  }

  function ensureArrows() {
    if (arrows && document.body.contains(arrows.left)) return;
    arrows = { left: makeArrow("left"), right: makeArrow("right") };
    document.body.appendChild(arrows.left);
    document.body.appendChild(arrows.right);
  }

  function hideArrows() {
    if (!arrows) return;
    arrows.left.classList.remove("show");
    arrows.right.classList.remove("show");
    arrowTarget = null;
  }

  function placeArrows() {
    if (!arrows || !arrowTarget || !document.contains(arrowTarget)) return hideArrows();
    var r = arrowTarget.getBoundingClientRect();
    if (r.width < 200 || Math.min(innerHeight, r.bottom) - Math.max(0, r.top) < 60)
      return hideArrows();
    var max = arrowTarget.scrollWidth - arrowTarget.clientWidth;
    var canLeft = arrowTarget.scrollLeft > 4;
    var canRight = arrowTarget.scrollLeft < max - 4;
    [
      [arrows.left, canLeft, r.left],
      [arrows.right, canRight, r.right]
    ].forEach(function (a) {
      var el = a[0];
      // Só a parte visível da fileira (ela pode estar cortada na borda da tela).
      var top = Math.max(0, r.top);
      var bottom = Math.min(innerHeight, r.bottom);
      el.style.top = top + "px";
      el.style.height = Math.max(0, bottom - top) + "px";
      if (el === arrows.left) el.style.left = Math.max(0, a[2]) + "px";
      else el.style.left = Math.min(innerWidth, a[2]) - el.offsetWidth + "px";
      el.classList.toggle("show", a[1]);
    });
  }

  document.addEventListener(
    "mousemove",
    function (e) {
      if (inPlayer() || hasOpenDialog() || (drag && drag.active)) return hideArrows();
      var t = e.target;
      if (t && t.closest && t.closest(".nv-row-arrow")) {
        clearTimeout(arrowHideTimer);
        return;
      }
      var scroller = horizontalScroller(t);
      if (scroller) {
        clearTimeout(arrowHideTimer);
        ensureArrows();
        if (scroller !== arrowTarget) {
          arrowTarget = scroller;
        }
        placeArrows();
      } else if (arrowTarget && !arrowHideTimer) {
        arrowHideTimer = setTimeout(function () {
          arrowHideTimer = null;
          hideArrows();
        }, 250);
      }
    },
    { capture: true, passive: true }
  );
  document.addEventListener(
    "scroll",
    function () {
      if (arrowTarget) placeArrows();
    },
    true
  );
})();
