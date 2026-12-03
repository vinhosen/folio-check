/* FolioCheck 2.0 — Flat Brutalist SVG Data Visualizations (Zero Gradients / Hard Edges) */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  function esc(s) {
    return FC.state ? FC.state.esc(s) : String(s);
  }

  function renderProgressRing(container, pct, done, total) {
    if (!container) return;
    var p = Math.max(0, Math.min(100, Math.round(pct || 0)));
    var r = 24;
    var c = 2 * Math.PI * r;
    var offset = c - (p / 100) * c;
    var strokeColor = p === 100 ? "var(--ok)" : "var(--accent)";
    container.innerHTML =
      '<svg class="viz-ring-svg" viewBox="0 0 60 60" role="img" aria-label="ความคืบหน้า ' +
      p +
      '%">' +
      '<circle cx="30" cy="30" r="' +
      r +
      '" fill="none" stroke="var(--bd)" stroke-width="5"/>' +
      '<circle class="viz-ring-progress" cx="30" cy="30" r="' +
      r +
      '" fill="none" stroke="' +
      strokeColor +
      '" stroke-width="5" stroke-linecap="butt" stroke-dasharray="' +
      c.toFixed(2) +
      '" stroke-dashoffset="' +
      offset.toFixed(2) +
      '" transform="rotate(-90 30 30)"/>' +
      '<text x="30" y="34" text-anchor="middle" fill="var(--t1)" font-family="var(--mono)" font-size="11" font-weight="700">' +
      p +
      "%</text>" +
      "</svg>" +
      '<div style="min-width:0">' +
      '<div class="mono" style="font-size:10.5px;color:var(--t2);text-transform:uppercase;letter-spacing:.08em">RATIO</div>' +
      '<div class="disp" style="font-size:20px;font-weight:700;font-variant-numeric:tabular-nums">' +
      done +
      " / " +
      total +
      "</div>" +
      "</div>";
  }

  function renderStepFunnel(container, steps, counts, total, activeFilter) {
    if (!container) return;
    if (!steps || steps.length < 2 || !total) {
      container.classList.add("hide");
      container.innerHTML = "";
      return;
    }
    container.classList.remove("hide");
    container.innerHTML =
      '<div class="viz-funnel">' +
      steps
        .map(function (st, idx) {
          var c = counts[idx] || 0;
          var pct = total ? Math.round((c * 100) / total) : 0;
          var key = "miss:" + st.id;
          var isOn = activeFilter === key;
          return (
            '<div class="viz-funnel-row' +
            (isOn ? " on" : "") +
            '" data-viz-sf="' +
            esc(key) +
            '" title="คลิกเพื่อกรองรายการที่ยังรอขั้น: ' +
            esc(st.label) +
            '">' +
            '<span class="mono" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
            (idx + 1) +
            ". " +
            esc(st.label) +
            "</span>" +
            '<div class="viz-bar-track"><div class="viz-bar-fill" style="width:' +
            pct +
            '%;background:' +
            (pct === 100 ? "var(--ok)" : "var(--accent)") +
            '"></div></div>' +
            '<span class="mono" style="color:var(--t2)">' +
            c +
            "/" +
            total +
            "</span>" +
            "</div>"
          );
        })
        .join("") +
      "</div>";
  }

  function renderDiffChart(container, matched, added, removed) {
    if (!container) return;
    var tot = matched + added + removed;
    if (!tot) {
      container.innerHTML = "";
      return;
    }
    var pm = ((matched / tot) * 100).toFixed(2);
    var pa = ((added / tot) * 100).toFixed(2);
    var pr = ((removed / tot) * 100).toFixed(2);
    container.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:6px">' +
      '<div class="viz-diff-bar" role="img" aria-label="สัดส่วนผลต่าง: ตรงกัน ' +
      matched +
      ", เพิ่มใหม่ " +
      added +
      ", หายไป " +
      removed +
      '">' +
      (matched
        ? '<div class="viz-diff-seg m" data-viz-dt="matched" style="width:' +
          pm +
          '%" title="ตรงกัน: ' +
          matched +
          '"></div>'
        : "") +
      (added
        ? '<div class="viz-diff-seg a" data-viz-dt="added" style="width:' +
          pa +
          '%" title="เพิ่มใหม่: ' +
          added +
          '"></div>'
        : "") +
      (removed
        ? '<div class="viz-diff-seg r" data-viz-dt="removed" style="width:' +
          pr +
          '%" title="หายไป: ' +
          removed +
          '"></div>'
        : "") +
      "</div>" +
      '<div class="mono" style="display:flex;justify-content:space-between;font-size:11px;color:var(--t2)">' +
      "<span>MATCH " +
      Math.round((matched * 100) / tot) +
      "%</span>" +
      "<span>ADDED " +
      Math.round((added * 100) / tot) +
      "%</span>" +
      "<span>REMOVED " +
      Math.round((removed * 100) / tot) +
      "%</span>" +
      "</div>" +
      "</div>";
  }

  function renderInsightsChart(container, steps, counts, total) {
    if (!container || !steps || !steps.length || !total) return "";
    var barH = 12;
    var gap = 6;
    var h = steps.length * (barH + gap);
    var svgRows = steps
      .map(function (st, idx) {
        var c = counts[idx] || 0;
        var wPct = total ? Math.max(2, Math.round((c * 100) / total)) : 0;
        var y = idx * (barH + gap);
        return (
          '<g transform="translate(0,' +
          y +
          ')">' +
          '<rect x="0" y="2" width="100%" height="8" fill="var(--bd)"/>' +
          '<rect x="0" y="2" width="' +
          wPct +
          '%" height="8" fill="' +
          (wPct === 100 ? "var(--ok)" : "var(--accent)") +
          '"/>' +
          "</g>"
        );
      })
      .join("");
    return (
      '<svg width="100%" height="' +
      h +
      '" viewBox="0 0 260 ' +
      h +
      '" preserveAspectRatio="none" aria-hidden="true">' +
      svgRows +
      "</svg>"
    );
  }

  FC.viz = {
    renderProgressRing: renderProgressRing,
    renderStepFunnel: renderStepFunnel,
    renderDiffChart: renderDiffChart,
    renderInsightsChart: renderInsightsChart,
  };
})(typeof window !== "undefined" ? window : globalThis);
