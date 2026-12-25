(function () {
  const params = new URLSearchParams(window.location.search);
  const isEmbedded = params.get('embed') === '1' || window.self !== window.top;
  if (isEmbedded && params.get('embed') === '1') {
    document.body.classList.add('is-embedded');
  }

  const canvas = document.getElementById('waterfall-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotion = Boolean(
    window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  let width = 1280;
  let height = 800;
  let dpr = 1;
  let pointerX = 0;
  let pointerY = 0;
  let smoothX = 0;
  let smoothY = 0;
  let paused = document.hidden;

  const STREAMS = 96;
  const MIST_COUNT = 54;
  const SPRAY_COUNT = 84;
  const RIPPLE_COUNT = 16;

  const streams = [];
  const mist = [];
  const spray = [];
  const ripples = [];

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function seedParticles() {
    streams.length = 0;
    mist.length = 0;
    spray.length = 0;
    ripples.length = 0;

    for (let i = 0; i < STREAMS; i += 1) {
      const lane = (i / (STREAMS - 1)) * 2 - 1;
      streams.push({
        lane: lane + rand(-0.025, 0.025),
        y: rand(0, 1),
        len: rand(0.12, 0.34),
        speed: rand(0.55, 1.35),
        width: rand(1.1, 3.6),
        alpha: rand(0.14, 0.56),
        phase: rand(0, Math.PI * 2),
      });
    }

    for (let i = 0; i < MIST_COUNT; i += 1) {
      mist.push({
        x: rand(-0.45, 0.45),
        y: rand(0.55, 1.02),
        r: rand(38, 125),
        vx: rand(-0.018, 0.018),
        vy: rand(-0.045, -0.014),
        alpha: rand(0.05, 0.16),
        life: rand(0, 1),
      });
    }

    for (let i = 0; i < SPRAY_COUNT; i += 1) {
      spray.push({
        x: rand(-0.24, 0.24),
        y: rand(0.68, 0.88),
        vx: rand(-0.16, 0.16),
        vy: rand(-0.28, -0.05),
        size: rand(1.0, 2.8),
        alpha: rand(0.25, 0.72),
        life: rand(0, 1),
      });
    }

    for (let i = 0; i < RIPPLE_COUNT; i += 1) {
      ripples.push({
        phase: rand(0, 1),
        xOff: rand(-0.18, 0.18),
        speed: rand(0.14, 0.28),
      });
    }
  }

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawCliffWalls(cx, lipY, poolY, fallHalfW, px) {
    // Sky mist behind gorge
    const skyGrad = ctx.createLinearGradient(0, 0, 0, poolY);
    skyGrad.addColorStop(0, '#4f626c');
    skyGrad.addColorStop(0.32, '#2d3f47');
    skyGrad.addColorStop(0.7, '#152026');
    skyGrad.addColorStop(1, '#0a1115');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    // Distant hazy canyon rim
    ctx.fillStyle = 'rgba(26, 38, 44, 0.75)';
    ctx.beginPath();
    ctx.moveTo(0, lipY * 0.95);
    ctx.lineTo(width * 0.24, lipY * 0.65);
    ctx.lineTo(cx - fallHalfW * 0.85, lipY * 0.92);
    ctx.lineTo(cx + fallHalfW * 0.85, lipY * 0.92);
    ctx.lineTo(width * 0.76, lipY * 0.62);
    ctx.lineTo(width, lipY * 0.9);
    ctx.lineTo(width, poolY);
    ctx.lineTo(0, poolY);
    ctx.closePath();
    ctx.fill();

    // Left basalt cliff face
    const leftGrad = ctx.createLinearGradient(0, lipY * 0.3, cx - fallHalfW * 0.7, poolY);
    leftGrad.addColorStop(0, '#1e2b2f');
    leftGrad.addColorStop(0.45, '#121b1f');
    leftGrad.addColorStop(1, '#080e11');
    ctx.fillStyle = leftGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cx - fallHalfW * 1.45 + px * 16, 0);
    ctx.lineTo(cx - fallHalfW * 1.05 + px * 14, lipY * 0.92);
    ctx.lineTo(cx - fallHalfW * 0.92 + px * 10, lipY * 1.25);
    ctx.lineTo(cx - fallHalfW * 1.15 + px * 12, poolY * 0.72);
    ctx.lineTo(cx - fallHalfW * 1.55 + px * 18, poolY * 1.02);
    ctx.lineTo(0, poolY * 1.06);
    ctx.closePath();
    ctx.fill();

    // Right basalt cliff face
    const rightGrad = ctx.createLinearGradient(width, lipY * 0.3, cx + fallHalfW * 0.7, poolY);
    rightGrad.addColorStop(0, '#202e32');
    rightGrad.addColorStop(0.45, '#131d21');
    rightGrad.addColorStop(1, '#080e11');
    ctx.fillStyle = rightGrad;
    ctx.beginPath();
    ctx.moveTo(width, 0);
    ctx.lineTo(cx + fallHalfW * 1.45 + px * 16, 0);
    ctx.lineTo(cx + fallHalfW * 1.04 + px * 14, lipY * 0.94);
    ctx.lineTo(cx + fallHalfW * 0.9 + px * 10, lipY * 1.28);
    ctx.lineTo(cx + fallHalfW * 1.18 + px * 12, poolY * 0.74);
    ctx.lineTo(cx + fallHalfW * 1.58 + px * 18, poolY * 1.02);
    ctx.lineTo(width, poolY * 1.06);
    ctx.closePath();
    ctx.fill();

    // Subtle mossy ledges on basalt cliffs
    ctx.fillStyle = 'rgba(72, 92, 62, 0.32)';
    ctx.beginPath();
    ctx.ellipse(
      cx - fallHalfW * 1.32 + px * 14,
      lipY * 0.94,
      fallHalfW * 0.55,
      14,
      -0.14,
      0,
      Math.PI * 2,
    );
    ctx.ellipse(
      cx + fallHalfW * 1.34 + px * 14,
      lipY * 0.96,
      fallHalfW * 0.52,
      14,
      0.14,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  function drawWaterfallVeil(cx, lipY, poolY, fallHalfW, t, dt) {
    const fallH = poolY - lipY;

    // Translucent core water sheet
    const veilGrad = ctx.createLinearGradient(0, lipY, 0, poolY);
    veilGrad.addColorStop(0, 'rgba(220, 234, 240, 0.62)');
    veilGrad.addColorStop(0.24, 'rgba(176, 204, 214, 0.42)');
    veilGrad.addColorStop(0.75, 'rgba(130, 166, 178, 0.36)');
    veilGrad.addColorStop(1, 'rgba(232, 242, 246, 0.72)');

    ctx.fillStyle = veilGrad;
    ctx.beginPath();
    ctx.moveTo(cx - fallHalfW * 0.95, lipY);
    ctx.lineTo(cx + fallHalfW * 0.95, lipY);
    ctx.lineTo(cx + fallHalfW * 1.08, poolY);
    ctx.lineTo(cx - fallHalfW * 1.08, poolY);
    ctx.closePath();
    ctx.fill();

    // Flowing individual cascade ribbons
    const speedScale = reducedMotion ? 0.25 : 1.0;
    for (let i = 0; i < streams.length; i += 1) {
      const s = streams[i];
      s.y += s.speed * dt * speedScale;
      if (s.y - s.len > 1.04) {
        s.y = -rand(0.02, 0.18);
      }
      const sway = Math.sin(t * 2.2 + s.phase) * 2.6;
      const spread = 1 + Math.max(0, s.y) * 0.12;
      const x = cx + s.lane * fallHalfW * spread + sway;
      const yHead = lipY + Math.min(1, s.y) * fallH;
      const yTail = lipY + Math.max(0, s.y - s.len) * fallH;
      if (yHead <= lipY || yTail >= poolY) continue;

      const grad = ctx.createLinearGradient(x, yTail, x, yHead);
      grad.addColorStop(0, 'rgba(242, 246, 247, 0)');
      grad.addColorStop(0.45, `rgba(234, 243, 246, ${s.alpha.toFixed(3)})`);
      grad.addColorStop(1, `rgba(248, 252, 253, ${Math.min(0.85, s.alpha * 1.45).toFixed(3)})`);

      ctx.strokeStyle = grad;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(x, yTail);
      ctx.lineTo(x + sway * 0.35, yHead);
      ctx.stroke();
    }

    // Crest foam over the waterfall lip
    const crestGrad = ctx.createRadialGradient(
      cx,
      lipY + 4,
      fallHalfW * 0.1,
      cx,
      lipY + 4,
      fallHalfW * 1.12,
    );
    crestGrad.addColorStop(0, 'rgba(242, 247, 249, 0.85)');
    crestGrad.addColorStop(0.65, 'rgba(216, 232, 238, 0.45)');
    crestGrad.addColorStop(1, 'rgba(216, 232, 238, 0)');
    ctx.fillStyle = crestGrad;
    ctx.fillRect(cx - fallHalfW * 1.2, lipY - 12, fallHalfW * 2.4, 30);
  }

  function drawBasinAndRipples(cx, poolY, fallHalfW, t, dt) {
    // Subterranean basin water
    const poolGrad = ctx.createLinearGradient(0, poolY, 0, height);
    poolGrad.addColorStop(0, '#16252c');
    poolGrad.addColorStop(0.35, '#0d171c');
    poolGrad.addColorStop(1, '#060a0d');
    ctx.fillStyle = poolGrad;
    ctx.fillRect(0, poolY, width, height - poolY);

    // Caustic shimmer reflections on basin water
    const speedScale = reducedMotion ? 0.25 : 1.0;
    for (let i = 0; i < ripples.length; i += 1) {
      const r = ripples[i];
      r.phase = (r.phase + r.speed * dt * speedScale) % 1;
      const rx = fallHalfW * (0.4 + r.phase * 1.9);
      const ry = (8 + r.phase * 34) * (height / 800);
      const alpha = (1 - r.phase) * 0.24;
      ctx.strokeStyle = `rgba(220, 234, 238, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(
        cx + r.xOff * fallHalfW,
        poolY + 12 + r.phase * (height - poolY) * 0.65,
        rx,
        ry,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }

    // Plunge foam glow at impact line
    const foamPulse = 0.92 + Math.sin(t * 3.1) * 0.08;
    const foamGrad = ctx.createRadialGradient(
      cx,
      poolY + 4,
      fallHalfW * 0.1,
      cx,
      poolY + 4,
      fallHalfW * 1.38 * foamPulse,
    );
    foamGrad.addColorStop(0, 'rgba(242, 247, 249, 0.78)');
    foamGrad.addColorStop(0.45, 'rgba(204, 224, 232, 0.36)');
    foamGrad.addColorStop(1, 'rgba(204, 224, 232, 0)');
    ctx.fillStyle = foamGrad;
    ctx.fillRect(cx - fallHalfW * 1.5, poolY - 34, fallHalfW * 3.0, 86);
  }

  function drawMistAndSpray(cx, poolY, fallHalfW, dt) {
    const speedScale = reducedMotion ? 0.25 : 1.0;

    // Billowing mist clouds
    for (let i = 0; i < mist.length; i += 1) {
      const m = mist[i];
      m.x += m.vx * dt * speedScale;
      m.y += m.vy * dt * speedScale;
      m.life += 0.16 * dt * speedScale;
      if (m.life >= 1 || m.y < 0.35) {
        m.x = rand(-0.28, 0.28);
        m.y = rand(0.76, 0.92);
        m.life = 0;
      }
      const fade = Math.sin(m.life * Math.PI);
      const px = cx + m.x * width;
      const py = m.y * height;
      const rad = m.r * (0.75 + m.life * 0.7);
      const g = ctx.createRadialGradient(px, py, 2, px, py, rad);
      g.addColorStop(0, `rgba(222, 234, 238, ${(m.alpha * fade).toFixed(3)})`);
      g.addColorStop(1, 'rgba(222, 234, 238, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine white-water splash droplets
    for (let i = 0; i < spray.length; i += 1) {
      const sp = spray[i];
      sp.x += sp.vx * dt * speedScale;
      sp.y += sp.vy * dt * speedScale;
      sp.vy += 0.42 * dt * speedScale;
      sp.life += 0.55 * dt * speedScale;
      if (sp.life >= 1 || sp.y > 0.95) {
        sp.x = rand(-0.14, 0.14);
        sp.y = poolY / height + rand(-0.02, 0.015);
        sp.vx = rand(-0.18, 0.18);
        sp.vy = rand(-0.32, -0.08);
        sp.life = 0;
      }
      const px = cx + sp.x * Math.max(width * 0.65, fallHalfW * 3.4);
      const py = sp.y * height;
      const alpha = (1 - sp.life) * sp.alpha;
      ctx.fillStyle = `rgba(242, 247, 249, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, sp.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  let lastTime = performance.now();
  let elapsed = 0;

  function renderFrame(now) {
    if (paused) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    elapsed += dt;

    smoothX += (pointerX - smoothX) * Math.min(1, dt * 4.5);
    smoothY += (pointerY - smoothY) * Math.min(1, dt * 4.5);

    const cx = width * 0.5 + smoothX * 22;
    const lipY = height * 0.18 + smoothY * 10;
    const poolY = height * 0.77 + smoothY * 6;
    const fallHalfW = Math.min(width * 0.22, 168);

    drawCliffWalls(cx, lipY, poolY, fallHalfW, smoothX);
    drawBasinAndRipples(cx, poolY, fallHalfW, elapsed, dt);
    drawWaterfallVeil(cx, lipY, poolY, fallHalfW, elapsed, dt);
    drawMistAndSpray(cx, poolY, fallHalfW, dt);

    window.requestAnimationFrame(renderFrame);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener(
    'pointermove',
    (e) => {
      pointerX = (e.clientX / Math.max(1, width) - 0.5) * 2;
      pointerY = (e.clientY / Math.max(1, height) - 0.5) * 2;
    },
    { passive: true },
  );
  document.addEventListener('visibilitychange', () => {
    paused = document.hidden;
    if (!paused) {
      lastTime = performance.now();
      window.requestAnimationFrame(renderFrame);
    }
  });

  resize();
  seedParticles();
  window.requestAnimationFrame(renderFrame);
})();
