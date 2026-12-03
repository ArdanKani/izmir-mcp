// İzmir Canlı · Yılbaşı teması: kar yağışı, ışık garlandı, tıklama kıvılcımları, aç/kapa düğmesi.
// Tema body.yilbasi sınıfıyla açılır. Varsayılan: 1 Aralık – 5 Ocak arası açık.
// Zorlamak için adrese ?yilbasi=1 (aç) veya ?yilbasi=0 (kapat) ekle. Seçim tarayıcıda hatırlanır.

import { Harita } from "./map.js";

const ANAHTAR = "izmir-yilbasi";
const AZ_HAREKET = matchMedia("(prefers-reduced-motion: reduce)").matches;
const RENKLER = ["#ffffff", "#f6c85f", "#ff6b6b", "#4fd39a", "#8ec9ff"];

function varsayilanAcik() {
  const t = new Date();
  const ay = t.getMonth() + 1;
  return ay === 12 || (ay === 1 && t.getDate() <= 5);
}
function baslangicDurumu() {
  const q = new URLSearchParams(location.search).get("yilbasi");
  if (q === "1" || q === "0") {
    try { localStorage.setItem(ANAHTAR, q === "1" ? "acik" : "kapali"); } catch {}
    return q === "1";
  }
  try {
    const k = localStorage.getItem(ANAHTAR);
    if (k) return k === "acik";
  } catch {}
  return varsayilanAcik();
}

// ---------- Kar tuvali ----------
const cv = document.createElement("canvas");
cv.id = "ybKar";
cv.setAttribute("aria-hidden", "true");
document.body.append(cv);
const ctx = cv.getContext("2d");

let W = 0, H = 0, DPR = 1;
const taneler = [];
const kivilcimlar = [];
let ruzgar = 0;      // sürüklemeden gelen anlık rüzgâr (px/s)
let sonZaman = 0;
let anim = 0;
let calisiyor = false;
let sonIz = 0;
let dusukKalite = false;

// Hazır çizimler: yumuşak daire ve altı kollu kristal
function yumusakNokta() {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 32);
  return c;
}
function kristal() {
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const x = c.getContext("2d");
  x.translate(24, 24);
  x.strokeStyle = "rgba(255,255,255,0.95)";
  x.lineWidth = 2;
  x.lineCap = "round";
  for (let i = 0; i < 6; i++) {
    x.save();
    x.rotate((i * Math.PI) / 3);
    x.beginPath();
    x.moveTo(0, 0); x.lineTo(0, -20);
    x.moveTo(0, -12); x.lineTo(-5, -17);
    x.moveTo(0, -12); x.lineTo(5, -17);
    x.stroke();
    x.restore();
  }
  return c;
}
const NOKTA = yumusakNokta();
const KRISTAL = kristal();

function taneOlustur(ilk) {
  const z = Math.random();                 // 0 uzak · 1 yakın
  const kristalMi = z > 0.86;
  return {
    x: Math.random() * W,
    y: ilk ? Math.random() * H : -20 - Math.random() * 60,
    z,
    boy: kristalMi ? 9 + z * 8 : 2.2 + z * 6.5,
    vy: 18 + z * 55 + Math.random() * 14,
    sal: 6 + Math.random() * 16,            // yatay salınım genliği
    hiz: 0.4 + Math.random() * 0.9,
    faz: Math.random() * 6.28,
    aci: Math.random() * 6.28,
    donus: (Math.random() - 0.5) * 1.2,
    alfa: 0.35 + z * 0.55,
    kristal: kristalMi,
  };
}

function boyutla() {
  DPR = Math.min(window.devicePixelRatio || 1, 1.75);
  W = innerWidth;
  H = innerHeight;
  cv.width = Math.round(W * DPR);
  cv.height = Math.round(H * DPR);
  const hedef = Math.round(Math.min(150, Math.max(60, (W * H) / (W < 760 ? 6500 : 10000))) * (AZ_HAREKET ? 0.4 : 1));
  while (taneler.length < hedef) taneler.push(taneOlustur(true));
  taneler.length = hedef;
  if (!calisiyor) cizDurgun();
}

function tane(t, zaman, dt) {
  const gust = Math.sin(zaman * 0.00017 + 1.3) * 10 + Math.sin(zaman * 0.00061) * 6;
  t.y += t.vy * dt;
  t.x += (gust + ruzgar) * (0.35 + t.z * 0.9) * dt + Math.sin(zaman * 0.001 * t.hiz + t.faz) * t.sal * dt;
  t.aci += t.donus * dt;
  if (t.y > H + 20) { Object.assign(t, taneOlustur(false), { x: Math.random() * W }); }
  if (t.x > W + 30) t.x = -30;
  if (t.x < -30) t.x = W + 30;
}

