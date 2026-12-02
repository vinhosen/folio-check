import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function createWasmHarness() {
  const wasmBytes = fs.readFileSync(path.join(ROOT, "wasm/foliocheck_core.wasm"));
  const mod = new WebAssembly.Module(wasmBytes);
  const inst = new WebAssembly.Instance(mod, {});
  const ex = inst.exports;
  const enc = new TextEncoder();
  const dec = new TextDecoder("utf-8", { ignoreBOM: true });

  function writeBytes(u8) {
    if (!u8.length) return { ptr: 0, len: 0 };
    const ptr = ex.fc_alloc(u8.length);
    new Uint8Array(ex.memory.buffer, ptr, u8.length).set(u8);
    return { ptr, len: u8.length };
  }
  function freeBuf(b) {
    if (b && b.ptr && b.len) ex.fc_dealloc(b.ptr, b.len);
  }
  function readOutStr() {
    const ptr = ex.fc_out_ptr();
    const len = ex.fc_out_len();
    if (!ptr || !len) return "";
    const copy = new Uint8Array(ex.memory.buffer, ptr, len).slice();
    ex.fc_out_clear();
    return dec.decode(copy);
  }

  return {
    ex,
    version: () => ex.fc_version(),
    preprocessRgba(rgba, w, h) {
      const b = writeBytes(rgba);
      try {
        const rc = ex.fc_preprocess_rgba(b.ptr, w, h);
        if (rc !== 0) return false;
        rgba.set(new Uint8Array(ex.memory.buffer, b.ptr, b.len));
        return true;
      } finally {
        freeBuf(b);
      }
    },
    computeDiff(curKeys, othKeys) {
      const b1 = writeBytes(enc.encode(curKeys.join("\n")));
      const b2 = writeBytes(enc.encode(othKeys.join("\n")));
      try {
        ex.fc_compute_diff(b1.ptr, b1.len, b2.ptr, b2.len);
        return JSON.parse(readOutStr());
      } finally {
        freeBuf(b1);
        freeBuf(b2);
      }
    },
    fuzzySearch(q, rowLines, maxResults = 0) {
      const b1 = writeBytes(enc.encode(q));
      const b2 = writeBytes(enc.encode(rowLines.join("\n")));
      try {
        ex.fc_fuzzy_search(b1.ptr, b1.len, b2.ptr, b2.len, maxResults);
        return JSON.parse(readOutStr());
      } finally {
        freeBuf(b1);
        freeBuf(b2);
      }
    },
    computeInsights(tsArr, stepCount, tzOffsetMin) {
      const bytes = new Uint8Array(tsArr.buffer, tsArr.byteOffset, tsArr.byteLength);
      const b = writeBytes(bytes);
      try {
        ex.fc_compute_insights(b.ptr, tsArr.length, stepCount, tzOffsetMin | 0);
        return JSON.parse(readOutStr());
      } finally {
        freeBuf(b);
      }
    },
    buildCsv(rows) {
      const packed = rows
        .map((r) => r.map((v) => String(v ?? "").replace(/[\x1E\x1F]/g, " ")).join("\x1F"))
        .join("\x1E");
      const b = writeBytes(enc.encode(packed));
      try {
        ex.fc_build_csv(b.ptr, b.len);
        return readOutStr();
      } finally {
        freeBuf(b);
      }
    },
  };
}

test("WASM Core: loads and executes all 5 FFI engines", () => {
  const w = createWasmHarness();
  assert.equal(w.version(), 1);

  const diff = w.computeDiff(["alice", "bob", "charlie"], ["bob", "david", "alice"]);
  assert.deepEqual(diff.m, [[0, 2], [1, 0]]);
  assert.deepEqual(diff.a, [1]);
  assert.deepEqual(diff.r, [2]);

  const fuzzy = w.fuzzySearch("สมชาย", ["1\tสมชาย ใจดี", "2\tสมชัย ใจกล้า", "3\tวิภา ศรีสุข"], 10);
  assert.ok(fuzzy.l.includes(0));
  assert.ok(fuzzy.l.includes(1));

  const t0 = Date.UTC(2026, 10, 19, 9, 0, 0);
  const t1 = Date.UTC(2026, 10, 19, 9, 10, 0);
  const ts = new Float64Array([t0, t1, t0, 0]);
  const ins = w.computeInsights(ts, 2, 0);
  assert.equal(ins.tc, 3);
  assert.equal(ins.avg, 600000);
  assert.equal(ins.bi, 1);
  assert.equal(ins.bc, 1);
  assert.equal(ins.st.length, 1);

  const csv = w.buildCsv([
    ["Name", "Formula"],
    ['John "Ace"', "=SUM(A1:A2)"],
    ["Normal", "+123"],
  ]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('""Ace""'));
  assert.ok(csv.includes("'=SUM(A1:A2)"));
  assert.ok(csv.includes("'+123"));

  // Dark-mode screenshot invert + normalize check
  const rgba = new Uint8Array(32 * 32 * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 18;
    rgba[i + 1] = 20;
    rgba[i + 2] = 24;
    rgba[i + 3] = 255;
  }
  assert.equal(w.preprocessRgba(rgba, 32, 32), true);
  assert.ok(rgba[0] > 180, "Dark background should invert to light for OCR");
});

