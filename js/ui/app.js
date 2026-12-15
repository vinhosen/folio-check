/* FolioCheck 2.0 — Presentation Controller for All 7 Workspaces & Modals */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  function $(i) {
    return document.getElementById(i);
  }

  var S = FC.state;
  var E = FC.engines;
  var Y = FC.sync;
  var M = FC.media;
  var R = FC.router;
  var V = FC.viz;

  /* === Toast & Confirmation Modal === */
  var tt = null;
  function say(t) {
    var e = $("toast");
    if (!e) return;
    e.textContent = t;
    e.classList.add("on");
    clearTimeout(tt);
    tt = setTimeout(function () {
      e.classList.remove("on");
    }, 2600);
  }

  FC.events.on("toast", say);
  FC.events.on("state:status", function (info) {
    var e = $("sv");
    if (!e) return;
    e.textContent = info.text || "";
    e.className = "hd-status" + (info.bad ? " no" : "");
  });

  var AM = {
    clr: "ผลการติ๊กทั้งหมดของชีตนี้จะถูกล้าง",
    nw: "รายการและผลการเช็คที่บันทึกไว้จะถูกล้าง และต้องอัปโหลดไฟล์ใหม่",
  };
  var DF = null;
  function confirmAction(title, msg, fn) {
    var d = $("dlg");
    if (!d || !d.showModal) {
      fn();
      return;
    }
    $("dt").textContent = title + "?";
    $("dm").textContent = msg;
    DF = fn;
    d.showModal();
  }
  function arm(id, label, fn) {
    var el = $(id);
    if (!el) return;
    el.addEventListener("click", function () {
      confirmAction(label, AM[id] || label, fn);
    });
  }

  /* === Theme Management (Dark #101010 Default + Preserves att:theme) === */
  function currentTheme() {
    return (
      document.documentElement.getAttribute("data-theme") ||
      (function () {
        try {
          var t = localStorage.getItem(S.CONSTS.THEME_KEY);
          if (t === "light" || t === "dark") return t;
        } catch (e) {}
        return "dark";
      })()
    );
  }

  function applyTheme(next) {
    var t = next === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    try {
      localStorage.setItem(S.CONSTS.THEME_KEY, t);
    } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t === "light" ? "#F3F0E8" : "#101010");
    var lbl = $("sync-theme-lbl");
    if (lbl) lbl.textContent = t === "light" ? "Light (#F3F0E8)" : "Dark (#101010)";
    document.querySelectorAll("[data-set-theme]").forEach(function (b) {
      b.classList.toggle("p", b.dataset.setTheme === t);
    });
  }

  /* === Nav Badges & Diagnostics === */
  function updateTelemetry() {
    var d = S.data;
    var rowCnt = d.D.length;
    var navChkBadge = $("nav-cnt-checklist");
    if (navChkBadge) {
      navChkBadge.textContent = rowCnt ? String(rowCnt) : "—";
    }
    var navHistBadge = $("nav-cnt-history");
    if (navHistBadge) {
      navHistBadge.textContent = String(d.HIST.length);
    }
    var hc = $("hist-cnt");
    if (hc) {
      hc.textContent = d.HIST.length;
      hc.classList.toggle("hide", !d.HIST.length);
    }

    var wasmReady = !!(FC.wasm && FC.wasm.ready);
    var railWasm = $("rail-wasm-pill");
    if (railWasm) {
      railWasm.textContent = wasmReady ? "Rust WASM v" + FC.wasm.version : "JS Fallback";
    }
    var diagWasm = $("diag-wasm");
    if (diagWasm) {
      diagWasm.textContent = wasmReady
        ? "Rust WebAssembly v" + FC.wasm.version
        : "JS Fallback";
    }
    var diagOffline = $("diag-offline");
    if (diagOffline) {
      diagOffline.textContent =
        "serviceWorker" in navigator && location.protocol !== "file:"
          ? navigator.onLine
            ? "Online (Service Worker Ready)"
            : "Offline (Cached)"
          : "Local File Mode";
    }
  }

  /* === 1. Home / Workspace View === */
  function renderHomeView() {
    var d = S.data;
    var activeCard = $("home-active-card");
    if (activeCard) {
      if (d.RAW.length && d.D.length) {
        var done = 0;
        d.D.forEach(function (_, k) {
          if (S.isRowDone(k)) done++;
        });
        var pct = d.D.length ? Math.round((done * 100) / d.D.length) : 0;
        activeCard.classList.remove("hide");
        $("home-active-name").textContent = d.FNAME || d.T || d.CUR;
        $("home-active-meta").textContent =
          "ชีต: " +
          d.CUR +
          " · " +
          done +
          "/" +
          d.D.length +
          " รายการ (" +
          pct +
          "%)";
      } else {
        activeCard.classList.add("hide");
      }
    }
    var rec = $("home-recent-list");
    if (rec) {
      if (!d.HIST.length) {
        rec.innerHTML =
          '<div class="dp" style="padding:14px 0">ยังไม่มีประวัติไฟล์ที่เคยใช้งาน</div>';
      } else {
        rec.innerHTML = d.HIST.slice(0, 5)
          .map(function (it) {
            var m = S.histMetrics(it);
            return (
              '<div class="hist-row" data-hid="' +
              S.esc(it.id) +
              '" tabindex="0" role="button">' +
              '<div class="hist-main">' +
              '<div><span class="hist-ext">' +
              S.esc(it.ext || "FILE") +
              '</span> <span class="hist-name">' +
              S.esc(it.name) +
              "</span></div>" +
              '<div class="hist-meta"><span class="rel-t" data-ts="' +
              it.updatedAt +
              '">' +
              S.esc(S.fmtRel(it.updatedAt)) +
              "</span></div>" +
              "</div>" +
              '<span class="hist-stat' +
              (m.tot && m.chk === m.tot ? " done" : "") +
              '">' +
              m.chk +
              "/" +
              m.tot +
              " (" +
              m.pct +
              "%)</span>" +
              "</div>"
            );
          })
          .join("");
      }
    }
  }

  function failUpload(t) {
    var e = $("err");
    if (!e) return;
    e.className = "no";
    e.textContent = t;
  }

  function busyUpload(on, nm) {
    S.data.BUSY = on;
    var up = $("up");
    if (up) up.classList.toggle("ld", !!on);
    var e = $("err");
    if (on && e) {
      e.className = "dp";
      e.textContent = "กำลังอ่านไฟล์" + (nm ? " " + nm : "") + "…";
    }
  }

  function handleUpload(f) {
    if (!f) return;
    if ($("err")) $("err").textContent = "";
    if (S.data.BUSY) {
      failUpload("กำลังประมวลผลไฟล์ก่อนหน้า รอสักครู่");
      return;
    }
    if (E.isImageFile(f)) {
      R.go("ocr-lab");
      startOcrFile(f);
      return;
    }
    var my = ++S.data.TOK;
    busyUpload(1, f.name);
    E.parseChecklistFile(f)
      .then(function (res) {
        if (my !== S.data.TOK) return;
        S.setSheets(res.sheets, { name: res.name, ext: res.ext });
        busyUpload(0);
        if ($("err")) $("err").textContent = "";
        R.go("checklist");
      })
      .catch(function (e) {
        if (my !== S.data.TOK) return;
        busyUpload(0);
        if (e && e.code === "SCANNED_PDF") {
          if ($("err")) $("err").textContent = "";
          say("ตรวจพบ PDF แบบสแกน — กำลังเปิดหน้า OCR อัตโนมัติ");
          R.go("ocr-lab");
          startOcrFile(f);
          return;
        }
        failUpload((e && e.message) || "อ่านไฟล์ไม่ได้");
      });
  }

  /* === 2. Checklist Workspace View === */
  function updateWfBtn() {
    var b = $("wf-btn");
    var l = $("wf-btn-lbl");
    if (!b || !l) return;
    var multi = S.isMultiWf();
    b.setAttribute("data-multi", multi ? "1" : "0");
    l.textContent = multi
      ? "โหมด: " + S.data.WF.steps.length + " ขั้น"
      : "โหมด: 1 ขั้น";
  }

  function shopts() {
    var d = S.data;
    var n = Object.keys(d.SH);
    if ($("shb")) $("shb").classList.toggle("hide", n.length < 2);
    if ($("sh")) {
      $("sh").innerHTML = n
        .map(function (x) {
          return (
            '<option value="' +
            S.esc(x) +
            '"' +
            (x === d.CUR ? " selected" : "") +
            ">" +
            S.esc(x) +
            " (" +
            d.SH[x].filter(function (r) {
              return r.some(Boolean);
            }).length +
            " แถว)</option>"
          );
        })
        .join("");
    }
  }

  function chips() {
    var d = S.data;
    if ($("chips")) {
      $("chips").innerHTML = d.C.map(function (i) {
        return (
          '<label><input type="checkbox" data-c="' +
          i +
          '"' +
          (d.LC.indexOf(i) > -1 ? " checked" : "") +
          ">" +
          S.esc(d.HN[i]) +
          "</label>"
        );
      }).join("");
    }
    if ($("hr")) $("hr").value = d.HR + 1;
  }

  function rowMetaHtml(k, showMeta) {
    var r = S.getRowData(k);
    var tag = r && r.statusTag && r.statusTag !== "normal" ? r.statusTag : "";
    var note = r && r.note ? r.note : "";
    var out = "";
    if (tag) {
      out +=
        '<span class="tag-bd tag-' +
        S.esc(tag) +
        '">' +
        S.esc(S.TAG_LABELS[tag] || tag) +
        "</span>";
    }
    if (note) {
      out +=
        '<span class="note-txt" title="' +
        S.esc(note) +
        '">' +
        S.esc(note) +
        "</span>";
    }
    if (showMeta || tag || note) {
      out +=
        '<button type="button" class="rm-btn' +
        (tag || note ? " has" : "") +
        '" data-rm="' +
        k +
        '" aria-label="แท็กและหมายเหตุ" title="แท็กและหมายเหตุ">✎</button>';
    }
    return out;
  }

  function renderStepFilterBar() {
    var bar = $("wf-fbar");
    var d = S.data;
    if (!bar) return;
    if (!S.isMultiWf() || !d.D.length) {
      bar.classList.add("hide");
      bar.innerHTML = "";
      d.STEP_FILTER = "all";
      return;
    }
    bar.classList.remove("hide");
    var parts = [
      '<button type="button" class="wf-fchip' +
        (d.STEP_FILTER === "all" ? " on" : "") +
        '" data-sf="all">ทุกขั้นตอน</button>',
    ];
    d.WF.steps.forEach(function (stObj) {
      var rem = 0;
      d.D.forEach(function (_, k) {
        if (!S.getStepChecked(k, stObj.id)) rem++;
      });
      var key = "miss:" + stObj.id;
      parts.push(
        '<button type="button" class="wf-fchip' +
          (d.STEP_FILTER === key ? " on" : "") +
          '" data-sf="' +
          S.esc(key) +
          '">รอ: ' +
          S.esc(stObj.label) +
          " <b>" +
          rem +
          "</b></button>"
      );
    });
    var issueCnt = 0;
    d.D.forEach(function (_, k) {
      var rd = S.getRowData(k);
      if (rd && rd.statusTag && rd.statusTag !== "normal") issueCnt++;
    });
    if (issueCnt) {
      parts.push(
        '<button type="button" class="wf-fchip' +
          (d.STEP_FILTER === "tagged" ? " on" : "") +
          '" data-sf="tagged">มีแท็ก <b>' +
          issueCnt +
          "</b></button>"
      );
    }
    bar.innerHTML = parts.join("");
  }

  function renderInsights(force, badgeCount) {
    var acc = $("ins-acc");
    var body = $("ins-body");
    var cntEl = $("ins-cnt");
    var d = S.data;
    if (!body || !cntEl) return;
    if (!force && acc && !acc.open) {
      if (badgeCount != null) cntEl.textContent = badgeCount;
      body.dataset.dirty = "1";
      return;
    }
    delete body.dataset.dirty;
    var multi = S.isMultiWf();
    var ins = E.computeInsights();
    cntEl.textContent = multi ? ins.stuck.length : ins.tsCount;
    if (!d.D.length || (!ins.tsCount && !ins.stuck.length)) {
      body.innerHTML =
        '<div class="dp">ยังไม่มีบันทึกเวลา (ระบบจะคำนวณอัตโนมัติเมื่อเริ่มติ๊กรายการ)</div>';
      return;
    }
    var stepCounts = d.WF.steps.map(function (stObj) {
      var c = 0;
      d.D.forEach(function (_, k) {
        if (S.getStepChecked(k, stObj.id)) c++;
      });
      return c;
    });
    var html =
      '<div class="ins-grid">' +
      '<div class="ins-stat"><span>ช่วงหนาแน่นสุด</span><b>' +
      S.esc(ins.peakLabel) +
      "</b></div>" +
      '<div class="ins-stat"><span>' +
      (multi ? "เวลาเฉลี่ยจบงาน" : "บันทึกเวลาแล้ว") +
      "</span><b>" +
      (multi ? S.esc(S.fmtDur(ins.avgCycleMs)) : ins.tsCount + " ครั้ง") +
      "</b></div>" +
      "</div>";
    if (multi) {
      html += V.renderInsightsChart(body, d.WF.steps, stepCounts, d.D.length);
    }
    if (ins.bottleneckStep) {
      html +=
        '<div class="ins-line"><span class="dp">คอขวดหลัก</span><strong>รอ ' +
        S.esc(ins.bottleneckStep.label) +
        " (" +
        ins.bottleneckStep.count +
        ")</strong></div>";
    }
    if (multi && ins.stuck.length) {
      html +=
        '<div class="dp" style="margin-top:2px">ค้างขั้นตอนกลาง (เรียงจากรอนานสุด)</div><div class="ins-stuck">' +
        ins.stuck
          .slice(0, 15)
          .map(function (it) {
            var age =
              it.ageMs != null
                ? S.fmtDur(it.ageMs)
                : it.doneCount + "/" + it.totalSteps;
            return (
              '<div class="ins-stuck-item"><span>' +
              (it.k + 1) +
              ". " +
              S.esc(it.label) +
              '</span><span class="ins-stuck-age">' +
              S.esc(age) +
              "</span></div>"
            );
          })
          .join("") +
        "</div>";
    }
    body.innerHTML = html;
  }

  function summary() {
    var d = S.data;
    var a = [];
    var b = [];
    var partCnt = 0;
    var ts1Cnt = 0;
    var multi = S.isMultiWf();
    var s1Id =
      d.WF && d.WF.steps && d.WF.steps[0] ? d.WF.steps[0].id : "step_1";
    d.D.forEach(function (r, k) {
      var done = S.isRowDone(k);
      (done ? a : b).push(S.lab(r, k));
      if (multi) {
        if (!done && S.isRowPartial(k)) partCnt++;
      } else if (done) {
        var rd = S.getRowData(k);
        var so = rd && rd.steps && rd.steps[s1Id];
        if (so && so.checked && so.timestamp) ts1Cnt++;
      }
    });
    var li = function (l) {
      return l
        .map(function (x) {
          return "<li>" + S.esc(x) + "</li>";
        })
        .join("");
    };
    var n = d.D.length;
    var p = n ? Math.round((a.length * 100) / n) : 0;

    if ($("lt")) $("lt").textContent = n;
    if ($("lc")) $("lc").textContent = a.length;
    if ($("lu")) $("lu").textContent = b.length;
    if ($("sc")) $("sc").textContent = a.length;
    if ($("su")) $("su").textContent = b.length;
    if ($("nc")) $("nc").textContent = a.length;
    if ($("nu")) $("nu").textContent = b.length;
    if ($("pct")) $("pct").textContent = p + "%";
    if ($("pb")) $("pb").style.width = p + "%";
    if ($("pbw")) $("pbw").setAttribute("aria-valuenow", p);
    if ($("tn_a")) $("tn_a").textContent = n;
    if ($("tn_c")) $("tn_c").textContent = a.length;
    if ($("tn_u")) $("tn_u").textContent = b.length;
    if ($("done")) $("done").classList.toggle("hide", !(n && a.length === n));
    if ($("sp")) {
      $("sp").textContent = n
        ? "(" + ((a.length * 100) / n).toFixed(1) + "% จาก " + n + " รายการ)"
        : "";
    }

    V.renderProgressRing($("viz-ring"), p, a.length, n);

    var ws = $("wf-sum-steps");
    if (ws) {
      if (multi && n) {
        var counts = d.WF.steps.map(function (stObj) {
          var c = 0;
          d.D.forEach(function (_, k) {
            if (S.getStepChecked(k, stObj.id)) c++;
          });
          return c;
        });
        V.renderStepFunnel(ws, d.WF.steps, counts, n, d.STEP_FILTER);
      } else {
        ws.classList.add("hide");
        ws.innerHTML = "";
      }
    }
    if ($("lc2"))
      $("lc2").innerHTML = li(a) || '<span class="dp">ยังไม่มี</span>';
    if ($("lu2"))
      $("lu2").innerHTML =
        li(b) || '<span class="dp">เช็คครบทุกรายการแล้ว</span>';

    renderInsights(false, multi ? partCnt : ts1Cnt);
  }

  function renderChecklist() {
    var d = S.data;
    var hasFile = d.RAW.length > 0 && d.D.length > 0;
    if ($("chk-empty")) $("chk-empty").classList.toggle("hide", hasFile);
    if ($("app")) $("app").classList.toggle("hide", !hasFile);
    if ($("hdoc")) {
      $("hdoc").textContent = hasFile ? d.T || d.FNAME || d.CUR || "" : "";
    }
    updateTelemetry();
    renderHomeView();
    if (!hasFile) return;

    updateWfBtn();
    renderStepFilterBar();
    var multi = S.isMultiWf();
    var showMeta = !!(multi || (d.WF && d.WF.showMeta));
    $("title").textContent = d.T || d.FNAME || "เช็คชื่อ / เช็ครายการ";
    $("sub").textContent =
      d.U ||
      (multi
        ? "เลือกทำเครื่องหมายในแต่ละขั้นตอนตามลำดับ"
        : "ติ๊กช่องหน้าแถวเพื่อตรวจสอบรายการ");
    $("th").innerHTML =
      "<tr><th class='" +
      (multi ? "" : "c") +
      "'>" +
      (multi ? "ขั้นตอน" : "เช็ค") +
      "</th><th>#</th><th>สถานะ</th>" +
      d.C.map(function (i) {
        return '<th scope="col">' + S.esc(d.HN[i]) + "</th>";
      }).join("") +
      "</tr>";

    var q = $("q") ? $("q").value.trim().toLowerCase() : "";
    var h = "";
    var cnt = 0;
    d.D.forEach(function (r, k) {
      var ck = S.isRowDone(k);
      var pt = S.isRowPartial(k);
      if ((d.F === "u" && ck) || (d.F === "c" && !ck)) return;
      var rd = S.getRowData(k);
      if (multi && d.STEP_FILTER !== "all") {
        if (d.STEP_FILTER === "tagged") {
          if (!rd || !rd.statusTag || rd.statusTag === "normal") return;
        } else if (d.STEP_FILTER.indexOf("miss:") === 0) {
          if (S.getStepChecked(k, d.STEP_FILTER.slice(5))) return;
        }
      }
      var metaHy = rd
        ? ((rd.note || "") + " " + (S.TAG_LABELS[rd.statusTag] || "")).toLowerCase()
        : "";
      if (q && d.HY[k].indexOf(q) < 0 && metaHy.indexOf(q) < 0) return;
      cnt++;
      if (cnt > d.SHOWN) return;
      var ctrl = "";
      if (multi) {
        ctrl =
          '<td><div class="wf-pills">' +
          d.WF.steps
            .map(function (stObj, si) {
              var on = S.getStepChecked(k, stObj.id);
              var ts =
                (rd &&
                  rd.steps &&
                  rd.steps[stObj.id] &&
                  rd.steps[stObj.id].timestamp) ||
                "";
              var ttl = stObj.label + (ts ? " (" + S.fmtAbs(Date.parse(ts)) + ")" : "");
              return (
                '<button type="button" class="wf-pill' +
                (on ? " on" : "") +
                '" data-step="' +
                S.esc(stObj.id) +
                '" aria-pressed="' +
                (on ? "true" : "false") +
                '" title="' +
                S.esc(ttl) +
                '"><span>' +
                (si + 1) +
                ". " +
                S.esc(stObj.label) +
                "</span></button>"
              );
            })
            .join("") +
          "</div></td>";
      } else {
        ctrl =
          '<td class="c"><input type="checkbox" aria-label="เช็ค ' +
          S.esc(S.lab(r, k)) +
          '"' +
          (ck ? " checked" : "") +
          "></td>";
      }
      var bd = pt
        ? '<span class="bd bd-part" data-part="' +
          S.rowDoneCount(k) +
          "/" +
          d.WF.steps.length +
          '"></span>'
        : '<span class="bd"></span>';
      var stCell = showMeta
        ? '<td><div class="st-cell">' + bd + rowMetaHtml(k, showMeta) + "</div></td>"
        : "<td>" + bd + "</td>";
      h +=
        '<tr class="row' +
        (ck ? " chk" : pt ? " part" : "") +
        '" data-i="' +
        k +
        '">' +
        ctrl +
        '<td class="n">' +
        (k + 1) +
        "</td>" +
        stCell +
        d.C.map(function (i) {
          return "<td>" + S.esc(S.cell(r[i])) + "</td>";
        }).join("") +
        "</tr>";
    });
    if (cnt > d.SHOWN) {
      h +=
        '<tr><td colspan="' +
        (d.C.length + 3) +
        '"><button id="more" type="button">แสดงเพิ่ม (อีก ' +
        (cnt - d.SHOWN) +
        " รายการ)</button></td></tr>";
    }
    $("tb").innerHTML =
      h ||
      '<tr><td colspan="' +
        (d.C.length + 3) +
        '" class="dp">ไม่พบรายการ</td></tr>';
    summary();
  }

  /* === 3. Quick Operations Workspace View === */
  function setRrStatus(msg, cls) {
    var el = $("rr-status");
    if (!el) return;
    el.textContent = msg;
    el.className = "rr-status" + (cls ? " " + cls : "");
  }

  function execRr(k, stepId, forceVal) {
    var d = S.data;
    var prev = S.getStepChecked(k, stepId);
    var next = typeof forceVal === "boolean" ? forceVal : !prev;
    S.setRowStep(k, stepId, next);
    S.save();
    renderChecklist();
    var rLabel = S.lab(d.D[k] || [], parseInt(k, 10));
    var sLabel = E.stepLabelById(stepId);
    d.RR_LOG.unshift({
      k: k,
      rowLabel: rLabel,
      stepId: stepId,
      stepLabel: sLabel,
      prevVal: prev,
      nextVal: next,
      ts: Date.now(),
    });
    if (d.RR_LOG.length > 8) d.RR_LOG.length = 8;
    setRrStatus(
      (next ? "✓ บันทึกแล้ว: " : "↩ ยกเลิกแล้ว: ") +
        (parseInt(k, 10) + 1) +
        ". " +
        rLabel +
        " (" +
        sLabel +
        ")",
      next ? "ok" : "warn"
    );
    renderRr();
  }

  function renderRr() {
    var d = S.data;
    var hasFile = d.D.length > 0;
    if ($("rr-empty")) $("rr-empty").classList.toggle("hide", hasFile);
    if ($("rr-cockpit")) $("rr-cockpit").classList.toggle("hide", !hasFile);
    if (!hasFile) return;

    var q = $("rr-q") ? $("rr-q").value : "";
    var res = E.findRrMatches(q);
    var items = res.list.slice(0, 10);
    var selVal = $("rr-step") ? $("rr-step").value : "";

    if (!items.length) {
      $("rr-list").innerHTML =
        '<div class="dp" style="padding:14px 0">ไม่พบรายการที่ตรงกับคำค้นหา</div>';
    } else {
      $("rr-list").innerHTML = items
        .map(function (k) {
          var sid = E.resolveRrStep(k, selVal);
          var on = S.getStepChecked(k, sid);
          var sLbl = E.stepLabelById(sid);
          var sub =
            "แถว #" +
            (k + 1) +
            (S.isMultiWf()
              ? " · ทำแล้ว " + S.rowDoneCount(k) + "/" + d.WF.steps.length
              : "");
          return (
            '<div class="rr-row">' +
            '<div><div style="font-weight:700">' +
            S.esc(S.lab(d.D[k] || [], k)) +
            '</div><div class="dp">' +
            S.esc(sub) +
            "</div></div>" +
            '<button type="button" class="' +
            (on ? "" : "p") +
            '" data-rrk="' +
            k +
            '" data-rrs="' +
            S.esc(sid) +
            '">' +
            (on ? "✓ " + S.esc(sLbl) + " (ยกเลิก)" : "ติ๊ก: " + S.esc(sLbl)) +
            "</button>" +
            "</div>"
          );
        })
        .join("");
    }
    $("rr-log-wrap").classList.toggle("hide", !d.RR_LOG.length);
    $("rr-log").innerHTML = d.RR_LOG.map(function (it, idx) {
      return (
        '<div class="rr-log-item"><span>' +
        (it.nextVal ? "✓" : "↩") +
        " " +
        S.esc(it.rowLabel) +
        " · " +
        S.esc(it.stepLabel) +
        '</span><button type="button" class="rr-undo" data-rrundo="' +
        idx +
        '">ย้อนกลับ</button></div>'
      );
    }).join("");
  }

  function refreshRrControls() {
    var d = S.data;
    if (!d.D.length) {
      renderRr();
      return;
    }
    var opts = S.isMultiWf()
      ? '<option value="__next__">ขั้นถัดไปอัตโนมัติ (Auto-Next)</option>'
      : "";
    opts += d.WF.steps
      .map(function (stObj, i) {
        return (
          '<option value="' +
          S.esc(stObj.id) +
          '">' +
          (S.isMultiWf() ? i + 1 + ". " : "") +
          S.esc(stObj.label) +
          "</option>"
        );
      })
      .join("");
    $("rr-step").innerHTML = opts;
    if (S.isMultiWf() && d.WF.steps.length === 2) {
      $("rr-step").value = d.WF.steps[1].id;
    }
    renderRr();
  }

  function processRrQuery(qRaw, fromCam) {
    var q = (qRaw || "").trim();
    if (!q) return false;
    var res = E.findRrMatches(q);
    var targetK =
      res.exact.length === 1
        ? res.exact[0]
        : res.list.length === 1
        ? res.list[0]
        : null;
    if (targetK == null) {
      if (fromCam) {
        $("rr-q").value = q;
        renderRr();
      }
      setRrStatus(
        res.list.length
          ? "พบ " +
              res.list.length +
              " รายการ กรุณาพิมพ์ให้เฉพาะเจาะจงหรือกดเลือกรายการด้านล่าง"
          : 'ไม่พบรายการ "' + q + '"',
        "warn"
      );
      return false;
    }
    var sid = E.resolveRrStep(targetK, $("rr-step").value);
    execRr(targetK, sid, true);
    $("rr-q").value = "";
    renderRr();
    if (!fromCam) $("rr-q").focus();
    return true;
  }

  /* === 4. File Comparison / Reconcile Workspace View === */
  function renderDiffList() {
    var DIFF = S.data.DIFF;
    if (!DIFF.result) return;
    document.querySelectorAll("#diff-tabs .diff-tab").forEach(function (b) {
      b.classList.toggle("on", b.dataset.dt === DIFF.tab);
    });
    var arr = DIFF.result[DIFF.tab] || [];
    var badgeCls =
      DIFF.tab === "added" ? "add" : DIFF.tab === "removed" ? "rem" : "match";
    var badgeTxt =
      DIFF.tab === "added"
        ? "ใหม่"
        : DIFF.tab === "removed"
        ? "ไม่มีในไฟล์เทียบ"
        : "ตรงกัน";
    if (!arr.length) {
      $("diff-list").innerHTML =
        '<div class="dp" style="padding:18px 0">ไม่มีรายการในหมวดนี้</div>';
      return;
    }
    $("diff-list").innerHTML =
      arr
        .slice(0, 200)
        .map(function (it, idx) {
          return (
            '<div class="diff-row"><span>' +
            (idx + 1) +
            ". " +
            S.esc(it.label) +
            '</span><span class="diff-badge ' +
            badgeCls +
            '">' +
            badgeTxt +
            "</span></div>"
          );
        })
        .join("") +
      (arr.length > 200
        ? '<div class="dp" style="padding:10px 0">แสดง 200 จาก ' +
          arr.length +
          " รายการ</div>"
        : "");
  }

  function runDiff() {
    var d = S.data;
    var DIFF = d.DIFF;
    if (!DIFF.otherRows.length && !DIFF.otherName) {
      $("diff-res").classList.add("hide");
      $("diff-empty").classList.remove("hide");
      return;
    }
    DIFF.curCol = parseInt($("diff-col").value, 10) || 0;
    DIFF.otherCol = parseInt($("diff-ocol").value, 10) || 0;
    DIFF.result = E.computeDiff(d.D, DIFF.otherRows, DIFF.curCol, DIFF.otherCol);
    $("diff-empty").classList.add("hide");
    $("diff-res").classList.remove("hide");
    $("diff-meta").textContent =
      'เทียบ "' +
      (d.FNAME || d.CUR || "ชีตปัจจุบัน") +
      '" (' +
      d.D.length +
      ' แถว) กับ "' +
      DIFF.otherName +
      '" (' +
      DIFF.otherRows.length +
      " แถว)";
    $("diff-m-cnt").textContent = DIFF.result.matched.length;
    $("diff-a-cnt").textContent = DIFF.result.added.length;
    $("diff-r-cnt").textContent = DIFF.result.removed.length;
    $("diff-import").disabled = !DIFF.result.added.length;
    V.renderDiffChart(
      $("diff-viz"),
      DIFF.result.matched.length,
      DIFF.result.added.length,
      DIFF.result.removed.length
    );
    renderDiffList();
  }

  function loadDiffSource(name, rawRows, hrGuess) {
    var d = S.data;
    var DIFF = d.DIFF;
    DIFF.otherName = name;
    DIFF.otherRaw = Array.isArray(rawRows) ? rawRows : [];
    var hr = Math.max(0, Math.min(DIFF.otherRaw.length - 1, hrGuess || 0));
    DIFF.otherHr = hr;
    DIFF.otherHeaders = DIFF.otherRaw[hr] || [];
    DIFF.otherRows = DIFF.otherRaw.slice(hr + 1).filter(function (r) {
      return Array.isArray(r) && r.some(S.cell);
    });
    var curHdr = E.diffNormKey(d.HN[DIFF.curCol] || "");
    var autoOc = 0;
    DIFF.otherHeaders.forEach(function (h, i) {
      if (curHdr && E.diffNormKey(h) === curHdr) autoOc = i;
    });
    DIFF.otherCol = autoOc;
    $("diff-ocol").innerHTML =
      DIFF.otherHeaders
        .map(function (h, i) {
          return (
            '<option value="' +
            i +
            '">' +
            (S.esc(S.cell(h)) || "คอลัมน์ " + (i + 1)) +
            "</option>"
          );
        })
        .join("") || '<option value="0">คอลัมน์ 1</option>';
    $("diff-ocol").value = String(DIFF.otherCol);
    runDiff();
  }

  function refreshDiffView() {
    var d = S.data;
    var DIFF = d.DIFF;
    var hasFile = d.D.length > 0;
    if ($("diff-no-file")) $("diff-no-file").classList.toggle("hide", hasFile);
    if ($("diff-studio")) $("diff-studio").classList.toggle("hide", !hasFile);
    if (!hasFile) return;

    DIFF.curCol = d.LC && d.LC.length ? d.LC[0] : d.C[0] || 0;
    $("diff-col").innerHTML = d.C.map(function (ci) {
      return (
        '<option value="' +
        ci +
        '">' +
        S.esc(d.HN[ci] || "คอลัมน์ " + (ci + 1)) +
        "</option>"
      );
    }).join("");
    $("diff-col").value = String(DIFF.curCol);

    var histOpts = ['<option value="">— เลือกไฟล์จากประวัติ —</option>'];
    d.HIST.forEach(function (it) {
      if (it && it.sh && Object.keys(it.sh).length) {
        var lbl = it.name || it.cur || "ไฟล์เดิม";
        if (it.id === d.FILE_ID) lbl += " (ไฟล์ปัจจุบัน)";
        histOpts.push(
          '<option value="' + S.esc(it.id) + '">' + S.esc(lbl) + "</option>"
        );
      }
    });
    $("diff-hist-sel").innerHTML = histOpts.join("");
    if (DIFF.result) runDiff();
    else {
      $("diff-res").classList.add("hide");
      $("diff-empty").classList.remove("hide");
    }
  }

  /* === 5. OCR Laboratory View === */
  function setOcrProgress(stTxt, pct) {
    $("ocr-prog").classList.remove("hide");
    if (stTxt != null) $("ocr-st").textContent = stTxt;
    if (typeof pct === "number") {
      var p = Math.max(0, Math.min(100, Math.round(pct)));
      $("ocr-pct").textContent = p + "%";
      $("ocr-bar").style.width = p + "%";
    }
  }

  function showOcrPreview(url, metaText) {
    if (url) {
      $("ocr-prev-img").src = url;
      $("ocr-prev-meta").textContent = metaText || "";
      $("ocr-prev-wrap").classList.remove("hide");
    } else {
      $("ocr-prev-wrap").classList.add("hide");
      $("ocr-prev-img").removeAttribute("src");
    }
  }

  function startOcrFile(file, opts) {
    if (!file) return;
    opts = opts || {};
    $("ocr-fname").textContent = file.name;
    $("ocr-err").textContent = "";
    M.runOcr(file, {
      keepRot: !!opts.keepRot,
      lang: $("ocr-lang").value || "tha+eng",
      enhance: $("ocr-enh") ? $("ocr-enh").checked : true,
      useBest: $("ocr-best") ? $("ocr-best").checked : true,
    });
  }

  /* === 6. History View === */
  function renderHist() {
    var d = S.data;
    updateTelemetry();
    renderHomeView();
    var q = $("hist-filter") ? $("hist-filter").value.trim().toLowerCase() : "";
    var list = q
      ? d.HIST.filter(function (it) {
          return (
            (it.name || "").toLowerCase().indexOf(q) > -1 ||
            (it.cur || "").toLowerCase().indexOf(q) > -1
          );
        })
      : d.HIST;

    if ($("hist-up-cnt"))
      $("hist-up-cnt").textContent = d.HIST.length + " / 15 ไฟล์";
    var box = $("hist-list");
    if (!box) return;
    if (!list.length) {
      box.innerHTML =
        '<div class="dp" style="padding:20px 0">' +
        (d.HIST.length
          ? "ไม่พบประวัติที่ตรงกับคำค้นหา"
          : "ยังไม่มีประวัติไฟล์ที่เคยใช้งาน") +
        "</div>";
      return;
    }
    var now = Date.now();
    box.innerHTML = list
      .map(function (it) {
        var m = S.histMetrics(it);
        var isCur = !!(d.RAW.length && it.id === d.FILE_ID);
        var scnt = Object.keys(it.sh || {}).length;
        var subInfo = (scnt > 1 ? S.esc(it.cur) + " · " : "") + S.fmtAbs(it.updatedAt);
        return (
          '<div class="hist-row' +
          (isCur ? " cur" : "") +
          '" data-hid="' +
          S.esc(it.id) +
          '" tabindex="0" role="button" aria-label="เปิด ' +
          S.esc(it.name) +
          '">' +
          '<div class="hist-main" style="min-width:0;flex:1">' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<span class="hist-ext">' +
          S.esc(it.ext || "FILE") +
          "</span>" +
          '<span class="hist-name">' +
          S.esc(it.name) +
          "</span>" +
          (isCur ? '<span class="hist-cur">กำลังเปิด</span>' : "") +
          "</div>" +
          '<div class="hist-meta"><span class="mono">' +
          subInfo +
          '</span><span>·</span><span class="rel-t" data-ts="' +
          it.updatedAt +
          '">' +
          S.esc(S.fmtRel(it.updatedAt, now)) +
          "</span></div>" +
          '<div class="pbw" style="margin-top:8px;height:4px"><i style="width:' +
          m.pct +
          '%"></i></div>' +
          "</div>" +
          '<div class="hist-act">' +
          '<span class="hist-stat' +
          (m.tot && m.chk === m.tot ? " done" : "") +
          '">' +
          m.chk +
          "/" +
          m.tot +
          " (" +
          m.pct +
          "%)</span>" +
          '<button type="button" class="hist-del" data-hdel="' +
          S.esc(it.id) +
          '" aria-label="ลบ ' +
          S.esc(it.name) +
          ' ออกจากประวัติ" title="ลบออกจากประวัติ">✕</button>' +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  /* === 7. Sync Center & Templates View === */
  function updateSyncUi() {
    var d = S.data;
    var on = !!(d.SYNC.token && d.SYNC.gistId);
    if ($("sync-setup")) $("sync-setup").classList.toggle("hide", on);
    if ($("sync-connected")) $("sync-connected").classList.toggle("hide", !on);
    if (on) {
      $("sync-user").textContent = d.SYNC.user ? "@" + d.SYNC.user : "Connected";
      $("sync-gid-lbl").textContent = d.SYNC.gistId.slice(0, 10) + "…";
      var sl = $("sync-last");
      if (d.SYNC.lastSyncAt) {
        sl.setAttribute("data-ts", d.SYNC.lastSyncAt);
        sl.textContent = S.fmtRel(d.SYNC.lastSyncAt);
      } else {
        sl.removeAttribute("data-ts");
        sl.textContent = "ยังไม่เคยซิงค์";
      }
    } else if ($("qr-box")) {
      $("qr-box").classList.add("hide");
    }
    renderSyncTemplates();
    updateTelemetry();
  }

  function renderSyncTemplates() {
    var box = $("sync-tpl-list");
    var d = S.data;
    if (!box) return;
    if (!d.WF_TPLS.length) {
      box.innerHTML =
        '<div class="dp">ยังไม่มีเทมเพลตส่วนตัว (สร้างได้จากปุ่มตั้งค่าโหมดในหน้าเช็คลิสต์)</div>';
      return;
    }
    box.innerHTML = d.WF_TPLS.map(function (t) {
      return (
        '<div class="rr-row">' +
        '<div><b>' +
        S.esc(t.name) +
        '</b> <span class="mono dp">(' +
        t.steps.length +
        " ขั้น)</span>" +
        '<div class="dp" style="margin-top:2px">' +
        t.steps
          .map(function (s, i) {
            return i + 1 + ". " + S.esc(s.label);
          })
          .join(" → ") +
        "</div></div>" +
        '<button type="button" class="danger" data-stpldel="' +
        S.esc(t.id) +
        '" title="ลบเทมเพลต">ลบ</button>' +
        "</div>"
      );
    }).join("");
  }

  /* === Modals: Workflow (#wfdlg) & Row Tag/Note (#mdlg) === */
  var WF_DRAFT = null;
  var META_ROW_K = null;
  var META_TAG = "normal";

  function syncDraftLabels() {
    $("wf-steps-ed")
      .querySelectorAll("[data-wfs]")
      .forEach(function (inp) {
        var idx = +inp.dataset.wfs;
        var v = S.cell(inp.value);
        if (WF_DRAFT && WF_DRAFT.steps[idx] && v) WF_DRAFT.steps[idx].label = v;
      });
  }

  function resizeDraftSteps(n) {
    n = Math.max(1, Math.min(15, parseInt(n, 10) || 1));
    syncDraftLabels();
    var next = [];
    for (var i = 0; i < n; i++) {
      var prev = WF_DRAFT.steps[i];
      next.push({
        id: "step_" + (i + 1),
        label: prev && prev.label ? prev.label : "ขั้นที่ " + (i + 1),
      });
    }
    WF_DRAFT.steps = next;
    if (n > 1) WF_DRAFT.showMeta = true;
    renderWfModal();
  }

  function renderWfTemplates() {
    var box = $("wf-tpl-list");
    var d = S.data;
    if (!box) return;
    if (!d.WF_TPLS.length) {
      box.innerHTML =
        '<span class="dp" style="font-size:12px">ยังไม่มีเทมเพลตที่บันทึกไว้</span>';
      return;
    }
    box.innerHTML = d.WF_TPLS.map(function (t) {
      return (
        '<span class="wf-tpl-chip' +
        (WF_DRAFT && WF_DRAFT.tplId === t.id ? " on" : "") +
        '">' +
        '<button type="button" class="wf-tpl-use" data-tpluse="' +
        S.esc(t.id) +
        '">' +
        S.esc(t.name) +
        ' <span class="wf-tpl-cnt">(' +
        t.steps.length +
        " ขั้น)</span></button>" +
        '<button type="button" class="wf-tpl-del" data-tpldel="' +
        S.esc(t.id) +
        '" aria-label="ลบเทมเพลต ' +
        S.esc(t.name) +
        '" title="ลบเทมเพลต">✕</button>' +
        "</span>"
      );
    }).join("");
  }

  function renderWfModal() {
    var presetHtml = Object.keys(S.WF_PRESETS)
      .map(function (pid) {
        var p = S.WF_PRESETS[pid];
        return (
          '<button type="button" class="wf-opt' +
          (WF_DRAFT.workflowPreset === pid ? " on" : "") +
          '" data-pid="' +
          pid +
          '"><b>' +
          S.esc(p.name) +
          "</b><span>" +
          S.esc(p.desc) +
          "</span></button>"
        );
      })
      .join("");
    presetHtml +=
      '<button type="button" class="wf-opt wf-opt-full' +
      (WF_DRAFT.workflowPreset === "custom" ? " on" : "") +
      '" data-pid="custom"><b>กำหนดเอง: สร้างหลายขั้นตอน (N ขั้น)</b><span>กรอกจำนวนขั้นตอนที่ต้องการเองได้ (1–15 ขั้น) พร้อมตั้งชื่อทีละขั้น</span></button>';
    $("wf-presets").innerHTML = presetHtml;
    var isCust = WF_DRAFT.workflowPreset === "custom";
    $("wf-custom-row").classList.toggle("hide", !isCust);
    if (isCust) $("wf-custom-n").value = WF_DRAFT.steps.length;
    $("wf-steps-ed").innerHTML = WF_DRAFT.steps
      .map(function (stObj, idx) {
        return (
          '<div class="wf-step-row"><span class="wf-step-num">ขั้นที่ ' +
          (idx + 1) +
          '</span><input type="text" class="sync-inp" data-wfs="' +
          idx +
          '" value="' +
          S.esc(stObj.label) +
          '" maxlength="40"></div>'
        );
      })
      .join("");
    $("wf-meta-tgl").checked = !!WF_DRAFT.showMeta;
    renderWfTemplates();
  }

  function openMetaModal(k) {
    var d = S.data;
    META_ROW_K = k;
    var rd = S.getRowData(k);
    META_TAG = (rd && rd.statusTag) || "normal";
    $("m-row-lbl").textContent =
      parseInt(k, 10) + 1 + ". " + S.lab(d.D[k] || [], parseInt(k, 10));
    $("m-note").value = (rd && rd.note) || "";
    document.querySelectorAll("#m-tags [data-tag]").forEach(function (b) {
      b.classList.toggle("on", b.dataset.tag === META_TAG);
    });
    if ($("mdlg").showModal) $("mdlg").showModal();
  }

  /* === Event Wiring === */
  function bindEvents() {
    var d = S.data;

    /* Theme Toggle */
    if ($("thm")) {
      $("thm").addEventListener("click", function () {
        applyTheme(currentTheme() === "dark" ? "light" : "dark");
      });
    }
    document.querySelectorAll("[data-set-theme]").forEach(function (b) {
      b.addEventListener("click", function () {
        applyTheme(b.dataset.setTheme);
      });
    });

    /* Home & Upload */
    if ($("home-btn")) {
      $("home-btn").addEventListener("click", function () {
        R.go("home");
      });
    }
    if ($("home-open-chk")) {
      $("home-open-chk").addEventListener("click", function () {
        R.go("checklist");
      });
    }
    if ($("drop")) {
      $("drop").addEventListener("click", function () {
        $("file").click();
      });
      $("drop").addEventListener("dragover", function (e) {
        e.preventDefault();
        this.classList.add("on");
      });
      $("drop").addEventListener("dragleave", function () {
        this.classList.remove("on");
      });
      $("drop").addEventListener("drop", function (e) {
        e.preventDefault();
        this.classList.remove("on");
        handleUpload(e.dataTransfer.files[0]);
      });
    }
    if ($("file")) {
      $("file").addEventListener("change", function (e) {
        handleUpload(e.target.files[0]);
      });
    }
    if ($("ocr-btn")) {
      $("ocr-btn").addEventListener("click", function () {
        R.go("ocr-lab");
      });
    }
    if ($("ocr-snap-btn")) {
      $("ocr-snap-btn").addEventListener("click", function () {
        $("ocr-cam-file").click();
      });
    }

    /* Checklist Table & Toolbar */
    $("tb").addEventListener("click", function (e) {
      if (e.target.id === "more") {
        d.SHOWN += S.CONSTS.LIM;
        renderChecklist();
        return;
      }
      var rm = e.target.closest("[data-rm]");
      if (rm) {
        e.stopPropagation();
        openMetaModal(rm.dataset.rm);
        return;
      }
      var tr = e.target.closest("tr.row");
      if (!tr) return;
      var k = tr.dataset.i;
      if (S.isMultiWf()) {
        var pill = e.target.closest("[data-step]");
        if (!pill) return;
        var sid = pill.dataset.step;
        var nxt = !S.getStepChecked(k, sid);
        S.setRowStep(k, sid, nxt);
        S.save();
        if (d.F !== "all") {
          renderChecklist();
          return;
        }
        pill.classList.toggle("on", nxt);
        pill.setAttribute("aria-pressed", nxt ? "true" : "false");
        var ck = S.isRowDone(k);
        var pt = S.isRowPartial(k);
        tr.classList.toggle("chk", ck);
        tr.classList.toggle("part", pt);
        var bd = tr.querySelector(".bd");
        if (bd) {
          bd.classList.toggle("bd-part", pt);
          if (pt) bd.setAttribute("data-part", S.rowDoneCount(k) + "/" + d.WF.steps.length);
          else bd.removeAttribute("data-part");
        }
        summary();
        return;
      }
      var sid1 = d.WF && d.WF.steps && d.WF.steps[0] ? d.WF.steps[0].id : "step_1";
      S.setRowStep(k, sid1, !S.isRowDone(k));
      S.save();
      if (d.F !== "all") {
        renderChecklist();
        return;
      }
      var done1 = S.isRowDone(k);
      tr.classList.toggle("chk", done1);
      tr.querySelector("input").checked = done1;
      summary();
    });

    var colDd = document.querySelector(".dd");
    function clampColPanel() {
      if (!colDd || !colDd.open) return;
      var pn = colDd.querySelector(".pn");
      if (!pn) return;
      pn.style.left = "0";
      pn.style.right = "auto";
      var pad = 14;
      var vw = document.documentElement.clientWidth || root.innerWidth || 360;
      var rect = pn.getBoundingClientRect();
      var shift = 0;
      if (rect.right > vw - pad) {
        shift = vw - pad - rect.right;
        if (rect.left + shift < pad) shift = pad - rect.left;
      } else if (rect.left < pad) {
        shift = pad - rect.left;
      }
      if (shift !== 0) pn.style.left = Math.round(shift) + "px";
    }
    if (colDd) {
      colDd.addEventListener("toggle", clampColPanel);
      if (typeof MutationObserver === "function") {
        new MutationObserver(clampColPanel).observe(colDd, {
          attributes: true,
          attributeFilter: ["open"],
        });
      }
      root.addEventListener("resize", clampColPanel);
      document.addEventListener("click", function (e) {
        if (colDd.open && !colDd.contains(e.target)) colDd.open = false;
      });
    }

    $("chips").addEventListener("change", function () {
      d.LC = [].slice
        .call($("chips").querySelectorAll("input:checked"))
        .map(function (x) {
          return +x.dataset.c;
        });
      if (!d.LC.length) d.LC = S.autoLC();
      S.save();
      chips();
      renderChecklist();
    });

    $("hr").addEventListener("change", function () {
      var v = parseInt($("hr").value, 10);
      if (!v || v < 1 || v > d.RAW.length) {
        $("hr").value = d.HR + 1;
        return;
      }
      d.HR = v - 1;
      d.S = {};
      d.WF.rows = {};
      d.LC = [];
      S.save();
      S.full();
      shopts();
      chips();
      renderChecklist();
      say("เปลี่ยนแถวหัวตารางแล้ว ผลที่ติ๊กถูกล้าง");
    });

    document.querySelectorAll(".tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        d.F = b.dataset.f;
        d.SHOWN = S.CONSTS.LIM;
        document.querySelectorAll(".tabs button").forEach(function (x) {
          x.classList.toggle("on", x === b);
        });
        renderChecklist();
      });
    });

    var qt;
    $("q").addEventListener("input", function () {
      clearTimeout(qt);
      qt = setTimeout(
        function () {
          d.SHOWN = S.CONSTS.LIM;
          renderChecklist();
        },
        d.D.length > 2000 ? 200 : 0
      );
    });

    $("sh").addEventListener("change", function () {
      S.stash();
      d.CUR = this.value;
      d.RAW = d.SH[d.CUR];
      var t = S.migrateSheetState(d.ST[d.CUR]);
      d.HR = t.h || S.autoHR();
      d.LC = t.l || [];
      d.WF = t.wf;
      S.syncLegacySFromWf();
      S.save();
      S.full();
      shopts();
      chips();
      renderChecklist();
    });

    $("dens").addEventListener("click", function () {
      var c = $("tw").classList.toggle("cmp");
      this.setAttribute("aria-pressed", c);
      this.textContent = c ? "กระชับ" : "ปกติ";
    });

    if ($("aside-toggle-btn")) {
      $("aside-toggle-btn").addEventListener("click", function () {
        var grid = $("chk-grid");
        var rail = $("chk-aside");
        if (!grid || !rail) return;
        var collapsed = grid.classList.toggle("aside-collapsed");
        rail.classList.toggle("hide", collapsed);
        this.setAttribute("aria-expanded", collapsed ? "false" : "true");
        this.textContent = collapsed ? "แสดงแผงสรุป" : "ซ่อนแผงสรุป";
      });
    }

    $("all").addEventListener("click", function () {
      d.D.forEach(function (_, k) {
        d.WF.steps.forEach(function (stObj) {
          S.setRowStep(k, stObj.id, true);
        });
      });
      S.save();
      renderChecklist();
      say("ติ๊กครบ " + d.D.length + " รายการแล้ว");
    });

    arm("clr", "ล้างการติ๊ก", function () {
      d.S = {};
      Object.keys(d.WF.rows || {}).forEach(function (rk) {
        if (d.WF.rows[rk]) d.WF.rows[rk].steps = {};
      });
      S.save();
      renderChecklist();
      say("ล้างการติ๊กแล้ว");
    });

    arm("nw", "เปลี่ยนไฟล์", function () {
      S.clearCurrentSession();
      $("file").value = "";
      $("ta").classList.add("hide");
      var rs = $("resume");
      if (rs) rs.remove();
      renderChecklist();
      R.go("home");
    });

    $("cp").addEventListener("click", function () {
      var t = E.buildSummaryText();
      var ta = $("ta");
      ta.value = t;
      var manual = function () {
        ta.classList.remove("hide");
        ta.focus();
        ta.select();
        say("คัดลอกอัตโนมัติไม่ได้ เลือกข้อความในกล่องแล้วคัดลอกเอง");
      };
      var fb = function () {
        ta.classList.remove("hide");
        ta.focus();
        ta.select();
        var ok = false;
        try {
          ok = document.execCommand("copy");
        } catch (e) {}
        ok ? say("คัดลอกแล้ว") : manual();
      };
      try {
        navigator.clipboard.writeText(t).then(function () {
          say("คัดลอกแล้ว");
        }, fb);
      } catch (e) {
        fb();
      }
    });

    $("exp-xlsx").addEventListener("click", function () {
      E.exportChecklist("xlsx");
    });
    $("exp-csv").addEventListener("click", function () {
      E.exportChecklist("csv");
    });
    $("exp-pdf").addEventListener("click", function () {
      E.exportChecklist("pdf", renderChecklist, renderChecklist);
    });

    $("wf-fbar").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sf]");
      if (!b) return;
      d.STEP_FILTER = b.dataset.sf;
      d.SHOWN = S.CONSTS.LIM;
      renderChecklist();
    });

    $("wf-sum-steps").addEventListener("click", function (e) {
      var row = e.target.closest("[data-viz-sf]");
      if (!row) return;
      var key = row.dataset.vizSf;
      d.STEP_FILTER = d.STEP_FILTER === key ? "all" : key;
      d.SHOWN = S.CONSTS.LIM;
      renderChecklist();
    });

    if ($("ins-acc")) {
      $("ins-acc").addEventListener("toggle", function () {
        if (this.open) renderInsights(true);
      });
    }

    if ($("rr-btn")) {
      $("rr-btn").addEventListener("click", function () {
        R.go("quick-ops");
      });
    }
    if ($("diff-btn")) {
      $("diff-btn").addEventListener("click", function () {
        R.go("reconcile");
      });
    }

    /* Confirm Dialog */
    $("dc").addEventListener("click", function () {
      $("dlg").close();
    });
    $("dok").addEventListener("click", function () {
      var f = DF;
      DF = null;
      $("dlg").close();
      if (f) f();
    });

    /* Workflow Modal */
    $("wf-btn").addEventListener("click", function () {
      WF_DRAFT = {
        workflowPreset: d.WF.workflowPreset || "single",
        steps: S.clone(d.WF.steps),
        showMeta: !!d.WF.showMeta,
        tplId: "",
      };
      renderWfModal();
      if ($("wfdlg").showModal) $("wfdlg").showModal();
    });
    $("wfx").addEventListener("click", function () {
      $("wfdlg").close();
    });
    $("wf-presets").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pid]");
      if (!b) return;
      var pid = b.dataset.pid;
      WF_DRAFT.tplId = "";
      if (pid === "custom") {
        WF_DRAFT.workflowPreset = "custom";
        var n = WF_DRAFT.steps.length >= 4 ? WF_DRAFT.steps.length : 4;
        resizeDraftSteps(n);
        return;
      }
      var p = S.WF_PRESETS[pid];
      if (!p) return;
      WF_DRAFT.workflowPreset = p.id;
      WF_DRAFT.steps = S.clone(p.steps);
      if (p.steps.length > 1) WF_DRAFT.showMeta = true;
      renderWfModal();
    });
    $("wf-custom-n").addEventListener("change", function () {
      resizeDraftSteps(this.value);
    });
    $("wf-dec").addEventListener("click", function () {
      resizeDraftSteps((WF_DRAFT ? WF_DRAFT.steps.length : 4) - 1);
    });
    $("wf-inc").addEventListener("click", function () {
      resizeDraftSteps((WF_DRAFT ? WF_DRAFT.steps.length : 4) + 1);
    });
    $("wf-tpl-save").addEventListener("click", function () {
      if (!WF_DRAFT) return;
      syncDraftLabels();
      var name = S.cell($("wf-tpl-name").value);
      if (!name) {
        say("กรุณาตั้งชื่อเทมเพลตก่อนบันทึก");
        $("wf-tpl-name").focus();
        return;
      }
      var now = Date.now();
      var existing = d.WF_TPLS.filter(function (t) {
        return t.name.toLowerCase() === name.toLowerCase();
      })[0];
      if (existing) {
        existing.steps = S.clone(WF_DRAFT.steps);
        existing.showMeta = !!$("wf-meta-tgl").checked;
        existing.updatedAt = now;
        WF_DRAFT.tplId = existing.id;
      } else {
        var tid =
          "tpl_" + now.toString(36) + "_" + Math.random().toString(36).slice(2, 5);
        d.WF_TPLS.unshift({
          id: tid,
          name: name,
          steps: S.clone(WF_DRAFT.steps),
          showMeta: !!$("wf-meta-tgl").checked,
          updatedAt: now,
        });
        if (d.WF_TPLS.length > S.CONSTS.MAX_TPL)
          d.WF_TPLS.length = S.CONSTS.MAX_TPL;
        WF_DRAFT.tplId = tid;
      }
      $("wf-tpl-name").value = "";
      S.saveTemplates();
      Y.scheduleSync();
      renderWfTemplates();
      renderSyncTemplates();
      say('บันทึกเทมเพลต "' + name + '" แล้ว');
    });
    $("wf-tpl-list").addEventListener("click", function (e) {
      var delBtn = e.target.closest("[data-tpldel]");
      if (delBtn) {
        var did = delBtn.dataset.tpldel;
        d.WF_TPLS = d.WF_TPLS.filter(function (t) {
          return t.id !== did;
        });
        d.TPL_DEL[did] = Date.now();
        if (WF_DRAFT && WF_DRAFT.tplId === did) WF_DRAFT.tplId = "";
        S.saveTemplates();
        Y.scheduleSync();
        renderWfTemplates();
        renderSyncTemplates();
        say("ลบเทมเพลตแล้ว");
        return;
      }
      var useBtn = e.target.closest("[data-tpluse]");
      if (!useBtn || !WF_DRAFT) return;
      var tpl = d.WF_TPLS.filter(function (t) {
        return t.id === useBtn.dataset.tpluse;
      })[0];
      if (!tpl) return;
      WF_DRAFT.workflowPreset = "custom";
      WF_DRAFT.steps = S.clone(tpl.steps);
      WF_DRAFT.showMeta = !!tpl.showMeta;
      WF_DRAFT.tplId = tpl.id;
      renderWfModal();
      say('โหลดเทมเพลต "' + tpl.name + '" แล้ว');
    });
    $("wf-apply").addEventListener("click", function () {
      syncDraftLabels();
      d.WF.workflowPreset = WF_DRAFT.workflowPreset;
      d.WF.steps = WF_DRAFT.steps;
      d.WF.showMeta = !!$("wf-meta-tgl").checked;
      S.syncLegacySFromWf();
      S.save();
      renderChecklist();
      $("wfdlg").close();
      say("บันทึกโหมด " + d.WF.steps.length + " ขั้นตอนแล้ว");
    });

    /* Row Tag & Note Modal */
    $("mx").addEventListener("click", function () {
      $("mdlg").close();
    });
    $("m-tags").addEventListener("click", function (e) {
      var b = e.target.closest("[data-tag]");
      if (!b) return;
      META_TAG = b.dataset.tag;
      document.querySelectorAll("#m-tags [data-tag]").forEach(function (x) {
        x.classList.toggle("on", x === b);
      });
    });
    $("m-save").addEventListener("click", function () {
      if (META_ROW_K == null) return;
      S.setRowMeta(META_ROW_K, META_TAG, $("m-note").value);
      S.save();
      renderChecklist();
      $("mdlg").close();
      say("บันทึกแท็กและหมายเหตุแล้ว");
    });
    $("m-clr").addEventListener("click", function () {
      if (META_ROW_K == null) return;
      S.setRowMeta(META_ROW_K, "normal", "");
      S.save();
      renderChecklist();
      $("mdlg").close();
      say("ล้างแท็กและหมายเหตุแถวนี้แล้ว");
    });

    /* Quick Operations */
    $("rr-step").addEventListener("change", renderRr);
    $("rr-q").addEventListener("input", renderRr);
    $("rr-q").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || !$("rr-auto").checked) return;
      e.preventDefault();
      processRrQuery(this.value, false);
    });
    $("rr-list").addEventListener("click", function (e) {
      var b = e.target.closest("[data-rrk]");
      if (!b) return;
      execRr(b.dataset.rrk, b.dataset.rrs);
      $("rr-q").focus();
    });
    $("rr-log").addEventListener("click", function (e) {
      var b = e.target.closest("[data-rrundo]");
      if (!b) return;
      var it = d.RR_LOG[+b.dataset.rrundo];
      if (!it) return;
      S.setRowStep(it.k, it.stepId, it.prevVal);
      S.save();
      renderChecklist();
      d.RR_LOG.splice(+b.dataset.rrundo, 1);
      setRrStatus("ย้อนกลับรายการ " + it.rowLabel + " แล้ว", "warn");
      renderRr();
    });
    $("rr-cam-btn").addEventListener("click", function () {
      M.startRrCam({
        isAllowed: function () {
          return R.getCurrent() === "quick-ops";
        },
        getVideoEl: function () {
          return $("rr-cam-vid");
        },
        onScan: function (code) {
          if ($("rr-auto").checked) {
            processRrQuery(code, true);
          } else {
            $("rr-q").value = code;
            renderRr();
            setRrStatus(
              "สแกนพบ: " + code + " — กดเลือกรายการด้านล่างเพื่อยืนยัน",
              ""
            );
          }
        },
      });
    });
    $("rr-cam-stop").addEventListener("click", M.stopRrCam);

    FC.events.on("rr:cam-box", function (info) {
      var box = $("rr-cam-box");
      var btn = $("rr-cam-btn");
      if (box) box.classList.toggle("hide", !info.open);
      if (btn) btn.setAttribute("aria-pressed", info.open ? "true" : "false");
    });
    FC.events.on("rr:cam-msg", function (info) {
      if ($("rr-cam-msg")) $("rr-cam-msg").textContent = info.msg;
    });
    FC.events.on("rr:cam-hit", function () {
      var box = $("rr-cam-box");
      if (box) {
        box.classList.add("hit");
        setTimeout(function () {
          box.classList.remove("hit");
        }, 420);
      }
    });
    FC.events.on("rr:cam-error", function (info) {
      setRrStatus(info.msg, "warn");
    });

    /* Reconcile / Diff */
    $("diff-pick-btn").addEventListener("click", function () {
      $("diff-file").click();
    });
    $("diff-file").addEventListener("change", function (e) {
      var f = e.target.files[0];
      if (!f) return;
      E.parseChecklistFile(f)
        .then(function (res) {
          var firstSh = Object.keys(res.sheets)[0];
          if (!firstSh) return;
          var rows = res.sheets[firstSh];
          var hGuess = 0;
          for (var i = 0; i < Math.min(10, rows.length); i++) {
            if (rows[i].filter(S.cell).length > 1) {
              hGuess = i;
              break;
            }
          }
          $("diff-hist-sel").value = "";
          loadDiffSource(res.name + " (" + firstSh + ")", rows, hGuess);
        })
        .catch(function (err) {
          if (err && err.code === "SCANNED_PDF") {
            say("ตรวจพบ PDF แบบสแกน — กำลังอ่านด้วย OCR เพื่อเปรียบเทียบ…");
            M.ocrPdfToText(f, {
              lang: ($("ocr-lang") && $("ocr-lang").value) || "tha+eng",
              enhance: $("ocr-enh") ? $("ocr-enh").checked : true,
              useBest: $("ocr-best") ? $("ocr-best").checked : true,
            })
              .then(function (out) {
                var rows = E.ocrTextToRows(out.text);
                if (rows.length <= 1) {
                  say("ไม่พบข้อความใน PDF สแกนนี้");
                  return;
                }
                $("diff-hist-sel").value = "";
                loadDiffSource(f.name + " (OCR " + out.pages + " หน้า)", rows, 0);
                say(
                  "อ่าน PDF สแกน (" +
                    (rows.length - 1) +
                    " รายการ) เพื่อเทียบเรียบร้อยแล้ว"
                );
              })
              .catch(function (e2) {
                say((e2 && e2.message) || "อ่าน PDF สแกนไม่สำเร็จ");
              });
            return;
          }
          say((err && err.message) || "อ่านไฟล์เทียบไม่ได้");
        });
      this.value = "";
    });
    $("diff-hist-sel").addEventListener("change", function () {
      var id = this.value;
      if (!id) return;
      var it = d.HIST.filter(function (x) {
        return x.id === id;
      })[0];
      if (!it || !it.sh) return;
      var shName = it.cur && it.sh[it.cur] ? it.cur : Object.keys(it.sh)[0];
      var stObj = it.st && it.st[shName] ? it.st[shName] : {};
      loadDiffSource(
        (it.name || shName) + " [" + shName + "]",
        it.sh[shName],
        stObj.h || 0
      );
    });
    $("diff-col").addEventListener("change", runDiff);
    $("diff-ocol").addEventListener("change", runDiff);
    $("diff-tabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-dt]");
      if (!b) return;
      d.DIFF.tab = b.dataset.dt;
      renderDiffList();
    });
    if ($("diff-viz")) {
      $("diff-viz").addEventListener("click", function (e) {
        var seg = e.target.closest("[data-viz-dt]");
        if (!seg) return;
        d.DIFF.tab = seg.dataset.vizDt;
        renderDiffList();
      });
    }
    $("diff-import").addEventListener("click", function () {
      var addedCount = E.importAddedRows();
      if (!addedCount) return;
      shopts();
      chips();
      renderChecklist();
      runDiff();
      say("นำเข้า " + addedCount + " รายการใหม่เข้าชีตนี้แล้ว (คงสถานะการติ๊กเดิม)");
    });
    $("diff-copy").addEventListener("click", function () {
      if (!d.DIFF.result) return;
      var txt =
        "สรุปเทียบไฟล์: " +
        (d.FNAME || d.CUR) +
        " vs " +
        d.DIFF.otherName +
        "\nตรงกัน: " +
        d.DIFF.result.matched.length +
        " | เพิ่มใหม่: " +
        d.DIFF.result.added.length +
        " | หายไป: " +
        d.DIFF.result.removed.length +
        "\n\nเพิ่มใหม่ (" +
        d.DIFF.result.added.length +
        ")\n" +
        d.DIFF.result.added
          .map(function (x, i) {
            return i + 1 + ". " + x.label;
          })
          .join("\n") +
        "\n\nหายไป (" +
        d.DIFF.result.removed.length +
        ")\n" +
        d.DIFF.result.removed
          .map(function (x, i) {
            return i + 1 + ". " + x.label;
          })
          .join("\n");
      try {
        navigator.clipboard.writeText(txt).then(
          function () {
            say("คัดลอกสรุปผลต่างแล้ว");
          },
          function () {
            say("คัดลอกไม่ได้");
          }
        );
      } catch (e) {
        say("คัดลอกไม่ได้");
      }
    });

    /* OCR Laboratory */
    $("ocr-cam-btn").addEventListener("click", function () {
      $("ocr-cam-file").click();
    });
    $("ocr-cam-file").addEventListener("change", function (e) {
      var f = e.target.files[0];
      this.value = "";
      if (!f) return;
      if (R.getCurrent() !== "ocr-lab") R.go("ocr-lab");
      startOcrFile(f);
    });
    $("ocr-pick-btn").addEventListener("click", function () {
      $("ocr-file").click();
    });
    $("ocr-file").addEventListener("change", function (e) {
      if (e.target.files[0]) startOcrFile(e.target.files[0]);
      this.value = "";
    });
    $("ocr-rot-btn").addEventListener("click", function () {
      var stO = M.getOcrState();
      if (!stO.file) return;
      M.rotateOcr();
      startOcrFile(stO.file, { keepRot: true });
    });
    $("ocr-rerun-btn").addEventListener("click", function () {
      var stO = M.getOcrState();
      if (!stO.file) return;
      startOcrFile(stO.file, { keepRot: true });
    });
    $("ocr-clr").addEventListener("click", function () {
      $("ocr-text").value = "";
      $("ocr-err").textContent = "";
    });
    $("ocr-make").addEventListener("click", function () {
      var rows = E.ocrTextToRows($("ocr-text").value);
      if (rows.length <= 1) {
        $("ocr-err").textContent =
          "กรุณาสแกนรูปภาพ/PDF หรือพิมพ์ข้อความอย่างน้อย 1 บรรทัด";
        return;
      }
      M.stopActiveOcr();
      var stO = M.getOcrState();
      var isPdf = stO.file && E.isPdfFile(stO.file);
      S.setSheets(
        { OCR: rows },
        {
          name: (stO.fileName || "OCR_Scan") + (isPdf ? ".pdf" : ".ocr"),
          ext: isPdf ? "PDF" : "OCR",
        }
      );
      shopts();
      chips();
      renderChecklist();
      R.go("checklist");
      say("สร้างเช็คลิสต์จากผล OCR (" + (rows.length - 1) + " รายการ) แล้ว");
    });

    FC.events.on("ocr:progress", function (info) {
      setOcrProgress(info.status, info.pct);
    });
    FC.events.on("ocr:preview", function (info) {
      showOcrPreview(info.url, info.meta);
    });
    FC.events.on("ocr:done", function (info) {
      $("ocr-text").value = info.text || "";
    });
    FC.events.on("ocr:error", function (info) {
      $("ocr-err").textContent = info.message || "ไม่สามารถอ่านข้อความได้";
      $("ocr-prog").classList.add("hide");
    });

    /* History (Home recent + Full Ledger) */
    function onHistClick(e) {
      var del = e.target.closest("[data-hdel]");
      if (del) {
        e.stopPropagation();
        S.delHist(del.dataset.hdel);
        return;
      }
      var row = e.target.closest("[data-hid]");
      if (row) {
        if (S.openHist(row.dataset.hid)) {
          shopts();
          chips();
          renderChecklist();
          R.go("checklist");
        }
      }
    }
    [$("hist-list"), $("home-recent-list")].forEach(function (el) {
      if (!el) return;
      el.addEventListener("click", onHistClick);
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          var row = e.target.closest("[data-hid]");
          if (row && !e.target.closest("[data-hdel]")) {
            e.preventDefault();
            onHistClick(e);
          }
        }
      });
    });
    if ($("hist-filter")) {
      $("hist-filter").addEventListener("input", renderHist);
    }
    $("hist-btn").addEventListener("click", function () {
      R.go("history");
    });
    $("hist-clr").addEventListener("click", function () {
      S.clearHist();
    });

    /* Sync Center */
    $("sync-btn").addEventListener("click", function () {
      R.go("sync");
    });
    $("sync-connect").addEventListener("click", async function () {
      $("sync-err").textContent = "";
      var btn = $("sync-connect");
      btn.disabled = true;
      btn.textContent = "กำลังเชื่อมต่อ…";
      try {
        await Y.connectSync($("sync-tok").value, $("sync-gid").value);
      } catch (e) {
        $("sync-err").textContent = (e && e.message) || "เชื่อมต่อไม่สำเร็จ";
      } finally {
        btn.disabled = false;
        btn.textContent = "เชื่อมต่อและซิงค์";
      }
    });
    $("sync-now").addEventListener("click", async function () {
      $("sync-err2").textContent = "";
      await Y.syncPull(false);
      if (!$("sync-err2").textContent) say("ซิงค์ข้อมูลล่าสุดแล้ว");
    });
    $("sync-qr-btn").addEventListener("click", function () {
      var box = $("qr-box");
      var hide = box.classList.toggle("hide");
      if (!hide) $("qr-svg").innerHTML = Y.renderQrSvg(Y.makePairUrl());
    });
    $("sync-copy-link").addEventListener("click", function () {
      var url = Y.makePairUrl();
      try {
        navigator.clipboard.writeText(url).then(
          function () {
            say("คัดลอกลิงก์เชื่อมต่อแล้ว");
          },
          function () {
            say("คัดลอกไม่ได้");
          }
        );
      } catch (e) {
        say("คัดลอกไม่ได้");
      }
    });
    $("sync-disconnect").addEventListener("click", function () {
      $("sync-tok").value = "";
      $("sync-gid").value = "";
      Y.disconnectSync();
    });
    $("sync-tpl-list").addEventListener("click", function (e) {
      var del = e.target.closest("[data-stpldel]");
      if (!del) return;
      var did = del.dataset.stpldel;
      d.WF_TPLS = d.WF_TPLS.filter(function (t) {
        return t.id !== did;
      });
      d.TPL_DEL[did] = Date.now();
      S.saveTemplates();
      Y.scheduleSync();
      renderSyncTemplates();
      say("ลบเทมเพลตแล้ว");
    });

    FC.events.on("sync:state", function (stInfo) {
      var b = $("sync-btn");
      if (b) b.setAttribute("data-state", stInfo.status);
      if ($("sync-lbl")) $("sync-lbl").textContent = stInfo.label;
      if (stInfo.error && $("sync-err2")) $("sync-err2").textContent = stInfo.error;
    });
    FC.events.on("sync:ui", updateSyncUi);
    FC.events.on("sync:merged", function () {
      if ($("wfdlg") && $("wfdlg").open) renderWfTemplates();
      renderSyncTemplates();
    });
    FC.events.on("hist:updated", renderHist);
    FC.events.on("state:sheets-loaded", function () {
      shopts();
      chips();
      renderChecklist();
    });
    FC.events.on("wasm:ready", updateTelemetry);

    document.addEventListener("visibilitychange", function () {
      if (
        !document.hidden &&
        d.SYNC.token &&
        d.SYNC.gistId &&
        Date.now() - Y.getLastPull() > 12000
      ) {
        Y.syncPull(true);
      }
    });

    /* View Lifecycle Hooks */
    R.onView("home", { onEnter: renderHomeView });
    R.onView("checklist", { onEnter: renderChecklist });
    R.onView("quick-ops", {
      onEnter: function () {
        refreshRrControls();
        if (d.D.length && $("rr-q")) {
          setTimeout(function () {
            $("rr-q").focus();
          }, 40);
        }
      },
      onLeave: function () {
        M.stopRrCam();
      },
    });
    R.onView("reconcile", { onEnter: refreshDiffView });
    R.onView("history", { onEnter: renderHist });
    R.onView("sync", { onEnter: updateSyncUi });
  }

  /* === Boot Sequence === */
  function boot() {
    applyTheme(currentTheme());
    R.init();
    bindEvents();

    if (root.matchMedia && root.matchMedia("(max-width:999px)").matches && $("sumd")) {
      $("sumd").open = false;
    }

    S.loadHist();
    S.loadTemplates();
    Y.loadSync();
    var hasSaved = S.load();

    if (hasSaved && S.data.RAW.length) {
      var d = S.data;
      var snap = {
        SH: d.SH,
        CUR: d.CUR,
        ST: d.ST,
        RAW: d.RAW,
        HR: d.HR,
        LC: d.LC,
        S: d.S,
        WF: d.WF,
        FID: d.FILE_ID,
        FNAME: d.FNAME,
        FEXT: d.FEXT,
      };
      if (!snap.FID) {
        snap.FID = "f_" + Date.now().toString(36);
        d.FILE_ID = snap.FID;
        d.FNAME = snap.FNAME || snap.CUR;
        d.FEXT = snap.FEXT || "DATA";
        S.upsertHist();
      }
      d.SH = {};
      d.CUR = "";
      d.ST = {};
      d.RAW = [];
      d.HR = 0;
      d.LC = [];
      d.S = {};
      d.WF = S.defaultWf("single");
      d.FILE_ID = "";
      d.FNAME = "";
      d.FEXT = "";
      renderChecklist();
      renderHist();

      var rb = document.createElement("div");
      rb.id = "resume";
      rb.className = "resume-banner";
      var tx = document.createElement("div");
      tx.innerHTML =
        "<strong>พบข้อมูลที่บันทึกไว้จากครั้งก่อน</strong> " +
        '<span class="dp">(ชีต ' +
        S.esc(snap.CUR) +
        " · " +
        snap.RAW.length +
        " แถว)</span>";
      var act = document.createElement("div");
      act.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
      var b1 = document.createElement("button");
      b1.type = "button";
      b1.className = "p";
      b1.id = "rs-use";
      b1.textContent = "ใช้ต่อ";
      var b2 = document.createElement("button");
      b2.type = "button";
      b2.id = "rs-new";
      b2.textContent = "เริ่มใหม่ (ล้างข้อมูลเก่า)";
      b1.addEventListener("click", function () {
        rb.remove();
        d.SH = snap.SH;
        d.CUR = snap.CUR;
        d.ST = snap.ST;
        d.RAW = snap.RAW;
        d.HR = snap.HR;
        d.LC = snap.LC;
        d.S = snap.S;
        d.WF = snap.WF;
        d.FILE_ID = snap.FID;
        d.FNAME = snap.FNAME;
        d.FEXT = snap.FEXT;
        S.full();
        shopts();
        chips();
        renderChecklist();
        R.go("checklist");
      });
      b2.addEventListener("click", function () {
        try {
          localStorage.removeItem(S.CONSTS.KEY);
          localStorage.removeItem(S.CONSTS.KEY + "s");
        } catch (e) {}
        S.stat("", false);
        rb.remove();
      });
      act.append(b1, b2);
      rb.append(tx, act);
      var slot = $("resume-slot");
      if (slot) slot.appendChild(rb);
    } else {
      renderChecklist();
      renderHist();
    }

    setInterval(function () {
      var now = Date.now();
      document.querySelectorAll(".rel-t[data-ts]").forEach(function (el) {
        var ts = +el.dataset.ts;
        if (ts) el.textContent = S.fmtRel(ts, now);
      });
    }, 1000);

    Y.checkPairHash();
    if (S.data.SYNC.token && S.data.SYNC.gistId && location.hash.indexOf("#pair=") !== 0) {
      Y.syncPull(true);
    }
    FC.wasm.init().then(updateTelemetry);
    R.go("home", { noScroll: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
