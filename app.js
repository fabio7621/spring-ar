'use strict';

const $ = id => document.getElementById(id);
const items = [
  ['紅包', '財源廣進'],
  ['金桔', '大吉大利'],
  ['燈籠', '前途光明'],
  ['春聯', '迎春納福'],
  ['年糕', '步步高升'],
  ['鞭炮', '歲歲平安']
];
const key = 'spring-blessings.v1';
const all = items.length;
const stamps = new Set();
const book = document.querySelector('.book');
const icons = items.map(([name], index) => {
  const slot = document.createElement('div');
  slot.className = 'stamp';
  slot.setAttribute('role','listitem');
  slot.style.setProperty('--ink-x', (index % 3) * 50 + '%');
  slot.style.setProperty('--ink-y', Math.floor(index / 3) * 100 + '%');
  slot.style.setProperty('--tilt', [-7,4,-5,4,-6,7][index] + 'deg');
  slot.innerHTML = `
    <span class="pic"><img class="ghost" alt="" draggable="false" src="assets/items/${index}.webp">
      <span class="ink" aria-hidden="true"></span>
    </span>
    <span class="name">${name}</span>`;
  $('stamps').append(slot);
  return slot;
});

function loadProgress() {
  stamps.clear();
  try {
    const indices = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(indices)) {
      indices.filter(i => Number.isInteger(i) && items[i]).forEach(i => stamps.add(i));
    }
  } catch {
    $('storage-note').textContent = '瀏覽器無法保存進度，請留在這個分頁完成集點。';
  }
  drawBook();
}

function saveProgress() {
  try {
    localStorage.setItem(key, JSON.stringify([...stamps]));
  } catch {
    $('storage-note').textContent = '瀏覽器無法保存進度，請留在這個分頁完成集點。';
  }
  drawBook();
}

function drawBook(progress = stamps) {
  const full = stamps.size === all;
  $('count').textContent = progress.size;
  $('scan-count').textContent = progress.size + ' / ' + all;
  icons.forEach((slot, i) => {
    const earned = progress.has(i);
    slot.classList.toggle('earned', earned);
    slot.setAttribute('aria-label', items[i][0] + (earned ? '，已蓋章' : '，尚未收集'));
  });
  $('reset').hidden = stamps.size === 0;
  $('start').querySelector('span').textContent = full ? '重播慶祝動畫' : '開始掃描';
  $('start').querySelector('use').setAttribute('href', full ? '#flower' : '#scan');
}

loadProgress();
window.addEventListener('storage', e => {
  if (e.key === key || e.key === null) loadProgress();
});

document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
document.querySelectorAll('dialog.paper').forEach(dialog => {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
});

$('how').onclick = () => $('guide').showModal();
$('reset').onclick = () => {
  $('guide').close();
  $('confirm').showModal();
};
$('erase').onclick = () => {
  stamps.clear();
  saveProgress();
  $('confirm').close();
};

let currentCard = 0;
function showCard(index) {
  currentCard = (index + all) % all;
  const [name, blessing] = items[currentCard];
  $('viewer-index').textContent = '年節圖卡　' + (currentCard + 1) + ' / ' + all;
  $('target').src = icons[currentCard].querySelector('img').src;
  $('target').alt = name + '插畫';
  $('viewer-title').textContent = name;
  $('blessing').textContent = blessing;
  if (!$('viewer').open) $('viewer').showModal();
}

$('cards').onclick = () => showCard(currentCard);
$('guide-cards').onclick = () => {
  $('guide').close();
  showCard(currentCard);
};
$('prev').onclick = () => showCard(currentCard - 1);
$('next-card').onclick = () => showCard(currentCard + 1);
$('viewer').addEventListener('keydown', e => {
  if (e.key === 'ArrowRight') showCard(currentCard + 1);
  if (e.key === 'ArrowLeft') showCard(currentCard - 1);
});
let touchStart;
$('viewer').addEventListener('touchstart', e => { touchStart = e.touches[0]; }, { passive: true });
$('viewer').addEventListener('touchend', e => {
  if (!touchStart) return;
  const dx = e.changedTouches[0].clientX - touchStart.clientX;
  const dy = e.changedTouches[0].clientY - touchStart.clientY;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) showCard(currentCard + (dx < 0 ? 1 : -1));
  touchStart = null;
});

function celebrate(demo = false) {
  $('complete').classList.toggle('demo', demo);
  $('done-copy').textContent = demo ? '範例體驗完成，正式集點進度不變。' : '六福到齊，祝你新春如意！';
  $('back-to-book').textContent = demo ? '回集點卡' : '查看集點卡';
  const complete = $('complete');
  if (!complete.open) complete.showModal();
  $('confetti').replaceChildren();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;
  const timing = {duration: 920, easing: 'cubic-bezier(.2,.85,.3,1)'};
  complete.querySelector('.lion').animate([
    {transform:'translateY(22%) scale(.3) rotate(16deg)',opacity:0},
    {transform:'translateY(-9%) scale(1) rotate(-8deg)',opacity:1,offset:.52},
    {transform:'translateY(0) rotate(0)'}
  ], timing);
  $('done-title').animate([
    {transform:'scale(1.35)',opacity:0}, {transform:'scale(1)',opacity:1}
  ], {duration:350,delay:360,fill:'backwards',easing:timing.easing});
  const colors = ['#d93716','#fbac27','#cd8812','#ed614b','#cf2616'];
  for (let i = 0; i < 62; i++) {
    const paper = document.createElement('i');
    paper.style.backgroundColor = colors[i % colors.length];
    if (i % 3 === 0) paper.style.borderRadius = '70% 20%';
    $('confetti').append(paper);
    const x = (Math.random() - .5) * complete.clientWidth * 1.17;
    const y = (Math.random() * .33 + .1) * complete.clientHeight;
    const turn = Math.random() * 650;
    paper.animate([
      {transform:'scale(0)'},
      {transform:`translate(${x * .64}px,${-y}px) rotate(${turn * .45}deg)`,opacity:1,offset:.32},
      {transform:`translate(${x}px,${complete.clientHeight * .51}px) rotate(${turn}deg)`,opacity:0}
    ],{duration:1200 + Math.random()*1300, delay:100 + Math.random()*340, easing:'ease-out', fill:'both'}).onfinish = () => paper.remove();
  }
}
$('replay').onclick = () => celebrate($('complete').classList.contains('demo'));
$('start').onclick = () => stamps.size === all ? celebrate() : openScanner();
