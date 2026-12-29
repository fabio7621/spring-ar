'use strict';

const scanner = $('scanner');
// A delayed focus() after tapping can produce a persistent focus ring in Safari.
// Move focus to the next action only for keyboard-driven rounds.
let keyboardNavigation = false;
document.addEventListener('keydown', e => {
  if (['Tab', 'Enter', ' '].includes(e.key)) keyboardNavigation = true;
}, true);
document.addEventListener('pointerdown', () => { keyboardNavigation = false; }, true);
const video = $('camera');
const still = $('still');
const stamper = new Image();
stamper.className = 'stamper';
stamper.alt = '';
stamper.src = 'assets/art/stamper.svg';
const frame = document.createElement('canvas');
const capture = frame.getContext('2d', {willReadFrequently:true});
const instruction = '請將一張圖卡的插畫對準框內';
const multipleWarning = '畫面中有多張圖卡，請一次只掃一張';
let trackerPromise;
let stream, frameTimer, finishTimer, stampTimer;
let version = 0;
let locked = null;
let lastSeen, streak, waitForChange;
let trial = null;
let targets;
let photoMessage = '';

// Canvas access to adjacent files can be blocked by file:// origins.
// Only the direct-open version needs embedded copies of the six references.
async function initialize() {
  targets = icons.map(icon => icon.querySelector('img'));
  if (location.protocol === 'file:') {
    if (!window.localIllustrations) {
      await new Promise((resolve,reject) => {
        const script = document.createElement('script');
        script.src = 'assets/local-preview.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    targets = window.localIllustrations.map(source => {
      const image = new Image();
      image.src = source;
      return image;
    });
  }
  await Promise.all(targets.map(image => image.decode()));
  return createTracker(targets);
}

function detector() {
  if (!trackerPromise) trackerPromise = initialize().catch(error => {
    trackerPromise = undefined;
    throw error;
  });
  return trackerPromise;
}

function stopTracks() {
  clearTimeout(frameTimer);
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
}

function cleanup() {
  version++;
  stopTracks();
  clearTimeout(finishTimer);
  clearTimeout(stampTimer);
  sweepGame.reset();
  restoreBook();
  locked = trial = null;
  still.width = still.height = 1;
  drawBook();
}

scanner.addEventListener('close', cleanup);
window.addEventListener('pagehide', () => {
  if (scanner.open) {
    scanner.close();
    cleanup();
  }
});

function restoreBook() {
  stamper.remove();
  for (const slot of icons) slot.classList.remove('pressing','fresh');
  $('home').insertBefore(book, $('home').querySelector('.actions'));
}

function showMode(mode) {
  const reward = mode === 'stamping' || mode === 'result';
  scanner.dataset.mode = mode;
  if (!reward && book.parentNode === $('reward-book')) restoreBook();
  $('reward').hidden = !reward;
  $('seeking').hidden = reward || mode === 'collecting' || mode === 'practice';
  $('offline').hidden = mode !== 'unavailable';
  $('gather').hidden = mode !== 'collecting';
  $('practice').hidden = mode !== 'practice';
  $('result').hidden = mode !== 'result';
  still.hidden = mode !== 'practice' && mode !== 'photo' && !(mode === 'collecting' && !stream);
  $('camera-return').hidden = mode !== 'photo';
  $('scan-title').textContent = trial ? '試掃範例' : '掃描圖卡';
  $('scan-count').textContent = (trial || stamps).size + ' / ' + all;
  $('hint').textContent = photoMessage || instruction;
}

function setUnavailable(title, note, retry = true) {
  stopTracks();
  $('why').textContent = title;
  $('how-to-fix').textContent = note;
  $('retry').hidden = !retry;
  $('retry').textContent = title === '繼續集福' ? '開啟相機' : '重試相機';
  showMode('unavailable');
}

function openScanner() {
  if (!scanner.open) scanner.showModal();
  drawBook();
  requestCamera();
}

function isCurrent(token) {
  return scanner.open && token === version;
}

async function requestCamera() {
  const token = ++version;
  stopTracks();
  trial = locked = lastSeen = waitForChange = null;
  streak = 0;
  photoMessage = '';
  showMode('request');
  $('hint').textContent = '正在開啟相機⋯';
  // Build references concurrently with the permission prompt.
  detector().catch(() => {});
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    setUnavailable('此頁面無法使用相機', '請用 HTTPS 網址開啟，或從相簿選擇一張圖卡。', false);
    return;
  }
  try {
    const device = await navigator.mediaDevices.getUserMedia({
      audio:false, video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}
    });
    if (!isCurrent(token)) {
      device.getTracks().forEach(t => t.stop());
      return;
    }
    stream = device;
    video.srcObject = device;
    await video.play();
    if (!isCurrent(token)) return;
    const tracker = await detector();
    if (!isCurrent(token)) return;
    showMode('live');
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (isCurrent(token) && locked === null) setUnavailable('相機已中斷', '請重試，或從相簿選擇一張圖卡。');
    });
    watch(token, tracker);
  } catch (e) {
    if (!isCurrent(token)) return;
    if (e.name === 'NotAllowedError') {
      setUnavailable('尚未開啟相機權限', '請在瀏覽器允許使用相機，也可以直接從相簿選圖。');
    } else if (e.name === 'NotFoundError') {
      setUnavailable('找不到可用的相機', '可以從相簿選一張圖卡，或使用範例體驗掃描。');
    } else {
      setUnavailable('暫時無法啟動掃描', '請關閉其他使用相機的程式後重試，或從相簿選圖。');
    }
  }
}

