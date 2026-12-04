/* Interactive recession-probability and Shapley charts.
   Data come from data/latest.js (window.RECESSION_DATA), written by build/build_page.py. */
(function () {
  "use strict";

  const D = window.RECESSION_DATA;
  const INK = "#1a1a19", INK_2 = "#4f4e4a", INK_3 = "#75746f";
  const GRID = "#ecebe6", AXIS = "#c9c8c2", SHADE = "rgba(120, 118, 110, 0.13)";
  const FONT = '"Public Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const WINDOW_WASH = "rgba(26, 26, 25, 0.05)", THRESHOLD_INK = "#9a978e";
  const TH = 100 * D.threshold;   // warning threshold, percent

  const state = { horizon: 6, range: null, period: "all", view: "two" };
  let syncing = false;

  const narrow = () => window.innerWidth < 640;
  const pct = (p) => (100 * p).toFixed(1) + "%";
  const horizonText = (h) => (h === 1 ? "month" : h + " months");

  // Named episodes from the paper's historical analysis; each sets the shared date range.
  const EPISODES = {
    "2001": { range: ["2000-01-01", "2002-12-31"],
              note: "2001: the dot-com bust. NBER recession from March to November 2001." },
    "2008": { range: ["2006-01-01", "2009-12-31"],
              note: "2007–09: the global financial crisis. NBER recession from December 2007 to June 2009." },
    "2011": { range: ["2011-01-01", "2012-12-31"],
              note: "2011–12: the euro-area debt crisis and the U.S. debt-ceiling standoff. No recession followed." },
    "2022": { range: ["2022-01-01", null],
              note: "2022 to now: high inflation and rapid interest-rate increases. No NBER-dated recession so far." },
  };
  const monthLabel = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1] + " " + ym.slice(0, 4);
  const windowLabel = (s, e) => (s === e ? monthLabel(s) : monthLabel(s) + " to " + monthLabel(e));
  const signed = (v) => {
    const r = Math.round(v * 100) / 100;
    return r === 0 ? "0.00" : (r > 0 ? "+" : "−") + Math.abs(r).toFixed(2);
  };

  const monthEnd = (ym) => {
    const [y, m] = ym.split("-").map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  };

  // The months the latest forecast is about, drawn past the last data point.
  function forecastWindow() {
    const s = D.series[String(state.horizon)];
    return [s.target_start.at(-1).slice(0, 7) + "-01", monthEnd(s.target_end.at(-1).slice(0, 7))];
  }

  // Date axis runs from the first forecast to the end of the latest forecast window.
  function fullRange() {
    const dates = D.series[String(state.horizon)].dates;
    return [dates[0], forecastWindow()[1]];
  }

  function periodRange(period) {
    const [start, end] = fullRange();
    if (EPISODES[period]) return [EPISODES[period].range[0], EPISODES[period].range[1] || end];
    if (period === "5y") {
      const d = new Date(D.series[String(state.horizon)].dates.at(-1) + "T00:00:00Z");
      d.setUTCFullYear(d.getUTCFullYear() - 5);
      return [d.toISOString().slice(0, 10), end];
    }
    return [start, end];
  }

  // Same horizontal margins on both charts so their date axes line up.
  // The right margin leaves room for end labels past the forecast window.
  const margins = (t, b) => ({ l: narrow() ? 44 : 56, r: narrow() ? 76 : 92, t, b });

  // The areas the Shapley chart stacks: soft data against the five hard groups summed
  // (default), or all six groups. Soft data stacks last, on the outer edge, as in the paper.
  function shapComponents() {
    const c = D.series[String(state.horizon)].shap[D.models[0].key];
    const groups = D.groups.map((g) => Object.assign({}, g, { vals: c[g.key] }));
    if (state.view === "six") return groups;
    const soft = groups.find((g) => g.key === "soft_data");
    const hard = groups.filter((g) => g.key !== "soft_data");
    const hardVals = soft.vals.map((_, i) => hard.reduce((t, g) => t + g.vals[i], 0));
    return [Object.assign({}, D.hard_group, { vals: hardVals }), soft];
  }

  // Fit the Shapley y-axis to the stacked extremes inside the visible date range.
  function shapYRange(range) {
    const s = D.series[String(state.horizon)];
    const comps = shapComponents();
    const [x0, x1] = (range || fullRange()).map((d) => String(d).slice(0, 10));
    let lo = 0, hi = 0;
    s.dates.forEach((d, i) => {
      if (d < x0 || d > x1) return;
      let pos = 0, neg = 0;
      comps.forEach((g) => { const v = g.vals[i]; if (v > 0) pos += v; else neg += v; });
      hi = Math.max(hi, pos); lo = Math.min(lo, neg);
    });
    const pad = 0.08 * Math.max(hi - lo, 1);
    return [lo - pad, hi + pad];
  }

  function recessionShapes() {
    const [w0, w1] = forecastWindow();
    return D.recessions.map(([x0, x1]) => ({
      type: "rect", xref: "x", yref: "paper", x0, x1, y0: 0, y1: 1,
      fillcolor: SHADE, line: { width: 0 }, layer: "below",
    })).concat([{
      // The forecast window: a faint neutral wash with a solid edge where it starts, so it never
      // reads as a recession band.
      type: "rect", xref: "x", yref: "paper", x0: w0, x1: w1, y0: 0, y1: 1,
      fillcolor: WINDOW_WASH, line: { width: 0 }, layer: "below",
    }, {
      type: "line", xref: "x", yref: "paper", x0: w0, x1: w0, y0: 0, y1: 1,
      line: { color: INK_3, width: 1 }, layer: "below",
    }]);
  }

  function baseLayout(extra) {
    const small = narrow();
    return Object.assign({
      font: { family: FONT, size: small ? 12 : 13, color: INK_2 },
      paper_bgcolor: "#ffffff", plot_bgcolor: "#ffffff",
      margin: margins(10, 36),
      hovermode: "x unified",
      hoverlabel: { bgcolor: "#ffffff", bordercolor: AXIS, font: { family: FONT, size: 13, color: INK } },
      dragmode: small ? false : "zoom",
      showlegend: false,
      shapes: recessionShapes(),
      xaxis: {
        type: "date", range: state.range || fullRange(), showgrid: false,
        linecolor: AXIS, ticks: "outside", tickcolor: AXIS, ticklen: 4,
        tickfont: { color: INK_3 }, hoverformat: "%b %Y",
        showspikes: true, spikemode: "across", spikethickness: 1, spikecolor: INK_3, spikedash: "solid",
      },
    }, extra);
  }

  const config = { responsive: true, displayModeBar: false, scrollZoom: false, doubleClick: "reset" };

  function drawProbability() {
    const s = D.series[String(state.horizon)];
    const windows = s.target_start.map((st, i) => windowLabel(st, s.target_end[i]));
    const traces = [];
    D.models.forEach((m) => {
      const y = s.prob[m.key].map((p) => 100 * p);
      traces.push({
        type: "scatter", mode: "lines", name: m.label, x: s.dates, y,
        customdata: windows,
        line: { color: m.color, width: 2, shape: "linear" },
        hovertemplate: "<b>%{y:.1f}%</b>  " + m.label + "<br>Window: %{customdata}<extra></extra>",
      });
      // End dot plus a direct label on the latest value.
      traces.push({
        type: "scatter", mode: "markers", x: [s.dates.at(-1)], y: [y.at(-1)], hoverinfo: "skip",
        marker: { size: 9, color: m.color, line: { color: "#ffffff", width: 2 } },
      });
    });
    const latest = D.models.map((m) => 100 * s.prob[m.key].at(-1));
    const [, w1] = forecastWindow();
    const small = narrow();
    const layout = baseLayout({
      margin: margins(24, 36),
      shapes: recessionShapes().concat([{
        type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: TH, y1: TH,
        line: { color: THRESHOLD_INK, width: 1 }, layer: "below",
      }]),
      showlegend: D.models.length > 1,
      legend: { orientation: "h", x: 0, y: 1.08, font: { color: INK_2 } },
      yaxis: {
        range: [0, 100], fixedrange: true, ticksuffix: "%", dtick: 25,
        gridcolor: GRID, zeroline: false, linecolor: AXIS, tickfont: { color: INK_3 },
      },
      annotations: [{
        x: 0, xref: "paper", y: TH, yref: "y", text: TH + "% warning threshold",
        showarrow: false, xanchor: "left", yanchor: "bottom", xshift: 4, yshift: 1,
        font: { color: INK_3, size: small ? 11 : 12 },
      }, {
        x: w1, xref: "x", y: 1, yref: "paper", text: "Next " + horizonText(state.horizon),
        showarrow: false, xanchor: "right", yanchor: "bottom", yshift: 2,
        font: { color: INK_3, size: small ? 11 : 12 },
      }].concat(D.models.length === 1 ? [{
        x: s.dates.at(-1), y: latest[0], xref: "x", yref: "y", text: latest[0].toFixed(1) + "%",
        // Sit above and right of the end dot, on a white chip, so the line never runs through the text.
        showarrow: false, xanchor: "left", yanchor: "bottom", xshift: 3, yshift: 7,
        bgcolor: "rgba(255,255,255,0.9)", borderpad: 1,
        font: { color: INK, size: 13 },
      }] : []),
    });
    Plotly.react("prob-chart", traces, layout, config);
  }

  function drawShapley() {
    const s = D.series[String(state.horizon)];
    const model = D.models[0];   // decomposition shown for the combined model
    const comps = shapComponents();
    const n = s.dates.length;
    const total = new Array(n).fill(0);
    comps.forEach((g) => g.vals.forEach((v, i) => { total[i] += v; }));

    const traces = [];
    comps.forEach((g) => {
      // Split signs into two stacks so positives build up from zero and negatives down.
      [["pos", (v) => Math.max(v, 0)], ["neg", (v) => Math.min(v, 0)]].forEach(([stack, f], k) => {
        traces.push({
          type: "scatter", mode: "lines", x: s.dates, y: g.vals.map(f),
          stackgroup: stack, name: g.label, legendgroup: g.key, showlegend: k === 0,
          legendrank: g.key === "soft_data" ? 1 : 2,   // soft data first, as in the headline
          // A thin surface-colored edge separates neighboring areas.
          line: { width: 0.75, color: "#ffffff" }, fillcolor: hexA(g.color, 0.72),
          hoverinfo: "skip",
        });
      });
    });
    const custom = s.dates.map((_, i) =>
      comps.map((g) => g.vals[i]).concat([100 * s.prob[model.key][i]]));
    // Values lead, names follow; listed top to bottom in the order they stack.
    const rows = comps.map((g, j) =>
      '<span style="color:' + g.color + '">━━</span> %{customdata[' + j + "]:+.2f}  " + g.label).reverse();
    // White halo under the total line keeps it readable where it crosses the areas.
    traces.push({
      type: "scatter", mode: "lines", x: s.dates, y: total, showlegend: false, hoverinfo: "skip",
      line: { color: "#ffffff", width: 4.5 },
    });
    traces.push({
      type: "scatter", mode: "lines", name: "Total contribution", x: s.dates, y: total,
      customdata: custom, line: { color: INK, width: 2 },
      hovertemplate: "<b>%{y:+.2f}</b>  Total (probability %{customdata[" + comps.length +
        "]:.1f}%)<br>" + rows.join("<br>") + "<extra></extra>",
    });

    // Label the latest month's soft and hard values at the right edge: the numbers the headline
    // sentence is built from. Each label sits at the middle of its area in its stack.
    const endLabels = [];
    if (state.view === "two") {
      const last = n - 1;
      let posTop = 0, negTop = 0;
      comps.forEach((g) => {
        const v = g.vals[last];
        const mid = v >= 0 ? posTop + v / 2 : negTop + v / 2;
        if (v >= 0) posTop += v; else negTop += v;
        endLabels.push({ g, v, y: mid });
      });
      const yr = shapYRange(state.range);
      const minGap = 0.07 * (yr[1] - yr[0]);
      endLabels.sort((a, b) => b.y - a.y);
      for (let k = 1; k < endLabels.length; k++) {
        if (endLabels[k - 1].y - endLabels[k].y < minGap) {
          const c = (endLabels[k - 1].y + endLabels[k].y) / 2;
          endLabels[k - 1].y = c + minGap / 2; endLabels[k].y = c - minGap / 2;
        }
      }
    }

    const small = narrow();
    // On phones the legend sits under the chart in two columns; leave room for its rows.
    const legendRows = Math.ceil((comps.length + 1) / 2);
    const layout = baseLayout({
      showlegend: true,
      legend: Object.assign({
        orientation: "h", x: 0, xanchor: "left", y: small ? -0.14 : 1.02, yanchor: small ? "top" : "bottom",
        font: { color: INK_2, size: small ? 11 : 12 }, traceorder: "normal",
        itemclick: false, itemdoubleclick: false,
      }, small ? { entrywidth: 0.5, entrywidthmode: "fraction" } : {}),
      margin: margins(small ? 10 : 34, small ? 44 + 19 * legendRows : 36),
      annotations: endLabels.map((e) => ({
        x: s.dates[n - 1], xref: "x", y: e.y, yref: "y", xanchor: "left", yanchor: "middle", xshift: 6,
        showarrow: false, bgcolor: "rgba(255,255,255,0.85)",
        text: '<span style="color:' + e.g.color + '">━</span> ' + e.g.label.split(" ")[0] + " " + signed(e.v),
        font: { color: INK, size: small ? 11 : 12 },
      })),
      yaxis: {
        fixedrange: true, range: shapYRange(state.range), gridcolor: GRID, zeroline: true, zerolinecolor: AXIS, zerolinewidth: 1,
        linecolor: AXIS, tickfont: { color: INK_3 },
      },
    });
    Plotly.react("shap-chart", traces, layout, config);

    // Text equivalent for screen readers (the SVG itself is hidden behind role="img").
    const last = s.dates.length - 1;
    document.getElementById("shap-desc").textContent = "Stacked area chart of each group's " +
      "contribution to the forecast, in log odds, by month from " + monthLabel(s.dates[0].slice(0, 7)) +
      " to " + monthLabel(s.dates[last].slice(0, 7)) + ". In " + monthLabel(s.dates[last].slice(0, 7)) +
      ": " + comps.slice().reverse().map((g) => g.label.toLowerCase() + " " + signed(g.vals[last])).join(", ") +
      "; total " + signed(total[last]) + ". All values are in the data table below the charts.";
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }

  // This month's soft-vs-hard reading as one sentence. Returns [text, className] pieces so the
  // group names can carry their data color as an underline while the text stays ink.
  function readingPieces(soft, hard) {
    const dir = (v) => (v >= 0.1 ? "up" : v <= -0.1 ? "down" : "flat");
    // Contributions are relative to the model's baseline, so the first clause says so; the
    // second clause's "it" refers back to the forecast against that same baseline.
    const verb = (d, first) => (d === "up" ? (first ? "pushing the forecast above its\u00a0baseline" : "pushing it\u00a0up")
      : d === "down" ? (first ? "pulling the forecast below its\u00a0baseline" : "pulling it\u00a0down")
      : "close to neutral");
    const S = { name: "soft data", cls: "k-soft", d: dir(soft) };
    const H = { name: "hard data", cls: "k-hard", d: dir(hard) };
    const cap = (t) => t[0].toUpperCase() + t.slice(1);
    if (S.d === H.d) {
      const tail = S.d === "flat" ? " are both close to neutral." : " are both " + verb(S.d, true) + ".";
      return [[cap(S.name), S.cls], [" and ", ""], [H.name, H.cls], [tail, ""]];
    }
    const rank = { up: 0, down: 1, flat: 2 };
    const [a, b] = rank[S.d] <= rank[H.d] ? [S, H] : [H, S];
    // Each side gets its own line: the two clauses read as a pair.
    return [[cap(a.name), a.cls], [" are " + verb(a.d, true) + "; ", ""], ["", "br"],
            [b.name, b.cls], [" are " + verb(b.d, false) + ".", ""]];
  }

  function drawText() {
    const h = state.horizon;
    const s = D.series[String(h)];
    const key = D.models[0].key;
    const latest = s.prob[key].at(-1);
    document.getElementById("hero-value").textContent = pct(latest);
    const cs = s.shap[key];
    const soft = cs.soft_data.at(-1);
    const hard = D.groups.filter((g) => g.key !== "soft_data").reduce((t, g) => t + cs[g.key].at(-1), 0);
    const reading = document.getElementById("reading");
    reading.replaceChildren(...readingPieces(soft, hard).map(([t, cls]) => {
      if (!cls) return document.createTextNode(t);
      if (cls === "br") return document.createElement("br");
      const span = document.createElement("span"); span.className = cls; span.textContent = t; return span;
    }));
    document.getElementById("hero-text").textContent =
      "probability of a recession within the next " + (h === 1 ? "month" : h + " months") +
      " (" + windowLabel(s.target_start.at(-1), s.target_end.at(-1)) + "), based on data through " +
      D.vintage_label + ".";
    const prev = s.prob[key].at(-2);
    const change = Math.abs(100 * (latest - prev)) < 0.05 ? "Unchanged from "
      : latest < prev ? "Down from " : "Up from ";
    document.getElementById("hero-status").textContent = change + pct(prev) + " a month earlier, and " +
      (100 * latest >= TH ? "above" : "below") + " the " + TH + "% warning threshold.";
    const probs = s.prob[key];
    const peak = probs.reduce((b, p, i) => (p > probs[b] ? i : b), 0);
    document.getElementById("prob-desc").textContent = "Line chart of the monthly forecast from " +
      monthLabel(s.dates[0].slice(0, 7)) + " to " + monthLabel(s.dates[s.dates.length - 1].slice(0, 7)) + ", with NBER recessions shaded " +
      "and a line at the " + TH + "% warning threshold. Latest reading " + pct(latest) + ", " +
      change.trim().toLowerCase() + " " + pct(prev) + " a month earlier. Highest reading " +
      pct(probs[peak]) + " in " + monthLabel(s.dates[peak].slice(0, 7)) +
      ". All values are in the data table below the charts.";
    document.getElementById("prob-title").textContent =
      "Recession probability within the next " + horizonText(h);
    document.getElementById("shap-title").textContent =
      "Sources of predicted recession risk within the next " + horizonText(h);
    document.getElementById("table-summary").textContent =
      "Show the data for the " + (h === 1 ? "1-month" : h + "-month") + " horizon";
  }

  function drawTable() {
    const s = D.series[String(state.horizon)];
    const table = document.getElementById("data-table");
    table.replaceChildren();
    // Two header rows: units over each block of columns, then the column names.
    const thead = table.createTHead();
    const units = thead.insertRow();
    [["", 2], ["Probability (%)", D.models.length], ["Contribution (log odds)", D.groups.length + 1]]
      .forEach(([t, span]) => {
        const th = document.createElement("th");
        th.textContent = t; th.colSpan = span; th.scope = "colgroup";
        units.appendChild(th);
      });
    const head = thead.insertRow();
    const cols = ["Forecast month", "Target window"]
      .concat(D.models.map((m) => m.label))
      .concat(D.groups.map((g) => g.label))
      .concat(["Total"]);
    cols.forEach((t) => {
      const th = document.createElement("th"); th.textContent = t; th.scope = "col"; head.appendChild(th);
    });
    const body = table.createTBody();
    const c = s.shap[D.models[0].key];
    for (let i = s.dates.length - 1; i >= 0; i--) {
      const r = body.insertRow();
      const cells = [monthLabel(s.dates[i].slice(0, 7)), windowLabel(s.target_start[i], s.target_end[i])]
        .concat(D.models.map((m) => (100 * s.prob[m.key][i]).toFixed(1)));
      let tot = 0;
      D.groups.forEach((g) => { tot += c[g.key][i]; cells.push(signed(c[g.key][i])); });
      cells.push(signed(tot));
      cells.forEach((t) => { r.insertCell().textContent = t; });
    }
  }

  function setRange(range, source) {
    state.range = range;
    syncing = true;
    const updates = [];
    if (source !== "prob-chart") updates.push(Plotly.relayout("prob-chart", { "xaxis.range": range }));
    const shap = { "yaxis.range": shapYRange(range) };
    if (source !== "shap-chart") shap["xaxis.range"] = range;
    updates.push(Plotly.relayout("shap-chart", shap));
    Promise.all(updates)
      .finally(() => { syncing = false; });
  }

  function onRelayout(id) {
    return (ev) => {
      if (syncing) return;
      if (ev["xaxis.autorange"]) {
        markPeriod("all");
        setRange(fullRange(), null);
      } else if (ev["xaxis.range[0]"] !== undefined) {
        markPeriod(null);
        setRange([ev["xaxis.range[0]"], ev["xaxis.range[1]"]], id);
      }
    };
  }

  // period is a preset key, an episode key, or null for a range the reader dragged.
  function markPeriod(period) {
    state.period = period;
    document.querySelectorAll("button[data-period]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.period === period)));
    const ep = EPISODES[period];
    const note = document.getElementById("episode-note");
    note.textContent = ep ? ep.note : "";
    note.hidden = !ep;
    document.getElementById("zoom-reset").hidden = period !== null;
    document.getElementById("zoom-hint").hidden = period === null || narrow();
  }

  function redraw() {
    drawText();
    drawProbability();
    drawShapley();
    drawTable();
  }

  function init() {
    // The soft and hard data colors, from the build, for the page's own swatches and underlines.
    const root = document.documentElement.style;
    root.setProperty("--soft", D.groups.find((g) => g.key === "soft_data").color);
    root.setProperty("--hard", D.hard_group.color);

    const hb = document.getElementById("horizon-buttons");
    D.horizons.forEach((h) => {
      const b = document.createElement("button");
      b.type = "button";
      // Each horizon button carries its latest reading, so all four are visible at once.
      const label = document.createElement("span");
      label.className = "hz-label";
      label.textContent = h === 1 ? "1 month" : h + " months";
      const value = document.createElement("span");
      value.className = "hz-value";
      value.textContent = pct(D.series[String(h)].prob[D.models[0].key].at(-1));
      b.append(label, value);
      b.dataset.horizon = String(h);
      b.setAttribute("aria-pressed", String(h === state.horizon));
      b.addEventListener("click", () => {
        state.horizon = h;
        hb.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        redraw();
      });
      hb.appendChild(b);
    });
    document.querySelectorAll("button[data-period]").forEach((b) => {
      b.addEventListener("click", () => {
        markPeriod(b.dataset.period);
        setRange(periodRange(b.dataset.period), null);
      });
    });
    document.getElementById("zoom-reset").addEventListener("click", () => {
      markPeriod("all");
      setRange(fullRange(), null);
    });
    markPeriod(state.period);

    document.querySelectorAll("#view-buttons button").forEach((b) => {
      b.addEventListener("click", () => {
        state.view = b.dataset.view;
        document.querySelectorAll("#view-buttons button").forEach((x) =>
          x.setAttribute("aria-pressed", String(x === b)));
        drawShapley();
        Plotly.relayout("shap-chart", { "yaxis.range": shapYRange(state.range) });
      });
    });

    redraw();
    ["prob-chart", "shap-chart"].forEach((id) => document.getElementById(id).on("plotly_relayout", onRelayout(id)));

    // Redraw on crossing the phone breakpoint (margins, legend, drag mode differ).
    let wasNarrow = narrow();
    window.addEventListener("resize", () => {
      if (narrow() !== wasNarrow) { wasNarrow = narrow(); drawProbability(); drawShapley(); markPeriod(state.period); }
      postHeight();
    });
    document.getElementById("table-details").addEventListener("toggle", postHeight);
    postHeight();
  }

  // Let an embedding iframe size itself to the content.
  function postHeight() {
    if (window.parent !== window) {
      window.parent.postMessage({ type: "recession-probabilities:height",
                                  height: document.documentElement.scrollHeight }, "*");
    }
  }

  // Draw once the page font has loaded, so chart labels are measured in Public Sans.
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(init);
})();
