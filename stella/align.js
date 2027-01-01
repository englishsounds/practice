// Lines a recording up with a native reading of the same words, and returns where each syllable falls in it.
// Plain functions, no page code: the page and the offline check both use this file.
(function (root) {
  const SR = 16000, HOP = 160, WIN = 400, N = 512, MEL = 26, CEP = 12, DIM = CEP + 1;
  const cosT = [], ham = new Float32Array(WIN), fb = [];
  for (let i = 0; i < WIN; i++) ham[i] = 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (WIN - 1));
  for (let k = 1; k <= CEP; k++) { const r = new Float32Array(MEL); for (let m = 0; m < MEL; m++) r[m] = Math.cos(Math.PI * k * (m + 0.5) / MEL); cosT.push(r); }
  const mel = f => 1127 * Math.log(1 + f / 700), inv = m => 700 * (Math.exp(m / 1127) - 1);
  { const a = mel(100), b = mel(7000), p = []; for (let i = 0; i < MEL + 2; i++) p.push(inv(a + (b - a) * i / (MEL + 1)) * N / SR);
    for (let m = 0; m < MEL; m++) { const r = []; for (let k = Math.ceil(p[m]); k <= p[m + 2]; k++) { const w = k <= p[m + 1] ? (k - p[m]) / (p[m + 1] - p[m]) : (p[m + 2] - k) / (p[m + 2] - p[m + 1]); if (w > 0) r.push([k, w]); } fb.push(r); } }
  const cs = new Float32Array(N / 2), sn = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = Math.sin(2 * Math.PI * i / N); }
  function fft(re, im) {
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let L = 2; L <= N; L <<= 1) { const h = L >> 1, st = N / L; for (let i = 0; i < N; i += L) for (let k = 0; k < h; k++) { const c = cs[k * st], s = sn[k * st], a = i + k, b = a + h, x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
  }
  // x: Float32Array at 16 kHz -> {n, f: Float32Array(n*DIM), e: dB per 10 ms frame, top: loud level}
  function features(x) {
    const n = Math.max(1, Math.floor((x.length - WIN) / HOP) + 1), f = new Float32Array(n * DIM), e = new Float32Array(n), re = new Float32Array(N), im = new Float32Array(N), lm = new Float32Array(MEL);
    for (let t = 0; t < n; t++) {
      re.fill(0); im.fill(0); let s = 0; const o = t * HOP;
      for (let i = 0; i < WIN; i++) { const a = x[o + i] || 0, p = o + i ? (x[o + i - 1] || 0) : 0; s += a * a; re[i] = (a - 0.97 * p) * ham[i]; }
      e[t] = 10 * Math.log10(s / WIN + 1e-10); fft(re, im);
      for (let m = 0; m < MEL; m++) { let v = 0; for (const [k, w] of fb[m]) v += w * (re[k] * re[k] + im[k] * im[k]); lm[m] = Math.log(v + 1e-7); }
      for (let k = 0; k < CEP; k++) { let v = 0; const c = cosT[k]; for (let m = 0; m < MEL; m++) v += c[m] * lm[m]; f[t * DIM + k] = v; }
    }
    const so = Float32Array.from(e).sort(), top = so[Math.floor(0.95 * (n - 1))], lo = so[Math.floor(0.05 * (n - 1))];
    const thr = Math.max(top - 32, Math.min(lo + 8, top - 16));          // quieter than this is silence
    const mu = new Float64Array(CEP), sd = new Float64Array(CEP); let c = 0;
    for (let t = 0; t < n; t++) if (e[t] > thr) { c++; for (let k = 0; k < CEP; k++) mu[k] += f[t * DIM + k]; }
    for (let k = 0; k < CEP; k++) mu[k] /= c || 1;
    for (let t = 0; t < n; t++) if (e[t] > thr) for (let k = 0; k < CEP; k++) sd[k] += (f[t * DIM + k] - mu[k]) ** 2;
    for (let k = 0; k < CEP; k++) sd[k] = Math.sqrt(sd[k] / (c || 1)) + 1e-6;
    for (let t = 0; t < n; t++) { for (let k = 0; k < CEP; k++) f[t * DIM + k] = Math.max(-4, Math.min(4, (f[t * DIM + k] - mu[k]) / sd[k])); f[t * DIM + CEP] = 1.6 * Math.max(-3, (e[t] - top) / 10); }
    return { n, f, e, thr };
  }
  function slice(F, a, b) { a = Math.max(0, a); b = Math.min(F.n, b); return { n: b - a, f: F.f.subarray(a * DIM, b * DIM), e: F.e.subarray(a, b), thr: F.thr }; }
  // dynamic time warping of take B onto model A. Long silences in B cost almost nothing, so a pause is not smeared over a word.
  function warp(A, B, pen) {
    const n = A.n, m = B.n, back = new Uint8Array(n * m), sil = new Uint8Array(m);
    for (let j = 0, k; j < m; j = k) { k = j + 1; while (k < m && (B.e[k] <= B.thr) === (B.e[j] <= B.thr)) k++; if (B.e[j] <= B.thr && k - j >= 8) for (let q = j; q < k; q++) sil[q] = 1; }
    let P = new Float32Array(m).fill(1e9), Q = new Float32Array(m), r = (m - 1) / Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        let d = 0; const a = i * DIM, b = j * DIM; for (let k = 0; k < DIM; k++) { const v = A.f[a + k] - B.f[b + k]; d += v * v; } d = Math.sqrt(d / DIM);
        const hz = sil[j] ? 0.15 : d + pen, dg = j && i ? P[j - 1] + 2 * d : (i + j === 0 ? d : 1e9), up = i ? P[j] + d + pen : 1e9, le = j ? Q[j - 1] + hz : 1e9;
        let v = dg, w = 0; if (up < v) { v = up; w = 1; } if (le < v) { v = le; w = 2; } Q[j] = v; back[i * m + j] = w;
      }
      const t = P; P = Q; Q = t;
    }
    const first = new Int32Array(n).fill(m), last = new Int32Array(n).fill(-1); let i = n - 1, j = m - 1;
    for (;;) { if (!sil[j]) { if (j < first[i]) first[i] = j; if (j > last[i]) last[i] = j; } if (i === 0 && j === 0) break; const w = back[i * m + j]; if (w === 0) { i--; j--; } else if (w === 1) i--; else j--; if (i < 0) i = 0; if (j < 0) j = 0; }
    return { first, last, cost: P[m - 1] / (n + m - sil.reduce((a, b) => a + b, 0)) };
  }
  const med = a => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  // models: [{F, syl:[[start,end] in s]}]; B: features of the take. Returns syllable times in the take and how well it fitted.
  function locate(models, B, pen) {
    const all = models.map(M => {
      const t0 = M.syl[0][0] - 0.03, t1 = M.syl[M.syl.length - 1][1] + 0.03, a = Math.max(0, Math.round(t0 * 100)), A = slice(M.F, a, Math.round(t1 * 100)), w = warp(A, B, pen === undefined ? 0.3 : pen);
      const syl = M.syl.map(([s, e]) => { let i = Math.max(0, Math.round(s * 100) - a), k = Math.min(A.n - 1, Math.round(e * 100) - a - 1), x = B.n, y = -1; for (let q = i; q <= k; q++) { if (w.first[q] < x) x = w.first[q]; if (w.last[q] > y) y = w.last[q]; } return y < 0 ? null : [x, y + 1]; });
      return { syl, cost: w.cost };
    });
    const ns = models[0].syl.length, out = [];
    for (let s = 0; s < ns; s++) { const v = all.map(a => a.syl[s]).filter(Boolean); out.push(v.length ? [med(v.map(a => a[0])), med(v.map(a => a[1]))] : null); }
    for (let s = 0; s < ns; s++) if (!out[s]) { const p = s ? out[s - 1][1] : 0; out[s] = [p, p + 1]; }
    for (let s = 1; s < ns; s++) if (out[s][0] < out[s - 1][1]) { const c = (out[s][0] + out[s - 1][1]) / 2; out[s][0] = c; out[s - 1][1] = c; }
    for (const q of out) { let a = Math.round(q[0]), b = Math.round(q[1]);
      let bs = a, bl = 0, st = a, quiet = 0;                               // a pause inside a syllable belongs to neither side: keep the longer piece
      for (let t = a; t <= b; t++) { const silent = t === b || B.e[t] <= B.thr; if (silent) quiet++; if (t === b || quiet === 10) { const l = (quiet >= 10 || t === b ? t - (t === b ? 0 : 9) : t) - st; if (l > bl) { bl = l; bs = st; } } if (!silent) { if (quiet >= 10) st = t; quiet = 0; } }
      if (bl > 2) { a = bs; b = bs + bl; }
      while (a < b - 2 && B.e[a] <= B.thr) a++; while (b > a + 2 && B.e[b - 1] <= B.thr) b--; q[0] = a / 100; q[1] = Math.max(b, a + 1) / 100; }
    return { syl: out, cost: med(all.map(a => a.cost)) };
  }
  // windowed-sinc change of sample rate, so every browser gives the same result
  function resample(x, from, to) {
    if (from === to) return x;
    const r = from / to, n = Math.floor(x.length / r), y = new Float32Array(n), fc = Math.min(1, to / from) * 0.94, H = Math.max(12, Math.ceil(10 * Math.max(1, r)));
    for (let i = 0; i < n; i++) { const c = i * r, a = Math.max(0, Math.ceil(c - H)), b = Math.min(x.length - 1, Math.floor(c + H)); let s = 0; for (let k = a; k <= b; k++) { const t = k - c; s += x[k] * (0.5 + 0.5 * Math.cos(Math.PI * t / (H + 1))) * (Math.abs(t) < 1e-9 ? fc : Math.sin(Math.PI * fc * t) / (Math.PI * t)); } y[i] = s; }
    return y;
  }
  // where the talking starts and stops in a 16 kHz recording, in seconds
  function talk(x) {
    const F = features(x), e = F.e, so = Float32Array.from(e).sort(), hi = so[Math.floor(0.99 * (F.n - 1))], lo = so[Math.floor(0.05 * (F.n - 1))], thr = Math.max(hi - 32, Math.min(lo + 8, hi - 16));
    let a = -1, b = -1, run = 0; for (let t = 0; t <= F.n; t++) { if (t < F.n && e[t] > thr) run++; else { if (run >= 6) { if (a < 0) a = t - run; b = t; } run = 0; } }
    return a < 0 ? null : [a / 100, b / 100];
  }
  root.Align = { SR, DIM, features, slice, warp, locate, resample, talk };
})(typeof window === 'undefined' ? module.exports : window);