// The video uses object-fit:cover. Use the exact same crop for pose calculation.
function grabFrame() {
  const vw = video.videoWidth, vh = video.videoHeight;
  const rect = video.getBoundingClientRect();
  const factor = Math.max(rect.width / vw, rect.height / vh);
  const w = rect.width / factor, h = rect.height / factor;
  const scale = 640 / Math.max(w,h);
  const width = Math.round(w * scale), height = Math.round(h * scale);
  if (frame.width !== width || frame.height !== height) {
    frame.width = width;
    frame.height = height;
  }
  capture.drawImage(video,(vw-w)/2,(vh-h)/2,w,h,0,0,width,height);
}

function watch(token, tracker) {
  let misses = 0;
  function step() {
    if (!isCurrent(token) || !stream || locked !== null) return;
    if (video.readyState >= 2 && video.videoWidth && video.clientWidth && !document.hidden) {
      grabFrame();
      const hit = tracker.detect(frame);
      if (hit?.multiple) {
        $('hint').textContent = multipleWarning;
        streak = 0;
      } else if (!hit) {
        streak = 0;
        if (++misses > 5) {
          waitForChange = null;
          $('hint').textContent = misses > 46 ? '請靠近一點，拿穩手機並避開反光' : instruction;
        }
      } else if (hit.index === waitForChange) {
        misses = 0;
        $('hint').textContent = '這張已收集，請換下一張圖卡';
      } else {
        misses = 0;
        const radius = Math.min(frame.width,frame.height) * .36;
        const centerY = scanner.querySelector('.reticle').offsetTop;
        const near = Math.abs((hit.x-.5)*frame.width) < radius &&
          Math.abs((hit.y-centerY/video.clientHeight)*frame.height) < radius;
        if (near && hit.size > .19) {
          streak = lastSeen === hit.index ? streak + 1 : 1;
          lastSeen = hit.index;
          $('hint').textContent = '辨識中，請拿穩手機⋯';
          if (streak >= 3) collect(hit);
        } else {
          streak = 0;
          $('hint').textContent = hit.size <= .19 ? '請靠近圖卡一點' : instruction;
        }
      }
    }
    if (locked === null) frameTimer = setTimeout(step, 100);
  }
  step();
}

function collect(pose) {
  if (locked !== null || !scanner.open) return;
  locked = pose.index;
  const progress = trial || stamps;
  if (progress.has(locked)) {
    showReward(true);
    return;
  }
  // Use the match on the uncropped photo or the visible camera area as
  // the emission point. Recognition stays locked during this round.
  if (!stream) still.hidden = false;
  const area = (stream ? video : still).getBoundingClientRect();
  const origin = {x:area.left + area.width*pose.x, y:area.top + area.height*pose.y};
  scanner.dataset.source = stream ? 'live' : 'still';
  showMode('collecting');
  sweepGame.start(locked, origin, () => {
    if (scanner.open && scanner.dataset.mode === 'collecting') showReward(false);
  });
}