test("PWA & Security Integrity: manifest.json, sw.js precache, CSP, and SRI hashes", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.display, "standalone");
  for (const ic of manifest.icons) {
    const p = path.join(ROOT, ic.src.replace(/^\.\//, ""));
    assert.ok(fs.existsSync(p), `Missing manifest icon: ${ic.src}`);
  }

  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const m = sw.match(/PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(m, "sw.js must define PRECACHE_URLS");
  const urls = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.ok(urls.includes("./index.html"));
  assert.ok(urls.includes("./wasm/foliocheck_core.wasm"));
  for (const u of urls) {
    if (u === "./") continue;
    const rel = decodeURIComponent(u.replace(/^\.\//, ""));
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing precache asset on disk: ${u}`);
  }

  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /'wasm-unsafe-eval'/);
  assert.match(html, /xlsx-0\.20\.3\/package\/dist\/xlsx\.full\.min\.js[^>]+integrity="sha384-/);
  assert.match(html, /pdf\.js\/3\.11\.174\/pdf\.min\.js[^>]+integrity="sha384-/);
  assert.match(html, /qrcode-generator\/1\.4\.4\/qrcode\.min\.js[^>]+integrity="sha384-/);
});

const coreFiles = [
  "js/core/wasm-bridge.js",
  "js/core/state.js",
  "js/core/engines.js",
  "js/core/sync.js",
];

function loadCoreContext(enableWasm) {
  const storage = new Map();
  const mockLocalStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
    clear: () => storage.clear(),
  };
  const noop = () => {};
  const ctx = {
    window: null,
    self: null,
    globalThis: null,
    localStorage: mockLocalStorage,
    location: { href: "https://vinhosen.github.io/folio-check/", pathname: "/folio-check/", search: "", hash: "", protocol: "https:" },
    history: { replaceState: noop },
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop }, setAttribute: noop }),
      head: { appendChild: noop },
      documentElement: { getAttribute: () => "dark", setAttribute: noop },
    },
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Uint32Array,
    Float64Array,
    WebAssembly,
    URL,
    Blob,
    fetch: async () => ({ ok: false }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    Intl,
    console,
    Date,
    Math,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Promise,
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of coreFiles) {
    const code = fs.readFileSync(path.join(ROOT, f), "utf8");
    vm.runInContext(code, ctx, { filename: f });
  }
  if (enableWasm) {
    const w = createWasmHarness();
    ctx.FC.wasm._injectForTest(w.ex);
  }
  return { ctx, storage };
}

test("JS Core Modules: schema migration, WASM vs JS fallback parity, sync merge & OCR text", () => {
  const allPresent = coreFiles.every((f) => fs.existsSync(path.join(ROOT, f)));
  if (!allPresent) {
    // Phase 0 before Phase 1 extraction: skip JS core extraction checks gracefully
    return;
  }

  for (const useWasm of [false, true]) {
    const { ctx, storage } = loadCoreContext(useWasm);
    const FC = ctx.FC;

    // 1. Legacy v1 -> v2 schema migration
    const legacy = {
      cur: "Sheet1",
      st: {
        Sheet1: {
          h: 0,
          l: [0],
          s: { "0": true, "2": true },
        },
      },
    };
    const mig = FC.state.migrateLegacyState(legacy);
    assert.equal(mig.st.Sheet1.wf.schemaVersion, 2);
    assert.equal(mig.st.Sheet1.wf.rows.row_001.steps.step_1.checked, true);
    assert.equal(mig.st.Sheet1.wf.rows.row_003.steps.step_1.checked, true);
    assert.equal(mig.st.Sheet1.s["0"], true);

    // 2. Load sheets & multi-step workflow + metadata
    FC.state.setSheets(
      {
        ListA: [
          ["ลำดับ", "ชื่อ", "รหัส"],
          ["1", "สมชาย ใจดี", "A01"],
          ["2", "สมหญิง มั่นคง", "=SUM(B1:B2)"],
          ["3", "อนันต์ วัฒนา", "+CMD"],
        ],
      },
      { name: "test.xlsx", ext: "XLSX" }
    );
    assert.equal(FC.state.get("D").length, 3);
    assert.ok(storage.has("att:v2"));
    assert.ok(storage.has("att:v2s"));
    assert.ok(storage.has("att:hist:v1"));

    // Switch to 2-step workflow
    const wf = FC.state.get("WF");
    wf.steps = [
      { id: "step_1", label: "เข้างาน" },
      { id: "step_2", label: "คืนป้าย" },
    ];
    FC.state.setRowStep(0, "step_1", true);
    FC.state.setRowStep(0, "step_2", true);
    FC.state.setRowStep(1, "step_1", true);
    FC.state.setRowMeta(1, "vip", "รอรับบัตร");
    assert.equal(FC.state.isRowDone(0), true);
    assert.equal(FC.state.isRowPartial(1), true);
    assert.equal(FC.state.rowDoneCount(1), 1);

    // 3. Insights parity (JS fallback vs WASM)
    const ins = FC.engines.computeInsights(Date.now() + 60000);
    assert.equal(ins.tsCount, 3);
    assert.equal(ins.stuck.length, 1);
    assert.equal(ins.bottleneckStep.label, "คืนป้าย");
    assert.equal(ins.bottleneckStep.count, 1);

    // 4. Fuzzy search parity (exact + Thai typo)
    const rrExact = FC.engines.findRrMatches("A01");
    assert.deepEqual([...rrExact.exact], [0]);
    const rrThai = FC.engines.findRrMatches("สมชาย");
    assert.ok(rrThai.list.includes(0));
    if (useWasm) {
      const rrTypo = FC.engines.findRrMatches("สมชย");
      assert.ok(rrTypo.list.includes(0));
    }

    // 5. Diff & Reconcile parity
    const curRows = FC.state.get("D");
    const othRows = [
      ["1", "สมชาย ใจดี", "A01"],
      ["4", "มาลี ศรีทอง", "A04"],
    ];
    const diff = FC.engines.computeDiff(curRows, othRows, 1, 1);
    assert.equal(diff.matched.length, 1);
    assert.equal(diff.added.length, 1);
    assert.equal(diff.removed.length, 2);
    assert.equal(diff.added[0].label, "มาลี ศรีทอง");

    // 6. Formula-safe CSV export parity
    const expRows = FC.engines.buildExportRows();
    const csv = FC.engines.buildCsvString(expRows);
    assert.ok(csv.startsWith("\uFEFF"));
    assert.ok(csv.includes("'=SUM(B1:B2)"));
    assert.ok(csv.includes("'+CMD"));

    // 7. OCR text cleaning & rows conversion
    const cleaned = FC.engines.cleanOcrText("ส ม ช า ย   ใ จ ดี\nเเ ล ะ\n--- หน้า 1 ---\n- สมหญิง\n[ ] อนันต์");
    const ocrRows = FC.engines.ocrTextToRows(cleaned);
    assert.equal(ocrRows[0][0], "รายการ");
    assert.equal(ocrRows.length, 5);
    assert.equal(ocrRows[3][0], "สมหญิง");
    assert.equal(ocrRows[4][0], "อนันต์");

    // 8. Sync payload, base64url & tombstone merge
    const b64 = FC.sync.b64uEnc('{"t":"ghp_abc","g":"123","n":"ไทย"}');
    assert.equal(FC.sync.b64uDec(b64), '{"t":"ghp_abc","g":"123","n":"ไทย"}');

    const now = Date.now();
    const fid = FC.state.get("FILE_ID");
    const mergeRes = FC.sync.mergeRemote({
      v: 1,
      updatedAt: now,
      deleted: { old_gone: now - 1000, expired_one: now - 95 * 86400000 },
      files: [
        {
          id: "remote_new",
          name: "Remote.csv",
          ext: "CSV",
          updatedAt: now,
          cur: "Sheet1",
          sh: { Sheet1: [["ชื่อ"], ["ทดสอบ"]] },
          st: { Sheet1: { h: 0, l: [0], s: { "0": true } } },
        },
        {
          id: "old_gone",
          name: "Deleted.csv",
          ext: "CSV",
          updatedAt: now - 5000,
          cur: "Sheet1",
          sh: { Sheet1: [["ชื่อ"], ["ไม่ควรมา"]] },
          st: {},
        },
      ],
      templates: [{ id: "tpl_1", name: "2-Step", steps: [{ id: "s1", label: "A" }], updatedAt: now }],
      tplDeleted: {},
    });
    assert.equal(mergeRes.changed, true);
    const hist = FC.state.get("HIST");
    assert.ok(hist.some((x) => x.id === "remote_new"));
    assert.ok(!hist.some((x) => x.id === "old_gone"), "Deleted tombstone should block resurrection");
    assert.ok(hist.some((x) => x.id === fid));
    assert.equal(FC.state.get("WF_TPLS").length, 1);
  }
});
