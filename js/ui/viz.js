/* FolioCheck 2.0 — Interactive SVG Data Visualizations (Zero External Deps) */
(function (root) {
  "use strict";
  var FC = (root.FC = root.FC || {});

  function esc(s) {
    return FC.state ? FC.state.esc(s) : String(s);
  }

  function renderProgressRing(container, pct, done, total) {
    if (!container) return;
    var p = Math.max(0, Math.min(100, Math.round(pct || 0)));
    var r = 26;
    var c = 2 * Math.PI * r;
    var offset = c - (p / 100) * c;
    var strokeColor = p === 100 ? "#B6FF5C" : "url(#fc-ring-grad)";
    container.innerHTML =
      '<svg class="viz-ring-svg" viewBox="0 0 64 64" role="img" aria-label="ความคืบหน้า ' +
      p +
      '%">' +
      "<defs>" +
      '<linearGradient id="fc-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">' +
      '<stop offset="0%" stop-color="#00D5E8"/>' +
      '<stop offset="100%" stop-color="#B6FF5C"/>' +
      "</linearGradient>" +
      "</defs>" +
      '<circle cx="32" cy="32" r="' +
      r +
      '" fill="none" stroke="var(--bd)" stroke-width="6"/>' +
      '<circle class="viz-ring-progress" cx="32" cy="32" r="' +
      r +
      '" fill="none" stroke="' +
      strokeColor +
      '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' +
      c.toFixed(2) +
      '" stroke-dashoffset="' +
      offset.toFixed(2) +
      '" transform="rotate(-90 32 32)"/>' +
      '<text x="32" y="35" text-anchor="middle" fill="var(--t1)" font-family="var(--mono)" font-size="12" font-weight="700">' +
      p +
      "%</text>" +
      "</svg>" +
      '<div style="min-width:0">' +
      '<div class="mono" style="font-size:10.5px;color:var(--t2);text-transform:uppercase;letter-spacing:.08em">VERIFIED RATIO</div>' +
      '<div class="disp" style="font-size:18px;font-weight:700;font-variant-numeric:tabular-nums">' +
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
            '%"></div></div>' +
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
    var barH = 14;
    var gap = 8;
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
          '<rect x="0" y="2" width="100%" height="10" rx="3" fill="var(--bg)" stroke="var(--bd)"/>' +
          '<rect x="0" y="2" width="' +
          wPct +
          '%" height="10" rx="3" fill="' +
          (wPct === 100 ? "#B6FF5C" : "#00D5E8") +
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