function tane_ciz(t) {
  ctx.globalAlpha = t.alfa;
  if (t.kristal) {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.aci);
    ctx.drawImage(KRISTAL, -t.boy, -t.boy, t.boy * 2, t.boy * 2);
    ctx.restore();
  } else {
    const b = t.boy * 2.4;
    ctx.drawImage(NOKTA, t.x - b / 2, t.y - b / 2, b, b);
  }
}

function kivilcimEkle(x, y, adet, enerji = 1) {
  if (AZ_HAREKET) return;
  if (dusukKalite) adet = Math.ceil(adet / 3);
  for (let i = 0; i < adet; i++) {
    const a = Math.random() * 6.283;
    const v = (50 + Math.random() * 130) * enerji;
    kivilcimlar.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 40,
      omur: 0,
      sure: 0.6 + Math.random() * 0.6,
      boy: 2 + Math.random() * 3.2,
      renk: RENKLER[(Math.random() * RENKLER.length) | 0],
      yildiz: Math.random() < 0.55,
      aci: Math.random() * 3,
    });
  }
  if (kivilcimlar.length > 260) kivilcimlar.splice(0, kivilcimlar.length - 260);
  basla();
}

function yildizCiz(x, y, r, aci) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 === 0 ? r : r * 0.28;
    const a = aci + (i * Math.PI) / 4;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function kivilcim_ciz(dt) {
  for (let i = kivilcimlar.length - 1; i >= 0; i--) {
    const k = kivilcimlar[i];
    k.omur += dt;
    if (k.omur >= k.sure) { kivilcimlar.splice(i, 1); continue; }
    k.vy += 170 * dt;
    k.vx *= 1 - 1.4 * dt;
    k.x += k.vx * dt;
    k.y += k.vy * dt;
    k.aci += dt * 3;
    const p = 1 - k.omur / k.sure;
    ctx.globalAlpha = Math.min(1, p * 1.4);
    ctx.fillStyle = k.renk;
    if (k.yildiz) yildizCiz(k.x, k.y, k.boy * (0.6 + p), k.aci);
    else { ctx.beginPath(); ctx.arc(k.x, k.y, k.boy * 0.6 * p + 0.6, 0, 6.283); ctx.fill(); }
  }
}

function cizDurgun() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  for (const t of taneler) tane_ciz(t);
  ctx.globalAlpha = 1;
}

let sonCizim = 0;
let yavasSayac = 0;
let hizliSayac = 0;
function kareSayisiAyarla(oran) {
  const hedef = Math.max(36, Math.round(taneler.length * oran));
  if (hedef < taneler.length) taneler.length = hedef;
}
function kare(zaman) {
  anim = requestAnimationFrame(kare);
  if (zaman - sonCizim < 24) return;          // en fazla ~40 kare/sn: kar için yeter, işlemciyi rahat bırakır
  const gecen = zaman - (sonCizim || zaman - 25);
  const dt = Math.min(0.06, gecen / 1000);
  sonCizim = zaman;
  // Bilgisayar yoruluyorsa (sürekli 30 fps altı) kar tanelerini azalt, kıvılcımları kıs
  if (gecen > 38) { if (++yavasSayac > 40) { yavasSayac = 0; kareSayisiAyarla(0.7); if (yavasSayac === 0) dusukKalite = true; } }
  else yavasSayac = Math.max(0, yavasSayac - 1);
  ruzgar *= Math.exp(-dt * 1.6);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  for (const t of taneler) { tane(t, zaman, dt); tane_ciz(t); }
  kivilcim_ciz(dt);
  ctx.globalAlpha = 1;
}

function basla() {
  if (calisiyor || !document.body.classList.contains("yilbasi")) return;
  if (AZ_HAREKET) { cizDurgun(); return; }
  calisiyor = true;
  sonCizim = 0;
  anim = requestAnimationFrame(kare);
}
function durdur() {
  calisiyor = false;
  cancelAnimationFrame(anim);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  kivilcimlar.length = 0;
}

// ---------- Etkileşim: sürükleyince rüzgâr, tıklayınca kıvılcım ----------
let sonX = 0;
document.addEventListener("pointerdown", (e) => {
  if (!document.body.classList.contains("yilbasi")) return;
  sonX = e.clientX;
  const hedef = e.target.closest?.("button, a, .kart.tikla, .cip, .komut-ornek");
  if (hedef) kivilcimEkle(e.clientX, e.clientY, 11, 1);
}, true);
document.addEventListener("pointermove", (e) => {
  if (!calisiyor || e.buttons !== 1) return;
  if (!e.target.closest?.("#harita")) return;
  const dx = e.clientX - sonX;
  sonX = e.clientX;
  ruzgar = Math.max(-220, Math.min(220, ruzgar + dx * 3));
  const t = performance.now();
  if (t - sonIz > 45) { sonIz = t; kivilcimEkle(e.clientX, e.clientY, 1, 0.35); }
}, { passive: true });

