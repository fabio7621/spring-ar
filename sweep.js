'use strict';

// A swipe is a line segment, not a set of individual taps. This catches items
// even when the browser delivers pointer events far apart during a fast sweep.
function distanceToStroke(point, start, end) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const t = ((point.x-start.x)*dx + (point.y-start.y)*dy) / (dx*dx + dy*dy || 1);
  const u = Math.max(0, Math.min(1, t));
  return Math.hypot(start.x + u*dx - point.x, start.y + u*dy - point.y);
}

// A single, short-lived canvas carries the foil, fireworks and touch trail.
// The pictures stay in the DOM so pointer hit tests follow their actual position.
function createFireworks(field) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  const ctx = canvas.getContext('2d');
  const TAU = 2*Math.PI;
  const gold = ['#fffbe1','#ffdc54','#fff2a2','#ffaf26'];
  const particles = [];
  const ribbons = [];
  const trails = [];
  let frame, width, height;
  const glow = document.createElement('canvas');
  glow.width = glow.height = 128;
  const brush = glow.getContext('2d');
  const light = brush.createRadialGradient(64,64,0,64,64,64);
  light.addColorStop(0,'#fffde8');
  light.addColorStop(.15,'#ffed83e6');
  light.addColorStop(.4,'#ffb02079');
  light.addColorStop(1,'#ff9e1000');
  brush.fillStyle = light;
  brush.fillRect(0,0,128,128);

  function size() {
    width = field.clientWidth;
    height = field.clientHeight;
    const density = Math.min(devicePixelRatio || 1,2);
    canvas.width = Math.round(width*density);
    canvas.height = Math.round(height*density);
    ctx.setTransform(density,0,0,density,0,0);
  }
  function clear() {
    cancelAnimationFrame(frame);
    frame = 0;
    particles.length = trails.length = ribbons.length = 0;
    canvas.remove();
  }
  function wake() {
    if (!canvas.isConnected) {
      field.prepend(canvas);
      size();
    }
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function burst(x,y,kind) {
    const start = performance.now();
    const launch = kind === 'launch', big = launch || kind === 'last';
    const radius = big ? Math.min(field.clientWidth*.56,265) : kind === 'tap' ? 46 : 96;
    const count = big ? 100 : kind === 'tap' ? 12 : 34;
    particles.push({type:'flash',x,y,start,life:big ? 550 : 335,radius});
    for (let i=0;i<count;i++) {
      const angle = TAU*(i + Math.random()*.8)/count;
      const reach = radius*((big ? .35 : .62) + Math.random()*(big ? .92 : .59));
      const type = i%13 === 4 ? 'flower' : i%3 === 0 ? 'star' : i%2 ? 'ray' : 'foil';
      const fall = type === 'foil' || type === 'flower';
      particles.push({type,x,y,angle,reach,start:start+Math.random()*(big ? 150 : 55),
        life:(big ? 815 : 465)*(fall ? 1.42 : 1)*(.72+Math.random()*.55),
        drop:fall ? radius*(.55+Math.random()*.6) : 0,
        size:(type==='star' ? 1.45 : 1)*(5+Math.random()*6),
        color:type==='flower' ? '#ff5635' : gold[i%4]});
    }
    if (particles.length > 240) particles.splice(0,particles.length-240);
    wake();
  }
  function trail(x,y,fromX,fromY) {
    const start = performance.now();
    trails.push({x,y,fromX,fromY,start});
    if (trails.length > 26) trails.shift();
    particles.push({type:'star',x,y,start,angle:Math.random()*TAU,reach:12+Math.random()*16,
      life:285,drop:14,size:5+Math.random()*4,color:'#fff7a6'});
    wake();
  }
  function line(x,y,toX,toY,weight,color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(toX,toY);
    ctx.stroke();
  }
  function star(r) {
    ctx.beginPath();
    ctx.moveTo(0,-r*1.4);
    ctx.quadraticCurveTo(.12*r,-.15*r,r,0);
    ctx.quadraticCurveTo(.12*r,.15*r,0,r*1.4);
    ctx.quadraticCurveTo(-.12*r,.15*r,-r,0);
    ctx.quadraticCurveTo(-.12*r,-.15*r,0,-r*1.4);
    ctx.fill();
  }
  function flower(r) {
    for (let j=0;j<5;j++) {
      ctx.rotate(TAU/5);
      ctx.beginPath();
      ctx.ellipse(0,-r*.55,r*.43,r*.53,0,0,TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#fffbc8';
    ctx.beginPath();
    ctx.arc(0,0,r*.24,0,TAU);
    ctx.fill();
  }
  // Reuse the motion samples of the illustrations for their tapered trails.
  function comet(token, path, duration, delay) {
    ribbons.push({token,path,duration,start:performance.now()+delay});
  }
  function paintComets(now) {
    for (let i=ribbons.length-1;i>=0;i--) {
      const {token,path,start,duration}=ribbons[i];
      const head = (now-start)/duration * (path.length-1);
      if (head >= path.length+5 || !token.classList.contains('pickup')) {
        ribbons.splice(i,1);
        continue;
      }
      for (let k=Math.min(path.length-1,Math.floor(head));k>0 && k>head-7;k--) {
        const strength=1-(head-k)/7;
        const from=path[k-1], to=path[k];
        ctx.globalAlpha=.34*strength;
        line(from.x,from.y,to.x,to.y,12*strength,'#ff9b06');
        ctx.globalAlpha=.95*strength;
        line(from.x,from.y,to.x,to.y,3.5*strength,'#fff598');
        if (k%3===0) {
          ctx.save();
          ctx.translate(from.x+8,from.y-9);
          ctx.fillStyle='#fffbce';
          star(6*strength);
          ctx.restore();
        }
      }
    }
    ctx.globalAlpha=1;
  }
  function paint(now) {
    frame = 0;
    if (field.clientWidth!==width || field.clientHeight!==height) size();
    ctx.clearRect(0,0,width,height);
    ctx.lineCap = 'round';
    paintComets(now);
    for (let i=particles.length-1;i>=0;i--) {
      const p = particles[i];
      const t = (now-p.start)/p.life;
      if (t>=1) { particles.splice(i,1); continue; }
      if (t<0) continue;
      const progress = 1-(1-t)**3;
      ctx.save();
      if (p.type === 'flash') {
        ctx.translate(p.x,p.y);
        ctx.globalAlpha = (1-t)**2;
        const s = p.radius*(.42+progress);
        ctx.drawImage(glow,-s,-s,s*2,s*2);
        for(let j=0;j<2;j++) {
          ctx.strokeStyle = j ? '#ffbf31' : '#fff8b9';
          ctx.lineWidth = (1-t)*(j ? 5 : 2.5);
          ctx.beginPath();
          ctx.arc(0,0,p.radius*(.08+progress*(j ? .57 : .84)),0,TAU);
          ctx.stroke();
        }
      } else {
        const r = (p.type==='ray' ? progress : 1-(1-t)**3)*p.reach;
        const dx = Math.cos(p.angle)*r, dy = Math.sin(p.angle)*r;
        ctx.translate(p.x+dx,p.y+dy+p.drop*t*t);
        ctx.globalAlpha = Math.min(1,(1-t)*2.4);
        ctx.fillStyle = p.color;
        if(p.type==='ray') {
          ctx.rotate(p.angle);
          const length = p.reach*.38*Math.sin(Math.PI*t);
          line(0,0,-length,0,3.6*(1-t),'#ffa418');
          line(0,0,-length,0,1.7*(1-t),'#fffbd7');
        } else if(p.type==='star') {
          const z = p.size*Math.sin(Math.PI*t);
          ctx.drawImage(glow,-z*2,-z*2,4*z,4*z);
          ctx.rotate(t*1.3);
          star(z);
        } else {
          ctx.rotate(p.angle+t*6);
          if (p.type==='flower') flower(p.size);
          else ctx.fillRect(-p.size/2,-2,p.size*Math.sin(t*9),4);
        }
      }
      ctx.restore();
    }
    for (let i=trails.length-1;i>=0;i--) {
      const l=trails[i], fade=1-(now-l.start)/195;
      if(fade<=0) { trails.splice(i,1); continue; }
      ctx.globalAlpha=Math.min(1,fade)*.43;
      line(l.fromX,l.fromY,l.x,l.y,16*fade,'#ff9b14');
      ctx.globalAlpha=Math.min(1,fade);
      line(l.fromX,l.fromY,l.x,l.y,4.5*fade,'#fff6a8');
    }
    ctx.globalAlpha=1;
    if (particles.length || trails.length || ribbons.length) wake();
  }
  return {clear,burst,trail,comet};
}

const sweepGame = (() => {
  const field = $('playfield');
  const effects = createFireworks(field);
  const slow = matchMedia('(prefers-reduced-motion: reduce)');
  // Two slightly staggered arcs, kept low enough for one-handed use.
  const layout = [[15,45],[38,45],[64,44],[85,52],[19,65],[43,60],[68,68],[40,76]];
  let pointer, previous, dragging, onClear, entered;
  const active = new Set();

  function reset() {
    if (pointer != null && field.hasPointerCapture(pointer)) field.releasePointerCapture(pointer);
    pointer = previous = onClear = null;
    active.clear();
    field.replaceChildren();
    effects.clear();
  }

  function start(index, origin, complete) {
    reset();
    entered = performance.now();
    onClear = complete;
    $('swipe-instruction').textContent = matchMedia('(pointer:coarse)').matches
      ? '用大拇指滑過或點按，收集所有小圖' : '拖曳或點按，收集所有小圖';
    const bounds = field.getBoundingClientRect();
    const startX = origin.x - bounds.left;
    const startY = origin.y - bounds.top;
    if (!slow.matches) effects.burst(startX,startY,'launch');
    layout.forEach(([x,y],i) => {
      const token = document.createElement('span');
      const image = new Image();
      image.src = icons[index].querySelector('.ghost').src;
      image.alt = '';
      image.draggable = false;
      token.className = 'pickup';
      token.style.left = x + '%';
      token.style.top = y + '%';
      token.style.setProperty('--phase', -i*.31+'s');
      token.style.setProperty('--lean', [-11,8,-4,11,7,-9,8,-6][i]+'deg');
      token.append(image);
      field.append(token);
      active.add(token);
      if (slow.matches) return;
      // A wide fan of trajectories gives the objects different launch angles
      // even when their resting places line up. The last frames settle gently.
      const endX = bounds.width*x/100, endY = bounds.height*y/100;
      const apexX = bounds.width*[.04,.29,.66,.94,.12,.43,.86,.58][i];
      const apexY = Math.max(81,startY-bounds.height*[.13,.24,.24,.14,.04,.1,.08,.02][i]);
      const spin = (i%2 ? 1 : -1)*(64+i*9);
      const keys = [], path = [];
      for (let j=0; j<=20; j++) {
        const t = j/20;
        const sx = (startX-apexX)*(1-t)**2 + (endX-apexX)*t*t + apexX;
        const sy = apexY + (t<.4 ? startY-apexY : endY-apexY) * ((t-.4)/(t<.4 ? .4 : .6))**2;
        const scale = .22+.78*Math.min(1, t*4)+Math.sin(t*Math.PI)*.25;
        path.push({x:sx,y:sy});
        keys.push({
          transform:`translate(${sx-endX}px,${sy-endY}px) rotate(${spin*(1-t)**2}deg) scale(${scale})`,
          opacity:Math.min(1,t*9), offset:t*.83
        });
      }
      keys.push({transform:'translateY(-14px) scale(1.04)',offset:.91,easing:'ease-in'},
        {transform:'translateY(0) scale(1)'});
      const duration = 860+45*(i%4), delay=30+i*34;
      effects.comet(token,path,duration*.83,delay);
      token.animate(keys,{duration,delay,fill:'backwards'});
    });
    field.setAttribute('aria-label', items[index][0] + '，滑過小圖收集，或按空白鍵逐一收集');
    field.focus({preventScroll:true});
  }

  function take(token, center, end) {
    if (!active.delete(token)) return;
    const bounds = field.getBoundingClientRect();
    // Freeze a still-flying token at the exact point of contact.
    const animationInFlight = token.getAnimations()[0];
    if (animationInFlight) animationInFlight.pause();
    token.classList.replace('pickup','taken');
    const final = !active.size;
    const dx = end.x-center.x, dy = end.y-center.y;
    const image = token.firstElementChild;
    if (!slow.matches) effects.burst(center.x-bounds.left, center.y-bounds.top, final?'last':'pickup');
    field.setAttribute('aria-label', '還有' + active.size + '個小圖，按空白鍵收集');
    const animation = image.animate(slow.matches ? [{opacity:1},{opacity:0}] : [
      {transform:'scale(1)',opacity:1},
      {transform:'scale(1.38) rotate(-12deg)',offset:.32,opacity:1},
      {transform:`translate(${dx}px,${dy}px) rotate(45deg) scale(.04)`,opacity:0}
    ],{duration:slow.matches?70:(final?425:305),easing:'ease-out'});
    const callback = onClear;
    animation.onfinish = () => {
      token.remove();
      if (final && callback && callback === onClear) {
        reset();
        callback();
      }
    };
  }

  function centerOf(token) {
    const r = token.firstElementChild.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,r:Math.min(token.offsetWidth,r.width)/2};
  }
  function stroke(end) {
    if (!previous || !active.size) return;
    if (!dragging && Math.hypot(end.x-previous.x,end.y-previous.y) < 5) return;
    dragging = true;
    // Do not sweep the entire pile while it is still at the launch point.
    if (slow.matches || performance.now()-entered > 300) {
      for (const token of active) {
        const center = centerOf(token);
        if (distanceToStroke(center,previous,end) < center.r + 17) take(token,center,end);
      }
      if (!slow.matches) {
        const rect=field.getBoundingClientRect();
        effects.trail(end.x-rect.left,end.y-rect.top,previous.x-rect.left,previous.y-rect.top);
      }
    }
    previous = end;
  }
  field.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || !active.size) return;
    pointer = e.pointerId;
    previous = {x:e.clientX,y:e.clientY};
    dragging = false;
    field.setPointerCapture(pointer);
    const rect = field.getBoundingClientRect();
    let nearest, best = Infinity;
    for (const token of active) {
      const center=centerOf(token);
      const d=Math.hypot(center.x-e.clientX,center.y-e.clientY);
      if (center.r>12 && d<=center.r+12 && d<best) {
        best=d;
        nearest={token,center};
      }
    }
    if (nearest) take(nearest.token,nearest.center,previous);
    else if (!slow.matches) effects.burst(e.clientX-rect.left,e.clientY-rect.top,'tap');
  });
  field.addEventListener('pointermove', e => {
    if (e.pointerId === pointer) stroke({x:e.clientX,y:e.clientY});
  });
  field.addEventListener('pointerup', e => {
    if (e.pointerId === pointer) stroke({x:e.clientX,y:e.clientY});
  });
  field.addEventListener('lostpointercapture', e => {
    if (pointer === e.pointerId) previous = pointer = null;
  });
  field.addEventListener('keydown', e => {
    if (!active.size || e.repeat || ![' ','Enter'].includes(e.key)) return;
    e.preventDefault();
    const token = active.values().next().value;
    const center = centerOf(token);
    take(token,center,center);
  });
  return {start,reset};
})();
