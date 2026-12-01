// Küçük, bağımlılıksız harita: kaydırılabilir/yakınlaştırılabilir karo (tile) haritası + çizgi/nokta katmanları + HTML işaretçiler.
// Neden Leaflet değil: tek dosya, CDN'e bağımlılık yok, ağ yokken bile durak noktaları ve rota çizgileri görünür.

// OpenStreetMap standart karoları (anahtar gerektirmez); koyu görünüm tarayıcıda renk çevirerek elde edilir.
const KARO = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"; // © OpenStreetMap katkıda bulunanlar
const KOYU_FILTRE = "invert(1) hue-rotate(180deg) brightness(0.82) contrast(0.92) saturate(0.55)";
const ABC = ["a", "b", "c", "d"];

export class Harita {
  constructor(kap, { enlem = 38.42, boylam = 27.14, zoom = 11.5, minZoom = 8, maxZoom = 18.5 } = {}) {
    this.kap = kap;
    this.c = { enlem, boylam };
    this.zoom = zoom;
    this.minZoom = minZoom;
    this.maxZoom = maxZoom;
    this.karolar = new Map();
    this.katmanlar = [];
    this.isaretciler = new Set();
    this.acilir = null;
    this.bekleyen = false;
    this.fiyat = Math.min(window.devicePixelRatio || 1, 2);

    kap.classList.add("harita");
    this.cv = document.createElement("canvas");
    this.cv.className = "harita-cv";
    this.ctx = this.cv.getContext("2d");
    this.katman = document.createElement("div");
    this.katman.className = "harita-isaret";
    this.telif = document.createElement("div");
    this.telif.className = "harita-telif";
    this.telif.innerHTML = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> katkıda bulunanlar';
    this.dugmeler = document.createElement("div");
    this.dugmeler.className = "harita-dugme";
    this.dugmeler.innerHTML = '<button type="button" aria-label="Yakınlaştır" data-d="1">+</button><button type="button" aria-label="Uzaklaştır" data-d="-1">−</button>';
    kap.append(this.cv, this.katman, this.dugmeler, this.telif);
    this.dugmeler.addEventListener("click", (e) => {
      const d = Number(e.target.closest("button")?.dataset.d);
      if (d) this.git({ zoom: this.zoom + d }, 250);
    });
    new ResizeObserver(() => this.boyutla()).observe(kap);
    this.boyutla();
    this.olaylar();
  }

  // ---------- Projeksiyon ----------
  dunya(enlem, boylam, zoom = this.zoom) {
    const S = 256 * 2 ** zoom;
    const sin = Math.sin((enlem * Math.PI) / 180);
    return { x: ((boylam + 180) / 360) * S, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * S };
  }
  ters(x, y, zoom = this.zoom) {
    const S = 256 * 2 ** zoom;
    const n = Math.PI - (2 * Math.PI * y) / S;
    return { enlem: (180 / Math.PI) * Math.atan(Math.sinh(n)), boylam: (x / S) * 360 - 180 };
  }
  ekran(enlem, boylam) {
    const m = this.dunya(this.c.enlem, this.c.boylam);
    const p = this.dunya(enlem, boylam);
    return { x: p.x - m.x + this.w / 2, y: p.y - m.y + this.h / 2 };
  }

  boyutla() {
    this.w = this.kap.clientWidth;
    this.h = this.kap.clientHeight;
    this.cv.width = Math.round(this.w * this.fiyat);
    this.cv.height = Math.round(this.h * this.fiyat);
    this.cv.style.width = this.w + "px";
    this.cv.style.height = this.h + "px";
    this.ciz();
  }

