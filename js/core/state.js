/* FolioCheck 2.0 — Core State, Storage Schema (v1/v2 compatible) & History */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  var CONSTS = {
    KEY: "att:v2",
    HKEY: "att:hist:v1",
    DKEY: "att:del:v1",
    SKEY: "att:sync:v1",
    TKEY: "att:tpl:v1",
    TDKEY: "att:tdel:v1",
    THEME_KEY: "att:theme",
    LIM: 500,
    MAX_HIST: 15,
    MAX_TPL: 30,
    TOMBSTONE_TTL: 90 * 86400000,
    MAXB: 50 * 1024 * 1024,
  };

  var WF_PRESETS = {
    single: {
      id: "single",
      name: "เช็ค 1 ขั้น (ค่าเริ่มต้น)",
      desc: "เช็คชื่อ / ตรวจรายการแบบ 1 ช่องเหมือนเดิม",
      steps: [{ id: "step_1", label: "ตรวจสอบแล้ว" }],
    },
    two_step_return: {
      id: "two_step_return",
      name: "2 ขั้น: เข้างาน / คืนป้าย",
      desc: "เช็คอินรับป้ายชื่อ และเช็คคืนป้ายตอนกลับ",
      steps: [
        { id: "step_1", label: "เข้าอบรม / รับป้าย" },
        { id: "step_2", label: "คืนป้ายชื่อ" },
      ],
    },
    equip_loan: {
      id: "equip_loan",
      name: "2 ขั้น: ยืม–คืนอุปกรณ์",
      desc: "บันทึกการเบิกรับของ และส่งคืนครบถ้วน",
      steps: [
        { id: "step_1", label: "เบิก / รับของ" },
        { id: "step_2", label: "ส่งคืนแล้ว" },
      ],
    },
    doc_pipeline: {
      id: "doc_pipeline",
      name: "3 ขั้น: ตรวจรับเอกสาร",
      desc: "รับเรื่อง → ตรวจสอบ → อนุมัติ / จบงาน",
      steps: [
        { id: "step_1", label: "รับเรื่อง" },
        { id: "step_2", label: "ตรวจสอบ" },
        { id: "step_3", label: "อนุมัติ" },
      ],
    },
  };

  var TAG_LABELS = {
    normal: "ปกติ",
    vip: "VIP / ด่วน",
    issue: "ติดปัญหา",
    hold: "รอตรวจสอบ",
  };

  function cell(x) {
    return x == null ? "" : String(x).trim();
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function defaultWf(pid) {
    var p = WF_PRESETS[pid] || WF_PRESETS.single;
    return {
      schemaVersion: 2,
      workflowPreset: p.id,
      steps: clone(p.steps),
      rows: {},
      showMeta: false,
    };
  }

  var D = {
    RAW: [],
    HR: 0,
    LC: [],
    S: {},
    F: "all",
    STEP_FILTER: "all",
    SHOWN: CONSTS.LIM,
    HY: [],
    BUSY: 0,
    TOK: 0,
    SH: {},
    CUR: "",
    ST: {},
    T: "",
    U: "",
    C: [],
    HN: {},
    D: [],
    FILE_ID: "",
    FNAME: "",
    FEXT: "",
    HIST: [],
    DEL: {},
    SYNC: { token: "", gistId: "", user: "", lastSyncAt: 0 },
    WF_TPLS: [],
    TPL_DEL: {},
    WF: defaultWf("single"),
    RR_LOG: [],
    DIFF: {
      otherName: "",
      otherRaw: [],
      otherHr: 0,
      otherHeaders: [],
      otherRows: [],
      curCol: 0,
      otherCol: 0,
      tab: "added",
      result: null,
    },
  };

  function get(k) {
    return D[k];
  }
  function set(k, v) {
    D[k] = v;
    return v;
  }

  function pruneTombstones(map, nowTs) {
    if (!map || typeof map !== "object") return false;
    var cutoff = (nowTs || Date.now()) - CONSTS.TOMBSTONE_TTL;
    var pruned = false;
    Object.keys(map).forEach(function (id) {
      var ts = +map[id];
      if (!ts || isNaN(ts) || ts < cutoff) {
        delete map[id];
        pruned = true;
      }
    });
    return pruned;
  }

  function rj(k) {
    var r = localStorage.getItem(k);
    return r ? JSON.parse(r) : null;
  }

  function stat(t, bad) {
    FC.events.emit("state:status", { text: t, bad: !!bad });
  }

  function say(msg) {
    FC.events.emit("toast", msg);
  }

  function put(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      stat("บันทึกอัตโนมัติแล้ว", false);
      return 1;
    } catch (e) {
      stat(
        (e && (e.name === "QuotaExceededError" || e.code === 22)
          ? "พื้นที่จัดเก็บเต็ม"
          : "บันทึกไม่ได้") +
          " ผลที่ติ๊กจะหายเมื่อรีเฟรช ให้กดคัดลอกสรุปเก็บไว้",
        true
      );
      return 0;
    }
  }

  function okData(d) {
    return (
      d &&
      d.sh &&
      typeof d.sh === "object" &&
      !Array.isArray(d.sh) &&
      Object.keys(d.sh).length &&
      Object.keys(d.sh).every(function (k) {
        var a = d.sh[k];
        return Array.isArray(a) && a.every(Array.isArray);
      })
    );
  }

  function rowKey(k) {
    var n = parseInt(k, 10) + 1;
    return "row_" + (n < 10 ? "00" + n : n < 100 ? "0" + n : String(n));
  }

  function isMultiWf() {
    return !!(D.WF && D.WF.steps && D.WF.steps.length > 1);
  }

  function compactWf(wf) {
    var out = {
      schemaVersion: 2,
      workflowPreset: wf.workflowPreset || "single",
      steps: clone(wf.steps || WF_PRESETS.single.steps),
      rows: {},
    };
    if (wf.showMeta) out.showMeta = true;
    var r = wf.rows || {};
    Object.keys(r).forEach(function (rk) {
      var row = r[rk];
      if (!row || typeof row !== "object") return;
      var hasChk = false;
      var rs = {};
      out.steps.forEach(function (st) {
        var stVal = row.steps && row.steps[st.id];
        if (stVal && stVal.checked) {
          hasChk = true;
          rs[st.id] = { checked: true, timestamp: stVal.timestamp || null };
        }
      });
      var tag = row.statusTag && row.statusTag !== "normal" ? row.statusTag : "normal";
      var note = cell(row.note || "");
      if (hasChk || tag !== "normal" || note) {
        out.rows[rk] = { steps: rs, statusTag: tag, note: note };
      }
    });
    return out;
  }

  function migrateSheetState(stObj) {
    if (!stObj || typeof stObj !== "object") {
      return { h: 0, l: [], s: {}, wf: defaultWf("single") };
    }
    var out = {
      h: +stObj.h || 0,
      l: Array.isArray(stObj.l) ? stObj.l.slice() : [],
      s: {},
    };
    var wf = stObj.wf;
    if (
      wf &&
      typeof wf === "object" &&
      wf.schemaVersion === 2 &&
      Array.isArray(wf.steps) &&
      wf.steps.length
    ) {
      var norm = compactWf(wf);
      out.wf = norm;
      var rows = norm.rows || {};
      Object.keys(rows).forEach(function (rk) {
        var m = /^row_0*(\d+)$/.exec(rk);
        if (!m) return;
        var k = String(parseInt(m[1], 10) - 1);
        var done = norm.steps.every(function (st) {
          return !!(
            rows[rk].steps &&
            rows[rk].steps[st.id] &&
            rows[rk].steps[st.id].checked
          );
        });
        if (done) out.s[k] = true;
      });
      return out;
    }
    var legS = stObj.s && typeof stObj.s === "object" ? stObj.s : {};
    var wfNew = defaultWf("single");
    Object.keys(legS).forEach(function (k) {
      if (legS[k]) {
        out.s[k] = true;
        wfNew.rows[rowKey(k)] = {
          steps: { step_1: { checked: true, timestamp: null } },
          statusTag: "normal",
          note: "",
        };
      }
    });
    out.wf = wfNew;
    return out;
  }

  function migrateLegacyState(rawData) {
    if (!rawData || typeof rawData !== "object") return rawData;
    if (Array.isArray(rawData.files)) {
      rawData.files = rawData.files.map(function (f) {
        return migrateLegacyState(f);
      });
      return rawData;
    }
    if (rawData.st && typeof rawData.st === "object") {
      Object.keys(rawData.st).forEach(function (shName) {
        rawData.st[shName] = migrateSheetState(rawData.st[shName]);
      });
      return rawData;
    }
    if ("s" in rawData || "wf" in rawData || "h" in rawData) {
      return migrateSheetState(rawData);
    }
    return rawData;
  }

  function syncLegacySFromWf() {
    D.S = {};
    var rows = (D.WF && D.WF.rows) || {};
    Object.keys(rows).forEach(function (rk) {
      var m = /^row_0*(\d+)$/.exec(rk);
      if (!m) return;
      var k = String(parseInt(m[1], 10) - 1);
      if (isRowDone(k)) D.S[k] = true;
    });
  }

  function getRowData(k) {
    return (D.WF.rows && D.WF.rows[rowKey(k)]) || null;
  }

  function getStepChecked(k, stepId) {
    var r = getRowData(k);
    return !!(r && r.steps && r.steps[stepId] && r.steps[stepId].checked);
  }

  function isRowDone(k) {
    if (!D.WF || !D.WF.steps || !D.WF.steps.length) return !!D.S[k];
    var r = getRowData(k);
    if (!r || !r.steps) return false;
    return D.WF.steps.every(function (st) {
      return !!(r.steps[st.id] && r.steps[st.id].checked);
    });
  }

  function isRowPartial(k) {
    if (!D.WF || !D.WF.steps || D.WF.steps.length < 2) return false;
    var r = getRowData(k);
    if (!r || !r.steps) return false;
    var c = 0;
    D.WF.steps.forEach(function (st) {
      if (r.steps[st.id] && r.steps[st.id].checked) c++;
    });
    return c > 0 && c < D.WF.steps.length;
  }

  function rowDoneCount(k) {
    var r = getRowData(k);
    var c = 0;
    if (r && r.steps) {
      D.WF.steps.forEach(function (st) {
        if (r.steps[st.id] && r.steps[st.id].checked) c++;
      });
    }
    return c;
  }

  function setRowStep(k, stepId, val) {
    var rk = rowKey(k);
    if (!D.WF.rows) D.WF.rows = {};
    var row = D.WF.rows[rk] || { steps: {}, statusTag: "normal", note: "" };
    if (val) {
      row.steps[stepId] = { checked: true, timestamp: new Date().toISOString() };
    } else {
      delete row.steps[stepId];
    }
    D.WF.rows[rk] = row;
    if (isRowDone(k)) D.S[k] = true;
    else delete D.S[k];
  }

  function setRowMeta(k, tag, note) {
    var rk = rowKey(k);
    if (!D.WF.rows) D.WF.rows = {};
    var row = D.WF.rows[rk] || { steps: {}, statusTag: "normal", note: "" };
    row.statusTag = tag || "normal";
    row.note = cell(note || "");
    D.WF.rows[rk] = row;
  }

  function stash() {
    if (D.CUR) {
      syncLegacySFromWf();
      D.ST[D.CUR] = { h: D.HR, l: D.LC, s: D.S, wf: compactWf(D.WF) };
    }
  }

  function save(noSync) {
    stash();
    put(CONSTS.KEY + "s", {
      cur: D.CUR,
      st: D.ST,
      fid: D.FILE_ID,
      fname: D.FNAME,
      fext: D.FEXT,
    });
    if (D.CUR && D.FILE_ID && Object.keys(D.SH).length) {
      upsertHist();
      if (!noSync && FC.sync && FC.sync.scheduleSync) FC.sync.scheduleSync();
    }
    FC.events.emit("state:saved", { noSync: !!noSync });
  }

  function saveAll(noSync) {
    if (put(CONSTS.KEY, { sh: D.SH })) save(noSync);
  }

  function autoHR() {
    var best = 0;
    var bn = -1;
    for (var i = 0; i < Math.min(D.RAW.length, 20); i++) {
      var n = D.RAW[i].filter(cell).length;
      if (n > bn) {
        bn = n;
        best = i;
      }
    }
    return best;
  }

  function autoLC() {
    var by = function (n) {
      return D.C.filter(function (i) {
        return D.HN[i] === n;
      })[0];
    };
    var f = by("ชื่อ");
    var l = by("สกุล");
    var p = by("คำนำหน้าชื่อ");
    var o = [];
    if (f != null && l != null) {
      if (p != null) o.push(p);
      o.push(f, l);
      return o;
    }
    var x = D.C.filter(function (i) {
      return !/^(ลำดับ|no\.?|#|item|id)$/i.test(D.HN[i]);
    })[0];
    return [x != null ? x : D.C[0]];
  }

  function build() {
    var hr = D.RAW[D.HR] || [];
    var w = 0;
    D.RAW.forEach(function (r) {
      w = Math.max(w, r.length);
    });
    D.D = D.RAW.slice(D.HR + 1).filter(function (r) {
      return r.some(cell);
    });
    D.C = [];
    D.HN = {};
    for (var i = 0; i < w; i++) {
      if (
        cell(hr[i]) ||
        D.D.some(function (r) {
          return cell(r[i]);
        })
      ) {
        D.C.push(i);
        D.HN[i] = cell(hr[i]) || "คอลัมน์ " + (i + 1);
      }
    }
    var t = D.RAW.slice(0, D.HR)
      .map(function (r) {
        return r.filter(cell).join(" ");
      })
      .filter(Boolean);
    D.T = t[0] || "";
    D.U = t[1] || "";
    D.HY = D.D.map(function (r) {
      return D.C.map(function (i) {
        return cell(r[i]);
      })
        .join(" ")
        .toLowerCase();
    });
  }

  function full() {
    D.SHOWN = CONSTS.LIM;
    build();
    if (
      !D.LC.length ||
      D.LC.some(function (i) {
        return D.C.indexOf(i) < 0;
      })
    ) {
      D.LC = autoLC();
    }
    FC.events.emit("state:rebuilt");
  }

  function lab(r, k) {
    var s = D.LC.map(function (i) {
      return cell(r[i]);
    })
      .filter(Boolean)
      .join(" ");
    return s || "แถวที่ " + (k + 1);
  }

  function setSheets(o, meta) {
    meta = meta || {};
    var n = Object.keys(o).filter(function (k) {
      return o[k].some(function (r) {
        return r.some(Boolean);
      });
    });
    if (!n.length) throw new Error("ไฟล์ว่าง ไม่พบข้อมูล");
    D.SH = {};
    n.forEach(function (k) {
      D.SH[k] = o[k];
    });
    D.ST = {};
    D.CUR = n[0];
    D.RAW = D.SH[D.CUR];
    D.HR = autoHR();
    D.S = {};
    D.LC = [];
    D.WF = defaultWf("single");
    D.F = "all";
    D.STEP_FILTER = "all";
    D.RR_LOG = [];
    D.DIFF.result = null;
    D.FILE_ID =
      meta.id ||
      "f_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
    full();
    if (!D.D.length) {
      D.RAW = [];
      D.SH = {};
      D.CUR = "";
      D.FILE_ID = "";
      throw new Error("ไม่พบแถวข้อมูลใต้หัวตาราง");
    }
    D.FNAME = meta.name || D.T || D.CUR || "รายการตรวจสอบ";
    D.FEXT = (
      meta.ext ||
      (meta.name && meta.name.indexOf(".") > -1 ? meta.name.split(".").pop() : "") ||
      "DATA"
    ).toUpperCase();
    saveAll();
    FC.events.emit("state:sheets-loaded", { fileId: D.FILE_ID, name: D.FNAME });
  }

  function load() {
    try {
      var d = rj(CONSTS.KEY);
      if (!d) return false;
      if (!okData(d)) {
        stat(
          "ข้อมูลที่บันทึกไว้เสียหาย จึงไม่ได้โหลด (ยังไม่ถูกลบ จนกว่าจะอัปโหลดไฟล์ใหม่)",
          true
        );
        return false;
      }
      var s = rj(CONSTS.KEY + "s") || d;
      D.SH = d.sh;
      D.CUR = s && typeof s.cur === "string" && D.SH[s.cur] ? s.cur : Object.keys(D.SH)[0];
      D.ST = s && s.st && typeof s.st === "object" ? s.st : {};
      migrateLegacyState({ st: D.ST });
      D.FILE_ID = s && typeof s.fid === "string" ? s.fid : "";
      D.FNAME = s && typeof s.fname === "string" ? s.fname : "";
      D.FEXT = s && typeof s.fext === "string" ? s.fext : "";
      D.RAW = D.SH[D.CUR];
      var t = migrateSheetState(D.ST[D.CUR]);
      D.HR = Math.max(0, Math.min(+t.h || 0, D.RAW.length - 1));
      D.LC = Array.isArray(t.l) ? t.l : [];
      D.WF = t.wf;
      syncLegacySFromWf();
      return true;
    } catch (e) {
      stat("อ่านข้อมูลที่บันทึกไว้ไม่ได้ (ข้อมูลเสียหาย)", true);
      return false;
    }
  }

  function loadTemplates() {
    try {
      var t = rj(CONSTS.TKEY);
      if (Array.isArray(t)) {
        D.WF_TPLS = t
          .filter(function (x) {
            return x && x.id && x.name && Array.isArray(x.steps) && x.steps.length;
          })
          .slice(0, CONSTS.MAX_TPL);
      }
    } catch (e) {}
    try {
      var d = rj(CONSTS.TDKEY);
      if (d && typeof d === "object" && !Array.isArray(d)) D.TPL_DEL = d;
      pruneTombstones(D.TPL_DEL);
    } catch (e) {}
  }

  function saveTemplates() {
    pruneTombstones(D.TPL_DEL);
    try {
      localStorage.setItem(
        CONSTS.TKEY,
        JSON.stringify(D.WF_TPLS.slice(0, CONSTS.MAX_TPL))
      );
    } catch (e) {}
    try {
      localStorage.setItem(CONSTS.TDKEY, JSON.stringify(D.TPL_DEL));
    } catch (e) {}
    FC.events.emit("tpl:updated");
  }

  /* === Time Formatting === */
  function fmtDur(ms) {
    if (ms == null || isNaN(ms) || ms < 0) return "-";
    var sec = Math.floor(ms / 1000);
    if (sec < 60) return sec + " วิ";
    var min = Math.floor(sec / 60);
    if (min < 60) return min + " นาที";
    var hr = Math.floor(min / 60);
    var rm = min % 60;
    if (hr < 24) return hr + " ชม." + (rm ? " " + rm + " น." : "");
    var dy = Math.floor(hr / 24);
    var rh = hr % 24;
    return dy + " วัน" + (rh ? " " + rh + " ชม." : "");
  }

  function fmtRel(ts, now) {
    if (!ts) return "-";
    var diff = Math.max(0, Math.floor(((now || Date.now()) - ts) / 1000));
    if (diff < 3600) {
      var m = Math.floor(diff / 60);
      var s = diff % 60;
      return m + " นาที " + s + " วินาทีที่แล้ว";
    }
    if (diff < 86400) {
      var h = Math.floor(diff / 3600);
      var m2 = Math.floor((diff % 3600) / 60);
      return h + " ชั่วโมง " + m2 + " นาทีที่แล้ว";
    }
    var d = Math.floor(diff / 86400);
    var h2 = Math.floor((diff % 86400) / 3600);
    return d + " วัน " + h2 + " ชั่วโมงที่แล้ว";
  }

  function fmtAbs(ts) {
    if (!ts) return "";
    try {
      return new Intl.DateTimeFormat("th-TH", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(new Date(ts));
    } catch (e) {
      return new Date(ts).toLocaleString();
    }
  }

  /* === File History === */
  function histMetrics(it) {
    var raw =
      (it.sh && it.sh[it.cur]) || (it.sh && it.sh[Object.keys(it.sh)[0]]) || [];
    var st0 = migrateSheetState(it.st && it.st[it.cur]);
    var hr0 = Math.max(0, Math.min(+st0.h || 0, Math.max(0, raw.length - 1)));
    var rows = raw.slice(hr0 + 1).filter(function (r) {
      return r.some(cell);
    });
    var tot = rows.length;
    var chk = 0;
    var s0 = st0.s || {};
    for (var i = 0; i < tot; i++) if (s0[i]) chk++;
    return { tot: tot, chk: chk, pct: tot ? Math.round((chk * 100) / tot) : 0 };
  }

  function saveHistStore() {
    pruneTombstones(D.DEL);
    var list = D.HIST.slice(0, CONSTS.MAX_HIST);
    while (list.length) {
      try {
        localStorage.setItem(CONSTS.HKEY, JSON.stringify(list));
        D.HIST = list;
        break;
      } catch (e) {
        list.pop();
      }
    }
    if (!list.length) {
      try {
        localStorage.setItem(CONSTS.HKEY, "[]");
        D.HIST = [];
      } catch (e) {}
    }
    try {
      localStorage.setItem(CONSTS.DKEY, JSON.stringify(D.DEL));
    } catch (e) {}
  }

  function loadHist() {
    try {
      var h = rj(CONSTS.HKEY);
      if (Array.isArray(h)) {
        D.HIST = h
          .filter(function (x) {
            return x && x.id && okData(x);
          })
          .map(function (x) {
            return migrateLegacyState(x);
          });
      }
      var d = rj(CONSTS.DKEY);
      if (d && typeof d === "object" && !Array.isArray(d)) D.DEL = d;
      pruneTombstones(D.DEL);
    } catch (e) {}
  }

  function upsertHist() {
    if (!D.FILE_ID || !D.CUR || !Object.keys(D.SH).length) return;
    var now = Date.now();
    var idx = -1;
    for (var i = 0; i < D.HIST.length; i++) {
      if (D.HIST[i].id === D.FILE_ID) {
        idx = i;
        break;
      }
    }
    var prev = idx > -1 ? D.HIST[idx] : null;
    var item = {
      id: D.FILE_ID,
      name: D.FNAME || D.T || D.CUR || "รายการตรวจสอบ",
      ext: D.FEXT || "DATA",
      openedAt: prev ? prev.openedAt : now,
      updatedAt: now,
      cur: D.CUR,
      sh: D.SH,
      st: clone(D.ST),
    };
    if (idx > -1) D.HIST.splice(idx, 1);
    D.HIST.unshift(item);
    if (D.HIST.length > CONSTS.MAX_HIST) D.HIST.length = CONSTS.MAX_HIST;
    delete D.DEL[D.FILE_ID];
    saveHistStore();
    FC.events.emit("hist:updated");
  }

  function openHist(id, silent) {
    var it = null;
    for (var i = 0; i < D.HIST.length; i++) {
      if (D.HIST[i].id === id) {
        it = D.HIST[i];
        break;
      }
    }
    if (!it) return false;
    D.FILE_ID = it.id;
    D.FNAME = it.name;
    D.FEXT = it.ext || "DATA";
    D.SH = clone(it.sh);
    D.ST = clone(it.st || {});
    migrateLegacyState({ st: D.ST });
    D.CUR = it.cur && D.SH[it.cur] ? it.cur : Object.keys(D.SH)[0];
    D.RAW = D.SH[D.CUR] || [];
    var t = migrateSheetState(D.ST[D.CUR]);
    D.HR = Math.max(0, Math.min(+t.h || 0, Math.max(0, D.RAW.length - 1)));
    D.LC = Array.isArray(t.l) ? t.l : [];
    D.WF = t.wf;
    syncLegacySFromWf();
    D.F = "all";
    D.STEP_FILTER = "all";
    D.RR_LOG = [];
    D.DIFF.result = null;
    full();
    put(CONSTS.KEY, { sh: D.SH });
    put(CONSTS.KEY + "s", {
      cur: D.CUR,
      st: D.ST,
      fid: D.FILE_ID,
      fname: D.FNAME,
      fext: D.FEXT,
    });
    FC.events.emit("hist:opened", { item: it, silent: !!silent });
    if (!silent) say("เปิดไฟล์ " + it.name);
    return true;
  }

  function delHist(id) {
    D.HIST = D.HIST.filter(function (x) {
      return x.id !== id;
    });
    D.DEL[id] = Date.now();
    saveHistStore();
    FC.events.emit("hist:updated");
    if (FC.sync && FC.sync.scheduleSync) FC.sync.scheduleSync();
    say("ลบออกจากประวัติแล้ว");
  }

  function clearHist() {
    if (!D.HIST.length) return;
    var now = Date.now();
    D.HIST.forEach(function (x) {
      D.DEL[x.id] = now;
    });
    D.HIST = [];
    saveHistStore();
    FC.events.emit("hist:updated");
    if (FC.sync && FC.sync.scheduleSync) FC.sync.scheduleSync();
    say("ล้างประวัติไฟล์ทั้งหมดแล้ว");
  }

  function clearCurrentSession() {
    D.SH = {};
    D.ST = {};
    D.CUR = "";
    D.RAW = [];
    D.D = [];
    D.S = {};
    D.LC = [];
    D.C = [];
    D.HN = {};
    D.HY = [];
    D.T = "";
    D.U = "";
    D.WF = defaultWf("single");
    D.FILE_ID = "";
    D.FNAME = "";
    D.FEXT = "";
    D.F = "all";
    D.STEP_FILTER = "all";
    D.RR_LOG = [];
    D.DIFF.result = null;
    try {
      localStorage.removeItem(CONSTS.KEY);
      localStorage.removeItem(CONSTS.KEY + "s");
    } catch (e) {}
    FC.events.emit("state:cleared");
  }

  FC.state = {
    CONSTS: CONSTS,
    WF_PRESETS: WF_PRESETS,
    TAG_LABELS: TAG_LABELS,
    data: D,
    get: get,
    set: set,
    cell: cell,
    esc: esc,
    clone: clone,
    rj: rj,
    put: put,
    stat: stat,
    say: say,
    okData: okData,
    pruneTombstones: pruneTombstones,
    defaultWf: defaultWf,
    rowKey: rowKey,
    isMultiWf: isMultiWf,
    compactWf: compactWf,
    migrateSheetState: migrateSheetState,
    migrateLegacyState: migrateLegacyState,
    syncLegacySFromWf: syncLegacySFromWf,
    getRowData: getRowData,
    getStepChecked: getStepChecked,
    isRowDone: isRowDone,
    isRowPartial: isRowPartial,
    rowDoneCount: rowDoneCount,
    setRowStep: setRowStep,
    setRowMeta: setRowMeta,
    stash: stash,
    save: save,
    saveAll: saveAll,
    load: load,
    autoHR: autoHR,
    autoLC: autoLC,
    build: build,
    full: full,
    lab: lab,
    setSheets: setSheets,
    loadTemplates: loadTemplates,
    saveTemplates: saveTemplates,
    fmtDur: fmtDur,
    fmtRel: fmtRel,
    fmtAbs: fmtAbs,
    histMetrics: histMetrics,
    saveHistStore: saveHistStore,
    loadHist: loadHist,
    upsertHist: upsertHist,
    openHist: openHist,
    delHist: delHist,
    clearHist: clearHist,
    clearCurrentSession: clearCurrentSession,
  };
})(typeof window !== "undefined" ? window : globalThis);