function showReward(duplicate) {
  const progress = trial || stamps;
  const index = locked;
  const [name, wish] = items[index];
  const slot = icons[index];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const token = version;
  $('reward-book').append(book);
  drawBook(progress);
  $('result-title').textContent = duplicate ? name + '已收集' : wish;
  $('result-detail').textContent = duplicate ? '每張圖卡只算一次，換一張試試吧！' : '收齊 8 個小' + name;
  $('result').querySelector('[data-close]').textContent = trial ? '結束體驗' : '回集點卡';
  $('again').textContent = '繼續掃描';

  function done() {
    if (!isCurrent(token)) return;
    stamper.remove();
    slot.classList.remove('pressing');
    if (progress.size === all) {
      finishTimer = setTimeout(finish, reduced ? 120 : 510);
      return;
    }
    showMode('result');
    if (keyboardNavigation) $('again').focus({preventScroll:true});
  }

  if (duplicate) return done();
  showMode('stamping');
  slot.querySelector('.pic').append(stamper);
  slot.classList.add('pressing');
  // Wait for the handle to land before updating the card or saving the point.
  stampTimer = setTimeout(() => {
    if (!isCurrent(token)) return;
    progress.add(index);
    if (trial) drawBook(progress);
    else saveProgress();
    slot.classList.add('fresh');
    $('result-detail').textContent = (trial ? '範例體驗 · ' : '') + '獲得' + name + '印章';
    stampTimer = setTimeout(done, reduced ? 150 : 760);
  }, reduced ? 50 : 770);
}

function finish() {
  const demo = Boolean(trial);
  if (!scanner.open) return;
  scanner.close();
  stopTracks();
  celebrate(demo);
}

function placeStill(image, size, border) {
  const factor = size / Math.max(image.naturalWidth,image.naturalHeight);
  const w = Math.round(image.naturalWidth*factor);
  const h = Math.round(image.naturalHeight*factor);
  still.width = w + border*2;
  still.height = h + border*2;
  const ctx = still.getContext('2d');
  ctx.fillStyle = '#fff6e3';
  ctx.fillRect(0,0,still.width,still.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image,border,border,w,h);
}

async function readPhoto(file) {
  const token = ++version;
  stopTracks();
  photoMessage = '';
  showMode('request');
  $('hint').textContent = '正在辨識圖片⋯';
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    const [tracker] = await Promise.all([detector(),img.decode()]);
    if (!isCurrent(token)) return;
    placeStill(img, 940, 0);
    const pose = tracker.detect(still);
    if (pose && !pose.multiple) collect(pose);
    else {
      photoMessage = pose ? multipleWarning : '沒有認出圖卡，請選擇一張清晰的年節插畫';
      showMode('photo');
    }
  } catch {
    if (isCurrent(token)) setUnavailable('無法讀取這張圖片', '請改用清楚的 JPG、PNG 或 WebP 圖檔。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function showSample() {
  const token = ++version;
  stopTracks();
  trial ??= new Set();
  photoMessage = '';
  try {
    await detector();
    if (!isCurrent(token)) return;
    placeStill(targets[trial.size], 520, 88);
    showMode('practice');
    if (keyboardNavigation) $('try-scan').focus({preventScroll:true});
  } catch {
    trial = null;
    if (isCurrent(token)) setUnavailable('圖卡載入失敗', '請重新整理頁面再試一次。');
  }
}

$('pick').onclick = () => $('file').click();
$('file').onchange = () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (file && scanner.open && locked === null) readPhoto(file);
};
$('retry').onclick = requestCamera;
$('camera-return').onclick = requestCamera;
$('sample').onclick = showSample;
$('leave-demo').onclick = () => scanner.close();
$('try-scan').onclick = async () => {
  const tracker = await detector();
  const pose = tracker.detect(still);
  if (pose && !pose.multiple) collect(pose);
  else {
    trial = null;
    setUnavailable('無法辨識範例', '請重新整理網頁再試一次。');
  }
};
$('again').onclick = () => {
  if ((trial || stamps).size === all) {
    finish();
    return;
  }
  waitForChange = locked;
  locked = lastSeen = null;
  streak = 0;
  if (trial) showSample();
  else if (stream?.active) {
    showMode('live');
    const token = version;
    detector().then(tracker => watch(token, tracker));
  }
  else {
    photoMessage = '請從相簿選擇下一張圖卡';
    setUnavailable('繼續集福', '選一張不同的年節圖卡，或開啟相機掃描。');
  }
};
