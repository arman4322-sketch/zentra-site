// SaaS dashboard: geo map + heatmap, imagery, data-stream transition.
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const DPR = () => Math.min(window.devicePixelRatio || 1, 2);

// map window (drop Antarctica so the land fills the panel)
const LAT_TOP = 78, LAT_BOT = -58;

export function createPlatform({ hotspots, sampleField, cells, target, footDeg, ndviSeries }) {
  const $ = (id) => document.getElementById(id);
  const dash = $('dash');
  const mapEl = $('dMap'), mapInner = $('dMapInner');
  const baseCv = $('mapBase'), heatCv = $('mapHeat');
  const detail = $('dDetail'), crumb = $('dCrumb');
  const imgB = $('imgBefore'), imgA = $('imgAfter'), splitEl = $('dSplit');
  const packetsEl = $('dPackets');

  // ---------- static content ----------
  const regionOf = { AMZ: 'Amazon, BR', CER: 'Cerrado, BR', CAL: 'California, US', SAH: 'Sahel, NE', COG: 'Congo Basin', MDG: 'Madagascar', ARL: 'Aral basin, KZ', SIB: 'Yakutia, RU', BRN: 'Borneo, ID', NSW: 'New South Wales, AU' };
  const queueEl = $('dQueue');
  const queueRows = hotspots.slice(0, 8).map((h, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<i style="opacity:${(1 - i * 0.09).toFixed(2)}"></i><div><b>${h.id}</b><span>${h.type} · ${regionOf[h.id.slice(0, 3)] || ''}</span></div><em>${h.val}</em>`;
    queueEl.appendChild(li);
    return li;
  });
  // top regions — ranked rows with segmented (square-cell) bars
  const REGIONS = [['Amazon', 6840], ['Yakutia', 5120], ['Cerrado', 2930], ['Borneo', 1880], ['Congo', 1240]];
  const REG_TOTAL = 18412, SEG = 18;
  const regionsEl = $('dRegions');
  const regionRows = REGIONS.map(([n, v], i) => {
    const li = document.createElement('li');
    const share = v / REG_TOTAL;
    li.innerHTML = `<span class="rk">${String(i + 1).padStart(2, '0')}</span><span class="nm">${n}</span>` +
      `<i class="seg">${'<s></s>'.repeat(SEG)}</i><em>${v.toLocaleString('en-US')}</em><small>${Math.round(share * 100)}%</small>`;
    regionsEl.appendChild(li);
    return { cells: [...li.querySelectorAll('s')], n: Math.max(1, Math.round((v / REGIONS[0][1]) * SEG)), lit: -1 };
  });

  // hectares lost per day — axis, average line, spike annotation
  const barsEl = $('dBars');
  const BAR_N = 30, SPIKE = 3;
  const raw = Array.from({ length: BAR_N }, (_, i) => 0.28 + (i / BAR_N) * 0.4 + Math.abs(Math.sin(i * 2.7) * 0.22) + (i >= BAR_N - SPIKE ? 0.18 : 0));
  const rawSum = raw.reduce((a, b) => a + b, 0);
  const ha = raw.map((v) => (v / rawSum) * REG_TOTAL);
  const haMax = Math.max(...ha), haAvg = REG_TOTAL / BAR_N;
  const axisMax = Math.ceil(haMax / 250) * 250;
  const bars = ha.map((v, i) => {
    const b = document.createElement('i');
    if (i >= BAR_N - SPIKE) b.classList.add('hi');
    else b.style.background = `rgba(255,255,255,${(0.16 + 0.5 * Math.pow(v / haMax, 2)).toFixed(3)})`;
    barsEl.appendChild(b);
    return v / axisMax;
  });
  const barEls = [...barsEl.children];
  $('dBarsY').innerHTML = [axisMax, axisMax / 2, 0].map((v) => `<span>${v.toLocaleString('en-US')}</span>`).join('');
  const avgEl = $('dBarsAvg');
  avgEl.style.bottom = `${((haAvg / axisMax) * 100).toFixed(1)}%`;
  avgEl.firstChild.textContent = `Avg ${Math.round(haAvg)} ha`;
  const peakEl = $('dBarsPeak');
  const prevAvg = ha.slice(0, BAR_N - SPIKE).reduce((a, b) => a + b, 0) / (BAR_N - SPIKE);
  const spikeAvg = ha.slice(BAR_N - SPIKE).reduce((a, b) => a + b, 0) / SPIKE;
  peakEl.innerHTML = `<b>${Math.round(haMax).toLocaleString('en-US')} ha</b><span>+${Math.round((spikeAvg / prevAvg - 1) * 100)}% · 72 h spike</span>`;

  const kpis = [...dash.querySelectorAll('.kpi em')].map((el) => ({ el, k: +el.dataset.k, dec: +(el.dataset.dec || 0) }));
  {
    const pts = ndviSeries.map((v, i) => `${(i / (ndviSeries.length - 1)) * 220},${(4 + (0.82 - v) * 170).toFixed(1)}`);
    $('dTrend').setAttribute('points', pts.join(' '));
  }

  // ---------- projection ----------
  let mapW = 1, mapH = 1, fit = { s: 1, ox: 0, oy: 0 };
  function proj(lat, lon) {
    return { x: fit.ox + ((lon + 180) / 360) * 360 * fit.s, y: fit.oy + ((LAT_TOP - lat) / (LAT_TOP - LAT_BOT)) * (LAT_TOP - LAT_BOT) * fit.s };
  }

  // ---------- land mask from the specular map (water = bright) ----------
  let mask = null;
  function initMask(specImg) {
    const c = document.createElement('canvas');
    c.width = 360; c.height = 180;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(specImg, 0, 0, 360, 180);
    const d = x.getImageData(0, 0, 360, 180).data;
    mask = new Uint8Array(360 * 180);
    for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4] < 110 ? 1 : 0;
  }
  const isLand = (lat, lon) => {
    if (!mask) return false;
    const x = Math.floor(((lon + 180) / 360) * 360) % 360;
    const y = Math.min(179, Math.max(0, Math.floor(((90 - lat) / 180) * 180)));
    return mask[y * 360 + x] === 1;
  };

  // ---------- heat points ----------
  let rnd = 7;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const heatPts = [];
  function initHeatPoints() {
    hotspots.forEach((h, i) => {
      heatPts.push({ lat: h.lat, lon: h.lon, r: 1.0, w: 1.0, order: i });
      for (let k = 0; k < 16; k++) {
        const lat = h.lat + (rand() - 0.5) * 12, lon = h.lon + (rand() - 0.5) * 16;
        if (isLand(lat, lon)) heatPts.push({ lat, lon, r: 0.35 + rand() * 0.5, w: 0.3 + rand() * 0.5, order: i + rand() });
      }
    });
    let tries = 0;
    while (heatPts.length < 420 && tries++ < 4000) {
      const lat = LAT_BOT + rand() * (LAT_TOP - LAT_BOT), lon = -180 + rand() * 360;
      if (isLand(lat, lon)) heatPts.push({ lat, lon, r: 0.3 + rand() * 0.45, w: 0.12 + rand() * 0.26, order: rand() * 10 });
    }
  }

  // palette LUT: transparent → ember → brand orange → hot white
  const LUT = new Uint8ClampedArray(256 * 4);
  {
    const stops = [[0, 0, 0, 0, 0], [0.12, 90, 28, 10, 0], [0.3, 150, 45, 16, 140], [0.55, 255, 90, 31, 220], [0.8, 255, 160, 110, 245], [1, 255, 240, 228, 255]];
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let k = 0;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      const a = stops[k], b = stops[k + 1];
      const f = clamp01((t - a[0]) / (b[0] - a[0]));
      for (let c = 0; c < 4; c++) LUT[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
    }
  }
  const heatOff = document.createElement('canvas');
  const heatOffCtx = heatOff.getContext('2d', { willReadFrequently: true });
  const heatCtx = heatCv.getContext('2d');

  // ---------- sizing ----------
  function layoutMap() {
    const r = mapEl.getBoundingClientRect();
    // getBoundingClientRect includes CSS transforms; use offset sizes instead
    mapW = mapEl.offsetWidth || r.width; mapH = mapEl.offsetHeight || r.height;
    const s = Math.min(mapW / 360, mapH / (LAT_TOP - LAT_BOT));
    fit = { s, ox: (mapW - 360 * s) / 2, oy: (mapH - (LAT_TOP - LAT_BOT) * s) / 2 };
    const a = proj(target.lat, target.lon);
    mapInner.style.transformOrigin = `${((a.x / mapW) * 100).toFixed(2)}% ${((a.y / mapH) * 100).toFixed(2)}%`;
  }
  function drawBase() {
    if (!mask) return;
    layoutMap();
    const d = DPR();
    baseCv.width = mapW * d; baseCv.height = mapH * d;
    const x = baseCv.getContext('2d');
    x.setTransform(d, 0, 0, d, 0, 0);
    x.clearRect(0, 0, mapW, mapH);
    // graticule
    x.strokeStyle = 'rgba(255,255,255,0.07)'; x.lineWidth = 1;
    for (let lon = -180; lon <= 180; lon += 30) { const a = proj(LAT_TOP, lon), b = proj(LAT_BOT, lon); x.beginPath(); x.moveTo(a.x + 0.5, a.y); x.lineTo(b.x + 0.5, b.y); x.stroke(); }
    for (let lat = -30; lat <= 60; lat += 30) { const a = proj(lat, -180), b = proj(lat, 180); x.beginPath(); x.moveTo(a.x, a.y + 0.5); x.lineTo(b.x, b.y + 0.5); x.stroke(); }
    // equator dashed
    x.setLineDash([2, 4]); x.strokeStyle = 'rgba(255,255,255,0.18)';
    { const a = proj(0, -180), b = proj(0, 180); x.beginPath(); x.moveTo(a.x, a.y + 0.5); x.lineTo(b.x, b.y + 0.5); x.stroke(); }
    x.setLineDash([]);
    // land dots
    const step = 1.6;
    const sz = Math.max(1, fit.s * step * 0.42);
    x.fillStyle = 'rgba(255,255,255,0.3)';
    for (let lat = LAT_TOP; lat >= LAT_BOT; lat -= step)
      for (let lon = -180; lon < 180; lon += step)
        if (isLand(lat, lon)) { const p = proj(lat, lon); x.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz); }
    // heat buffer at half res
    heatOff.width = Math.max(2, Math.round(mapW / 2)); heatOff.height = Math.max(2, Math.round(mapH / 2));
    heatCv.width = heatOff.width; heatCv.height = heatOff.height;
  }

  function drawHeat(time, ingest) {
    const w = heatOff.width, h = heatOff.height;
    const x = heatOffCtx;
    x.globalCompositeOperation = 'source-over';
    x.clearRect(0, 0, w, h);
    x.globalCompositeOperation = 'lighter';
    const baseR = fit.s * 10 * 0.5;
    const sweepX = ingest * 1.15 * w;
    for (const p of heatPts) {
      const q = proj(p.lat, p.lon);
      const cx = q.x * 0.5, cy = q.y * 0.5;
      const amt = clamp01((sweepX - cx) / (w * 0.08));
      if (amt <= 0) continue;
      const r = baseR * p.r;
      const a = p.w * amt * (0.93 + 0.07 * Math.sin(time * 1.2 + p.order * 5));
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    const img = x.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i + 3]; // accumulated alpha = heat intensity
      d[i] = LUT[v * 4]; d[i + 1] = LUT[v * 4 + 1]; d[i + 2] = LUT[v * 4 + 2]; d[i + 3] = LUT[v * 4 + 3];
    }
    heatCtx.putImageData(img, 0, 0);
    // scan line sweeping the map while data lands
    if (ingest > 0.001 && sweepX < w + 2) {
      const g = heatCtx.createLinearGradient(sweepX - w * 0.12, 0, sweepX, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(255,255,255,0.10)');
      heatCtx.fillStyle = g;
      heatCtx.fillRect(sweepX - w * 0.12, 0, w * 0.12, h);
      heatCtx.fillStyle = 'rgba(255,255,255,0.85)';
      heatCtx.fillRect(Math.round(sweepX), 0, 1, h);
    }
  }

  // ---------- imagery (before / after) ----------
  function initImagery(dayImg) {
    const S = 512;
    const W = dayImg.naturalWidth || dayImg.width, H = dayImg.naturalHeight || dayImg.height;
    const cx = ((target.lon + 180) / 360) * W, cy = ((90 - target.lat) / 180) * H;
    const half = (footDeg / 360) * W;
    for (const cv of [imgB, imgA]) {
      cv.width = S; cv.height = S;
      const x = cv.getContext('2d', { willReadFrequently: true });
      x.filter = 'contrast(1.18) saturate(1.15) brightness(1.05)';
      x.drawImage(dayImg, cx - half, cy - half, half * 2, half * 2, 0, 0, S, S);
      x.filter = 'none';
    }
    // paint clearings on "after"
    const xa = imgA.getContext('2d', { willReadFrequently: true });
    const id = xa.getImageData(0, 0, S, S);
    const d = id.data;
    for (let py = 0; py < S; py++)
      for (let px = 0; px < S; px++) {
        const qx = ((px + 0.5) / S) * 2 - 1, qy = 1 - ((py + 0.5) / S) * 2;
        const f = sstep(0.3, 0.7, sampleField(qx, qy));
        if (f <= 0) continue;
        const n = 0.82 + Math.random() * 0.3;
        const k = (py * S + px) * 4;
        d[k] = d[k] + (168 * n - d[k]) * f * 0.92;
        d[k + 1] = d[k + 1] + (132 * n - d[k + 1]) * f * 0.92;
        d[k + 2] = d[k + 2] + (96 * n - d[k + 2]) * f * 0.92;
      }
    xa.putImageData(id, 0, 0);
    // flagged cell outlines + faint grid
    const cs = S / 16;
    xa.strokeStyle = 'rgba(255,255,255,0.08)'; xa.lineWidth = 1;
    for (let i = 1; i < 16; i++) { xa.beginPath(); xa.moveTo(i * cs + 0.5, 0); xa.lineTo(i * cs + 0.5, S); xa.moveTo(0, i * cs + 0.5); xa.lineTo(S, i * cs + 0.5); xa.stroke(); }
    xa.strokeStyle = '#ff5a1f'; xa.lineWidth = 1.5;
    for (const c of cells) if (c.flagged) xa.strokeRect(c.i * cs + 2.5, (15 - c.j) * cs + 2.5, cs - 5, cs - 5);
  }

  // ---------- stream overlay ----------
  const stream = document.createElement('canvas');
  stream.className = 'stream';
  document.body.appendChild(stream);
  const sx = stream.getContext('2d');
  function sizeStream() {
    const d = DPR();
    stream.width = window.innerWidth * d; stream.height = window.innerHeight * d;
    sx.setTransform(d, 0, 0, d, 0, 0);
  }
  sizeStream();
  let streamDirty = false;
  // point at distance t (0..1) along a polyline
  function along(pts, lens, total, t) {
    let d = t * total;
    for (let i = 0; i < lens.length; i++) {
      if (d <= lens[i] || i === lens.length - 1) {
        const f = lens[i] ? Math.min(1, d / lens[i]) : 0;
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      }
      d -= lens[i];
    }
    return pts[pts.length - 1];
  }

  // Data pipeline: orthogonal traces from each reading on the globe merge into
  // one bus that enters the console through an INGEST port (no arcs, no impacts).
  function drawStream(S, time, hot) {
    sx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (S.stream < 0.01) { streamDirty = false; return; }
    streamDirty = true;
    const A = S.stream;
    const dr = dash.getBoundingClientRect();
    const mr = mapEl.getBoundingClientRect();
    // only readings that are visible and not hidden behind the console
    const vis = hot.map((l, i) => ({ l, i }))
      .filter((o) => o.l.onScreen && !o.l.back && (o.l.sy > dr.bottom - 4 || o.l.sx < dr.left - 8));
    vis.sort((p1, p2) => p2.l.sx - p1.l.sx);
    const n = vis.length;
    const u = window.UI_SCALE || 1;
    const LANE = 4 * u;
    const busY = Math.min(window.innerHeight - 40 * u, dr.bottom + 28 * u);
    const portX = mr.left + 36 * u;
    sx.lineJoin = 'miter';
    sx.lineWidth = 1;

    vis.forEach((o, k) => {
      const x0 = o.l.sx, y0 = o.l.sy;
      const ly = busY + k * LANE;
      const lx = portX + k * LANE;
      const pts = [[x0, y0], [x0, ly], [lx, ly], [lx, dr.bottom]];
      const lens = [];
      let total = 0;
      for (let s = 0; s < pts.length - 1; s++) { const L = Math.hypot(pts[s + 1][0] - pts[s][0], pts[s + 1][1] - pts[s][1]); lens.push(L); total += L; }
      const reveal = clamp01(S.grow * 1.5 - k * 0.06);
      if (reveal <= 0 || total < 1) return;

      // trace (drawn up to the revealed length)
      sx.strokeStyle = `rgba(255,255,255,${(0.18 * A).toFixed(3)})`;
      sx.beginPath();
      sx.moveTo(pts[0][0], pts[0][1]);
      let left = reveal * total;
      for (let s = 0; s < lens.length && left > 0; s++) {
        const f = Math.min(1, left / lens[s]);
        sx.lineTo(pts[s][0] + (pts[s + 1][0] - pts[s][0]) * f, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * f);
        left -= lens[s];
      }
      sx.stroke();

      // source: neutral sensor-read marker
      sx.strokeStyle = `rgba(255,255,255,${(0.8 * A).toFixed(3)})`;
      sx.strokeRect(Math.round(x0 - 3.5 * u) + 0.5, Math.round(y0 - 3.5 * u) + 0.5, Math.round(7 * u), Math.round(7 * u));

      // packets at constant speed
      const speed = 260 * u;
      for (let q = 0; q < 6; q++) {
        const t = (((time * speed + q * (total / 6) + o.i * 53) % total) + total) % total / total;
        if (t > reveal) continue;
        for (let tr = 0; tr < 3; tr++) {
          const tt = t - tr * ((9 * u) / total);
          if (tt < 0) continue;
          const [X, Y] = along(pts, lens, total, tt);
          const sz = (tr === 0 ? 3 : 2) * u;
          sx.fillStyle = `rgba(255,255,255,${(A * (tr === 0 ? 0.95 : 0.4 - tr * 0.12)).toFixed(3)})`;
          sx.fillRect(X - sz / 2, Y - sz / 2, sz, sz);
        }
      }
    });

    // ingest port on the console edge
    if (n) {
      const w = (n - 1) * LANE + 14 * u;
      const px = portX - 7 * u, py = dr.bottom - 1;
      sx.fillStyle = `rgba(0,0,0,${A})`;
      sx.fillRect(px, py - 3 * u, w, 6 * u);
      sx.strokeStyle = `rgba(255,255,255,${(0.9 * A).toFixed(3)})`;
      sx.strokeRect(px + 0.5, py - 2.5 * u, w, 5 * u);
      sx.font = `500 ${(9.5 * u).toFixed(2)}px "Geist Mono", ui-monospace, monospace`;
      sx.fillStyle = `rgba(255,255,255,${(0.75 * A).toFixed(3)})`;
      const rate = (1.18 + Math.sin(time * 1.7) * 0.06).toFixed(2);
      sx.fillText(`INGEST · ${rate} GB/S · ${n} SOURCES`, px + w + 10 * u, py + 16 * u);
    }
  }

  // ---------- per-frame ----------
  let lastIngest = -1;
  function update(S, time, hot, pointer) {
    const d = S.dashIn;
    if (d < 0.003) {
      dash.style.opacity = 0;
      if (streamDirty) drawStream(S, time, hot);
      return;
    }
    const t = 1 - easeOut(d);
    const o = S.dashOut || 0;
    dash.style.opacity = clamp01(d * 1.6) * (1 - o);
    dash.style.transform =
      `translate3d(${(t * 26).toFixed(2)}vw, ${(t * 8).toFixed(2)}vh, 0) ` +
      `rotateY(${(-t * 34 + pointer.sx * 2).toFixed(2)}deg) rotateX(${(t * 14 - pointer.sy * 1.5).toFixed(2)}deg) scale(${(0.8 + 0.2 * (1 - t) - o * 0.12).toFixed(4)}) translateY(${(-o * 10).toFixed(2)}vh) rotateX(${(o * 22).toFixed(2)}deg)`;

    const ing = S.ingest;
    if (Math.abs(ing - lastIngest) > 0.0005) {
      lastIngest = ing;
      kpis.forEach((k, i) => {
        const v = k.k * easeOut(clamp01(ing * 1.25 - i * 0.08));
        k.el.textContent = k.dec ? v.toFixed(k.dec) : Math.round(v).toLocaleString('en-US');
      });
      queueRows.forEach((li, i) => (li.style.opacity = clamp01(ing * 10 - i * 0.9)));
      barEls.forEach((b, i) => (b.style.height = `${(bars[i] * 100 * easeOut(clamp01(ing * 1.6 - i / BAR_N))).toFixed(1)}%`));
      regionRows.forEach((r, i) => {
        const lit = Math.round(r.n * easeOut(clamp01(ing * 1.4 - i * 0.1)));
        if (lit === r.lit) return;
        r.lit = lit;
        r.cells.forEach((c, k) => c.classList.toggle('on', k < lit));
      });
      const reveal = clamp01((ing - 0.55) * 3);
      avgEl.style.opacity = reveal;
      peakEl.style.opacity = reveal;
    }
    if (ing > 0) packetsEl.textContent = Math.floor(ing * 1180 + time * 2.3).toLocaleString('en-US');

    // overview map
    if (S.detail < 0.98 && mask) drawHeat(time, ing);

    // overview → detail: zoom into the Amazon, circular reveal
    const zd = clamp01(S.detail * 1.4);
    mapInner.style.transform = `scale(${(1 + easeIn(zd) * 7).toFixed(3)})`;
    const rv = clamp01((S.detail - 0.2) / 0.7);
    if (rv > 0) {
      const mr = mapEl.getBoundingClientRect(), dr = detail.getBoundingClientRect();
      const a = proj(target.lat, target.lon);
      const px = ((mr.left + (a.x / mapW) * mr.width - dr.left) / dr.width) * 100;
      const py = ((mr.top + (a.y / mapH) * mr.height - dr.top) / dr.height) * 100;
      detail.style.clipPath = `circle(${(easeIn(rv) * 160).toFixed(2)}% at ${px.toFixed(1)}% ${py.toFixed(1)}%)`;
      detail.style.visibility = 'visible';
    } else {
      detail.style.clipPath = 'circle(0% at 30% 55%)';
      detail.style.visibility = 'hidden';
    }
    crumb.textContent = S.detail > 0.55 ? 'Alerts / AMZ-0412' : 'Overview';
    if (S.detail > 0.3) {
      const s = 0.5 + 0.28 * Math.sin(time * 0.8);
      imgA.style.clipPath = `inset(0 0 0 ${(s * 100).toFixed(2)}%)`;
      splitEl.style.left = `${(s * 100).toFixed(2)}%`;
    }

    drawStream(S, time, hot);
  }

  return {
    init(dayImg, specImg) {
      initMask(specImg);
      initHeatPoints();
      drawBase();
      initImagery(dayImg);
    },
    resize() { sizeStream(); drawBase(); },
    update,
  };
}