// ---------- Işık garlandı ----------
// Tel tek bir SVG; ampuller ayrı div'ler: sadece opaklık değiştiği için tarayıcı bunları ekran kartında yapar, sayfayı yavaşlatmaz.
const garland = document.createElement("div");
garland.id = "ybGarland";
garland.setAttribute("aria-hidden", "true");
document.body.append(garland);

function garlandCiz() {
  const w = innerWidth;
  const adim = w < 760 ? 120 : 190;
  const parca = Math.max(2, Math.round(w / adim));
  const s = w / parca;
  const sarkma = w < 760 ? 18 : 26;
  const renk = ["#ff5d5d", "#ffd166", "#4fd39a", "#6fb1ff"];
  let tel = "", ampuller = "";
  let n = 0;
  for (let i = 0; i < parca; i++) {
    const x0 = i * s, x1 = x0 + s, cx = x0 + s / 2;
    tel += `M${x0.toFixed(1)} 0Q${cx.toFixed(1)} ${sarkma * 2} ${x1.toFixed(1)} 0`;
    const adet = w < 760 ? 3 : 4;
    for (let j = 1; j <= adet; j++) {
      const t = j / (adet + 1);
      const px = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const py = 2 * (1 - t) * t * sarkma * 2;
      const k = renk[n % renk.length];
      // 4 ampulde bir tur süren "kovalama" efekti: ışıklar sırayla yanıp söner
      ampuller += `<i class="ampul" style="left:${(px - 4).toFixed(1)}px;top:${(py + 3).toFixed(1)}px;--k:${k};animation-delay:${((n % 4) * 0.42).toFixed(2)}s"></i>`;
      n++;
    }
  }
  garland.innerHTML = `<svg viewBox="0 0 ${w} 34" preserveAspectRatio="none" width="${w}" height="34"><path d="${tel}" fill="none" stroke="#0b141c" stroke-width="2.4"/><path d="${tel}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width=".8" transform="translate(0 -1)"/></svg>${ampuller}`;
}

// ---------- Noel Baba kızağı ----------
function geyik(x, y, burun, gecikme) {
  return `<g transform="translate(${x} ${y})"><g class="yb-govde"><g class="yb-bacak" style="animation-delay:${gecikme}s"><path d="M-9 5L-13 17M8 5L12 17" stroke="#6b4423" stroke-width="2.6" stroke-linecap="round"/></g>` +
    `<g class="yb-bacak" style="animation-delay:${gecikme + 0.14}s"><path d="M-5 6L-3 18M12 6L17 15" stroke="#7d5230" stroke-width="2.6" stroke-linecap="round"/></g>` +
    `<ellipse cx="0" cy="0" rx="16" ry="8" fill="#8a5a34"/><path d="M10 -3L19 -11" stroke="#8a5a34" stroke-width="6" stroke-linecap="round"/>` +
    `<ellipse cx="22" cy="-12" rx="7" ry="5" fill="#8a5a34" transform="rotate(-20 22 -12)"/><circle cx="-16" cy="-3" r="2.6" fill="#f3e6d3"/>` +
    `<path d="M20 -16l-3-9m3 5l-6-3m9-2l1-9m-1 5l6-4" stroke="#caa56a" stroke-width="1.6" stroke-linecap="round" fill="none"/>` +
    `<circle cx="28.5" cy="-11" r="2.3" fill="${burun}"${burun === "#ff3b3b" ? ' class="yb-burun"' : ""}/><circle cx="24" cy="-14" r="1" fill="#14202a"/></g></g>`;
}
const KIZAK_SVG = `<svg viewBox="0 0 270 84" width="100%" height="100%" aria-hidden="true">
<path d="M64 46C100 40 120 42 152 40M104 47C126 44 154 42 186 38M150 50C180 46 200 42 226 40" stroke="#e8d9b8" stroke-width="1" fill="none" opacity=".7"/>
<g class="yb-kizak">
<path d="M4 62q26 8 52-2q6-2 4-9" stroke="#f6c85f" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M10 54h46q5 0 4-9l-5-12H18z" fill="#d93a3a"/><path d="M10 54h46" stroke="#f6c85f" stroke-width="3"/>
<ellipse cx="14" cy="34" rx="12" ry="10" fill="#8b5a2b"/><path d="M6 30q8-6 16 0" stroke="#6b4423" stroke-width="2" fill="none"/>
<rect x="28" y="24" width="14" height="14" rx="5" fill="#d93a3a"/><circle cx="35" cy="19" r="6" fill="#f2c9a0"/>
<path d="M29 20q6 12 12 0z" fill="#fff"/><path d="M28 17q7-14 15-3l-1 4z" fill="#d93a3a"/><circle cx="44" cy="12" r="2.6" fill="#fff"/>
<rect x="27" y="14.5" width="16" height="3" rx="1.5" fill="#fff"/></g>
${geyik(110, 44, "#8a5a34", 0)}${geyik(158, 42, "#8a5a34", 0.07)}${geyik(212, 38, "#ff3b3b", 0.14)}
</svg>`;