  // ---------- Görünüm ----------
  git({ enlem, boylam, zoom }, ms = 0) {
    const hedef = {
      enlem: enlem ?? this.c.enlem,
      boylam: boylam ?? this.c.boylam,
      zoom: Math.min(this.maxZoom, Math.max(this.minZoom, zoom ?? this.zoom)),
    };
    cancelAnimationFrame(this.anim);
    if (!ms || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.c = { enlem: hedef.enlem, boylam: hedef.boylam };
      this.zoom = hedef.zoom;
      return this.ciz();
    }
    const bas = { ...this.c, zoom: this.zoom };
    const t0 = performance.now();
    const adim = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      this.c = { enlem: bas.enlem + (hedef.enlem - bas.enlem) * e, boylam: bas.boylam + (hedef.boylam - bas.boylam) * e };
      this.zoom = bas.zoom + (hedef.zoom - bas.zoom) * e;
      this.ciz();
      if (k < 1) this.anim = requestAnimationFrame(adim);
    };
    this.anim = requestAnimationFrame(adim);
  }

  /** Noktaları kapsayacak şekilde yaklaş. bosluk: {sol, ust, sag, alt} piksel (örn. soldaki panel kadar sol boşluk). */
  sigdir(noktalar, bosluk = {}, ms = 700) {
    const gecerli = noktalar.filter((p) => Number.isFinite(p.enlem) && Number.isFinite(p.boylam));
    if (!gecerli.length) return;
    const b = { sol: 40, ust: 40, sag: 40, alt: 40, ...bosluk };
    const enlemler = gecerli.map((p) => p.enlem);
    const boylamlar = gecerli.map((p) => p.boylam);
    const [e0, e1] = [Math.min(...enlemler), Math.max(...enlemler)];
    const [b0, b1] = [Math.min(...boylamlar), Math.max(...boylamlar)];
    const uyan = Math.max(100, this.w - b.sol - b.sag);
    const uyanY = Math.max(100, this.h - b.ust - b.alt);
    let z = this.maxZoom;
    for (; z > this.minZoom; z -= 0.25) {
      const a = this.dunya(e1, b0, z);
      const c = this.dunya(e0, b1, z);
      if (c.x - a.x <= uyan && c.y - a.y <= uyanY) break;
    }
    z = Math.min(z, 16.5);
    // Kapsayıcının merkezi ile boşluklu alanın merkezi arasındaki farkı düzelt
    const orta = this.dunya((e0 + e1) / 2, (b0 + b1) / 2, z);
    const kayX = (b.sol - b.sag) / 2;
    const kayY = (b.ust - b.alt) / 2;
    const m = this.ters(orta.x - kayX, orta.y - kayY, z);
    this.git({ enlem: m.enlem, boylam: m.boylam, zoom: z }, ms);
  }

  // ---------- Katmanlar ----------
  /** katman: { cizim(ctx, harita) } veya {cizgi:[...]} */
  katmanEkle(k) {
    this.katmanlar.push(k);
    this.ciz();
    return k;
  }
  katmanSil(k) {
    this.katmanlar = this.katmanlar.filter((x) => x !== k);
    this.ciz();
  }

  isaretciEkle({ enlem, boylam, html, sinif = "", onclick, z = 0, ofset = "taban" }) {
    const kok = document.createElement("div");
    kok.className = "mk";
    kok.style.zIndex = z;
    const ic = document.createElement("div");
    ic.className = `mk-ic mk-${ofset} ${sinif}`;
    ic.innerHTML = html;
    kok.append(ic);
    if (onclick) {
      ic.tabIndex = 0;
      ic.addEventListener("click", (e) => {
        e.stopPropagation();
        onclick(e);
      });
      ic.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onclick(e)));
    }
    kok.addEventListener("pointerdown", (e) => e.stopPropagation());
    kok.addEventListener("dblclick", (e) => e.stopPropagation());
    this.katman.append(kok);
    const m = {
      kok,
      ic,
      enlem,
      boylam,
      konumla: (e, b) => ((m.enlem = e), (m.boylam = b), this.ciz()),
      sil: () => (kok.remove(), this.isaretciler.delete(m), this.acilir?.m === m && this.acilirKapat()),
    };
    this.isaretciler.add(m);
    this.ciz();
    return m;
  }
  isaretcileriTemizle() {
    for (const m of [...this.isaretciler]) m.sil();
  }

  acilirAc(enlem, boylam, html, m) {
    this.acilirKapat();
    const d = document.createElement("div");
    d.className = "acilir";
    d.innerHTML = `<button type="button" class="acilir-x" aria-label="Kapat">×</button>${html}`;
    d.addEventListener("pointerdown", (e) => e.stopPropagation());
    d.addEventListener("wheel", (e) => e.stopPropagation());
    d.querySelector(".acilir-x").onclick = () => this.acilirKapat();
    this.katman.append(d);
    this.acilir = { d, enlem, boylam, m };
    this.ciz();
    return d;
  }
  acilirKapat() {
    this.acilir?.d.remove();
    this.acilir = null;
  }

  // ---------- Çizim ----------
  ciz() {
    if (this.bekleyen) return;
    this.bekleyen = true;
    requestAnimationFrame(() => {
      this.bekleyen = false;
      this.#ciz();
    });
  }

  #ciz() {
    const { ctx, w, h, fiyat } = this;
    ctx.setTransform(fiyat, 0, 0, fiyat, 0, 0);
    const filtreVar = typeof ctx.filter === "string";
    ctx.fillStyle = filtreVar ? "#0d1920" : "#f2efe9";
    ctx.fillRect(0, 0, w, h);

    // Karolar
    const tz = Math.min(18, Math.max(0, Math.floor(this.zoom)));
    const olcek = 2 ** (this.zoom - tz);
    const ts = 256 * olcek;
    const m = this.dunya(this.c.enlem, this.c.boylam, tz);
    const sol = m.x - w / 2 / olcek;
    const ust = m.y - h / 2 / olcek;
    const n = 2 ** tz;
    if (filtreVar) ctx.filter = KOYU_FILTRE;
    for (let ty = Math.floor(ust / 256); ty <= Math.floor((ust + h / olcek) / 256); ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = Math.floor(sol / 256); tx <= Math.floor((sol + w / olcek) / 256); tx++) {
        const img = this.karo(tz, ((tx % n) + n) % n, ty);
        if (img?.complete && img.naturalWidth) ctx.drawImage(img, Math.round((tx * 256 - sol) * olcek), Math.round((ty * 256 - ust) * olcek), Math.ceil(ts), Math.ceil(ts));
      }
    }

    if (filtreVar) ctx.filter = "none";
    else {
      // Filtre desteklenmeyen tarayıcılarda (ör. Safari): rengi çevir, sonra koyu mavi-yeşile boya
      ctx.globalCompositeOperation = "difference";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "color";
      ctx.fillStyle = "#2b6e78";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighten";
      ctx.fillStyle = "#0d1920";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
    }

    for (const k of this.katmanlar) k.cizim?.(ctx, this);

    // HTML işaretçiler ve açılır pencere
    for (const mk of this.isaretciler) {
      const p = this.ekran(mk.enlem, mk.boylam);
      const gorunur = p.x > -80 && p.x < w + 80 && p.y > -80 && p.y < h + 80;
      mk.kok.style.display = gorunur ? "" : "none";
      if (gorunur) mk.kok.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
    if (this.acilir) {
      const p = this.ekran(this.acilir.enlem, this.acilir.boylam);
      this.acilir.d.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
  }

  karo(z, x, y) {
    const k = `${z}/${x}/${y}`;
    let img = this.karolar.get(k);
    if (!img) {
      img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => this.ciz();
      img.src = KARO.replace("{s}", ABC[(x + y) % 4]).replace("{z}", z).replace("{x}", x).replace("{y}", y);
      this.karolar.set(k, img);
      if (this.karolar.size > 400) this.karolar.delete(this.karolar.keys().next().value);
    }
    return img;
  }

  // ---------- Etkileşim ----------
  olaylar() {
    const nokta = new Map();
    let onceki = null;
    let hareket = false;
    this.kap.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".harita-dugme, .harita-telif")) return;
      nokta.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.kap.setPointerCapture(e.pointerId);
      hareket = false;
      onceki = null;
      cancelAnimationFrame(this.anim);
    });
    this.kap.addEventListener("pointermove", (e) => {
      if (!nokta.has(e.pointerId)) return;
      const eski = nokta.get(e.pointerId);
      const yeni = { x: e.clientX, y: e.clientY };
      if (nokta.size === 1) {
        const dx = yeni.x - eski.x;
        const dy = yeni.y - eski.y;
        if (Math.abs(dx) + Math.abs(dy) > 0) hareket = true;
        const m = this.dunya(this.c.enlem, this.c.boylam);
        const t = this.ters(m.x - dx, m.y - dy);
        this.c = { enlem: Math.max(-80, Math.min(80, t.enlem)), boylam: t.boylam };
      } else if (nokta.size === 2) {
        nokta.set(e.pointerId, yeni);
        const [a, b] = [...nokta.values()];
        const uzak = Math.hypot(a.x - b.x, a.y - b.y);
        if (onceki) this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom + Math.log2(uzak / onceki)));
        onceki = uzak;
        hareket = true;
      }
      nokta.set(e.pointerId, yeni);
      this.ciz();
    });
    const bitir = (e) => {
      nokta.delete(e.pointerId);
      onceki = null;
      if (!hareket && !nokta.size && !e.target.closest(".mk, .acilir")) this.acilirKapat();
    };
    this.kap.addEventListener("pointerup", bitir);
    this.kap.addEventListener("pointercancel", bitir);
    this.kap.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.yakinlas(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018), e.clientX, e.clientY);
      },
      { passive: false },
    );
    this.kap.addEventListener("dblclick", (e) => {
      if (e.target.closest(".harita-dugme, .mk, .acilir")) return;
      this.yakinlas(1, e.clientX, e.clientY, 300);
    });
  }

  /** İmlecin altındaki nokta sabit kalacak şekilde yakınlaş. */
  yakinlas(d, cx, cy, ms = 0) {
    const r = this.kap.getBoundingClientRect();
    const px = cx - r.left - this.w / 2;
    const py = cy - r.top - this.h / 2;
    const yz = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom + d));
    if (yz === this.zoom) return;
    const m = this.dunya(this.c.enlem, this.c.boylam);
    const imlec = this.ters(m.x + px, m.y + py);
    const m2 = this.dunya(imlec.enlem, imlec.boylam, yz);
    const yeni = this.ters(m2.x - px, m2.y - py, yz);
    this.git({ enlem: yeni.enlem, boylam: yeni.boylam, zoom: yz }, ms);
  }
}

