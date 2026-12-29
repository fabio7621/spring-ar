// On-device illustrated-card tracking. No network, markers or camera permissions here.
// Input: loaded image elements in card order, then a 2D frame canvas for each scan.
// Output: { index, x, y, size, angle }, { multiple: true } or null.
// x/y are fractions of the canvas. Size uses its shorter side as unit.
// Clockwise angle is measured in radians.
(() => {
  'use strict';

  const LEVELS = [96, 128, 172, 232, 312, 420, 564];
  const BORDER = 17;
  const SAMPLE_SIZE = 24;

  function context() {
    return document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  }

  // Composite transparent exports on the same stock as the printable cards.
  function render(ctx, image, width, height, padding = 0) {
    const { canvas } = ctx;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.fillStyle = '#fff6e3';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, padding, padding, width - 2 * padding, height - 2 * padding);
  }

  // Blur before computing local comparisons, to tolerate paper texture, noise and
  // the small changes in scale between frames. Keep working storage across scans.
  function readGray(ctx, buffers) {
    const { width: w, height: h } = ctx.canvas;
    const rgba = ctx.getImageData(0, 0, w, h).data;
    if (!buffers.gray || buffers.gray.length < w * h) {
      buffers.gray = new Uint8Array(w * h);
      buffers.horizontal = new Uint16Array(w * h);
    }
    const { gray, horizontal } = buffers;
    for (let p = 0, i = 0; i < rgba.length; i += 4) {
      gray[p++] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    }
    for (let p = 2; p < w * h - 2; p++) {
      horizontal[p] = gray[p-2] + gray[p-1] + gray[p] + gray[p+1] + gray[p+2];
    }
    for (let p = 2 * w; p < w * (h - 2); p++) {
      gray[p] = (horizontal[p-2*w] + horizontal[p-w] + horizontal[p] +
        horizontal[p+w] + horizontal[p+2*w]) / 25;
    }
    return gray;
  }

  // Pick spatially separated corners. A large change in *both* principal
  // directions (Shi–Tomasi) suppresses the straight edges of the paper itself.
  function corners(gray, width, height, limit) {
    const candidates = [];
    const bins = [];
    const columns = Math.ceil(width / 6);
    const edge = BORDER;
    for (let y = edge; y < height - edge; y += 2) {
      for (let x = edge; x < width - edge; x += 2) {
        const p = y * width + x;
        if (Math.abs(gray[p+3] - gray[p-3]) + Math.abs(gray[p+3*width] - gray[p-3*width]) < 20) continue;
        let xx = 0, xy = 0, yy = 0;
        for (let j = -2; j <= 2; j += 2) {
          for (let i = -2; i <= 2; i += 2) {
            const q = p + j * width + i;
            const dx = gray[q+1] - gray[q-1], dy = gray[q+width] - gray[q-width];
            xx += dx * dx;
            xy += dx * dy;
            yy += dy * dy;
          }
        }
        const score = xx + yy - Math.sqrt((xx - yy) ** 2 + 4 * xy * xy);
        if (score < 1100) continue;
        // Keep a single peak per 6px square before sorting the frame.
        const key = Math.floor(x / 6) + columns * Math.floor(y / 6);
        const cell = bins[key];
        if (!cell) {
          bins[key] = { x, y, score };
          candidates.push(bins[key]);
        } else if (score > cell.score) {
          cell.x = x;
          cell.y = y;
          cell.score = score;
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const points = [];
    candidate: for (const point of candidates) {
      for (const p of points) {
        if ((point.x - p.x) ** 2 + (point.y - p.y) ** 2 < 49) continue candidate;
      }
      points.push(point);
      if (points.length === limit) break;
    }
    return points;
  }

  // A deterministic set of 128 BRIEF intensity comparisons in a circular patch.
  const offsets = [];
  let seed = 3225;
  const sample = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2**32 - 0.5) * 30;
  while (offsets.length < 512) {
    const x = sample(), y = sample();
    if (x*x + y*y <= 225) offsets.push(x, y);
  }

  function describe(gray, width, points) {
    const words = new Int32Array(points.length * 4);
    let n = 0;
    for (const { x, y } of points) {
      const p = x + width * y;
      let mx = 0, my = 0;
      for (let j = -12; j <= 12; j += 2) {
        for (let i = -12; i <= 12; i += 2) {
          if (i*i + j*j > 144) continue;
          const light = gray[p + i + j * width];
          mx += i * light;
          my += j * light;
        }
      }
      // Steer each patch to its intensity centroid so a rotated card matches.
      const angle = Math.atan2(my, mx);
      const c = Math.cos(angle), s = Math.sin(angle);
      let bits = 0;
      for (let k = 0; k < offsets.length; k += 4) {
        const ax = offsets[k], ay = offsets[k+1], bx = offsets[k+2], by = offsets[k+3];
        const a = Math.round(c*ax - s*ay) + width*Math.round(s*ax + c*ay);
        const b = Math.round(c*bx - s*by) + width*Math.round(s*bx + c*by);
        bits = (bits << 1) | (gray[p+a] < gray[p+b]);
        if ((k & 127) === 124) words[n++] = bits;
      }
    }
    return words;
  }

  function popcount(v) {
    v -= (v >>> 1) & 0x55555555;
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }

  function match(db, points, words) {
    const groups = db.samples.map(() => []);
    const refs = db.words;
    for (let i = 0; i < words.length; i += 4) {
      let best = 129, second = 129, ref;
      for (let j = 0; j < refs.length; j += 4) {
        const d = popcount(words[i] ^ refs[j]) + popcount(words[i+1] ^ refs[j+1]) +
          popcount(words[i+2] ^ refs[j+2]) + popcount(words[i+3] ^ refs[j+3]);
        if (d < best) {
          second = best;
          best = d;
          ref = db.points[j >> 2];
        } else if (d < second) second = d;
      }
      if (best > 32 || (best > 19 && best > 0.89 * second)) continue;
      const { x, y } = points[i >> 2];
      groups[ref.index].push({ x, y, u: ref.u, v: ref.v, scale: ref.scale, error: best });
    }
    return groups;
  }

  // A pair of correspondences proposes a rotation, scale and translation.
  // Seek a consensus among the strongest pairs before allowing perspective skew.
  function consensus(matches) {
    matches.sort((a, b) => a.error - b.error);
    let best = [];
    for (let i = 0; i < Math.min(matches.length, 18); i++) {
      for (let j = i + 1; j < Math.min(matches.length, 32); j++) {
        const p = matches[i], q = matches[j];
        const du = p.u - q.u, dv = p.v - q.v, dx = p.x - q.x, dy = p.y - q.y;
        const dist = du*du + dv*dv;
        if (dist < 0.12 ** 2) continue;
        const a = (dx*du + dy*dv) / dist, b = (dy*du - dx*dv) / dist;
        const scale = Math.hypot(a, b);
        if (scale < 78 || scale > 820 || Math.abs(p.scale - scale) > 0.4 * scale) continue;
        const x = p.x - a*p.u + b*p.v, y = p.y - b*p.u - a*p.v;
        const tolerance = (3 + 0.035 * scale) ** 2;
        const inliers = matches.filter(m => Math.abs(m.scale - scale) < 0.4 * scale &&
          (x + a*m.u - b*m.v - m.x) ** 2 + (y + b*m.u + a*m.v - m.y) ** 2 < tolerance);
        if (inliers.length > best.length) best = inliers;
        if (best.length >= 12 && best.length > matches.length * 0.8) return best;
      }
    }
    return best;
  }

  // Least-squares affine map from illustration coordinates (origin at centre)
  // to the camera frame, rejecting narrowly clustered or mirrored evidence.
  function fit(points) {
    let u = 0, v = 0, x = 0, y = 0;
    for (const p of points) {
      u += p.u; v += p.v; x += p.x; y += p.y;
    }
    const n = points.length;
    u /= n; v /= n; x /= n; y /= n;
    let uu = 0, uv = 0, vv = 0, ux = 0, vx = 0, uy = 0, vy = 0;
    for (const p of points) {
      uu += (p.u-u)**2; uv += (p.u-u)*(p.v-v); vv += (p.v-v)**2;
      ux += (p.u-u)*(p.x-x); vx += (p.v-v)*(p.x-x);
      uy += (p.u-u)*(p.y-y); vy += (p.v-v)*(p.y-y);
    }
    const det = uu*vv - uv*uv;
    if (det < 0.00002*n*n) return null;
    const a = (ux*vv - vx*uv) / det, b = (vx*uu - ux*uv) / det;
    const c = (uy*vv - vy*uv) / det, d = (vy*uu - uy*uv) / det;
    if (a*d - b*c < 0.44 * (a*a + b*b + c*c + d*d)) return null;
    return { a, b, c, d, x: x - a*u - b*v, y: y - c*u - d*v };
  }

  // Validate the *whole* illustration, not just a few matching printed details.
  // Normalized correlation tolerates changes in brightness and contrast.
  function correlation(ref, gray, width, height, pose) {
    let sum = 0, sum2 = 0, cross = 0, r = 0, r2 = 0, n = 0;
    for (let i = 0; i < ref.length; i++) {
      const u = (i % SAMPLE_SIZE + 0.5) / SAMPLE_SIZE - 0.5;
      const v = (Math.floor(i / SAMPLE_SIZE) + 0.5) / SAMPLE_SIZE - 0.5;
      const x = Math.round(pose.x + pose.a*u + pose.b*v);
      const y = Math.round(pose.y + pose.c*u + pose.d*v);
      if (x < 2 || x >= width-2 || y < 2 || y >= height-2) continue;
      const value = gray[y*width + x];
      sum += value; sum2 += value*value; cross += value*ref[i];
      r += ref[i]; r2 += ref[i]*ref[i]; n++;
    }
    if (n < ref.length * 0.42 || n*sum2 - sum*sum < 64*n*n) return 0;
    return (n*cross - r*sum) / Math.sqrt((n*sum2 - sum*sum) * (n*r2 - r*r));
  }

  window.createTracker = async function createTracker(images) {
    const ctx = context();
    const buffers = {};
    const db = { points: [], samples: [] };
    const words = [];
    for (let index = 0; index < images.length; index++) {
      const image = images[index];
      render(ctx, image, SAMPLE_SIZE, SAMPLE_SIZE);
      const rgba = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
      db.samples.push(Uint8Array.from({length: SAMPLE_SIZE ** 2}, (_, i) =>
        (rgba[4*i] * 77 + rgba[4*i+1] * 150 + rgba[4*i+2] * 29) >> 8));
      for (const scale of LEVELS) {
        const w = scale + 2 * BORDER;
        render(ctx, image, w, w, BORDER);
        const gray = readGray(ctx, buffers);
        const points = corners(gray, w, w, 86);
        words.push(...describe(gray, w, points));
        for (const { x, y } of points) {
          db.points.push({ index, scale, u: (x - w/2) / scale, v: (y - w/2) / scale });
        }
      }
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    db.words = Int32Array.from(words);

    function detect(canvas) {
      const factor = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
      const w = Math.round(canvas.width * factor), h = Math.round(canvas.height * factor);
      if (Math.min(w, h) < BORDER*2) return null;
      render(ctx, canvas, w, h);
      const gray = readGray(ctx, buffers);
      const points = corners(gray, w, h, 202);
      const groups = match(db, points, describe(gray, w, points));
      function findPose(matches, index) {
        if (matches.length < 6) return;
        const inliers = consensus(matches);
        if (inliers.length < 6) return;
        const pose = fit(inliers);
        if (!pose || pose.x < 0 || pose.x > w || pose.y < 0 || pose.y > h) return;
        if (correlation(db.samples[index], gray, w, h, pose) >= 0.55) return pose;
      }

      let winner = null;
      for (const [index, matches] of groups.entries()) {
        const pose = findPose(matches, index);
        if (!pose) continue;
        if (winner) return { multiple: true };

        // Two copies of one illustration share a descriptor group. Mask the
        // first card in its own coordinate system, then verify any second pose.
        const { a, b, c, d } = pose;
        const bound = 0.52 * (a*d - b*c);
        function outside(point) {
          const dx = point.x - pose.x, dy = point.y - pose.y;
          return Math.abs(d*dx - b*dy) > bound || Math.abs(a*dy - c*dx) > bound;
        }
        const copy = findPose(matches.filter(outside), index);
        if (copy && outside(copy)) return { multiple: true };

        const size = Math.max(Math.hypot(pose.a, pose.c), Math.hypot(pose.b, pose.d));
        winner = { index, x: pose.x / w, y: pose.y / h, size: size / Math.min(w,h),
          angle: Math.atan2(pose.c - pose.b, pose.a + pose.d) };
      }
      return winner;
    }
    return { detect };
  };
})();