const kizak = document.createElement("div");
kizak.id = "ybKizak";
kizak.setAttribute("aria-hidden", "true");
kizak.innerHTML = KIZAK_SVG;
document.body.append(kizak);
let kizakAnim = null;
let kizakIz = 0;
let kizakZamani = 0;

function kizakUc() {
  if (!document.body.classList.contains("yilbasi") || document.hidden || AZ_HAREKET || kizakAnim) return;
  const kucuk = innerWidth < 760;
  const gen = kucuk ? 150 : 230;
  kizak.style.width = gen + "px";
  kizak.style.height = gen * (84 / 270) + "px";
  const y = Math.max(kucuk ? 130 : 96, innerHeight * (0.17 + Math.random() * 0.1));
  const sure = 12000 + innerWidth * 5;
  kizak.style.display = "block";
  kizakAnim = kizak.animate([
    { transform: `translate(${-gen - 20}px, ${y + 34}px) rotate(-4deg)` },
    { transform: `translate(${innerWidth * 0.5}px, ${y - 6}px) rotate(0deg)`, offset: 0.5 },
    { transform: `translate(${innerWidth + 20}px, ${y + 30}px) rotate(4deg)` },
  ], { duration: sure, easing: "linear" });
  kizakIz = setInterval(() => {
    const r = kizak.getBoundingClientRect();
    kivilcimEkle(r.left + 14, r.top + r.height * 0.7, 2, 0.28);
  }, 160);
  kizakAnim.onfinish = kizakAnim.oncancel = () => {
    clearInterval(kizakIz);
    kizak.style.display = "none";
    kizakAnim = null;
    sonrakiKizak();
  };
}
function sonrakiKizak(ilk) {
  clearTimeout(kizakZamani);
  if (!document.body.classList.contains("yilbasi")) return;
  kizakZamani = setTimeout(kizakUc, ilk ? 9000 : 40000 + Math.random() * 30000);
}
function kizakDurdur() {
  clearTimeout(kizakZamani);
  clearInterval(kizakIz);
  kizakAnim?.cancel();
}

// ---------- Rota çizgisi: şeker bastonu ----------
// Hat ve araç türü rengi altta kalır (lejant bozulmasın), üstüne beyaz bantlar çizilir.
Harita.prototype.cizgiSusu = (ctx, yol, kalinlik) => {
  if (!document.body.classList.contains("yilbasi")) return;
  ctx.save();
  ctx.lineCap = "butt";
  ctx.lineWidth = kalinlik;
  ctx.strokeStyle = "rgba(255,255,255,.85)";
  ctx.setLineDash([kalinlik * 1.2, kalinlik * 1.6]);
  ctx.stroke(yol);
  ctx.restore();
};