/** Hazır katmanlar: sabit nokta bulutu (duraklar) ve çizgiler. */
export function noktaKatmani(noktalar, { renk = "rgba(95,214,200,.34)", yaricap = 1.6, enAzZoom = 11 } = {}) {
  return {
    cizim(ctx, h) {
      if (h.zoom < enAzZoom) return;
      const r = yaricap * (0.7 + (h.zoom - enAzZoom) * 0.18);
      ctx.fillStyle = renk;
      const m = h.dunya(h.c.enlem, h.c.boylam);
      const S = 256 * 2 ** h.zoom;
      for (const [enlem, boylam] of noktalar) {
        const x = ((boylam + 180) / 360) * S - m.x + h.w / 2;
        if (x < -4 || x > h.w + 4) continue;
        const sin = Math.sin((enlem * Math.PI) / 180);
        const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * S - m.y + h.h / 2;
        if (y < -4 || y > h.h + 4) continue;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 6.2832);
        ctx.fill();
      }
    },
  };
}

export function cizgiKatmani(cizgiler) {
  // cizgiler: [{noktalar:[{enlem,boylam}], renk, kalinlik, duraklar:[{enlem,boylam}]}]
  return {
    cizgiler,
    cizim(ctx, h) {
      for (const c of this.cizgiler) {
        if (c.noktalar.length < 2) continue;
        ctx.lineJoin = ctx.lineCap = "round";
        const yol = new Path2D();
        c.noktalar.forEach((p, i) => {
          const s = h.ekran(p.enlem, p.boylam);
          i ? yol.lineTo(s.x, s.y) : yol.moveTo(s.x, s.y);
        });
        ctx.strokeStyle = "rgba(8,16,21,.92)";
        ctx.lineWidth = (c.kalinlik ?? 5) + 3.5;
        ctx.stroke(yol);
        ctx.strokeStyle = c.renk;
        ctx.lineWidth = c.kalinlik ?? 5;
        ctx.stroke(yol);
        if (h.zoom >= 12.3) {
          ctx.fillStyle = "#0d1920";
          ctx.strokeStyle = c.renk;
          ctx.lineWidth = 2;
          for (const p of c.noktalar) {
            const s = h.ekran(p.enlem, p.boylam);
            if (s.x < -6 || s.x > h.w + 6 || s.y < -6 || s.y > h.h + 6) continue;
            ctx.beginPath();
            ctx.arc(s.x, s.y, 3.2, 0, 6.2832);
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    },
  };
}
