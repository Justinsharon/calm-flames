// @ts-nocheck
/**
 * The 3D gift box (owner-approved 2027 design, ported as-is). Rigid hinged box with wine walls,
 * rose-gold foil, cream insert with velvet wells and one modelled candle per well; the lid
 * closes and a bow pops when the box goes in the cart. Loaded on demand with `three`.
 * makeCalmBox(THREE).mount(canvas, {n, items, ribbon, note, open}) / update(...) / dispose().
 */
export function makeCalmBox(THREE) {
  if (THREE.ColorManagement) THREE.ColorManagement.enabled = true;
  // ---------- small helpers ----------
  const C = (h) => new THREE.Color(h);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const phys = (o) => new THREE.MeshPhysicalMaterial(o);
  const M = {
    wax: phys({ color: 0xF2E9DC, roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.6, sheen: 0.4, sheenColor: C('#fff3e6') }),
    waxBlush: phys({ color: 0xF2C7CB, roughness: 0.5, clearcoat: 0.12, sheen: 0.4, sheenColor: C('#ffe6ea') }),
    waxPink: phys({ color: 0xE89AA8, roughness: 0.5, clearcoat: 0.12 }),
    waxAmber: phys({ color: 0xC77A33, roughness: 0.38, clearcoat: 0.3, emissive: C('#6b2a05'), emissiveIntensity: 0.25 }),
    waxRed: phys({ color: 0x86121F, roughness: 0.72, sheen: 0.6, sheenColor: C('#ff8a9a') }),
    waxYellow: phys({ color: 0xF2B526, roughness: 0.5, clearcoat: 0.15 }),
    waxBrown: std({ color: 0x4A2A16, roughness: 0.9 }),
    waxBlue: phys({ color: 0x7E9CC6, roughness: 0.5 }),
    glass: phys({ color: 0xffffff, roughness: 0.04, metalness: 0, transmission: 0.96, thickness: 0.04, ior: 1.5, transparent: true, opacity: 1 }),
    shell: std({ color: 0x5E3A1E, roughness: 0.95 }),
    shellIn: std({ color: 0x8A5A30, roughness: 0.9 }),
    petal: phys({ color: 0x5E0C1C, roughness: 0.8, sheen: 0.4, sheenColor: C('#b0405a') }),
    leaf: std({ color: 0x8FA27E, roughness: 0.85 }),
    gold: std({ color: 0xD8B26A, metalness: 1, roughness: 0.28 }),
    rosegold: std({ color: 0xC9A396, metalness: 0.85, roughness: 0.3 }),
    wick: std({ color: 0x2a1a12, roughness: 0.9 }),
    wood: std({ color: 0x8A5A3A, roughness: 0.8 }),
    ribbonWine: phys({ color: 0x6E1424, roughness: 0.45, sheen: 1, sheenColor: C('#ff9aa8') }),
    ribbonIvory: phys({ color: 0xF1E6D6, roughness: 0.4, sheen: 1, sheenColor: C('#ffffff') }),
    pearl: phys({ color: 0xF6F0E6, roughness: 0.25, clearcoat: 1 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xFFD27A }),
    outer: phys({ color: 0x3A0A14, roughness: 0.6, sheen: 0.35, sheenColor: C('#9a3a4a'), clearcoat: 0.1 }),
    cream: std({ color: 0xEDE2D5, roughness: 0.92 }),
    velvet: phys({ color: 0x4A0F1A, roughness: 1, sheen: 1, sheenColor: C('#c25a6a'), sheenRoughness: 0.6 }),
  };
  const disp = (geo, f) => { const p = geo.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); f(v); p.setXYZ(i, v.x, v.y, v.z); } geo.computeVertexNormals(); return geo; };
  const mesh = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; return o; };
  const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const bow = (mat, s = 1) => { const g = new THREE.Group(); const t = new THREE.TorusGeometry(0.045 * s, 0.012 * s, 8, 24);
    const l = mesh(t, mat); l.scale.set(1, 0.55, 1); l.position.x = -0.045 * s; l.rotation.z = 0.3; const r = l.clone(); r.position.x = 0.045 * s; r.rotation.z = -0.3;
    const k = mesh(new THREE.SphereGeometry(0.018 * s, 12, 10), mat); g.add(l, r, k); return g; };
  const flameOn = (g, y) => { const f = mesh(new THREE.SphereGeometry(0.03, 16, 12), M.flame, false); f.scale.set(0.7, 1.8, 0.7); f.position.y = y + 0.05; g.add(f);
    const wk = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), M.wick); wk.position.y = y + 0.015; g.add(wk);
    const pl = new THREE.PointLight(0xFFB566, 0.6, 1.4, 2); pl.position.y = y + 0.12; g.add(pl); g.userData.flame = f; };
  const petalGeo = (w, h, cup) => disp(new THREE.SphereGeometry(1, 16, 12, 0, Math.PI, 0, Math.PI / 2), (v) => { v.set(v.x * w, v.y * h, v.z * cup); });
  function bloom(mat, layers, r0, h0, n0) { const g = new THREE.Group();
    for (let L = 0; L < layers; L++) { const n = n0 + L * 2, s = (L + 1) / layers;
      for (let i = 0; i < n; i++) { const p = mesh(petalGeo(0.07 + 0.05 * s, 0.1 + 0.05 * s, 0.05), mat); const a = i / n * Math.PI * 2 + L * 0.6;
        p.position.set(Math.cos(a) * r0 * s, h0 * (1 - 0.35 * s), Math.sin(a) * r0 * s); p.rotation.set(0, -a + Math.PI / 2, 0); p.rotateX(-0.25 - 0.9 * s); g.add(p); } }
    const core = mesh(new THREE.SphereGeometry(0.05, 16, 12), mat); core.position.y = h0 * 0.95; core.scale.set(1, 1.2, 1); g.add(core); return g; }

  // ---------- the 13 candles (origin = base centre). r = radius, h = height ----------
  const MAKERS = [
    function spiral() { const g = new THREE.Group(); const h = 0.95;
      const geo = disp(new THREE.CylinderGeometry(0.075, 0.085, h, 40, 90), (v) => { const y = v.y + h / 2, t = Math.atan2(v.z, v.x), r = Math.hypot(v.x, v.z); const k = (1 + 0.2 * Math.sin(4 * t + y * 16)) * (1 - 0.42 * Math.pow(y / h, 2)); v.x = Math.cos(t) * r * k; v.z = Math.sin(t) * r * k; v.y = y; });
      g.add(mesh(geo, M.wax)); const wk = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), M.wick); wk.position.y = h + 0.02; g.add(wk); return { g, r: 0.09, h: h }; },
    function pillar() { const g = new THREE.Group(); const h = 0.62, r = 0.25;
      g.add(mesh(lathe([[0, 0], [r - 0.01, 0], [r, 0.01], [r, h - 0.02], [r - 0.02, h], [0.05, h - 0.008], [0, h - 0.01]]), M.wax));
      const band = mesh(new THREE.TorusGeometry(r + 0.004, 0.022, 10, 48), M.ribbonWine); band.rotation.x = Math.PI / 2; band.scale.set(1, 1, 1.8); band.position.y = h * 0.55; g.add(band);
      const b = bow(M.ribbonWine, 1.6); b.position.set(0, h * 0.55, r + 0.02); g.add(b);
      const wk = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), M.wick); wk.position.y = h + 0.02; g.add(wk); return { g, r, h }; },
    function roseTeddy() { const g = new THREE.Group(); const bumpy = (s) => disp(new THREE.SphereGeometry(s, 40, 30), (v) => { const k = 1 + 0.07 * Math.sin(v.x * 90) * Math.sin(v.y * 90) * Math.sin(v.z * 90); v.multiplyScalar(k); });
      const body = mesh(bumpy(0.17), M.waxRed); body.scale.set(1, 1.08, 0.92); body.position.y = 0.17; g.add(body);
      const head = mesh(bumpy(0.13), M.waxRed); head.position.y = 0.42; g.add(head);
      [-1, 1].forEach((s) => { const e = mesh(bumpy(0.05), M.waxRed); e.position.set(0.1 * s, 0.53, 0); g.add(e);
        const a = mesh(bumpy(0.06), M.waxRed); a.position.set(0.16 * s, 0.24, 0.06); g.add(a); const l = mesh(bumpy(0.065), M.waxRed); l.position.set(0.09 * s, 0.05, 0.1); g.add(l); });
      const sn = mesh(bumpy(0.045), M.waxRed); sn.position.set(0, 0.4, 0.12); g.add(sn); const b = bow(M.ribbonIvory, 1.5); b.position.set(0, 0.31, 0.13); g.add(b); return { g, r: 0.2, h: 0.58 }; },
    function carousel() { const g = new THREE.Group();
      g.add(mesh(lathe([[0, 0], [0.25, 0], [0.26, 0.02], [0.26, 0.08], [0.23, 0.1], [0, 0.1]]), M.wax));
      const body = disp(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 64, 8, true), (v) => { const t = Math.atan2(v.z, v.x); const k = 1 + 0.06 * Math.max(0, Math.cos(t * 10)); v.x *= k; v.z *= k; v.y += 0.24; }); g.add(mesh(body, M.wax));
      const roof = disp(lathe([[0, 0.56], [0.08, 0.53], [0.2, 0.44], [0.27, 0.39], [0.27, 0.37], [0.22, 0.38], [0, 0.38]], 64), (v) => { if (v.y < 0.4) { const t = Math.atan2(v.z, v.x); v.y -= 0.02 * Math.max(0, Math.cos(t * 10)); } }); g.add(mesh(roof, M.wax));
      const fin = mesh(new THREE.SphereGeometry(0.035, 16, 12), M.wax); fin.position.y = 0.59; g.add(fin);
      const b = bow(M.ribbonWine, 1.8); b.position.set(0, 0.6, 0.02); g.add(b); return { g, r: 0.26, h: 0.62 }; },
    function amberJar() { const g = new THREE.Group(); const r = 0.22, h = 0.44;
      g.add(mesh(lathe([[0.0, 0], [r, 0], [r + 0.01, 0.01], [r + 0.01, h], [r - 0.005, h], [r - 0.005, 0.03], [0, 0.03]], 64), M.glass, false));
      const wax = mesh(new THREE.CylinderGeometry(r - 0.012, r - 0.012, 0.3, 48), M.waxAmber); wax.position.y = 0.18; g.add(wax);
      const wk = mesh(new THREE.BoxGeometry(0.05, 0.05, 0.008), M.wood); wk.position.y = 0.355; g.add(wk); flameOn(g, 0.36); return { g, r: r + 0.01, h }; },
    function teddyJar() { const g = new THREE.Group(); const r = 0.19, h = 0.3;
      const jar = disp(lathe([[0.0, 0], [r, 0], [r, h], [r - 0.012, h], [r - 0.012, 0.025], [0, 0.025]], 72), (v) => { const t = Math.atan2(v.z, v.x), rr = Math.hypot(v.x, v.z); if (rr > r - 0.013) { const k = 1 + 0.03 * Math.cos(t * 28); v.x *= k; v.z *= k; } });
      g.add(mesh(jar, M.glass, false)); const wax = mesh(new THREE.CylinderGeometry(r - 0.015, r - 0.015, 0.25, 40), M.waxBlue); wax.position.y = 0.14; g.add(wax);
      const head = mesh(new THREE.SphereGeometry(0.1, 32, 24), M.waxBlue); head.position.y = 0.33; g.add(head);
      [-1, 1].forEach((s) => { const e = mesh(new THREE.SphereGeometry(0.04, 16, 12), M.waxBlue); e.position.set(0.075 * s, 0.41, 0); g.add(e); });
      const sn = mesh(new THREE.SphereGeometry(0.035, 16, 12), M.wax); sn.position.set(0, 0.31, 0.09); g.add(sn); return { g, r: r + 0.005, h: 0.45 }; },
    function coconut() { const g = new THREE.Group(); const r = 0.3;
      const sh = disp(new THREE.SphereGeometry(r, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), (v) => { const n = 1 + 0.035 * Math.sin(v.x * 40) * Math.sin(v.z * 37) + 0.02 * Math.sin(v.y * 60); v.x *= n; v.z *= n; v.y = (v.y * 0.72) * n + r * 0.72; });
      const o = mesh(sh, M.shell); o.material.side = THREE.DoubleSide; g.add(o);
      const rim = mesh(new THREE.TorusGeometry(r * 0.985, 0.012, 8, 64), M.shellIn); rim.rotation.x = Math.PI / 2; rim.position.y = r * 0.72; g.add(rim);
      const top = mesh(new THREE.CircleGeometry(r * 0.96, 48), M.wax); top.rotation.x = -Math.PI / 2; top.position.y = r * 0.68; g.add(top);
      [[0.1, 0.06], [-0.08, 0.1], [0.04, -0.12], [-0.13, -0.04], [0.16, -0.1]].forEach(([x, z], i) => { const p = mesh(petalGeo(0.04, 0.05, 0.03), M.petal); p.rotation.set(-Math.PI / 2 + 0.3, i * 1.3, 0); p.scale.set(1, 1, 0.6); p.position.set(x, r * 0.7, z); g.add(p); });
      [[0.15, -0.05], [-0.02, 0.17], [0.12, 0.13]].forEach(([x, z], i) => { const f = mesh(new THREE.BoxGeometry(0.05, 0.003, 0.035), M.gold); f.position.set(x, r * 0.69, z); f.rotation.y = i; g.add(f); });
      const lf = mesh(petalGeo(0.05, 0.08, 0.02), M.leaf); lf.position.set(-0.13, r * 0.69, 0.1); lf.rotation.set(-Math.PI / 2, 0, 0.6); g.add(lf);
      const wk = mesh(new THREE.BoxGeometry(0.05, 0.03, 0.008), M.wood); wk.position.y = r * 0.7; g.add(wk); return { g, r, h: r * 0.75 }; },
    function urli() { const g = new THREE.Group(); const r = 0.36;
      const dish = disp(lathe([[0, 0], [r * 0.7, 0], [r * 0.92, 0.03], [r, 0.1], [r * 0.97, 0.1], [r * 0.9, 0.035], [r * 0.68, 0.015], [0, 0.015]], 96), (v) => { const t = Math.atan2(v.z, v.x); const k = 1 + 0.07 * Math.pow(Math.abs(Math.cos(t * 4)), 3); v.x *= k; v.z *= k; });
      g.add(mesh(dish, M.gold)); const fill = disp(new THREE.CircleGeometry(r * 0.93, 96), (v) => { const t = Math.atan2(v.y, v.x); const k = 1 + 0.065 * Math.pow(Math.abs(Math.cos(t * 4)), 3); v.x *= k; v.y *= k; });
      const f = mesh(fill, M.wax); f.rotation.x = -Math.PI / 2; f.position.y = 0.085; g.add(f);
      [-0.12, 0, 0.12].forEach((x, i) => { const b = bloom(M.waxPink, 2, 0.04, 0.07, 5); b.scale.setScalar(0.75); b.position.set(x, 0.08, 0.2 - Math.abs(x) * 0.3); g.add(b); });
      for (let i = 0; i < 7; i++) { const p = mesh(new THREE.SphereGeometry(0.012, 10, 8), M.pearl); p.position.set(Math.cos(i * 1.7) * 0.18, 0.095, -0.05 + Math.sin(i * 1.7) * 0.12); g.add(p); }
      for (let i = 0; i < 3; i++) { const w = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.04, 6), M.wick); w.position.set(-0.12 + i * 0.12, 0.1, -0.1); g.add(w); } return { g, r: r * 1.06, h: 0.2 }; },
    function rose() { const g = new THREE.Group(); const base = mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.08, 40), M.waxBlush); base.position.y = 0.04; g.add(base);
      const b = bloom(M.waxPink, 3, 0.11, 0.2, 5); b.position.y = 0.04; g.add(b); return { g, r: 0.2, h: 0.28 }; },
    function daisy() { const g = new THREE.Group(); const base = mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.06, 40), M.wax); base.position.y = 0.03; g.add(base);
      for (let L = 0; L < 2; L++) for (let i = 0; i < 16; i++) { const a = (i + L * 0.5) / 16 * Math.PI * 2; const p = mesh(new THREE.SphereGeometry(1, 12, 8), M.wax); p.scale.set(0.1 - L * 0.015, 0.015, 0.028); p.position.set(Math.cos(a) * (0.1 - L * 0.015), 0.07 + L * 0.015, Math.sin(a) * (0.1 - L * 0.015)); p.rotation.y = -a; p.rotateZ(0.18 + L * 0.15); g.add(p); }
      const c = disp(new THREE.SphereGeometry(0.055, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), (v) => { v.multiplyScalar(1 + 0.08 * Math.sin(v.x * 140) * Math.sin(v.z * 140)); }); const cm = mesh(c, M.wax); cm.position.y = 0.085; cm.scale.y = 0.6; g.add(cm);
      const b = bow(M.leaf, 1.6); b.position.set(0, 0.06, 0.16); g.add(b); return { g, r: 0.2, h: 0.14 }; },
    function tulip() { const g = new THREE.Group();
      const cup = disp(lathe([[0, 0], [0.07, 0.02], [0.13, 0.1], [0.14, 0.2], [0.12, 0.3], [0.1, 0.34], [0.095, 0.33], [0.11, 0.29], [0.12, 0.2], [0.11, 0.1], [0.06, 0.03], [0, 0.02]], 72), (v) => { const t = Math.atan2(v.z, v.x); if (v.y > 0.22) v.y += 0.05 * Math.pow(Math.abs(Math.cos(t * 1.5)), 4) * (v.y - 0.22) / 0.12 * 2; const k = 1 + 0.06 * Math.cos(t * 3); v.x *= k; v.z *= k; });
      g.add(mesh(cup, M.waxBlush)); const b = bow(M.ribbonWine, 1.6); b.position.set(0, 0.04, 0.13); g.add(b); return { g, r: 0.15, h: 0.4 }; },
    function sunflower() { const g = new THREE.Group(); const base = mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.08, 40), M.waxYellow); base.position.y = 0.04; g.add(base);
      for (let L = 0; L < 2; L++) for (let i = 0; i < 18; i++) { const a = (i + L * 0.5) / 18 * Math.PI * 2; const p = mesh(new THREE.SphereGeometry(1, 12, 8), M.waxYellow); p.scale.set(0.085, 0.016, 0.03); p.position.set(Math.cos(a) * 0.12, 0.09 + L * 0.012, Math.sin(a) * 0.12); p.rotation.y = -a; p.rotateZ(0.2 + L * 0.25); g.add(p); }
      const c = disp(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 48, 1), (v) => { if (v.y > 0) v.y += 0.006 * Math.sin(v.x * 160) * Math.sin(v.z * 160); }); const cm = mesh(c, M.waxBrown); cm.position.y = 0.1; g.add(cm); return { g, r: 0.2, h: 0.15 }; },
    function lily() { const g = new THREE.Group(); const base = mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.06, 40), M.wax); base.position.y = 0.03; g.add(base);
      const b = bloom(M.wax, 3, 0.13, 0.22, 4); b.position.y = 0.03; g.add(b);
      const ring = mesh(new THREE.TorusGeometry(0.2, 0.008, 8, 64), M.gold); ring.position.set(0, 0.2, -0.05); g.add(ring); return { g, r: 0.2, h: 0.3 }; },
  ];

  // ---------- textures for the box ----------
  function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); draw(x, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
  function sprig(x, s, col) { x.save(); x.scale(s, s); x.strokeStyle = col; x.lineWidth = 1.6 / s * s; x.lineCap = 'round';
    x.beginPath(); x.moveTo(8, 132); x.bezierCurveTo(40, 104, 76, 66, 128, 10); x.stroke();
    [[34, 108], [58, 84], [84, 56]].forEach(([a, b]) => { x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a - 22, b - 2, a - 26, b - 26); x.quadraticCurveTo(a - 12, b - 22, a, b); x.stroke(); x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo(a + 2, b - 22, a + 26, b - 28); x.quadraticCurveTo(a + 22, b - 10, a, b); x.stroke(); });
    x.beginPath(); x.arc(112, 36, 4, 0, 7); x.stroke(); x.restore(); }
  function wordmark(x, cx, cy, s, col, col2) { x.textBaseline = 'alphabetic'; x.fillStyle = col2; x.font = `${46 * s}px 'Pinyon Script', cursive`; const w1 = x.measureText('the').width;
    x.font = `500 ${44 * s}px 'Cormorant Garamond', serif`; const w2 = x.measureText('Calm').width; x.font = `700 ${15 * s}px 'Nunito', sans-serif`; const w3 = x.measureText('F L A M E').width;
    let px = cx - (w1 + w2 + w3 + 18 * s) / 2; x.font = `${46 * s}px 'Pinyon Script', cursive`; x.fillText('the', px, cy); px += w1 + 8 * s; x.fillStyle = col;
    x.font = `500 ${44 * s}px 'Cormorant Garamond', serif`; x.fillText('Calm', px, cy); px += w2 + 10 * s; x.font = `700 ${15 * s}px 'Nunito', sans-serif`; x.fillText('F L A M E', px, cy); }
  function lidInner(W, D, note) { return canvasTex(1024, Math.round(1024 * D / W), (x, w, h) => { const gr = x.createRadialGradient(w / 2, h * 0.4, 10, w / 2, h / 2, w * 0.7); gr.addColorStop(0, '#F7EFE7'); gr.addColorStop(1, '#E2D3C4'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#C9A396'; x.lineWidth = 3; x.strokeRect(30, 30, w - 60, h - 60); x.lineWidth = 1.5; x.strokeStyle = 'rgba(201,163,150,.7)'; x.strokeRect(42, 42, w - 84, h - 84);
    x.save(); x.translate(w - 60, h - 60); x.rotate(Math.PI); sprig(x, 0.9, '#C9A396'); x.restore(); x.save(); x.translate(60, 60); sprig(x, 0.9, '#C9A396'); x.restore();
    x.textAlign = 'left'; wordmark(x, w / 2, h * 0.36, 1.1, '#5C1622', '#7B1E2E'); x.textAlign = 'center';
    x.fillStyle = '#C9A396'; x.fillRect(w / 2 - 50, h * 0.43, 100, 2);
    x.fillStyle = '#7B1E2E'; x.font = `${Math.min(64, 1400 / Math.max(10, note.length))}px 'Pinyon Script', cursive`; x.fillText(note, w / 2, h * 0.58);
    x.fillStyle = '#8A5A55'; x.font = `700 15px 'Nunito', sans-serif`; x.fillText('H A N D - P O U R E D   I N   B E N G A L U R U', w / 2, h * 0.7); }); }
  function lidOuter(W, D) { return canvasTex(1024, Math.round(1024 * D / W), (x, w, h) => { const gr = x.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#5C1622'); gr.addColorStop(1, '#33080F'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
    x.save(); x.translate(40, 40); sprig(x, 1.3, '#D4B0A2'); x.restore(); x.save(); x.translate(w - 40, h - 40); x.rotate(Math.PI); sprig(x, 1.3, '#D4B0A2'); x.restore(); }); }
  function frontWall(W, H) { return canvasTex(1024, Math.round(1024 * H / W), (x, w, h) => { const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#4E111C'); gr.addColorStop(1, '#2E0710'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
    x.textAlign = 'left'; wordmark(x, w / 2, h * 0.62, Math.min(1.1, h / 160), '#E8C9BD', '#EBC9BF');
    x.save(); x.translate(18, h - 10); x.rotate(-0.2); sprig(x, h / 230, '#D4B0A2'); x.restore(); x.save(); x.translate(w - 18, h - 10); x.scale(-1, 1); x.rotate(-0.2); sprig(x, h / 230, '#D4B0A2'); x.restore(); }); }

  // ---------- engine ----------
  let lidP = 0, bowG = null, R, scene, cam, root, boxG, lidPivot, slotsG, ribbonMat, lidMats, cfg, wellPos = [], slotObjs = [], raf = 0, t0 = 0, yaw = -0.5, yawV = 0, drag = null, lidT = 0, canvasEl, ro;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const bounce = (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; };
  const dims = (n) => ({ W: n === 5 ? 2.9 : n === 7 ? 3.9 : 5.0, D: 2.3, H: 1.0, cols0: Math.ceil(n / 2), cols1: n - Math.ceil(n / 2) });
  function envMap() { const s = new THREE.Scene(); const geo = new THREE.BoxGeometry(); const room = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ side: THREE.BackSide, color: 0x3a1a1e })); room.scale.set(30, 28, 28); room.position.y = 13; s.add(room);
    const L = (i, p, sc, col) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col || 0xffffff })); m.material.color.multiplyScalar(i); m.position.set(...p); m.scale.set(...sc); s.add(m); };
    L(22, [-14, 14, 8], [0.1, 3, 3], 0xffe4c8); L(10, [14, 12, -2], [0.15, 4, 6], 0xffd8c0); L(16, [0, 9, 14], [5, 5, 0.1], 0xfff0e0); L(30, [0, 20, 0], [2, 0.1, 2]); s.add(new THREE.PointLight(0xffffff, 3, 28, 2));
    const pm = new THREE.PMREMGenerator(R); const t = pm.fromScene(s, 0.04).texture; pm.dispose(); return t; }

  function buildBox() { if (boxG) { root.remove(boxG); }
    const { W, D, H, cols0, cols1 } = dims(cfg.n); boxG = new THREE.Group(); boxG.position.y = 0.004; root.add(boxG); const T = 0.06;
    const frontMat = new THREE.MeshPhysicalMaterial({ map: frontWall(W, H), roughness: 0.55, sheen: 0.5, sheenColor: C('#ff9aa8'), clearcoat: 0.12 });
    const wall = (w, h, d, x, y, z, mats) => { const m = mesh(new THREE.BoxGeometry(w, h, d), mats); m.position.set(x, y, z); boxG.add(m); return m; };
    wall(W, H, T, 0, H / 2, D / 2 - T / 2, [M.outer, M.outer, M.outer, M.outer, frontMat, M.cream]);
    wall(W, H, T, 0, H / 2, -D / 2 + T / 2, [M.outer, M.outer, M.outer, M.outer, M.cream, M.outer]);
    wall(T, H, D - 2 * T, -W / 2 + T / 2, H / 2, 0, [M.cream, M.outer, M.outer, M.outer, M.outer, M.outer]);
    wall(T, H, D - 2 * T, W / 2 - T / 2, H / 2, 0, [M.outer, M.cream, M.outer, M.outer, M.outer, M.outer]);
    wall(W - 2 * T - 0.002, T, D - 2 * T - 0.002, 0, T / 2 + 0.001, 0, M.outer);
    // rose-gold rim
    [[W + 0.01, 0.025, T + 0.01, 0, H, D / 2 - T / 2], [W + 0.01, 0.025, T + 0.01, 0, H, -D / 2 + T / 2], [T + 0.01, 0.025, D, -W / 2 + T / 2, H, 0], [T + 0.01, 0.025, D, W / 2 - T / 2, H, 0]].forEach(([a, b, c, x, y, z]) => wall(a, b, c, x, y, z, M.rosegold));
    // ribbon band down the front
    ribbonMat = new THREE.MeshPhysicalMaterial({ color: C(cfg.ribbon), roughness: 0.42, sheen: 1, sheenColor: C('#ffffff') });
    const rb = mesh(new THREE.BoxGeometry(0.16, H + 0.004, 0.006), ribbonMat); rb.position.set(0, H / 2, D / 2 + 0.003); boxG.add(rb);
    // insert with wells
    const IT = H * 0.42, IW = W - 2 * T, ID = D - 2 * T, wr = 0.34, wd = 0.3; wellPos = [];
    const z0 = -ID * 0.2, z1 = ID * 0.24;
    for (let i = 0; i < cols0; i++) wellPos.push([-IW / 2 + IW * (i + 1) / (cols0 + 1), z0]);
    for (let i = 0; i < cols1; i++) wellPos.push([-IW / 2 + IW * (i + 1) / (cols1 + 1), z1]);
    const sh = new THREE.Shape(); sh.moveTo(-IW / 2, -ID / 2); sh.lineTo(IW / 2, -ID / 2); sh.lineTo(IW / 2, ID / 2); sh.lineTo(-IW / 2, ID / 2); sh.lineTo(-IW / 2, -ID / 2);
    wellPos.forEach(([x, z]) => { const p = new THREE.Path(); p.absarc(x, -z, wr, 0, Math.PI * 2, true); sh.holes.push(p); });
    const ins = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 48 }), M.cream);
    ins.rotation.x = -Math.PI / 2; ins.position.y = IT - 0.06; boxG.add(ins);
    const fill = mesh(new THREE.BoxGeometry(IW, IT - 0.06 - T, ID), M.cream, false); fill.position.y = T + (IT - 0.06 - T) / 2; fill.visible = false; boxG.add(fill);
    wellPos.forEach(([x, z]) => { const cyl = mesh(new THREE.CylinderGeometry(wr, wr * 0.92, wd, 48, 1, true), M.velvet); cyl.material.side = THREE.DoubleSide; cyl.position.set(x, IT - wd / 2, z); boxG.add(cyl);
      const bot = mesh(new THREE.CircleGeometry(wr * 0.92, 48), M.velvet); bot.rotation.x = -Math.PI / 2; bot.position.set(x, IT - wd + 0.002, z); boxG.add(bot);
      const ring = mesh(new THREE.TorusGeometry(wr + 0.006, 0.01, 8, 64), M.rosegold, false); ring.rotation.x = Math.PI / 2; ring.position.set(x, IT + 0.012, z); boxG.add(ring); });
    boxG.userData = { IT, wr, wd, W, D, H };
    // lid on a hinge at the back top edge
    lidPivot = new THREE.Group(); lidPivot.position.set(0, H + 0.012, -D / 2); boxG.add(lidPivot);
    lidMats = { inner: new THREE.MeshStandardMaterial({ map: lidInner(W, D, cfg.note), roughness: 0.85 }), outer: new THREE.MeshPhysicalMaterial({ map: lidOuter(W, D), roughness: 0.5, sheen: 0.5, sheenColor: C('#ff9aa8'), clearcoat: 0.15 }) };
    
    const lid = mesh(new THREE.BoxGeometry(W + 0.04, 0.05, D + 0.04), [M.outer, M.outer, lidMats.outer, lidMats.inner, M.outer, M.outer]); lid.position.set(0, 0.025, D / 2 + 0.02); lidPivot.add(lid);
    const lr1 = mesh(new THREE.BoxGeometry(0.16, 0.004, D + 0.045), ribbonMat); lr1.position.set(0, 0.052, D / 2 + 0.02); lidPivot.add(lr1);
    const lr2 = mesh(new THREE.BoxGeometry(W + 0.045, 0.004, 0.16), ribbonMat); lr2.position.set(0, 0.052, D / 2 + 0.02); lidPivot.add(lr2);
    bowG = new THREE.Group(); bowG.position.set(0, 0.058, D / 2 + 0.02);
    [-1, 1].forEach((sd) => { const loop = mesh(new THREE.TorusGeometry(0.17, 0.04, 14, 48), ribbonMat); loop.scale.set(1, 1, 0.42); loop.rotation.set(Math.PI / 2 - 0.5, 0, 0); loop.rotation.y = sd * 0.35; loop.position.set(sd * 0.17, 0.07, 0); bowG.add(loop);
      const tail = mesh(new THREE.BoxGeometry(0.09, 0.006, 0.42), ribbonMat); tail.position.set(sd * 0.1, 0.01, 0.2); tail.rotation.y = sd * 0.45; bowG.add(tail); });
    const knot = mesh(new THREE.SphereGeometry(0.06, 20, 14), ribbonMat); knot.scale.set(1, 0.8, 0.9); knot.position.y = 0.06; bowG.add(knot);
    bowG.scale.setScalar(0.0001); lidPivot.add(bowG);
    slotsG = new THREE.Group(); boxG.add(slotsG); slotObjs = []; frame(); }

  function syncSlots() { const { IT, wr, wd } = boxG.userData;
    wellPos.forEach(([x, z], i) => { const want = cfg.items[i] == null ? -1 : cfg.items[i]; const cur = slotObjs[i];
      if (cur && cur.k === want) return; if (cur) { slotsG.remove(cur.g); slotObjs[i] = null; } if (want < 0) return;
      const room = boxG.userData.H - 0.05 - IT; const m = MAKERS[want](); let sc = Math.min(1.45, (wr * 1.9) / (m.r * 2), (room + 0.12) / m.h); if (m.r > wr) sc = Math.min(sc, (wr * 2.4) / (m.r * 2)); m.g.scale.setScalar(sc);
      const wide = m.r * sc > wr * 0.95; let sink = wide ? 0.03 : Math.min(wd - 0.02, m.h * sc * (m.h * sc < 0.4 ? 0.08 : 0.3)); if (m.h * sc - sink > room) sink = Math.min(wd - 0.01, m.h * sc - room);
      const y = IT - sink; m.g.position.set(x, y + 1.4, z); m.g.rotation.y = (i * 0.9) % 0.6 - 0.3; slotsG.add(m.g);
      slotObjs[i] = { k: want, g: m.g, y, t: performance.now() + i * 40 }; }); }

  function frame() { if (!canvasEl) return; const w = canvasEl.clientWidth || 600, h = canvasEl.clientHeight || 500; R.setSize(w, h, false); cam.aspect = w / h;
    const { W } = dims(cfg.n); const dist = 7.0 + W * 1.2; cam.fov = 30; cam.position.set(0, dist * 0.74, dist * 0.86); cam.lookAt(0, 1.45, 0); cam.updateProjectionMatrix(); }

  function tick(now) { raf = requestAnimationFrame(tick); const dt = Math.min(0.05, (now - (t0 || now)) / 1000); t0 = now;
    if (!drag) { yawV *= 0.92; yaw += yawV; const idle = Math.sin(now / 2600) * 0.06; root.rotation.y += ((yaw + idle) - root.rotation.y) * 0.08; } else root.rotation.y = yaw;
    if (lidPivot) { const tg = cfg.open ? 1 : 0; const st = dt / 1.6; lidP += Math.max(-st, Math.min(st, tg - lidP));
      const e = lidP < 0.5 ? 4 * lidP * lidP * lidP : 1 - Math.pow(-2 * lidP + 2, 3) / 2; lidPivot.rotation.x = -e * (104 * Math.PI / 180);
      if (bowG) { const k = Math.max(0, Math.min(1, (0.12 - lidP) / 0.12)); const c1 = 1.70158, c3 = c1 + 1; const bk = k <= 0 ? 0.0001 : 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); bowG.scale.setScalar(Math.max(0.0001, bk * 1.6)); }
      if (!cfg.open && !drag) yaw += (-0.32 - yaw) * 0.04; }
    slotObjs.forEach((o) => { if (!o) return; const p = Math.min(1, Math.max(0, (now - o.t) / 750)); o.g.position.y = o.y + (1 - bounce(p)) * 1.4;
      o.g.traverse((c) => { if (c === o.g.userData.flame) {} }); });
    scene.traverse((c) => { if (c.material === M.flame) c.scale.y = 1.8 + 0.25 * Math.sin(now / 90 + c.id); });
    R.render(scene, cam); }

  return {
    mount(canvas, c) { canvasEl = canvas; cfg = Object.assign({ n: 5, items: [], ribbon: '#EBC9BF', note: 'With love', open: true }, c);
      R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); R.outputColorSpace = THREE.SRGBColorSpace;
      R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.8; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
      scene = new THREE.Scene(); scene.environment = envMap(); cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      const key = new THREE.DirectionalLight(0xFFE0C2, 1.7); key.position.set(-5, 9, 3.5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = -5; sc.right = 5; sc.top = 5; sc.bottom = -5; key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02; key.shadow.radius = 4; scene.add(key);
      const rim = new THREE.DirectionalLight(0xFFB8A8, 0.9); rim.position.set(5, 4, -6); scene.add(rim); scene.add(new THREE.HemisphereLight(0xFFF1E6, 0x2A0A10, 0.2));
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.45 })); catcher.rotation.x = -Math.PI / 2; catcher.position.y = -0.002; catcher.receiveShadow = true; scene.add(catcher);
      root = new THREE.Group(); scene.add(root); buildBox(); syncSlots();
      canvas.style.touchAction = 'pan-y'; canvas.style.cursor = 'grab';
      canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y0: yaw }; canvas.style.cursor = 'grabbing'; canvas.setPointerCapture(e.pointerId); });
      canvas.addEventListener('pointermove', (e) => { if (!drag) return; const ny = Math.max(-1.2, Math.min(0.9, drag.y0 + (e.clientX - drag.x) / 220)); yawV = ny - yaw; yaw = ny; });
      const up = () => { drag = null; canvas.style.cursor = 'grab'; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
      if (window.ResizeObserver) { ro = new ResizeObserver(frame); ro.observe(canvas); }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (boxG) { lidMats.inner.map = lidInner(dims(cfg.n).W, dims(cfg.n).D, cfg.note);  lidMats.inner.needsUpdate = true; } });
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; if (reduce) lidP = cfg.open ? 1 : 0;
      raf = requestAnimationFrame(tick); },
    update(c) { const prev = cfg; cfg = Object.assign({}, cfg, c);
      if (prev.n !== cfg.n) { buildBox(); lidP = cfg.open ? 1 : 0; }
      if (prev.ribbon !== cfg.ribbon && ribbonMat) ribbonMat.color.set(cfg.ribbon);
      if (prev.note !== cfg.note && lidMats) { const { W, D } = dims(cfg.n); lidMats.inner.map = lidInner(W, D, cfg.note);  lidMats.inner.needsUpdate = true; }
      syncSlots(); },
    dispose() { cancelAnimationFrame(raf); if (ro) ro.disconnect(); if (R) R.dispose(); canvasEl = null; },
  };
}
