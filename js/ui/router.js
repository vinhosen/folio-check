/* FolioCheck 2.0 — Workspace Router & View Lifecycle Manager */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  var VIEWS = {
    home: { code: "01 — หน้าหลัก", title: "หน้าหลัก" },
    checklist: { code: "02 — เช็คลิสต์", title: "เช็คลิสต์" },
    "quick-ops": { code: "03 — ติ๊กไว", title: "ติ๊กไว" },
    reconcile: { code: "04 — เทียบไฟล์", title: "เทียบไฟล์" },
    "ocr-lab": { code: "05 — OCR", title: "OCR" },
    history: { code: "06 — ประวัติ", title: "ประวัติ" },
    sync: { code: "07 — ซิงค์", title: "ซิงค์" },
  };

  var currentView = "home";
  var hooks = {};

  function onView(name, handlers) {
    hooks[name] = handlers || {};
  }

  function go(name, opts) {
    if (!VIEWS[name]) name = "home";
    opts = opts || {};
    var prev = currentView;
    if (prev !== name && hooks[prev] && typeof hooks[prev].onLeave === "function") {
      try {
        hooks[prev].onLeave(name);
      } catch (e) {}
    }
    currentView = name;

    document.querySelectorAll(".ws-view[data-view]").forEach(function (el) {
      var isMatch = el.dataset.view === name;
      el.classList.toggle("active", isMatch);
      el.setAttribute("aria-hidden", isMatch ? "false" : "true");
    });

    document.querySelectorAll("[data-nav]").forEach(function (btn) {
      var isMatch = btn.dataset.nav === name;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-current", isMatch ? "page" : "false");
    });

    var coordEl = document.getElementById("hd-coord");
    if (coordEl) coordEl.textContent = VIEWS[name].code;

    if (hooks[name] && typeof hooks[name].onEnter === "function") {
      try {
        hooks[name].onEnter(opts, prev);
      } catch (e) {}
    }

    if (!opts.noScroll && typeof root.scrollTo === "function") {
      root.scrollTo({ top: 0, behavior: "smooth" });
    }
    FC.events.emit("router:change", { view: name, prev: prev });
  }

  function getCurrent() {
    return currentView;
  }

  function init() {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-nav]");
      if (!btn) return;
      go(btn.dataset.nav);
    });

    document.addEventListener("keydown", function (e) {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        var keys = [
          "home",
          "checklist",
          "quick-ops",
          "reconcile",
          "ocr-lab",
          "history",
          "sync",
        ];
        var idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < keys.length) {
          e.preventDefault();
          go(keys[idx]);
          return;
        }
      }
      if (
        e.key === "/" &&
        currentView === "checklist" &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(
          (document.activeElement && document.activeElement.tagName) || ""
        )
      ) {
        var q = document.getElementById("q");
        if (q) {
          e.preventDefault();
          q.focus();
        }
      }
    });
  }

  FC.router = {
    VIEWS: VIEWS,
    init: init,
    go: go,
    onView: onView,
    getCurrent: getCurrent,
  };
})(typeof window !== "undefined" ? window : globalThis);
