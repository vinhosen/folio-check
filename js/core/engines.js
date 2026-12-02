/* FolioCheck 2.0 — Core Processing Engines (Parsers, Exporters, Insights, Diff, Fuzzy Search, OCR Preprocessing) */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  function st() {
    return FC.state;
  }

  /* === File Type Detection & Parsers === */
  function isImageFile(f) {
    if (!f) return false;
    var n = (f.name || "").toLowerCase();
    return (
      /\.(png|jpe?g|gif|webp|bmp|heic)$/.test(n) ||
      (f.type || "").indexOf("image/") === 0
    );
  }

  function isPdfFile(f) {
    if (!f) return false;
    var n = (f.name || "").toLowerCase();
    return /\.pdf$/.test(n) || (f.type || "").toLowerCase() === "application/pdf";
  }

  async function readPdf(buf) {
    var L = root.pdfjsLib;
    if (!L) throw new Error("โหลดตัวอ่าน PDF ไม่สำเร็จ");
    L.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    var pdf = await L.getDocument({ data: buf, isEvalSupported: false }).promise;
    var out = {};
    var meaningfulRows = 0;
    var totalChars = 0;
    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      var tc = await page.getTextContent();
      var its = tc.items
        .filter(function (i) {
          return i.str.trim();
        })
        .map(function (i) {
          return {
            s: i.str.trim(),
            x: i.transform[4],
            y: i.transform[5],
            e: i.transform[4] + i.width,
          };
        });
      if (page.cleanup) {
        try {
          page.cleanup();
        } catch (e) {}
      }
      if (!its.length) continue;
      its.sort(function (a, b) {
        return b.y - a.y || a.x - b.x;
      });
      var rows = [];
      its.forEach(function (t) {
        var r = rows[rows.length - 1];
        if (r && Math.abs(r.y - t.y) < 3) r.t.push(t);
        else rows.push({ y: t.y, t: [t] });
      });
      var cs = rows.map(function (r) {
        r.t.sort(function (a, b) {
          return a.x - b.x;
        });
        var c = [];
        var k = null;
        r.t.forEach(function (t) {
          if (k && t.x - k.e < 8) {
            k.s += (t.x - k.e > 1 ? " " : "") + t.s;
            k.e = t.e;
          } else {
            k = { s: t.s, x: t.x, e: t.e };
            c.push(k);
          }
        });
        return c;
      });
      var xs = [];
      cs.forEach(function (c) {
        c.forEach(function (k) {
          xs.push(k.x);
        });
      });
      xs.sort(function (a, b) {
        return a - b;
      });
      var an = [];
      xs.forEach(function (x) {
        if (!an.length || x - an[an.length - 1] > 12) an.push(x);
      });
      var pageRows = cs.map(function (c) {
        var row = an.map(function () {
          return "";
        });
        c.forEach(function (k) {
          var j = 0;
          for (var i = 0; i < an.length; i++) if (an[i] <= k.x + 6) j = i;
          row[j] = row[j] ? row[j] + " " + k.s : k.s;
        });
        return row;
      });
      pageRows.forEach(function (r) {
        var joined = r.join(" ").trim();
        if (
          !joined ||
          /^(?:scanned\s+(?:with|by)|camscanner|adobe\s+scan)/i.test(joined)
        )
          return;
        meaningfulRows++;
        totalChars += joined.replace(/\s+/g, "").length;
      });
      out["หน้า " + p] = pageRows;
    }
    if (
      !Object.keys(out).length ||
      meaningfulRows === 0 ||
      (meaningfulRows <= pdf.numPages && totalChars < 6)
    ) {
      var scErr = new Error(
        "PDF นี้เป็นภาพสแกน (กำลังสลับไปใช้ OCR อัตโนมัติ)"
      );
      scErr.code = "SCANNED_PDF";
      throw scErr;
    }
    return out;
  }

  function parseChecklistFile(f) {
    var S = st();
    var cell = S.cell;
    return new Promise(function (resolve, reject) {
      if (!f) return reject(new Error("ไม่พบไฟล์"));
      var n = (f.name || "").toLowerCase();
      var pdf = /\.pdf$/.test(n);
      if (!/\.(xlsx|xls|csv|pdf)$/.test(n)) {
        return reject(new Error("รองรับเฉพาะไฟล์ .xlsx .xls .csv .pdf"));
      }
      if (!f.size) return reject(new Error("ไฟล์ว่าง (0 ไบต์)"));
      if (f.size > S.CONSTS.MAXB) return reject(new Error("ไฟล์ใหญ่เกิน 50 MB"));
      if (pdf ? typeof root.pdfjsLib === "undefined" : typeof root.XLSX === "undefined") {
        return reject(
          new Error("โหลดตัวอ่านไฟล์ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วรีเฟรชหน้า")
        );
      }
      var r = new FileReader();
      r.onerror = function () {
        reject(new Error("อ่านไฟล์ไม่ได้"));
      };
      r.onload = async function () {
        try {
          var o;
          if (pdf) {
            o = await readPdf(new Uint8Array(r.result));
          } else {
            var wb = root.XLSX.read(new Uint8Array(r.result), {
              type: "array",
              cellDates: true,
              cellNF: true,
              dateNF: "dd/mm/yyyy",
            });
            o = {};
            wb.SheetNames.forEach(function (k, i) {
              var m = wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i];
              if (m && m.Hidden) return;
              o[k] = root.XLSX.utils
                .sheet_to_json(wb.Sheets[k], {
                  header: 1,
                  defval: "",
                  raw: false,
                  dateNF: "dd/mm/yyyy",
                })
                .map(function (x) {
                  return x.map(cell);
                });
            });
          }
          resolve({
            sheets: o,
            name: f.name,
            ext: (f.name.split(".").pop() || "DATA").toUpperCase(),
          });
        } catch (e) {
          var ne = new Error(
            e && e.message ? e.message : "อ่านไฟล์ไม่ได้ (ไฟล์อาจเสีย)"
          );
          if (e && e.code) ne.code = e.code;
          reject(ne);
        }
      };
      r.readAsArrayBuffer(f);
    });
  }

  /* === Exporters (Summary Text, Excel, Formula-Safe CSV, Print PDF) === */
  function sanitizeSheetCell(v) {
    var s = String(v == null ? "" : v);
    return /^\s*[=+\-@\t\r]/.test(s) ? "'" + s : s;
  }

  function csvEscape(v) {
    var s = sanitizeSheetCell(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildExportRows() {
    var S = st();
    var D = S.data.D;
    var C = S.data.C;
    var HN = S.data.HN;
    var WF = S.data.WF;
    var multi = S.isMultiWf();
    var hdr = ["#"]
      .concat(
        C.map(function (ci) {
          return HN[ci] || "คอลัมน์ " + (ci + 1);
        })
      )
      .concat(["สถานะรวม"]);
    if (multi) {
      WF.steps.forEach(function (stObj) {
        hdr.push(stObj.label, "เวลา: " + stObj.label);
      });
    } else {
      hdr.push("เวลาที่ตรวจสอบ");
    }
    hdr.push("แท็ก", "หมายเหตุ");
    var rows = [hdr.map(sanitizeSheetCell)];
    D.forEach(function (r, k) {
      var rd = S.getRowData(k);
      var done = S.isRowDone(k);
      var part = S.isRowPartial(k);
      var stText = done
        ? "ตรวจแล้ว"
        : part
        ? "บางส่วน (" + S.rowDoneCount(k) + "/" + WF.steps.length + ")"
        : "ยังไม่ตรวจ";
      var line = [String(k + 1)]
        .concat(
          C.map(function (ci) {
            return S.cell(r[ci]);
          })
        )
        .concat([stText]);
      if (multi) {
        WF.steps.forEach(function (stObj) {
          var so = rd && rd.steps && rd.steps[stObj.id];
          var ok = !!(so && so.checked);
          var ts = ok && so.timestamp ? S.fmtAbs(Date.parse(so.timestamp)) : "";
          line.push(ok ? "✓" : "✗", ts);
        });
      } else {
        var s1 = WF && WF.steps && WF.steps[0] ? WF.steps[0].id : "step_1";
        var st1 = rd && rd.steps && rd.steps[s1];
        line.push(
          st1 && st1.checked && st1.timestamp
            ? S.fmtAbs(Date.parse(st1.timestamp))
            : ""
        );
      }
      var tag =
        rd && rd.statusTag && rd.statusTag !== "normal"
          ? S.TAG_LABELS[rd.statusTag] || rd.statusTag
          : "";
      line.push(tag, (rd && rd.note) || "");
      rows.push(line.map(sanitizeSheetCell));
    });
    return rows;
  }

  function buildCsvString(rows) {
    var csv = FC.wasm && FC.wasm.ready ? FC.wasm.buildCsv(rows) : null;
    if (csv == null) {
      csv =
        "\uFEFF" +
        rows
          .map(function (r) {
            return r.map(csvEscape).join(",");
          })
          .join("\r\n");
    }
    return csv;
  }

  function exportBaseName() {
    var d = st().data;
    var raw = (d.FNAME || d.T || d.CUR || "foliocheck")
      .replace(/\.[^.]+$/, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .trim();
    return (raw || "foliocheck") + "_checked";
  }

  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function buildSummaryText() {
    var S = st();
    var d = S.data;
    var a = [];
    var b = [];
    d.D.forEach(function (r, k) {
      var rd = S.getRowData(k);
      var tag =
        rd && rd.statusTag && rd.statusTag !== "normal"
          ? " [" + (S.TAG_LABELS[rd.statusTag] || rd.statusTag) + "]"
          : "";
      var note = rd && rd.note ? " (" + rd.note + ")" : "";
      var extraInfo = tag + note;
      if (S.isRowDone(k)) a.push(S.lab(r, k) + extraInfo);
      else {
        var stInfo = S.isMultiWf()
          ? " (" + S.rowDoneCount(k) + "/" + d.WF.steps.length + ")"
          : "";
        b.push(S.lab(r, k) + stInfo + extraInfo);
      }
    });
    var stepLine = S.isMultiWf()
      ? "\n" +
        d.WF.steps
          .map(function (stObj) {
            var c = 0;
            d.D.forEach(function (_, k) {
              if (S.getStepChecked(k, stObj.id)) c++;
            });
            return stObj.label + ": " + c + "/" + d.D.length;
          })
          .join(" | ")
      : "";
    return (
      (d.T ? d.T + "\n" : "") +
      (Object.keys(d.SH).length > 1 ? "ชีต: " + d.CUR + "\n" : "") +
      (d.U ? d.U + "\n" : "") +
      "\nทั้งหมด " +
      d.D.length +
      " | ตรวจแล้ว " +
      a.length +
      " | ยังไม่ตรวจ " +
      b.length +
      stepLine +
      "\n\nตรวจแล้ว (" +
      a.length +
      ")\n" +
      a
        .map(function (x, i) {
          return i + 1 + ". " + x;
        })
        .join("\n") +
      "\n\nยังไม่ได้ตรวจ (" +
      b.length +
      ")\n" +
      b
        .map(function (x, i) {
          return i + 1 + ". " + x;
        })
        .join("\n")
    );
  }

  function exportChecklist(fmt, onBeforePrint, onAfterPrint) {
    var S = st();
    var d = S.data;
    if (!d.D.length) {
      S.say("ยังไม่มีข้อมูลสำหรับส่งออก");
      return;
    }
    if (fmt === "pdf") {
      var prevShown = d.SHOWN;
      if (d.D.length > d.SHOWN) {
        d.SHOWN = d.D.length;
        if (onBeforePrint) onBeforePrint();
      }
      root.print();
      if (prevShown !== d.SHOWN) {
        d.SHOWN = prevShown;
        if (onAfterPrint) onAfterPrint();
      }
      return;
    }
    var rows = buildExportRows();
    var base = exportBaseName();
    if (fmt === "xlsx") {
      if (typeof root.XLSX !== "undefined" && root.XLSX.utils && root.XLSX.writeFile) {
        var wb = root.XLSX.utils.book_new();
        var ws = root.XLSX.utils.aoa_to_sheet(rows);
        var shName =
          (d.CUR || "Checklist").replace(/[\\/?*[\]:]/g, "_").slice(0, 31) ||
          "Checklist";
        root.XLSX.utils.book_append_sheet(wb, ws, shName);
        root.XLSX.writeFile(wb, base + ".xlsx");
        S.say("ส่งออกไฟล์ " + base + ".xlsx แล้ว");
        return;
      }
      S.say("ไม่พบตัวสร้าง Excel — ส่งออกเป็น CSV แทน");
      fmt = "csv";
    }
    var csv = buildCsvString(rows);
    triggerDownload(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
      base + ".csv"
    );
    S.say("ส่งออกไฟล์ " + base + ".csv แล้ว");
  }

  /* === Timeline & Bottleneck Insights === */
  function computeInsights(nowTs) {
    var S = st();
    var D = S.data.D;
    var WF = S.data.WF;
    var now = nowTs || Date.now();
    var multi = S.isMultiWf();
    var pad2 = function (n) {
      return n < 10 ? "0" + n : String(n);
    };
    if (FC.wasm && FC.wasm.ready && D.length && WF && WF.steps && WF.steps.length) {
      var sc = WF.steps.length;
      var mat = new Float64Array(D.length * sc);
      for (var rk = 0; rk < D.length; rk++) {
        var rd0 = S.getRowData(rk);
        if (!rd0 || !rd0.steps) continue;
        var base = rk * sc;
        for (var si = 0; si < sc; si++) {
          var so0 = rd0.steps[WF.steps[si].id];
          if (so0 && so0.checked) {
            var t0 = so0.timestamp ? Date.parse(so0.timestamp) : NaN;
            mat[base + si] = !isNaN(t0) && t0 > 0 ? t0 : -1;
          }
        }
      }
      var wr = FC.wasm.computeInsights(mat, sc, new Date(now).getTimezoneOffset());
      if (wr) {
        var wPeak =
          wr.ph >= 0
            ? pad2(wr.ph) + ":00–" + pad2((wr.ph + 1) % 24) + ":00 (" + wr.pc + ")"
            : "-";
        var wBneck =
          wr.bi > 0 && wr.bc > 0 && WF.steps[wr.bi]
            ? { label: WF.steps[wr.bi].label, count: wr.bc }
            : null;
        var wStuck = (wr.st || []).map(function (it) {
          var k0 = it[0];
          var dc0 = it[1];
          var fts = it[2];
          return {
            k: k0,
            label: S.lab(D[k0], k0),
            doneCount: dc0,
            totalSteps: sc,
            firstTs: fts,
            ageMs: fts != null ? Math.max(0, now - fts) : null,
          };
        });
        return {
          tsCount: wr.tc,
          avgCycleMs: wr.avg,
          peakLabel: wPeak,
          stuck: wStuck,
          bottleneckStep: wBneck,
        };
      }
    }
    var tsList = [];
    var hourMap = {};
    var durations = [];
    var stuck = [];
    var firstId = WF && WF.steps && WF.steps[0] ? WF.steps[0].id : "step_1";
    var lastId =
      WF && WF.steps && WF.steps.length
        ? WF.steps[WF.steps.length - 1].id
        : firstId;
    D.forEach(function (r, k) {
      var rd = S.getRowData(k);
      if (!rd || !rd.steps) return;
      var rowFirstTs = null;
      WF.steps.forEach(function (stObj) {
        var so = rd.steps[stObj.id];
        if (so && so.checked && so.timestamp) {
          var t = Date.parse(so.timestamp);
          if (!isNaN(t)) {
            tsList.push(t);
            var hh = new Date(t).getHours();
            hourMap[hh] = (hourMap[hh] || 0) + 1;
            if (rowFirstTs === null || t < rowFirstTs) rowFirstTs = t;
          }
        }
      });
      if (multi) {
        var s0 = rd.steps[firstId];
        var sN = rd.steps[lastId];
        if (
          s0 &&
          s0.checked &&
          s0.timestamp &&
          sN &&
          sN.checked &&
          sN.timestamp
        ) {
          var t0j = Date.parse(s0.timestamp);
          var tNj = Date.parse(sN.timestamp);
          if (!isNaN(t0j) && !isNaN(tNj) && tNj >= t0j) durations.push(tNj - t0j);
        }
        if (S.isRowPartial(k)) {
          stuck.push({
            k: k,
            label: S.lab(r, k),
            doneCount: S.rowDoneCount(k),
            totalSteps: WF.steps.length,
            firstTs: rowFirstTs,
            ageMs: rowFirstTs ? Math.max(0, now - rowFirstTs) : null,
          });
        }
      }
    });
    stuck.sort(function (a, b) {
      if (a.firstTs == null && b.firstTs == null) return a.k - b.k;
      if (a.firstTs == null) return 1;
      if (b.firstTs == null) return -1;
      return a.firstTs - b.firstTs;
    });
    var avgCycleMs = durations.length
      ? Math.round(
          durations.reduce(function (p, c) {
            return p + c;
          }, 0) / durations.length
        )
      : null;
    var peakH = -1;
    var peakCnt = 0;
    Object.keys(hourMap).forEach(function (h) {
      if (hourMap[h] > peakCnt) {
        peakCnt = hourMap[h];
        peakH = +h;
      }
    });
    var peakLabel =
      peakH >= 0
        ? pad2(peakH) + ":00–" + pad2((peakH + 1) % 24) + ":00 (" + peakCnt + ")"
        : "-";
    var bottleneckStep = null;
    if (multi && D.length) {
      var maxPending = 0;
      WF.steps.forEach(function (stObj, idx) {
        if (idx === 0) return;
        var prevSt = WF.steps[idx - 1];
        var pending = 0;
        D.forEach(function (_, k) {
          if (S.getStepChecked(k, prevSt.id) && !S.getStepChecked(k, stObj.id))
            pending++;
        });
        if (pending > maxPending) {
          maxPending = pending;
          bottleneckStep = { label: stObj.label, count: pending };
        }
      });
    }
    return {
      tsCount: tsList.length,
      avgCycleMs: avgCycleMs,
      peakLabel: peakLabel,
      stuck: stuck,
      bottleneckStep: bottleneckStep,
    };
  }

  /* === Fuzzy Search & Rapid Return Helpers === */
  function findRrMatches(qRaw) {
    var S = st();
    var D = S.data.D;
    var C = S.data.C;
    var HY = S.data.HY;
    var q = (qRaw || "").trim().toLowerCase();
    if (q && FC.wasm && FC.wasm.ready && D.length) {
      var rowLines = D.map(function (r, k) {
        return (
          String(k + 1) +
          "\t" +
          C.map(function (ci) {
            return S.cell(r[ci]).replace(/[\r\n\t]+/g, " ").toLowerCase();
          }).join("\t")
        );
      });
      var wr = FC.wasm.fuzzySearch(q, rowLines, 100);
      if (wr && Array.isArray(wr.e) && Array.isArray(wr.l)) {
        return { exact: wr.e, list: wr.l };
      }
    }
    var exact = [];
    var partial = [];
    D.forEach(function (r, k) {
      var idxStr = String(k + 1);
      var hasExact =
        q &&
        (idxStr === q ||
          C.some(function (ci) {
            return S.cell(r[ci]).toLowerCase() === q;
          }));
      if (hasExact) {
        exact.push(k);
        return;
      }
      if (!q || HY[k].indexOf(q) > -1 || idxStr === q) partial.push(k);
    });
    return { exact: exact, list: exact.concat(partial) };
  }

  function resolveRrStep(k, selectedStep) {
    var WF = st().data.WF;
    if (selectedStep && selectedStep !== "__next__") return selectedStep;
    for (var i = 0; i < WF.steps.length; i++) {
      if (!st().getStepChecked(k, WF.steps[i].id)) return WF.steps[i].id;
    }
    return WF.steps[WF.steps.length - 1].id;
  }

  function stepLabelById(id) {
    var WF = st().data.WF;
    for (var i = 0; i < WF.steps.length; i++) {
      if (WF.steps[i].id === id) return WF.steps[i].label;
    }
    return id;
  }

  /* === Diff / Reconcile Engine === */
  function diffNormKey(v) {
    return st().cell(v).replace(/\s+/g, " ").toLowerCase();
  }

  function computeDiff(curRows, otherRows, curColIdx, otherColIdx) {
    var S = st();
    if (FC.wasm && FC.wasm.ready) {
      var cKeys = curRows.map(function (r) {
        return diffNormKey(r[curColIdx]).replace(/\n/g, " ");
      });
      var oKeys = otherRows.map(function (r) {
        return diffNormKey(r[otherColIdx]).replace(/\n/g, " ");
      });
      var wr = FC.wasm.computeDiff(cKeys, oKeys);
      if (wr && Array.isArray(wr.m) && Array.isArray(wr.a) && Array.isArray(wr.r)) {
        return {
          matched: wr.m.map(function (pair) {
            var k = pair[0];
            var oi = pair[1];
            var r = curRows[k];
            return {
              key: cKeys[k],
              label: S.cell(r[curColIdx]) || S.lab(r, k),
              k: k,
              curRow: r,
              otherRow: otherRows[oi],
            };
          }),
          added: wr.a.map(function (oi) {
            var r = otherRows[oi];
            return {
              key: oKeys[oi],
              label: S.cell(r[otherColIdx]),
              row: r,
            };
          }),
          removed: wr.r.map(function (k) {
            var r = curRows[k];
            return {
              key: cKeys[k],
              label: S.cell(r[curColIdx]) || S.lab(r, k),
              k: k,
              row: r,
            };
          }),
        };
      }
    }
    var curSeen = {};
    var otherSeen = {};
    var matched = [];
    var added = [];
    var removed = [];
    curRows.forEach(function (r, k) {
      var key = diffNormKey(r[curColIdx]);
      if (!key) return;
      if (!curSeen[key]) curSeen[key] = [];
      curSeen[key].push({ k: k, row: r });
    });
    otherRows.forEach(function (r, idx) {
      var key = diffNormKey(r[otherColIdx]);
      if (!key) return;
      if (!otherSeen[key]) otherSeen[key] = { idx: idx, row: r };
    });
    curRows.forEach(function (r, k) {
      var key = diffNormKey(r[curColIdx]);
      var lbl = S.cell(r[curColIdx]) || S.lab(r, k);
      if (!key) return;
      if (otherSeen[key]) {
        matched.push({
          key: key,
          label: lbl,
          k: k,
          curRow: r,
          otherRow: otherSeen[key].row,
        });
      } else {
        removed.push({ key: key, label: lbl, k: k, row: r });
      }
    });
    var seenAdded = {};
    otherRows.forEach(function (r) {
      var key = diffNormKey(r[otherColIdx]);
      if (!key || curSeen[key] || seenAdded[key]) return;
      seenAdded[key] = true;
      added.push({ key: key, label: S.cell(r[otherColIdx]), row: r });
    });
    return { matched: matched, added: added, removed: removed };
  }

  function importAddedRows() {
    var S = st();
    var d = S.data;
    var DIFF = d.DIFF;
    if (!DIFF.result || !DIFF.result.added.length) return 0;
    var maxW = d.C.length ? Math.max.apply(null, d.C) + 1 : 1;
    var colMap = {};
    d.C.forEach(function (ci) {
      var hn = diffNormKey(d.HN[ci] || "");
      var oi = -1;
      DIFF.otherHeaders.forEach(function (oh, idx) {
        if (oi < 0 && hn && diffNormKey(oh) === hn) oi = idx;
      });
      colMap[ci] = oi;
    });
    var addedCount = 0;
    DIFF.result.added.forEach(function (it) {
      var nr = [];
      for (var j = 0; j < maxW; j++) nr.push("");
      d.C.forEach(function (ci) {
        var oi = colMap[ci];
        if (oi >= 0 && it.row[oi] != null) nr[ci] = S.cell(it.row[oi]);
        else if (ci === DIFF.curCol) nr[ci] = S.cell(it.row[DIFF.otherCol]);
        else if (it.row[ci] != null) nr[ci] = S.cell(it.row[ci]);
      });
      d.SH[d.CUR].push(nr);
      addedCount++;
    });
    d.RAW = d.SH[d.CUR];
    S.full();
    S.save();
    return addedCount;
  }

  /* === OCR Text Cleaning & Image Preprocessing === */
  function cleanOcrText(raw) {
    var lines = String(raw || "")
      .replace(/\r\n?/g, "\n")
      .split("\n");
    var out = [];
    var thaiCluster =
      "(?:[\u0E40-\u0E44]?[\u0E01-\u0E2E][\u0E30-\u0E3A\u0E47-\u0E4E]*)";
    var spacedThaiRe = new RegExp(
      "(^|\\s)(" + thaiCluster + "(?: " + thaiCluster + "){1,})(?=\\s|$)",
      "g"
    );
    for (var i = 0; i < lines.length; i++) {
      var s = lines[i];
      if (s.normalize) {
        try {
          s = s.normalize("NFC");
        } catch (e) {}
      }
      s = s.replace(/[\u200B-\u200D\uFEFF]/g, "");
      s = s.replace(/\u0E40\u0E40/g, "\u0E41");
      s = s.replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, "$1\u0E33");
      s = s.replace(/[ \t]+([\u0E30-\u0E3A\u0E47-\u0E4E])/g, "$1");
      s = s.replace(/([\u0E40-\u0E44])[ \t]+([\u0E01-\u0E2E])/g, "$1$2");
      s = s.replace(spacedThaiRe, function (_, lead, seq) {
        return lead + seq.replace(/ /g, "");
      });
      s = s.replace(/[ \t]{2,}/g, " ").trim();
      if (!s) continue;
      if (!/[\u0E00-\u0E7FA-Za-z0-9]/.test(s)) continue;
      out.push(s);
    }
    return out.join("\n");
  }

  function ocrTextToRows(text) {
    var lines = String(text || "")
      .split(/\r?\n/)
      .filter(function (l) {
        return !/^\s*-{2,}\s*หน้า\s*\d+\s*-{2,}\s*$/.test(l);
      })
      .map(function (l) {
        return l.replace(/^\s*(?:[-*•]+|\[[ xX]?\])\s+/, "").trim();
      })
      .filter(Boolean);
    var out = [["รายการ"]];
    lines.forEach(function (l) {
      out.push([l]);
    });
    return out;
  }

  function preprocessCanvasForOcr(srcCanvas, enhance) {
    var w = srcCanvas.width;
    var h = srcCanvas.height;
    var pad = 24;
    var out = document.createElement("canvas");
    out.width = w + pad * 2;
    out.height = h + pad * 2;
    var octx = out.getContext("2d", { willReadFrequently: true });
    octx.fillStyle = "#FFFFFF";
    octx.fillRect(0, 0, out.width, out.height);
    if (!enhance) {
      octx.drawImage(srcCanvas, pad, pad);
      return out;
    }
    var sctx = srcCanvas.getContext("2d", { willReadFrequently: true });
    var img = sctx.getImageData(0, 0, w, h);
    if (FC.wasm && FC.wasm.ready && FC.wasm.preprocessRgba(img.data, w, h)) {
      octx.putImageData(img, pad, pad);
      return out;
    }
    var d = img.data;
    var n = w * h;
    var gray = new Uint8Array(n);
    var gHist = new Uint32Array(256);
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      var g = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
      gray[i] = g;
      gHist[g]++;
    }
    var p75 = 0;
    var acc = 0;
    var t75 = n * 0.75;
    for (var b = 0; b < 256; b++) {
      acc += gHist[b];
      if (acc >= t75) {
        p75 = b;
        break;
      }
    }
    if (p75 < 110) {
      for (var i2 = 0; i2 < n; i2++) gray[i2] = 255 - gray[i2];
    }
    var gCanvas = document.createElement("canvas");
    gCanvas.width = w;
    gCanvas.height = h;
    var gCtx = gCanvas.getContext("2d", { willReadFrequently: true });
    var gImg = gCtx.createImageData(w, h);
    var gd = gImg.data;
    for (var i3 = 0, p3 = 0; i3 < n; i3++, p3 += 4) {
      var v0 = gray[i3];
      gd[p3] = gd[p3 + 1] = gd[p3 + 2] = v0;
      gd[p3 + 3] = 255;
    }
    gCtx.putImageData(gImg, 0, 0);
    var tiny = document.createElement("canvas");
    tiny.width = Math.max(12, Math.round(w / 28));
    tiny.height = Math.max(12, Math.round(h / 28));
    var tCtx = tiny.getContext("2d");
    tCtx.imageSmoothingEnabled = true;
    tCtx.drawImage(gCanvas, 0, 0, tiny.width, tiny.height);
    var bgCanvas = document.createElement("canvas");
    bgCanvas.width = w;
    bgCanvas.height = h;
    var bgCtx = bgCanvas.getContext("2d", { willReadFrequently: true });
    bgCtx.imageSmoothingEnabled = true;
    bgCtx.drawImage(tiny, 0, 0, w, h);
    var bgData = bgCtx.getImageData(0, 0, w, h).data;
    var norm = new Uint8Array(n);
    var nHist = new Uint32Array(256);
    for (var i4 = 0, p4 = 0; i4 < n; i4++, p4 += 4) {
      var bg = bgData[p4];
      if (bg < 40) bg = 40;
      var nv = Math.round((gray[i4] / bg) * 245);
      if (nv > 255) nv = 255;
      norm[i4] = nv;
      nHist[nv]++;
    }
    var lo = 0;
    var hi = 255;
    var c2 = 0;
    var tLo = n * 0.02;
    var tHi = n * 0.88;
    for (var b1 = 0; b1 < 256; b1++) {
      c2 += nHist[b1];
      if (c2 >= tLo) {
        lo = b1;
        break;
      }
    }
    c2 = 0;
    for (var b2 = 0; b2 < 256; b2++) {
      c2 += nHist[b2];
      if (c2 >= tHi) {
        hi = b2;
        break;
      }
    }
    if (lo > 165) lo = 165;
    if (hi < lo + 35) hi = Math.min(255, lo + 35);
    var span = hi - lo;
    var outImg = octx.createImageData(w, h);
    var od = outImg.data;
    for (var i5 = 0, p5 = 0; i5 < n; i5++, p5 += 4) {
      var sv = Math.round(((norm[i5] - lo) * 255) / span);
      if (sv < 0) sv = 0;
      else if (sv > 228) sv = 255;
      else if (sv < 180) sv = Math.round(sv * 0.85);
      od[p5] = od[p5 + 1] = od[p5 + 2] = sv;
      od[p5 + 3] = 255;
    }
    octx.putImageData(outImg, pad, pad);
    gCanvas.width = 0;
    gCanvas.height = 0;
    tiny.width = 0;
    tiny.height = 0;
    bgCanvas.width = 0;
    bgCanvas.height = 0;
    return out;
  }

  function makePreviewThumb(canvas) {
    try {
      var tw = Math.min(240, canvas.width);
      var th = Math.max(1, Math.round(canvas.height * (tw / canvas.width)));
      var c = document.createElement("canvas");
      c.width = tw;
      c.height = th;
      c.getContext("2d").drawImage(canvas, 0, 0, tw, th);
      var url = c.toDataURL("image/jpeg", 0.8);
      c.width = 0;
      c.height = 0;
      return url;
    } catch (e) {
      return "";
    }
  }

  async function decodeImageSource(file) {
    if (typeof root.createImageBitmap === "function") {
      try {
        var bmp = await root.createImageBitmap(file, {
          imageOrientation: "from-image",
        });
        return {
          img: bmp,
          w: bmp.width,
          h: bmp.height,
          close: function () {
            try {
              bmp.close();
            } catch (e) {}
          },
        };
      } catch (e) {}
    }
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var im = new Image();
      im.onload = function () {
        resolve({
          img: im,
          w: im.naturalWidth || im.width,
          h: im.naturalHeight || im.height,
          close: function () {
            URL.revokeObjectURL(url);
          },
        });
      };
      im.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("decode_failed"));
      };
      im.src = url;
    });
  }

  async function prepareImageCanvasForOcr(file, rotDeg, enhance) {
    var dec = null;
    try {
      dec = await decodeImageSource(file);
      var sw = dec.w;
      var sh = dec.h;
      if (!sw || !sh) return null;
      var maxSide = Math.max(sw, sh);
      var scale = 1;
      if (maxSide > 2000) scale = 2000 / maxSide;
      else if (maxSide < 1200) scale = Math.min(2, 2000 / maxSide);
      var dw = Math.max(1, Math.round(sw * scale));
      var dh = Math.max(1, Math.round(sh * scale));
      var rot = (((rotDeg || 0) % 360) + 360) % 360;
      var work = document.createElement("canvas");
      work.width = rot === 90 || rot === 270 ? dh : dw;
      work.height = rot === 90 || rot === 270 ? dw : dh;
      var ctx = work.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, work.width, work.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.translate(work.width / 2, work.height / 2);
      if (rot) ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(dec.img, -dw / 2, -dh / 2, dw, dh);
      var finalCanvas = preprocessCanvasForOcr(work, enhance);
      work.width = 0;
      work.height = 0;
      return { canvas: finalCanvas, previewUrl: makePreviewThumb(finalCanvas) };
    } catch (e) {
      return null;
    } finally {
      if (dec && dec.close) dec.close();
    }
  }

  FC.engines = {
    isImageFile: isImageFile,
    isPdfFile: isPdfFile,
    readPdf: readPdf,
    parseChecklistFile: parseChecklistFile,
    sanitizeSheetCell: sanitizeSheetCell,
    csvEscape: csvEscape,
    buildExportRows: buildExportRows,
    buildCsvString: buildCsvString,
    buildSummaryText: buildSummaryText,
    exportBaseName: exportBaseName,
    triggerDownload: triggerDownload,
    exportChecklist: exportChecklist,
    computeInsights: computeInsights,
    findRrMatches: findRrMatches,
    resolveRrStep: resolveRrStep,
    stepLabelById: stepLabelById,
    diffNormKey: diffNormKey,
    computeDiff: computeDiff,
    importAddedRows: importAddedRows,
    cleanOcrText: cleanOcrText,
    ocrTextToRows: ocrTextToRows,
    preprocessCanvasForOcr: preprocessCanvasForOcr,
    makePreviewThumb: makePreviewThumb,
    decodeImageSource: decodeImageSource,
    prepareImageCanvasForOcr: prepareImageCanvasForOcr,
  };
})(typeof window !== "undefined" ? window : globalThis);