// ---------- "Mutlu yıllar" açılışı (sunum için): adrese ?acilis=1 ekle ----------
function acilisGoster() {
  const t = new Date();
  const yil = t.getMonth() === 11 ? t.getFullYear() + 1 : t.getFullYear();
  const perde = document.createElement("div");
  perde.id = "ybAcilis";
  perde.setAttribute("role", "dialog");
  perde.setAttribute("aria-modal", "true");
  perde.setAttribute("aria-labelledby", "ybAcilisBaslik");
  perde.innerHTML = `<div class="yb-acilis-ic"><p>İzmir Canlı</p><h1 id="ybAcilisBaslik">Mutlu yıllar</h1><div class="yb-yil">${yil}</div><button type="button">Haritaya geç</button></div>`;
  document.body.append(perde);
  const dugmesi = perde.querySelector("button");
  dugmesi.focus();

  const patlat = () => kivilcimEkle(innerWidth * (0.2 + Math.random() * 0.6), innerHeight * (0.15 + Math.random() * 0.3), 28, 1.5);
  patlat();
  const havai = setInterval(patlat, 900);
  const ucus = setTimeout(kizakUc, 1200);

  let kapandi = false;
  function kapat() {
    if (kapandi) return;
    kapandi = true;
    clearInterval(havai);
    clearTimeout(ucus);
    removeEventListener("keydown", tus, true);
    perde.classList.add("gidiyor");
    setTimeout(() => perde.remove(), 600);
  }
  function tus(e) {
    if (e.key !== "Escape" && e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    kapat();
  }
  addEventListener("keydown", tus, true);
  perde.addEventListener("click", kapat);
}

// ---------- Aç / kapa ----------
const SVG_KAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 6.5l2.5-2M9.5 19.5 12 17.5l2.5 2"/></svg>';
const bildirim = document.createElement("div");
bildirim.id = "ybBildirim";
bildirim.setAttribute("role", "status");
document.body.append(bildirim);
let bildirimZamani = 0;
function bildir(metin) {
  bildirim.innerHTML = SVG_KAR + "<span>" + metin + "</span>";
  bildirim.classList.add("goster");
  clearTimeout(bildirimZamani);
  bildirimZamani = setTimeout(() => bildirim.classList.remove("goster"), 3200);
}

const ikonLinki = document.querySelector('link[rel="icon"]');
const ikonEski = ikonLinki?.getAttribute("href");
const ikonYilbasi = "data:image/svg+xml," + encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='9' fill='#0a1522'/><path d='M16 5l6 8h-3l5 7H8l5-7h-3z' fill='#4fd39a'/><rect x='14.5' y='20' width='3' height='4' fill='#b07a3c'/><path d='M16 2.5l1 2.2 2.3.3-1.7 1.6.5 2.3L16 7.8l-2.1 1.1.5-2.3-1.7-1.6 2.3-.3z' fill='#f6c85f'/></svg>");
const baslikEski = document.title;
const temaMeta = document.querySelector('meta[name="theme-color"]');
const temaEski = temaMeta?.getAttribute("content");
const dugme = document.createElement("button");
dugme.type = "button";
dugme.className = "yb-ac";
dugme.innerHTML = SVG_KAR;
dugme.setAttribute("aria-label", "Yılbaşı temasını aç veya kapat");
dugme.title = "Yılbaşı teması";

function uygula(acik, mesaj) {
  document.body.classList.toggle("yilbasi", acik);
  dugme.setAttribute("aria-pressed", String(acik));
  if (ikonLinki) ikonLinki.setAttribute("href", acik ? ikonYilbasi : ikonEski);
  document.title = acik ? "❄ " + baslikEski : baslikEski;
  temaMeta?.setAttribute("content", acik ? "#0a1522" : temaEski);
  if (acik) { garlandCiz(); boyutla(); basla(); sonrakiKizak(true); } else { durdur(); kizakDurdur(); }
  dispatchEvent(new Event("harita-ciz"));
  if (mesaj) bildir(acik ? "Yılbaşı modu açık · Kar yağıyor" : "Yılbaşı modu kapalı");
}

dugme.addEventListener("click", () => {
  const yeni = !document.body.classList.contains("yilbasi");
  try { localStorage.setItem(ANAHTAR, yeni ? "acik" : "kapali"); } catch {}
  uygula(yeni, true);
  if (yeni) {
    const r = dugme.getBoundingClientRect();
    kivilcimEkle(r.left + r.width / 2, r.top + r.height / 2, 18, 1.2);
  }
});

// Düğmeyi harita yakınlaştırma kutusuna yerleştir (harita app.js'te sonradan kurulur)
let deneme = 0;
(function yerlestir() {
  const kutu = document.querySelector(".harita-dugme");
  if (kutu) { kutu.append(dugme); return; }
  if (++deneme < 60) setTimeout(yerlestir, 100);
})();

let boyutZamani = 0;
addEventListener("resize", () => {
  clearTimeout(boyutZamani);
  boyutZamani = setTimeout(() => {
    boyutla();
    if (document.body.classList.contains("yilbasi")) garlandCiz();
  }, 150);
});
document.addEventListener("visibilitychange", () => { sonCizim = 0; });

boyutla();
const ilk = baslangicDurumu();
uygula(ilk, false);
const acilisIstendi = new URLSearchParams(location.search).get("acilis") === "1";
if (ilk && acilisIstendi) acilisGoster();
else if (ilk) setTimeout(() => bildir("Yılbaşı modu açık · Kar yağıyor"), 900);
if (ilk && new URLSearchParams(location.search).get("kizak") === "1") setTimeout(kizakUc, 1500);
