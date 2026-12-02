/* FolioCheck 2.0 — Rust/WebAssembly Core Bridge + Automatic JS Fallback */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  /* Lightweight Event Bus decoupling Business Logic from Presentation */
  var listeners = {};
  FC.events = {
    on: function (ev, fn) {
      if (!listeners[ev]) listeners[ev] = [];
      listeners[ev].push(fn);
      return function () {
        FC.events.off(ev, fn);
      };
    },
    off: function (ev, fn) {
      if (!listeners[ev]) return;
      listeners[ev] = listeners[ev].filter(function (f) {
        return f !== fn;
      });
    },
    emit: function (ev, payload) {
      var list = listeners[ev];
      if (!list || !list.length) return;
      list.slice().forEach(function (fn) {
        try {
          fn(payload);
        } catch (e) {
          if (typeof console !== "undefined" && console.error) console.error(e);
        }
      });
    },
  };

  var ex = null;
  var enc = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  var dec =
    typeof TextDecoder !== "undefined"
      ? new TextDecoder("utf-8", { ignoreBOM: true })
      : null;
  var initP = null;

  function writeBytes(u8) {
    var len = u8.length;
    if (!len) return { ptr: 0, len: 0 };
    var ptr = ex.fc_alloc(len);
    new Uint8Array(ex.memory.buffer, ptr, len).set(u8);
    return { ptr: ptr, len: len };
  }

  function freeBuf(b) {
    if (b && b.ptr && b.len) ex.fc_dealloc(b.ptr, b.len);
  }

  function readOutStr() {
    var ptr = ex.fc_out_ptr();
    var len = ex.fc_out_len();
    if (!ptr || !len) return "";
    var copy = new Uint8Array(ex.memory.buffer, ptr, len).slice();
    ex.fc_out_clear();
    return dec ? dec.decode(copy) : "";
  }

  var api = {
    ready: false,
    version: 0,
    _injectForTest: function (exportsObj) {
      ex = exportsObj;
      api.version = ex && typeof ex.fc_version === "function" ? ex.fc_version() : 1;
      api.ready = !!(ex && api.version);
      return api.ready;
    },
    init: function () {
      if (initP) return initP;
      if (
        typeof WebAssembly === "undefined" ||
        typeof fetch === "undefined" ||
        (root.location && root.location.protocol === "file:")
      ) {
        initP = Promise.resolve(false);
        return initP;
      }
      initP = (async function () {
        try {
          var url = "./wasm/foliocheck_core.wasm";
          var res = await fetch(url, { cache: "default" });
          if (!res.ok) return false;
          var inst = null;
          if (
            typeof WebAssembly.instantiateStreaming === "function" &&
            (res.headers.get("content-type") || "").indexOf("application/wasm") > -1
          ) {
            try {
              inst = (await WebAssembly.instantiateStreaming(res, {})).instance;
            } catch (e) {}
          }
          if (!inst) {
            var buf = await res.arrayBuffer();
            inst = (await WebAssembly.instantiate(buf, {})).instance;
          }
          if (inst && inst.exports && typeof inst.exports.fc_version === "function") {
            ex = inst.exports;
            api.version = ex.fc_version();
            api.ready = true;
            FC.events.emit("wasm:ready", { ready: true, version: api.version });
            return true;
          }
        } catch (e) {}
        FC.events.emit("wasm:ready", { ready: false, version: 0 });
        return false;
      })();
      return initP;
    },
    preprocessRgba: function (rgba, w, h) {
      if (!api.ready || !ex || !rgba || !w || !h) return false;
      var len = w * h * 4;
      if (rgba.length < len) return false;
      var ptr = 0;
      try {
        ptr = ex.fc_alloc(len);
        new Uint8Array(ex.memory.buffer, ptr, len).set(rgba.subarray(0, len));
        var rc = ex.fc_preprocess_rgba(ptr, w, h);
        if (rc === 0) {
          rgba.set(new Uint8Array(ex.memory.buffer, ptr, len));
          return true;
        }
        return false;
      } catch (e) {
        return false;
      } finally {
        if (ptr) {
          try {
            ex.fc_dealloc(ptr, len);
          } catch (e) {}
        }
      }
    },
    computeDiff: function (curKeys, othKeys) {
      if (!api.ready || !ex || !enc || !dec) return null;
      var b1 = null;
      var b2 = null;
      try {
        b1 = writeBytes(enc.encode(curKeys.join("\n")));
        b2 = writeBytes(enc.encode(othKeys.join("\n")));
        ex.fc_compute_diff(b1.ptr, b1.len, b2.ptr, b2.len);
        return JSON.parse(readOutStr() || "null");
      } catch (e) {
        return null;
      } finally {
        freeBuf(b1);
        freeBuf(b2);
      }
    },
    fuzzySearch: function (query, rowLines, maxResults) {
      if (!api.ready || !ex || !enc || !dec) return null;
      var b1 = null;
      var b2 = null;
      try {
        b1 = writeBytes(enc.encode(String(query || "")));
        b2 = writeBytes(enc.encode(rowLines.join("\n")));
        ex.fc_fuzzy_search(b1.ptr, b1.len, b2.ptr, b2.len, maxResults || 0);
        return JSON.parse(readOutStr() || "null");
      } catch (e) {
        return null;
      } finally {
        freeBuf(b1);
        freeBuf(b2);
      }
    },
    computeInsights: function (tsArr, stepCount, tzOffsetMin) {
      if (!api.ready || !ex || !dec || !tsArr || !stepCount) return null;
      var bytes = new Uint8Array(tsArr.buffer, tsArr.byteOffset, tsArr.byteLength);
      var b = null;
      try {
        b = writeBytes(bytes);
        ex.fc_compute_insights(b.ptr, tsArr.length, stepCount, tzOffsetMin | 0);
        return JSON.parse(readOutStr() || "null");
      } catch (e) {
        return null;
      } finally {
        freeBuf(b);
      }
    },
    buildCsv: function (rows) {
      if (!api.ready || !ex || !enc || !dec || !Array.isArray(rows)) return null;
      var b = null;
      try {
        var packed = rows
          .map(function (r) {
            return r
              .map(function (v) {
                return String(v == null ? "" : v).replace(/[\x1E\x1F]/g, " ");
              })
              .join("\x1F");
          })
          .join("\x1E");
        b = writeBytes(enc.encode(packed));
        ex.fc_build_csv(b.ptr, b.len);
        return readOutStr();
      } catch (e) {
        return null;
      } finally {
        freeBuf(b);
      }
    },
  };

  FC.wasm = api;
  root.FC_WASM = api;
})(typeof window !== "undefined" ? window : globalThis);
