/* FolioCheck 2.0 — Cross-Device GitHub Gist Sync & QR Pairing */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  var GIST_FILE = "foliocheck-sync.json";
  var SYNC_TM = null;
  var SYNC_BUSY = 0;
  var LAST_PULL = 0;
  var SYNC_STATE = { status: "off", label: "ซิงค์", error: "" };

  function st() {
    return FC.state;
  }

  function setSyncState(status, label, errMsg) {
    SYNC_STATE.status = status;
    SYNC_STATE.label =
      label ||
      (status === "ok"
        ? "ซิงค์แล้ว"
        : status === "busy"
        ? "กำลังซิงค์…"
        : status === "err"
        ? "ซิงค์ขัดข้อง"
        : "ซิงค์");
    if (errMsg !== undefined) SYNC_STATE.error = errMsg;
    FC.events.emit("sync:state", Object.assign({}, SYNC_STATE));
  }

  function loadSync() {
    var S = st();
    try {
      var s = S.rj(S.CONSTS.SKEY);
      if (s && typeof s === "object" && s.token) {
        S.data.SYNC = {
          token: s.token,
          gistId: s.gistId || "",
          user: s.user || "",
          lastSyncAt: +s.lastSyncAt || 0,
        };
      }
    } catch (e) {}
    var on = !!(S.data.SYNC.token && S.data.SYNC.gistId);
    setSyncState(on ? "ok" : "off", on ? "ซิงค์แล้ว" : "ซิงค์", "");
    FC.events.emit("sync:ui");
  }

  function saveSync() {
    var S = st();
    try {
      localStorage.setItem(S.CONSTS.SKEY, JSON.stringify(S.data.SYNC));
    } catch (e) {}
    var on = !!(S.data.SYNC.token && S.data.SYNC.gistId);
    if (!on) setSyncState("off", "ซิงค์");
    else if (SYNC_STATE.status !== "busy") setSyncState("ok", "ซิงค์แล้ว");
    FC.events.emit("sync:ui");
  }

  async function ghReq(path, opts) {
    var S = st();
    opts = opts || {};
    var h = {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + S.data.SYNC.token,
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (opts.body) h["Content-Type"] = "application/json";
    var res = await fetch("https://api.github.com" + path, {
      method: opts.method || "GET",
      headers: h,
      body: opts.body,
      cache: "no-store",
    });
    if (!res.ok) {
      var msg = "HTTP " + res.status;
      try {
        var j = await res.json();
        if (j && j.message) msg = j.message;
      } catch (e) {}
      throw new Error(
        res.status === 401
          ? "Token ไม่ถูกต้องหรือหมดอายุ"
          : res.status === 404
          ? "ไม่พบ Gist (อาจถูกลบหรือ Token ไม่มีสิทธิ์ gist)"
          : msg
      );
    }
    return res.json();
  }

  function buildSyncPayload() {
    var S = st();
    var d = S.data;
    S.pruneTombstones(d.DEL);
    S.pruneTombstones(d.TPL_DEL);
    return {
      v: 1,
      updatedAt: Date.now(),
      activeId: d.FILE_ID || "",
      deleted: d.DEL,
      files: d.HIST.slice(0, S.CONSTS.MAX_HIST),
      templates: d.WF_TPLS.slice(0, S.CONSTS.MAX_TPL),
      tplDeleted: d.TPL_DEL,
    };
  }

  function mergeRemote(remote) {
    if (!remote || typeof remote !== "object") return false;
    var S = st();
    var d = S.data;
    var changed = false;
    var needPush = false;
    var nowTs = Date.now();
    var cutoff = nowTs - S.CONSTS.TOMBSTONE_TTL;

    var rDel =
      remote.deleted && typeof remote.deleted === "object" ? remote.deleted : {};
    var rDelStale = false;
    Object.keys(rDel).forEach(function (id) {
      var ts = +rDel[id];
      if (!ts || isNaN(ts) || ts < cutoff) rDelStale = true;
      if (!d.DEL[id] || rDel[id] > d.DEL[id]) {
        d.DEL[id] = rDel[id];
        changed = true;
      }
    });
    Object.keys(d.DEL).forEach(function (id) {
      if (d.DEL[id] >= cutoff && (!rDel[id] || d.DEL[id] > rDel[id]))
        needPush = true;
    });

    var map = {};
    var localMap = {};
    d.HIST.forEach(function (it) {
      if (it && it.id) {
        localMap[it.id] = it;
        map[it.id] = it;
      }
    });
    var rFiles = Array.isArray(remote.files) ? remote.files : [];
    rFiles.forEach(function (it) {
      if (!it || !it.id || !S.okData(it)) return;
      S.migrateLegacyState(it);
      var dt = d.DEL[it.id] || 0;
      if (dt && dt >= (it.updatedAt || 0)) return;
      var loc = map[it.id];
      if (!loc || (it.updatedAt || 0) > (loc.updatedAt || 0)) {
        map[it.id] = it;
        changed = true;
      } else if ((loc.updatedAt || 0) > (it.updatedAt || 0)) needPush = true;
    });
    Object.keys(localMap).forEach(function (id) {
      var dt = d.DEL[id] || 0;
      if (dt && dt >= (localMap[id].updatedAt || 0)) {
        delete map[id];
        changed = true;
        return;
      }
      var inRemote = rFiles.some(function (r) {
        return r && r.id === id;
      });
      if (!inRemote) needPush = true;
    });

    var activeDeleted = !!(
      d.FILE_ID &&
      (d.DEL[d.FILE_ID] || 0) > 0 &&
      (d.DEL[d.FILE_ID] || 0) >=
        (localMap[d.FILE_ID] ? localMap[d.FILE_ID].updatedAt : 0)
    );
    var merged = Object.keys(map)
      .map(function (k) {
        return map[k];
      })
      .sort(function (a, b) {
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      })
      .slice(0, S.CONSTS.MAX_HIST);
    d.HIST = merged;
    if (S.pruneTombstones(d.DEL, nowTs) && rDelStale) needPush = true;
    S.saveHistStore();

    var rTDel =
      remote.tplDeleted && typeof remote.tplDeleted === "object"
        ? remote.tplDeleted
        : {};
    var rTDelStale = false;
    Object.keys(rTDel).forEach(function (id) {
      var ts = +rTDel[id];
      if (!ts || isNaN(ts) || ts < cutoff) rTDelStale = true;
      if (!d.TPL_DEL[id] || rTDel[id] > d.TPL_DEL[id]) {
        d.TPL_DEL[id] = rTDel[id];
        changed = true;
      }
    });
    Object.keys(d.TPL_DEL).forEach(function (id) {
      if (d.TPL_DEL[id] >= cutoff && (!rTDel[id] || d.TPL_DEL[id] > rTDel[id]))
        needPush = true;
    });

    var tMap = {};
    var tLocMap = {};
    d.WF_TPLS.forEach(function (t) {
      if (t && t.id) {
        tLocMap[t.id] = t;
        tMap[t.id] = t;
      }
    });
    var rTpls = Array.isArray(remote.templates) ? remote.templates : [];
    rTpls.forEach(function (t) {
      if (!t || !t.id || !t.name || !Array.isArray(t.steps) || !t.steps.length)
        return;
      var dt = d.TPL_DEL[t.id] || 0;
      if (dt && dt >= (t.updatedAt || 0)) return;
      var loc = tMap[t.id];
      if (!loc || (t.updatedAt || 0) > (loc.updatedAt || 0)) {
        tMap[t.id] = t;
        changed = true;
      } else if ((loc.updatedAt || 0) > (t.updatedAt || 0)) needPush = true;
    });
    Object.keys(tLocMap).forEach(function (id) {
      var dt = d.TPL_DEL[id] || 0;
      if (dt && dt >= (tLocMap[id].updatedAt || 0)) {
        delete tMap[id];
        changed = true;
        return;
      }
      var inRemote = rTpls.some(function (r) {
        return r && r.id === id;
      });
      if (!inRemote) needPush = true;
    });
    d.WF_TPLS = Object.keys(tMap)
      .map(function (k) {
        return tMap[k];
      })
      .sort(function (a, b) {
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      })
      .slice(0, S.CONSTS.MAX_TPL);
    if (S.pruneTombstones(d.TPL_DEL, nowTs) && rTDelStale) needPush = true;
    S.saveTemplates();

    if (d.FILE_ID) {
      if (activeDeleted) {
        S.clearCurrentSession();
      } else if (
        map[d.FILE_ID] &&
        (!localMap[d.FILE_ID] ||
          (map[d.FILE_ID].updatedAt || 0) > (localMap[d.FILE_ID].updatedAt || 0))
      ) {
        S.openHist(d.FILE_ID, true);
        S.say("ซิงค์ข้อมูลล่าสุดจากอุปกรณ์อื่นแล้ว");
      }
    }
    FC.events.emit("hist:updated");
    FC.events.emit("sync:merged", {
      changed: changed,
      needPush: needPush,
      activeId: remote.activeId || "",
    });
    return {
      changed: changed,
      needPush: needPush,
      activeId: remote.activeId || "",
    };
  }

  async function syncPull(quiet) {
    var S = st();
    var SYNC = S.data.SYNC;
    if (!SYNC.token || !SYNC.gistId || SYNC_BUSY) return null;
    SYNC_BUSY = 1;
    LAST_PULL = Date.now();
    setSyncState("busy", "กำลังซิงค์…", "");
    try {
      var g = await ghReq("/gists/" + encodeURIComponent(SYNC.gistId));
      var f = g.files && g.files[GIST_FILE];
      var rawText = "";
      if (f) {
        if (f.truncated && f.raw_url) {
          rawText = await (await fetch(f.raw_url, { cache: "no-store" })).text();
        } else {
          rawText = f.content || "";
        }
      }
      var remote = rawText ? JSON.parse(rawText) : { v: 1, files: [], deleted: {} };
      var res = mergeRemote(remote);
      if (res && res.needPush) await syncPushInternal();
      SYNC.lastSyncAt = Date.now();
      saveSync();
      setSyncState("ok", "ซิงค์แล้ว", "");
      if (!quiet && res && res.changed && !S.data.FILE_ID) {
        S.say("ซิงค์ข้อมูลล่าสุดแล้ว");
      }
      return res;
    } catch (e) {
      var msg = e && e.message ? e.message : "ซิงค์ไม่สำเร็จ";
      setSyncState("err", "ซิงค์ขัดข้อง", msg);
      if (!quiet) S.say("ซิงค์ไม่สำเร็จ: " + (e.message || "ตรวจอินเทอร์เน็ต"));
      return null;
    } finally {
      SYNC_BUSY = 0;
    }
  }

  async function syncPushInternal() {
    var SYNC = st().data.SYNC;
    var body = JSON.stringify({
      files: Object.defineProperty({}, GIST_FILE, {
        value: { content: JSON.stringify(buildSyncPayload()) },
        enumerable: true,
      }),
    });
    await ghReq("/gists/" + encodeURIComponent(SYNC.gistId), {
      method: "PATCH",
      body: body,
    });
  }

  async function syncPush(quiet) {
    var S = st();
    var SYNC = S.data.SYNC;
    if (!SYNC.token || !SYNC.gistId) return;
    if (SYNC_BUSY) {
      scheduleSync();
      return;
    }
    SYNC_BUSY = 1;
    setSyncState("busy", "กำลังซิงค์…", "");
    try {
      await syncPushInternal();
      SYNC.lastSyncAt = Date.now();
      saveSync();
      setSyncState("ok", "ซิงค์แล้ว", "");
    } catch (e) {
      setSyncState(
        "err",
        "ซิงค์ขัดข้อง",
        e && e.message ? e.message : "ส่งข้อมูลไม่สำเร็จ"
      );
      if (!quiet) S.say("ส่งข้อมูลซิงค์ไม่สำเร็จ");
    } finally {
      SYNC_BUSY = 0;
    }
  }

  function scheduleSync() {
    var SYNC = st().data.SYNC;
    if (!SYNC.token || !SYNC.gistId) return;
    clearTimeout(SYNC_TM);
    SYNC_TM = setTimeout(function () {
      syncPush(true);
    }, 1200);
  }

  async function connectSync(token, optGistId) {
    var S = st();
    var d = S.data;
    token = (token || "").trim();
    optGistId = (optGistId || "").trim();
    if (!token) throw new Error("กรุณาวาง GitHub Token");
    d.SYNC.token = token;
    d.SYNC.gistId = optGistId;
    try {
      var u = await ghReq("/user");
      d.SYNC.user = u.login || "";
      if (!d.SYNC.gistId) {
        var list = await ghReq("/gists?per_page=100");
        var found = null;
        for (var i = 0; i < list.length; i++) {
          if (list[i].files && list[i].files[GIST_FILE]) {
            found = list[i];
            break;
          }
        }
        if (found) {
          d.SYNC.gistId = found.id;
        } else {
          var created = await ghReq("/gists", {
            method: "POST",
            body: JSON.stringify({
              description: "FolioCheck Sync Data (Private)",
              public: false,
              files: Object.defineProperty({}, GIST_FILE, {
                value: { content: JSON.stringify(buildSyncPayload()) },
                enumerable: true,
              }),
            }),
          });
          d.SYNC.gistId = created.id;
        }
      }
      saveSync();
      var res = await syncPull(true);
      if (!d.RAW.length && d.HIST.length) {
        var target =
          res &&
          res.activeId &&
          d.HIST.some(function (x) {
            return x.id === res.activeId;
          })
            ? res.activeId
            : d.HIST[0].id;
        S.openHist(target, true);
      }
      S.say("เชื่อมต่อซิงค์ @" + (d.SYNC.user || "GitHub") + " สำเร็จ");
      return true;
    } catch (e) {
      d.SYNC = { token: "", gistId: "", user: "", lastSyncAt: 0 };
      saveSync();
      throw e;
    }
  }

  function disconnectSync() {
    var S = st();
    S.data.SYNC = { token: "", gistId: "", user: "", lastSyncAt: 0 };
    try {
      localStorage.removeItem(S.CONSTS.SKEY);
    } catch (e) {}
    setSyncState("off", "ซิงค์", "");
    FC.events.emit("sync:ui");
    S.say("ยกเลิกการเชื่อมต่อซิงค์แล้ว");
  }

  function b64uEnc(str) {
    var b = new TextEncoder().encode(str);
    var bin = "";
    for (var i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function b64uDec(str) {
    var s = str.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s);
    var b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(b);
  }

  function makePairUrl() {
    var SYNC = st().data.SYNC;
    return (
      root.location.href.split("#")[0] +
      "#pair=" +
      b64uEnc(JSON.stringify({ t: SYNC.token, g: SYNC.gistId }))
    );
  }

  function renderQrSvg(text) {
    if (typeof root.qrcode === "undefined") {
      return '<div class="dp" style="padding:16px">โหลดตัวสร้าง QR ไม่สำเร็จ ใช้ปุ่มคัดลอกลิงก์ด้านล่างแทนได้</div>';
    }
    var qr = root.qrcode(0, "M");
    qr.addData(text, "Byte");
    qr.make();
    var n = qr.getModuleCount();
    var m = 4;
    var sz = n + m * 2;
    var rects = "";
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) {
          rects += '<rect x="' + (c + m) + '" y="' + (r + m) + '" width="1" height="1"/>';
        }
      }
    }
    return (
      '<svg viewBox="0 0 ' +
      sz +
      " " +
      sz +
      '" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="' +
      sz +
      '" height="' +
      sz +
      '" fill="#FFFFFF"/><g fill="#080D17">' +
      rects +
      "</g></svg>"
    );
  }

  function checkPairHash() {
    var h = (root.location && root.location.hash) || "";
    if (h.indexOf("#pair=") !== 0) return;
    var S = st();
    var d = S.data;
    try {
      var raw = h.slice(6);
      if (root.history && root.history.replaceState) {
        root.history.replaceState(
          null,
          "",
          root.location.pathname + root.location.search
        );
      } else {
        root.location.hash = "";
      }
      var p = JSON.parse(b64uDec(raw));
      if (!p || !p.t || !p.g) return;
      d.SYNC = { token: p.t, gistId: p.g, user: "", lastSyncAt: 0 };
      saveSync();
      (async function () {
        try {
          var u = await ghReq("/user");
          d.SYNC.user = u.login || "";
          saveSync();
        } catch (e) {}
        var res = await syncPull(true);
        if (!d.RAW.length && d.HIST.length) {
          var target =
            res &&
            res.activeId &&
            d.HIST.some(function (x) {
              return x.id === res.activeId;
            })
              ? res.activeId
              : d.HIST[0].id;
          S.openHist(target, true);
        }
        S.say("เชื่อมต่อและซิงค์ข้อมูลข้ามอุปกรณ์สำเร็จ");
      })();
    } catch (e) {}
  }

  function getLastPull() {
    return LAST_PULL;
  }

  function getSyncState() {
    return Object.assign({}, SYNC_STATE);
  }

  FC.sync = {
    GIST_FILE: GIST_FILE,
    loadSync: loadSync,
    saveSync: saveSync,
    setSyncState: setSyncState,
    getSyncState: getSyncState,
    getLastPull: getLastPull,
    ghReq: ghReq,
    buildSyncPayload: buildSyncPayload,
    mergeRemote: mergeRemote,
    syncPull: syncPull,
    syncPushInternal: syncPushInternal,
    syncPush: syncPush,
    scheduleSync: scheduleSync,
    connectSync: connectSync,
    disconnectSync: disconnectSync,
    b64uEnc: b64uEnc,
    b64uDec: b64uDec,
    makePairUrl: makePairUrl,
    renderQrSvg: renderQrSvg,
    checkPairHash: checkPairHash,
  };
})(typeof window !== "undefined" ? window : globalThis);
