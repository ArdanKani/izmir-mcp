// İzmir Canlı: MCP sunucusunun web arayüzü. Hiçbir yapay zekâ modeli çağırmaz; /api/* uç noktaları
// MCP araçlarıyla aynı veri katmanını (önbellek, yeniden deneme, bayat veri uyarısı) kullanır.

import { Harita, cizgiKatmani, noktaKatmani } from "./map.js";
import { ORNEKLER, komutAnla } from "./komut.js";
import { hakKullan, hakYazisi, proAyarla, proGoster, proMu } from "./pro.js";
import { ilgiOku, oner, sorulariGoster } from "./ilgi.js";
import { bildirimKur, izleniyorMu, otobusIzle, vapurHatirlat } from "./bildirim.js";
import { API, OSM_TELIF, kutuDegeri, kutuyaYaz, oneriBagla, oneriKodu, satirHtml, yerAra, yerGoster } from "./oneri.js";

const $ = (s, k = document) => k.querySelector(s);
const $$ = (s, k = document) => [...k.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const yas = (sn) => (sn < 90 ? `${sn} sn` : `${Math.round(sn / 60)} dk`);
const baslik = (t) => String(t ?? "").toLocaleLowerCase("tr").replace(/(^|[\s(-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("tr"));
const mesafeYaz = (m) => (m == null ? "" : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);

const IKON = {
  ara: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
  hedef: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>',
  yenile: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/></svg>',
  bus: '<svg viewBox="0 0 24 24"><path d="M5 17V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v10M5 12h14M5 17h14M7 17v2.5M17 17v2.5"/></svg>',
  arti: '<svg viewBox="0 0 24 24"><path d="M12 6.5v11M6.5 12h11"/></svg>',
  yol: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  degis: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 4v16M7 4 3.5 7.5M7 4l3.5 3.5M17 20V4M17 20l-3.5-3.5M17 20l3.5-3.5"/></svg>',
};
const ARAC = { rota: "ulasim_rota", otobus: "otobus_konumlari", eczane: "nobetci_eczaneler", hava: "hava_kalitesi + hava_durumu", etkinlik: "kultur_sanat_etkinlikleri", durak: "durak_ara", yaklasan: "duraga_yaklasan_otobusler" };
const YON_RENK = ["#5FD6C8", "#B79CFF"];
const TUR_RENK = { otobus: "#5FD6C8", metro: "#F2985B", izban: "#B79CFF", tramvay: "#4FD39A", vapur: "#6FB1FF" };
const TUR_SIMGE = { otobus: "🚌", metro: "🚇", izban: "🚆", tramvay: "🚊", vapur: "⛴️" };

// ---------- API ----------
bildirimKur((yol, params) => api(yol, params));

// ---------- Bildirim zilleri (Pro) ----------
const ZIL = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg>';
const zilHtml = (anahtar, veri, etiket) =>
  `<button type="button" class="zil" data-anahtar="${esc(anahtar)}" data-zil='${esc(JSON.stringify(veri))}' aria-pressed="${izleniyorMu(anahtar)}" title="${esc(etiket)}" aria-label="${esc(etiket)}">${ZIL}</button>`;
document.addEventListener("click", (e) => {
  const b = e.target.closest(".zil");
  if (!b) return;
  e.stopPropagation();
  if (!proMu() && !izleniyorMu(b.dataset.anahtar)) return proGoster();
  const v = JSON.parse(b.dataset.zil);
  v.tur === "vapur" ? vapurHatirlat(v) : otobusIzle(v);
});
addEventListener("bildirim-degisti", () => $$(".zil").forEach((b) => b.setAttribute("aria-pressed", izleniyorMu(b.dataset.anahtar))));

async function api(yol, params = {}, secenek = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
  const url = `/api/${yol}${qs ? "?" + qs : ""}`;
  const t = performance.now();
  try {
    const r = await fetch(API + url, { cache: "no-store", ...secenek });
    const j = await r.json();
    j._url = url;
    j._ms = Math.round(performance.now() - t);
    if (j.saat) $("#saat").textContent = j.saat;
    return j;
  } catch {
    return { ok: false, ag: true, hata: API ? "Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene." : "Arayüz sunucusuna ulaşılamadı. Terminalde npm run web çalışıyor mu?", _url: url };
  }
}

// ---------- Harita ----------
const harita = new Harita($("#harita"), { enlem: 38.4237, boylam: 27.1428, zoom: 11.2 });
let duraklarKatmani = null;
let katmanlar = [];
let isaretciler = [];
const katmanEkle = (k) => (katmanlar.push(k), harita.katmanEkle(k), k);
const isaretciEkle = (o) => {
  const m = harita.isaretciEkle(o);
  isaretciler.push(m);
  return m;
};
function haritayiTemizle() {
  for (const k of katmanlar) harita.katmanSil(k);
  for (const m of isaretciler) (cancelAnimationFrame(m.anim), m.sil());
  katmanlar = [];
  isaretciler = [];
  harita.acilirKapat();
}
const mobil = () => matchMedia("(max-width: 760px)").matches;
const panelAcik = () => !$("#panel").classList.contains("kapali");
function bosluk() {
  const ust = (innerWidth <= 760 ? 124 : innerWidth <= 1380 ? 130 : 76) + 24;
  if (mobil()) return { sol: 30, sag: 30, ust, alt: (panelAcik() ? Math.round(innerHeight * 0.64) : 176) + 20 };
  return { sol: (panelAcik() ? 410 + 16 : 0) + 44, sag: 70, ust, alt: 168 + 20 };
}
const izmirGenel = () => harita.sigdir([{ enlem: 38.55, boylam: 26.95 }, { enlem: 38.3, boylam: 27.3 }], bosluk(), 600);
function ortala(enlem, boylam, zoom = 15) {
  const b = bosluk();
  const p = harita.dunya(enlem, boylam, zoom);
  const m = harita.ters(p.x - (b.sol - b.sag) / 2, p.y - (b.ust - b.alt) / 2, zoom);
  harita.git({ enlem: m.enlem, boylam: m.boylam, zoom }, 650);
}
function tasi(m, e1, b1, ms = 1400) {
  const [e0, b0] = [m.enlem, m.boylam];
  const t0 = performance.now();
  cancelAnimationFrame(m.anim);
  const adim = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    m.konumla(e0 + (e1 - e0) * k, b0 + (b1 - b0) * k);
    if (k < 1) m.anim = requestAnimationFrame(adim);
  };
  m.anim = requestAnimationFrame(adim);
}

// ---------- Ortak parçalar ----------
const gorunum = $("#gorunum");
const D = { otobus: { hat: "35" }, eczane: { yer: "Alsancak" }, hava: { yer: "Alsancak" }, etkinlik: { kategori: "", gun: 7 }, durak: { ad: "" } };
let ozet = null;
let aktif = null;
let zamanlayici = null;
let istek = 0; // eski cevapların yeni görünümü ezmesini önler

function iskelet(n = 3) {
  return Array.from({ length: n }, () => '<div class="iskelet"></div>').join("");
}
function hataKarti(j) {
  return `<div class="durum"><h3>${esc(j.kaynakAdi ? `${j.kaynakAdi} şu an yanıt vermiyor` : "Bir sorun oluştu")}</h3><p>${esc(j.hata)}</p>${
    j.kaynak ? '<p class="kucuk-yazi soluk">Tahmini veri göstermiyoruz; bunun yerine durumu açıkça söylüyoruz. Servis düzelince tekrar dene.</p>' : ""
  }<button class="dugme kucuk" data-tekrar>${IKON.yenile}Tekrar dene</button></div>`;
}
function bayatKarti(j) {
  const b = (j.kaynaklar ?? []).filter((k) => k.durum === "bayat");
  if (!b.length) return "";
  return `<div class="durum bayat"><h3>Canlı servis yanıt vermiyor</h3><p>${b.map((k) => `${esc(k.ad)}: ${yas(k.yasSn)} önce alınmış son gerçek veri gösteriliyor.`).join("<br>")}</p><p class="kucuk-yazi soluk">Önbellek sayesinde sayfa boş kalmıyor; ama bu veri güncel olmayabilir.</p></div>`;
}
/** Özet kartlardaki durum rozeti: yalnızca bütün kaynaklar canlıysa "canlı" der. */
function durumRozeti(kaynaklar = [], canliMetin, tahminMetin = "tahmini") {
  const bayat = kaynaklar.filter((k) => k.durum === "bayat");
  const hata = kaynaklar.some((k) => k.durum === "hata");
  const [nokta, metin] = hata
    ? ['<span class="nokta hata"></span>', tahminMetin]
    : bayat.length
      ? ['<span class="nokta bayat"></span>', `önbellek · ${yas(Math.max(...bayat.map((k) => k.yasSn ?? 0)))} önce`]
      : ['<span class="canli-nokta"></span>', canliMetin];
  return `<span class="rozet" style="background:rgba(255,255,255,.14);color:#fff">${nokta}${metin}</span>`;
}
function kismiHataKarti(j) {
  const h = (j.kaynaklar ?? []).filter((k) => k.durum === "hata");
  if (!h.length || !j.ok) return "";
  return `<div class="durum"><h3>Bazı veriler gelmedi</h3><p>${h.map((k) => `${esc(k.ad)} yanıt vermiyor${k.not ? ` (${esc(k.not)})` : ""}.`).join("<br>")} Bu bölümler gösterilmiyor.</p></div>`;
}
function iz(j, arac) {
  const kutu = $("#iz");
  const json = j._url ? `<a href="${esc(j._url)}" target="_blank" rel="noopener">JSON ↗</a>` : "";
  if (!j.ok) {
    kutu.innerHTML = `<span class="iz-et">Nereden geldi?</span><div class="iz-satir"><code>${esc(arac)}</code><span class="rozet hata">hata</span><span class="soluk">${esc(j.kaynakAdi ?? "sunucu")}</span>${json}</div>`;
    return;
  }
  const kaynaklar = (j.kaynaklar ?? [])
    .map((k) => {
      const sinif = k.durum === "canli" ? "petrol" : k.durum === "bayat" ? "uyari" : "hata";
      const metin = k.durum === "canli" ? "canlı" : k.durum === "bayat" ? `önbellek · ${yas(k.yasSn)} önce` : "yanıt yok";
      return `<span class="rozet ${sinif}"><span class="nokta ${k.durum === "canli" ? "" : k.durum === "bayat" ? "bayat" : "hata"}"></span>${esc(k.ad)} · ${metin}</span>`;
    })
    .join("");
  kutu.innerHTML = `<span class="iz-et">Nereden geldi?</span><div class="iz-satir"><code>${esc(j.arac ?? arac)}</code><span class="soluk">${j.sureMs ?? j._ms} ms</span>${
    kaynaklar || '<span class="rozet petrol">sunucuya gömülü veri</span>'
  }${json}</div>`;
}
/**
 * Yer adı bulunamadığında: uydurmak yerine yer aramasından seçenek sun ("Bunu mu demek istediniz?").
 * Seçenek de yoksa her zamanki hata kartı.
 */
async function bunuMu(j, sorgu, secince) {
  const kutu = sonucKutusu();
  const beklenen = istek;
  kutu.innerHTML = iskelet(2);
  let r = { oneriler: [], osmVar: false };
  try {
    r = await yerAra(sorgu);
  } catch {
    /* öneri servisine ulaşılamazsa düz hata kartı */
  }
  if (beklenen !== istek) return;
  if (!r.oneriler.length) {
    kutu.innerHTML = hataKarti(j);
    return;
  }
  const liste = r.oneriler.slice(0, 6);
  kutu.innerHTML = `<div class="durum bos"><h3>"${esc(sorgu)}" tam olarak bulunamadı</h3><p>Bunu mu demek istediniz?</p><div class="bunu-mu">${liste.map((o, i) => satirHtml(o, i)).join("")}</div>${r.osmVar ? OSM_TELIF : ""}</div>`;
  $$(".bunu-mu .oneri-satir", kutu).forEach((b) => b.addEventListener("click", () => secince(oneriKodu(liste[Number(b.dataset.i)]), liste[Number(b.dataset.i)])));
}
function durKur(zaman, fonk) {
  clearInterval(zamanlayici);
  zamanlayici = setInterval(() => !document.hidden && fonk(), zaman);
}
function konumAl() {
  return new Promise((coz, red) => {
    if (!navigator.geolocation) return red(new Error("Tarayıcı konum desteklemiyor."));
    navigator.geolocation.getCurrentPosition(
      (p) => coz({ enlem: p.coords.latitude, boylam: p.coords.longitude }),
      () => red(new Error("Konum izni verilmedi veya alınamadı.")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}
let benIsaret = null;
function benGoster(k) {
  benIsaret?.sil();
  benIsaret = isaretciEkle({ enlem: k.enlem, boylam: k.boylam, html: '<div class="ben"></div>', ofset: "orta", z: 1 });
}
function sonucKutusu() {
  return $("#sonuc");
}
function tekrarBagla(fonk) {
  $("[data-tekrar]", gorunum)?.addEventListener("click", fonk);
}

// ---------- Sekmeler ----------
const SEKMELER = {};
const BASLIK = { otobus: "Otobüs", rota: "Rota", eczane: "Nöbetçi eczane", hava: "Hava kalitesi", etkinlik: "Etkinlik", durak: "Durak" };
function panelAc(ad) {
  $("#panel").classList.remove("kapali");
  $("#panelBaslik").textContent = BASLIK[ad] ?? "Ayrıntılar";
}
function panelKapat() {
  $("#panel").classList.add("kapali");
  $("#panel").classList.remove("genis");
  clearInterval(zamanlayici);
  istek++;
  aktif = null;
  haritayiTemizle();
  for (const b of $$(".sekmeler button")) b.setAttribute("aria-selected", "false");
  for (const b of $$(".ozet-cam")) b.setAttribute("aria-pressed", "false");
  izmirGenel();
}
function sekmeAc(ad) {
  clearInterval(zamanlayici);
  istek++;
  haritayiTemizle();
  benIsaret = null;
  aktif = ad;
  for (const b of $$(".sekmeler button")) b.setAttribute("aria-selected", String(b.dataset.sekme === ad));
  for (const b of $$(".ozet-cam")) b.setAttribute("aria-pressed", String(b.dataset.sekme === ad));
  panelAc(ad);
  $("#panel").classList.toggle("genis", ad === "etkinlik");
  gorunum.scrollTop = 0;
  SEKMELER[ad].ac();
}
$$(".sekmeler button, .ozet-cam").forEach((b) => b.addEventListener("click", () => (aktif === b.dataset.sekme && b.classList.contains("ozet-cam") ? panelKapat() : sekmeAc(b.dataset.sekme))));

// ===================== OTOBÜS =====================
SEKMELER.otobus = {
  ac() {
    const d = D.otobus;
    const varOlan = new Set((ozet?.hatlar ?? []).map((h) => h.hatNo));
    const cipler = ["35", "202", "5", "90", "301"].filter((h) => !ozet || varOlan.has(h));
    gorunum.innerHTML = `
      <form class="arama" id="form"><div class="alan">${IKON.ara}<input type="search" id="hat" list="hatListe" inputmode="numeric" autocomplete="off" placeholder="Hat numarası, ör. 35" value="${esc(d.hat)}" aria-label="Hat numarası"></div><button class="dugme">Göster</button></form>
      <datalist id="hatListe">${(ozet?.hatlar ?? []).map((h) => `<option value="${esc(h.hatNo)}">${esc(h.ad)}</option>`).join("")}</datalist>
      <div class="cipler" aria-label="Sık kullanılan hatlar">${cipler.map((h) => `<button type="button" class="cip hat" data-hat="${h}" aria-pressed="${h === d.hat}">${h}</button>`).join("")}</div>
      <div id="sonuc"></div>`;
    $("#form").addEventListener("submit", (e) => (e.preventDefault(), this.yukle($("#hat").value.trim())));
    $$(".cip", gorunum).forEach((c) => c.addEventListener("click", () => ((d.hat = c.dataset.hat), $("#hat").value = d.hat, this.yukle(d.hat))));
    this.yukle(d.hat);
  },
  async yukle(hat, { yenile = false } = {}) {
    const d = D.otobus;
    const no = ++istek;
    d.hat = hat;
    $$(".cip", gorunum).forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.hat === hat)));
    if (!yenile) sonucKutusu().innerHTML = iskelet(3);
    const j = await api("otobus", { hat });
    if (no !== istek || aktif !== "otobus") return;
    iz(j, ARAC.otobus);
    if (!j.ok) {
      sonucKutusu().innerHTML = hataKarti(j);
      tekrarBagla(() => this.yukle(hat));
      return;
    }
    this.goster(j, yenile);
    durKur(15000, () => this.yukle(hat, { yenile: true }));
  },
  goster(j, yenile) {
    const d = D.otobus;
    const renk = (yon) => YON_RENK[Number(yon) % 2] ?? YON_RENK[0];
    const yonAd = (yon) => `Yön ${yon} · ${j.guzergah.find((g) => g.yon === yon)?.ad ?? "?"}`;
    const ayri = [...new Set(j.guzergah.map((g) => g.yon))];
    // Harita: güzergâh çizgileri
    if (!d.cizgi || d.cizgiHat !== j.hat || !yenile) {
      haritayiTemizle();
      d.markalar = new Map();
      d.cizgi = katmanEkle(cizgiKatmani(j.guzergah.map((g) => ({ noktalar: g.duraklar, renk: renk(g.yon), kalinlik: 5 }))));
      d.cizgiHat = j.hat;
    }
    // Harita: otobüsler (yenilemede yumuşak hareket)
    const gelen = new Set(j.otobusler.map((o) => o.id));
    for (const [id, m] of d.markalar) if (!gelen.has(id)) (cancelAnimationFrame(m.anim), m.sil(), d.markalar.delete(id));
    for (const o of j.otobusler) {
      const m = d.markalar.get(o.id);
      if (m) {
        m.veri = o;
        tasi(m, o.enlem, o.boylam);
      } else {
        const yeni = isaretciEkle({
          enlem: o.enlem,
          boylam: o.boylam,
          html: `<div class="bus ${d.sec === o.id ? "sec" : ""}" style="--c:${renk(o.yon)}">${IKON.bus}<span>${esc(j.hat)}</span></div>`,
          ofset: "orta",
          z: 5,
          onclick: () => this.sec(yeni.veri.id, j.hat),
        });
        yeni.veri = o;
        d.markalar.set(o.id, yeni);
      }
    }
    if (!yenile) {
      const noktalar = [...j.otobusler, ...j.guzergah.flatMap((g) => g.duraklar)];
      if (noktalar.length) harita.sigdir(noktalar, bosluk());
    }
    // Panel
    const bayat = bayatKarti(j);
    const lejant = ayri.map((y) => `<span class="rozet" style="color:${renk(y)};background:${renk(y)}1a"><span class="nokta" style="background:${renk(y)}"></span>${esc(yonAd(y))}</span>`).join("");
    const liste = j.otobusler.length
      ? j.otobusler
          .map(
            (o) => `<div class="kart tikla ${d.sec === o.id ? "sec" : ""}" data-id="${o.id}"><div class="satir"><span class="hat-no" style="background:${renk(o.yon)}">${esc(j.hat)}</span><div><h3>Otobüs ${o.id}</h3><div class="kucuk-yazi soluk">${o.yakinDurak ? `En yakın durak: ${esc(o.yakinDurak)} · ${mesafeYaz(o.yakinMesafe)}` : "Konum alındı"}</div></div><span class="bosluk"></span><span class="rozet">${esc(yonAd(o.yon))}</span></div></div>`,
          )
          .join("")
      : `<div class="durum bos"><h3>Şu an seferde otobüs görünmüyor</h3><p>Gece saatlerinde veya hat bugün çalışmıyorsa liste boş olabilir. Başka bir hat dene.</p></div>`;
    sonucKutusu().innerHTML = `${bayat}
      <div class="kart ozet-kart"><div class="satir"><div><div class="buyuk">${j.otobusler.length}</div><div class="et">seferde otobüs</div></div><span class="bosluk"></span>${durumRozeti(j.kaynaklar, "canlı · 15 sn'de bir yenilenir")}</div><div class="ad">${esc(j.hat)} · ${esc(j.hatAdi ?? "Hat bilgisi gömülü listede yok")}</div></div>
      ${lejant ? `<div class="cipler">${lejant}</div>` : ""}
      <div class="bolum-baslik">Otobüsler</div><div class="liste" id="otoListe">${liste}</div>`;
    $$("#otoListe .kart", gorunum).forEach((k) => k.addEventListener("click", () => this.sec(Number(k.dataset.id), j.hat)));
    this.son = j;
  },
  sec(id, hat) {
    const d = D.otobus;
    d.sec = id;
    const m = d.markalar?.get(id);
    if (!m) return;
    const o = m.veri;
    for (const [k, mk] of d.markalar) $(".bus", mk.ic)?.classList.toggle("sec", k === id);
    $$("#otoListe .kart", gorunum).forEach((k) => k.classList.toggle("sec", Number(k.dataset.id) === id));
    harita.acilirAc(o.enlem, o.boylam, `<b>${esc(hat)} · Otobüs ${o.id}</b><small>${esc(this.son?.guzergah.find((g) => g.yon === o.yon)?.ad ?? "")}</small>${o.yakinDurak ? `<small>En yakın durak: ${esc(o.yakinDurak)} (${mesafeYaz(o.yakinMesafe)})</small>` : ""}`, m);
    harita.git({ enlem: o.enlem, boylam: o.boylam, zoom: Math.max(harita.zoom, 14) }, 500);
  },
  yenile() {
    this.yukle(D.otobus.hat, { yenile: true });
  },
};

// ===================== ECZANE =====================
SEKMELER.eczane = {
  ac() {
    const d = D.eczane;
    gorunum.innerHTML = `
      <form class="arama" id="form"><div class="alan">${IKON.ara}<input type="search" id="yer" autocomplete="off" placeholder="Semt, durak veya yer, ör. Bornova" aria-label="Semt"></div><button class="dugme">Bul</button></form>
      <div class="cipler">${["Alsancak", "Konak", "Bornova", "Karşıyaka", "Buca", "Çiğli"].map((y) => `<button type="button" class="cip" data-yer="${y}" aria-pressed="${!d.konumAdi && y === d.yer}">${y}</button>`).join("")}<button type="button" class="cip" id="konumum" aria-pressed="${!!d.konumAdi}">📍 Konumum</button></div>
      <div id="sonuc"></div>`;
    if (!d.konumAdi) kutuyaYaz($("#yer"), d.yer);
    oneriBagla($("#yer"), { secince: (kod) => this.yukle({ yer: kod }) });
    $("#form").addEventListener("submit", (e) => (e.preventDefault(), this.yukle({ yer: kutuDegeri($("#yer")) })));
    $$(".cip[data-yer]", gorunum).forEach((c) => c.addEventListener("click", () => this.yukle({ yer: c.dataset.yer })));
    $("#konumum").addEventListener("click", async () => {
      try {
        const k = await konumAl();
        this.yukle({ konum: k });
      } catch (e) {
        sonucKutusu().innerHTML = `<div class="durum bos"><h3>Konum alınamadı</h3><p>${esc(e.message)} Semt adı yazarak da arayabilirsin.</p></div>`;
      }
    });
    this.yukle(d.konum ? { konum: d.konum } : { yer: d.yer || "Alsancak" });
  },
  async yukle({ yer, konum }) {
    const d = D.eczane;
    const no = ++istek;
    d.konum = konum ?? null;
    d.konumAdi = !!konum;
    if (yer) d.yer = yer;
    $$(".cip", gorunum).forEach((c) => c.setAttribute("aria-pressed", String(konum ? c.id === "konumum" : c.dataset.yer === yer)));
    sonucKutusu().innerHTML = iskelet(4);
    const j = await api("eczane", konum ? { enlem: konum.enlem, boylam: konum.boylam, adet: 8 } : { yer, adet: 8 });
    if (no !== istek || aktif !== "eczane") return;
    iz(j, ARAC.eczane);
    haritayiTemizle();
    if (!j.ok && yer && /bulunamad/.test(j.hata ?? "")) return bunuMu(j, yerGoster(yer), (kod) => (kutuyaYaz($("#yer"), kod), this.yukle({ yer: kod })));
    if (!j.ok) {
      sonucKutusu().innerHTML = hataKarti(j);
      tekrarBagla(() => this.yukle({ yer, konum }));
      return;
    }
    d.son = j;
    if (konum) benGoster(konum);
    j.konum && !konum && isaretciEkle({ enlem: j.konum.enlem, boylam: j.konum.boylam, html: '<div class="ben"></div>', ofset: "orta", z: 1 });
    const pinler = j.eczaneler.map((e, i) =>
      e.enlem == null
        ? null
        : isaretciEkle({
            enlem: e.enlem,
            boylam: e.boylam,
            html: `<div class="pin"><span>${i + 1}</span></div>`,
            z: 5,
            onclick: () => this.sec(i),
          }),
    );
    d.pinler = pinler;
    harita.sigdir([...(j.konum ? [j.konum] : []), ...j.eczaneler.filter((e) => e.enlem != null)], bosluk());
    sonucKutusu().innerHTML = `${bayatKarti(j)}
      <div class="kart ozet-kart"><div class="buyuk">${j.toplam}</div><div class="et">nöbetçi eczane bugün İzmir'de</div><div class="ad">${esc(j.yer ?? "")} çevresinde en yakın ${j.eczaneler.length}</div></div>
      <div class="liste" id="ecListe">${j.eczaneler
        .map(
          (e, i) => `<div class="kart tikla" data-i="${i}"><div class="satir"><span class="hat-no" style="min-width:34px">${i + 1}</span><div><h3>${esc(e.ad)}</h3><div class="kucuk-yazi soluk">${esc(e.adres)}${e.bolge ? ` · ${esc(e.bolge)}` : ""}</div></div><span class="bosluk"></span>${e.mesafe != null ? `<span class="mesafe">${mesafeYaz(e.mesafe)}</span>` : ""}</div>
          <div class="satir" style="margin-top:9px;gap:14px"><a class="tel" href="tel:${esc(e.telefon.replace(/\s/g, ""))}">📞 ${esc(e.telefon)}</a><span class="bosluk"></span>${e.enlem != null ? `<button type="button" class="dugme kucuk" data-yol="${i}">${IKON.yol}Yol tarifi</button>` : ""}</div></div>`,
        )
        .join("")}</div>
      <p class="kucuk-yazi soluk">Mesafeler kuş uçuşudur. Gitmeden önce telefonla teyit etmek iyi olur. Nöbet sabah 08:00'den ertesi sabah 08:00'e kadardır.</p>`;
    $$("#ecListe .kart", gorunum).forEach((k) =>
      k.addEventListener("click", (e) => {
        if (!e.target.closest("a, button")) this.sec(Number(k.dataset.i));
      }),
    );
    // Yol tarifi uygulamanın içinde: Rota sekmesi, B = eczane. Başlangıç: konum kullanıldıysa konum, yoksa aranan semt.
    $$("[data-yol]", gorunum).forEach((b) =>
      b.addEventListener("click", () => {
        const e = j.eczaneler[Number(b.dataset.yol)];
        Object.assign(D.rota, {
          nereden: d.konum ? "" : (j.yer ?? d.yer ?? ""),
          neredenKonum: d.konum ? { enlem: d.konum.enlem, boylam: d.konum.boylam } : null,
          nereye: `${e.ad} @ ${e.enlem},${e.boylam}`,
          // Yakınsa yürüme, değilse toplu taşıma; üstteki düğmelerle araba da seçilebilir
          mod: e.mesafe != null && e.mesafe <= 1200 ? "yuru" : "toplu",
          hava: false,
        });
        sekmeAc("rota");
      }),
    );
  },
  sec(i) {
    const d = D.eczane;
    const e = d.son.eczaneler[i];
    $$("#ecListe .kart", gorunum).forEach((k) => k.classList.toggle("sec", Number(k.dataset.i) === i));
    d.pinler.forEach((m, k) => m && $(".pin", m.ic)?.classList.toggle("sec", k === i));
    if (e.enlem == null) return;
    harita.acilirAc(e.enlem, e.boylam, `<b>${esc(e.ad)}</b><small>${esc(e.adres)}</small><small>📞 <a href="tel:${esc(e.telefon.replace(/\s/g, ""))}">${esc(e.telefon)}</a>${e.mesafe != null ? ` · ${mesafeYaz(e.mesafe)}` : ""}</small>`, d.pinler[i]);
    harita.git({ enlem: e.enlem, boylam: e.boylam, zoom: Math.max(harita.zoom, 14.5) }, 450);
  },
  yenile() {
    const d = D.eczane;
    this.yukle(d.konum ? { konum: d.konum } : { yer: d.yer });
  },
};

// ===================== HAVA =====================
const aqiRenk = (a) => (a == null ? "#8fa8af" : a <= 20 ? "#4FD39A" : a <= 40 ? "#9BD94F" : a <= 60 ? "#F2C94C" : a <= 80 ? "#F2985B" : a <= 100 ? "#FF7A6B" : "#C86BD6");
SEKMELER.hava = {
  ac() {
    const d = D.hava;
    gorunum.innerHTML = `
      <form class="arama" id="form"><div class="alan">${IKON.ara}<input type="search" id="yer" autocomplete="off" placeholder="Semt veya yer, ör. Bornova" aria-label="Semt"></div><button class="dugme">Göster</button></form>
      <div class="cipler">${["Alsancak", "Bornova", "Karşıyaka", "Buca", "Çiğli", "Güzelbahçe"].map((y) => `<button type="button" class="cip" data-yer="${y}" aria-pressed="${!d.konumAdi && y === d.yer}">${y}</button>`).join("")}<button type="button" class="cip" id="konumum" aria-pressed="${!!d.konumAdi}">📍 Konumum</button></div>
      <div id="sonuc"></div>`;
    if (!d.konumAdi) kutuyaYaz($("#yer"), d.yer);
    oneriBagla($("#yer"), { secince: (kod) => this.yukle({ yer: kod }) });
    $("#form").addEventListener("submit", (e) => (e.preventDefault(), this.yukle({ yer: kutuDegeri($("#yer")) })));
    $$(".cip[data-yer]", gorunum).forEach((c) => c.addEventListener("click", () => this.yukle({ yer: c.dataset.yer })));
    $("#konumum").addEventListener("click", async () => {
      try {
        this.yukle({ konum: await konumAl() });
      } catch (e) {
        sonucKutusu().innerHTML = `<div class="durum bos"><h3>Konum alınamadı</h3><p>${esc(e.message)} Semt adı yazarak da bakabilirsin.</p></div>`;
      }
    });
    this.yukle(d.konum ? { konum: d.konum } : { yer: d.yer || "Alsancak" });
  },
  async yukle({ yer, konum }, { yenile = false } = {}) {
    const d = D.hava;
    const no = ++istek;
    d.konum = konum ?? null;
    d.konumAdi = !!konum;
    if (yer) d.yer = yer;
    $$(".cip", gorunum).forEach((c) => c.setAttribute("aria-pressed", String(konum ? c.id === "konumum" : c.dataset.yer === yer)));
    if (!yenile) sonucKutusu().innerHTML = iskelet(4);
    const j = await api("hava", konum ? { enlem: konum.enlem, boylam: konum.boylam } : { yer });
    if (no !== istek || aktif !== "hava") return;
    iz(j, ARAC.hava);
    if (!j.ok && yer && /bulunamad/.test(j.hata ?? "")) return (haritayiTemizle(), bunuMu(j, yerGoster(yer), (kod) => (kutuyaYaz($("#yer"), kod), this.yukle({ yer: kod }))));
    if (!j.ok) {
      haritayiTemizle();
      sonucKutusu().innerHTML = hataKarti(j);
      tekrarBagla(() => this.yukle({ yer, konum }));
      return;
    }
    d.son = j;
    d.sec = j.yakinIstasyon;
    haritayiTemizle();
    if (konum) benGoster(konum);
    d.isaretler = new Map();
    for (const s of j.istasyonlar) {
      const m = isaretciEkle({
        enlem: s.enlem,
        boylam: s.boylam,
        html: `<div class="aqi ${s.ad === d.sec ? "sec" : ""}" style="--c:${aqiRenk(s.aqi)}">${s.aqi ?? "–"}<span class="aqi-ad">${esc(s.ad)}</span></div>`,
        ofset: "orta",
        z: 5,
        onclick: () => this.sec(s.ad),
      });
      d.isaretler.set(s.ad, m);
    }
    harita.sigdir(j.istasyonlar.filter((s) => s.mesafe < 40000), bosluk());
    this.ciz();
    durKur(5 * 60_000, () => this.yukle({ yer, konum }, { yenile: true }));
  },
  ciz() {
    const d = D.hava;
    const j = d.son;
    const s = j.istasyonlar.find((x) => x.ad === d.sec) ?? j.istasyonlar[0];
    const h = j.havaDurumu;
    const o = j.oneri;
    const sirali = [...j.istasyonlar].sort((a, b) => a.mesafe - b.mesafe);
    const deger = (e, ad, birim = "µg/m³") => `<div><div class="kucuk-yazi soluk">${ad}</div><b style="font:700 16px var(--ba)">${e ?? "–"}</b> <span class="kucuk-yazi soluk">${e != null ? birim : ""}</span></div>`;
    sonucKutusu().innerHTML = `${bayatKarti(j)}${kismiHataKarti(j)}
      ${
        h
          ? `<div class="kart ozet-kart"><div class="hava-ust"><div class="derece">${Math.round(h.derece)}°</div><div><div style="font:600 16px var(--ba);text-transform:capitalize">${esc(h.aciklama)}</div><div class="et">Hissedilen ${Math.round(h.hissedilen)}° · rüzgâr ${Math.round(h.ruzgar)} km/sa · nem %${h.nem}</div></div></div><div class="ad">${h.yedek ? "Günün kalanı" : "Bugün"} ${Math.round(h.enDusuk)}° – ${Math.round(h.enYuksek)}° · ${esc(h.yagisYazi ?? `yağış ihtimali %${h.yagisOlasiligi}`)} · ${esc(j.konum.ad)}${h.yedek ? " · MET Norway" : ""}</div></div>`
          : ""
      }
      ${o ? `<div class="oneri ${o.seviye}"><h3>${esc(o.baslik)}</h3><p>${esc(o.metin)}</p></div>` : ""}
      <div class="kart"><div class="satir"><div style="width:58px;height:58px;border-radius:50%;background:${aqiRenk(s.aqi)};color:#fff;display:grid;place-items:center;font:700 22px var(--ba)">${s.aqi ?? "–"}</div><div><h3>${esc(s.ad)} istasyonu</h3><div class="kucuk-yazi soluk">Avrupa hava kalitesi indeksi: <b>${esc(s.yorum ?? "veri yok")}</b> · ${mesafeYaz(s.mesafe)} uzakta</div></div></div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:11px">${deger(s.pm25, "PM2.5")}${deger(s.pm10, "PM10 (model)")}${deger(s.no2, "NO₂")}${deger(s.o3, "O₃")}</div>
        ${s.resmiPm10 != null ? `<div class="kucuk-yazi" style="margin-top:9px"><span class="rozet petrol">Resmî ölçüm</span> İzmir BB istasyonu günlük PM10: <b>${s.resmiPm10} µg/m³</b>${s.resmiPm10 > 50 ? " (günlük sınır 50'nin üstünde)" : ""}</div>` : ""}</div>
      <div class="bolum-baslik">Tüm istasyonlar</div>
      <div class="liste" id="istListe">${sirali
        .map(
          (x) => `<div class="kart tikla ${x.ad === s.ad ? "sec" : ""}" data-ad="${esc(x.ad)}" style="padding:10px 14px"><div class="satir"><b style="font:600 13.5px var(--ba);min-width:92px">${esc(x.ad)}</b><div class="bosluk"><div class="bar"><i style="width:${Math.min(100, x.aqi ?? 0)}%;--c:${aqiRenk(x.aqi)}"></i></div></div><span class="mesafe" style="background:${aqiRenk(x.aqi)}22;color:${aqiRenk(x.aqi)}">${x.aqi ?? "–"}</span></div></div>`,
        )
        .join("")}</div>
      <p class="kucuk-yazi soluk">0-20 iyi · 20-40 makul · 40-60 orta · 60-80 kötü · 80+ çok kötü. Öneri basit bir kuraldır, tıbbi tavsiye değildir.</p>`;
    $$("#istListe .kart", gorunum).forEach((k) => k.addEventListener("click", () => this.sec(k.dataset.ad)));
    $$("[data-tekrar]", gorunum).forEach((b) => b.addEventListener("click", () => this.yenile()));
  },
  sec(ad) {
    const d = D.hava;
    d.sec = ad;
    for (const [k, m] of d.isaretler) $(".aqi", m.ic)?.classList.toggle("sec", k === ad);
    this.ciz();
    const s = d.son.istasyonlar.find((x) => x.ad === ad);
    harita.git({ enlem: s.enlem, boylam: s.boylam }, 450);
  },
  yenile() {
    const d = D.hava;
    this.yukle(d.konum ? { konum: d.konum } : { yer: d.yer });
  },
};

// ===================== ETKİNLİK =====================
const ETK_IKON = { Konser: "🎵", Tiyatro: "🎭", Sergi: "🖼", Sinema: "🎬", Festival: "🎪", Atölye: "✏️" };
const NEDEN_AD = { gece: "gece programı" };
// İzmir saatine göre bugünün tarihi (YYYY-AA-GG) ve haftanın günü (0 = pazar)
const izmirTarih = (ms = Date.now()) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const izmirHaftaGunu = () => new Date(`${izmirTarih()}T12:00:00Z`).getUTCDay();
const GUN_AD = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];
const gunYaz = (g) => g.map((x) => GUN_AD[x]).join(", ");
/** Dans mekânının programı: etkinlikse gün ve saat, okulsa ders saatleri (bilinmiyorsa bunu açıkça yazar). */
function dansProgram(m) {
  const p = m.program;
  if (!p) return "";
  if (p.tip === "etkinlik") {
    const bu = p.gunler?.includes(izmirHaftaGunu()) ? ' <span class="dans-bugun">Bu akşam</span>' : "";
    return `<small class="dans-program">🗓 ${p.gunler?.length ? `Her ${esc(gunYaz(p.gunler))}` : "Etkinlik"}${p.saat ? ` · ${esc(p.saat)}` : ""}${bu}</small>`;
  }
  if (!p.saat) return '<small class="dans-program">📚 Dans okulu · ders saatleri sitesinde yazmıyor, Instagram\'dan sor</small>';
  const gun = !p.gunler?.length || p.gunler.length === 7 ? "Her gün" : `Her ${gunYaz(p.gunler)}`;
  return `<small class="dans-program">📚 ${esc(gun)} ${esc(p.saat)} arası ders</small>`;
}
function etkSaat(e) {
  if (!e.baslangic) return esc(e.tarih);
  const b = new Date(e.baslangic);
  const cokGun = e.bitis && e.bitis.slice(0, 10) !== e.baslangic.slice(0, 10);
  if (cokGun) return esc(e.tarih);
  return `${b.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" })} · ${b.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}`;
}
function etkKart(e, neden, buyuk = false) {
  const ikon = ETK_IKON[e.kategoriler[0]] ?? "✨";
  // Kart, belediyenin Kültürsanat sitesindeki etkinlik ilanına gider (bilet ve ayrıntı orada). Adres: /event/<ad>/<id>, ad kısmı serbest.
  const ilan = /^[0-9a-f-]{36}$/i.test(e.id ?? "") ? `https://kultursanat.izmir.bel.tr/event/etkinlik/${e.id}` : null;
  const etiket = ilan ? "a" : "article";
  return `<${etiket} class="etk-kart${buyuk ? " buyuk" : ""}"${ilan ? ` href="${ilan}" target="_blank" rel="noopener" title="Kültürsanat sitesinde aç"` : ""}>
    <div class="etk-gorsel">${e.gorsel ? `<img class="etk-arka" src="${esc(e.gorsel)}" alt="" loading="lazy" aria-hidden="true"><img src="${esc(e.gorsel)}" alt="" loading="lazy" data-gorsel>` : ""}<span class="etk-ikon">${ikon}</span><span class="etk-tur">${esc(e.kategoriler.join(" · "))}</span></div>
    <div class="etk-govde">
      <h3>${esc(e.ad)}</h3>
      <div class="etk-bilgi"><span>🗓 ${etkSaat(e)}</span>${e.yer ? `<span>📍 ${esc(e.yer)}</span>` : ""}${e.yas && e.yas !== "Genel izleyici" ? `<span>${esc(e.yas)}</span>` : ""}</div>
      ${neden?.length ? `<div class="etk-neden">${neden.map((n) => `<span>${esc(NEDEN_AD[n] ?? n)}</span>`).join("")}</div>` : ""}
      ${buyuk && e.ozet ? `<p class="etk-ozet">${esc(e.ozet)}</p>` : ""}
      ${ilan ? '<span class="etk-ilan">İlana git · bilet ↗</span>' : ""}
    </div>
  </${etiket}>`;
}
// Yüklenemeyen etkinlik görselini gizle (ikon görünür kalır)
document.addEventListener("error", (ev) => ev.target?.matches?.("img[data-gorsel]") && (ev.target.hidden = true), true);
SEKMELER.etkinlik = {
  ac() {
    const d = D.etkinlik;
    izmirGenel();
    const kat = ["", "Konser", "Tiyatro", "Sergi", "Sinema", "Atölye", "Festival"];
    gorunum.innerHTML = `
      <div id="buAksam"></div>
      <div id="senin"></div>
      <div class="bolum-baslik">Tüm etkinlikler</div>
      <div class="cipler">${kat.map((k) => `<button type="button" class="cip" data-k="${k}" aria-pressed="${k === d.kategori}">${k ? `${ETK_IKON[k]} ${k}` : "Hepsi"}</button>`).join("")}</div>
      <div class="cipler">${[0, 7, 14, 30].map((g) => `<button type="button" class="cip" data-g="${g}" aria-pressed="${g === d.gun}">${g ? `Önümüzdeki ${g} gün` : "🌙 Bugün"}</button>`).join("")}</div>
      <div id="sonuc"></div>`;
    $$(".cip[data-k]", gorunum).forEach((c) => c.addEventListener("click", () => ((d.kategori = c.dataset.k), this.yukle())));
    $$(".cip[data-g]", gorunum).forEach((c) => c.addEventListener("click", () => ((d.gun = Number(c.dataset.g)), this.yukle())));
    this.yukle();
  },
  seninIcin(tum) {
    const kutu = $("#senin", gorunum);
    if (!kutu) return;
    const ilgi = ilgiOku();
    if (!ilgi || ilgi.atlandi) {
      kutu.innerHTML = `<div class="etk-davet"><div><b>Sana özel öneriler</b><p>4 kısa soru: sevdiğin türler, müzik zevkin, ne zaman ve kiminle çıktığın.</p></div><button type="button" class="dugme" data-ilgi>Başla</button></div>`;
    } else {
      const liste = oner(tum, ilgi, 4);
      const gece = ilgi.tur?.includes("gece");
      const dans = ilgi.tur?.includes("dans");
      kutu.innerHTML = `
        ${dans ? '<div id="dansMekan"></div>' : ""}
        ${gece ? '<div id="geceMekan"></div>' : ""}
        <div class="bolum-baslik">Senin için · önümüzdeki 30 gün</div>
        ${
          liste.length
            ? `<div class="etk-izgara senin">${liste.map((x) => etkKart(x.e, x.s.neden, true)).join("")}</div>`
            : '<div class="durum bos"><h3>Tercihlerine uyan etkinlik bulamadık</h3><p>Önümüzdeki 30 günde belediyenin listesinde seçtiğin türde etkinlik yok. Tercihlerini genişletmeyi dene.</p></div>'
        }
        <button type="button" class="dugme ikincil kucuk" data-ilgi>Tercihlerimi değiştir</button>`;
    }
    if (ilgi && !ilgi.atlandi && ilgi.tur?.includes("gece")) this.geceMekanlari();
    if (ilgi && !ilgi.atlandi && ilgi.tur?.includes("dans")) this.dansMekanlari();
    $("[data-ilgi]", kutu)?.addEventListener("click", () =>
      sorulariGoster((v) => {
        if (v && aktif === "etkinlik") this.seninIcin(tum);
        if (v) kartlariYukle();
      }),
    );
  },
  /** Gece kulübü, pub ve barlar: OpenStreetMap'teki mekânlar (etkinlik takvimi yok, bunu açıkça yazarız). */
  async geceMekanlari(hepsi = false) {
    const kutu = $("#geceMekan", gorunum);
    if (!kutu) return;
    const j = D.etkinlik.gece ?? (D.etkinlik.gece = await api("gece"));
    if (!$("#geceMekan", gorunum)) return;
    if (!j.ok) {
      kutu.innerHTML = '<div class="durum bos"><h3>Gece mekânları yüklenemedi</h3><p>Sunucuya ulaşılamadı.</p></div>';
      return;
    }
    const IK = { "Gece kulübü": "🪩", Pub: "🍺", Bar: "🍸" };
    const liste = hepsi ? j.mekanlar : j.mekanlar.slice(0, 8);
    const sayi = (t) => j.mekanlar.filter((m) => m.tur === t).length;
    kutu.innerHTML = `
      <div class="bolum-baslik">🌙 Gece mekânları · ${sayi("Gece kulübü")} kulüp, ${sayi("Pub")} pub, ${sayi("Bar")} bar</div>
      <p class="etk-not">Belediyenin açık verisinde gece kulübü etkinlik takvimi yok. İlk 6 kulüp İzmir'in bilinen kulüpleri (elle seçildi), pub ve barlar OpenStreetMap'ten; o geceki program bizde yok. Kulüp ve parti ilanları için aşağıdaki Bugece bağlantısına bak; mekâna tıklayınca kendi Instagram sayfası açılır, o haftanın programı orada. Aşağıdaki önerilerde 20:00 sonrası başlayan konserleri de öne aldık.</p>
      ${j.geceEtkinlik ? `<a class="gece-etkinlik" href="${esc(j.geceEtkinlik.url)}" target="_blank" rel="noopener"><span>🎧</span><span><b>Bu hafta İzmir'deki kulüp ve parti etkinlikleri</b><small>${esc(j.geceEtkinlik.ad)} · ilan ve bilet</small></span><span class="gece-ok">↗</span></a>` : ""}
      <div class="gece-izgara">${liste
        .map(
          (m) => {
            // Mekânın kendi Instagram'ı/sitesi OSM'de varsa oraya; yoksa Instagram hesabını bulmak için arama (giriş istemez)
            const ilan = m.instagram ? `https://www.instagram.com/${encodeURIComponent(m.instagram.replace(/^@|^https?:\/\/(www\.)?instagram\.com\//g, "").replace(/\/$/, ""))}/` : m.site;
            const ara = `https://www.google.com/search?q=${encodeURIComponent(`${m.ad} İzmir instagram`)}`;
            const href = ilan ?? ara;
            const yazi = m.instagram ? "Instagram ↗" : m.site ? `${m.siteAd ?? "Site"} ↗` : "Instagram'da ara ↗";
            return `<div class="gece-kart"><a class="gece-ana" href="${esc(href)}" target="_blank" rel="noopener" title="${esc(yazi)}"><span class="gece-ikon">${IK[m.tur] ?? "🍸"}</span><span class="gece-bilgi"><b>${esc(m.ad)}</b><small>${esc(m.tur)}${m.yakin ? ` · ${esc(m.yakin)}` : ""}${m.saat ? ` · ${esc(m.saat)}` : ""}</small>${m.not ? `<small class="gece-not">${esc(m.not)}</small>` : ""}<small class="gece-link">${yazi}</small></span></a>
          <div class="gece-dugmeler"><button type="button" class="dugme kucuk ikincil" data-gece="${j.mekanlar.indexOf(m)}">Yol tarifi</button></div></div>`;
          },
        )
        .join("")}</div>
      ${!hepsi && j.mekanlar.length > 8 ? `<button type="button" class="dugme ikincil kucuk" id="geceHepsi">Tümünü göster (${j.mekanlar.length})</button>` : ""}
      <p class="kucuk-yazi soluk">Mekân listesi: ${esc(j.lisans)}, ${esc(j.tarih)} tarihli.</p>`;
    $("#geceHepsi", kutu)?.addEventListener("click", () => this.geceMekanlari(true));
    $$("[data-gece]", kutu).forEach((b) =>
      b.addEventListener("click", () => {
        const m = j.mekanlar[Number(b.dataset.gece)];
        Object.assign(D.rota, { nereden: "", neredenKonum: null, nereye: `${m.ad} @ ${m.enlem},${m.boylam}`, mod: "toplu", hava: false });
        sekmeAc("rota");
      }),
    );
  },
  /** Latin dans: haftalık salsa/bachata gecesi ve dans okulları (elle seçildi, Instagram hesapları doğrulandı). */
  async dansMekanlari() {
    const kutu = $("#dansMekan", gorunum);
    if (!kutu) return;
    const j = D.etkinlik.gece ?? (D.etkinlik.gece = await api("gece"));
    if (!$("#dansMekan", gorunum)) return;
    if (!j.ok || !j.dans?.length) {
      kutu.innerHTML = '<div class="durum bos"><h3>Dans mekânları yüklenemedi</h3><p>Sunucuya ulaşılamadı.</p></div>';
      return;
    }
    const IK = { "Latin gecesi": "💃", "Dans okulu": "🕺" };
    kutu.innerHTML = `
      <div class="bolum-baslik">💃 Latin dans · salsa, bachata, kizomba</div>
      <p class="etk-not">Belediye verisinde sosyal dans geceleri yok. Bunlar elle seçilmiş gerçek gece ve okullar; tıklayınca kendi Instagram sayfaları açılır, güncel program ve yer orada.</p>
      <div class="gece-izgara">${j.dans
        .map(
          (m, i) => `<div class="gece-kart"><a class="gece-ana" href="https://www.instagram.com/${encodeURIComponent(m.instagram)}/" target="_blank" rel="noopener" title="Instagram ↗"><span class="gece-ikon">${IK[m.tur] ?? "💃"}</span><span class="gece-bilgi"><b>${esc(m.ad)}</b><small>${esc(m.tur)} · ${esc(m.semt ?? "")}${m.yakin ? ` · ${esc(m.yakin)}` : ""}</small>${dansProgram(m)}${m.not ? `<small class="dans-not">${esc(m.not)}</small>` : ""}<small class="gece-link">Instagram ↗</small></span></a>
          <div class="gece-dugmeler"><button type="button" class="dugme kucuk ikincil" data-dans="${i}">Yol tarifi</button></div></div>`,
        )
        .join("")}</div>`;
    $$("[data-dans]", kutu).forEach((b) =>
      b.addEventListener("click", () => {
        const m = j.dans[Number(b.dataset.dans)];
        Object.assign(D.rota, { nereden: "", neredenKonum: null, nereye: `${m.ad} @ ${m.enlem},${m.boylam}`, mod: "toplu", hava: false });
        sekmeAc("rota");
      }),
    );
  },
  async yukle() {
    const d = D.etkinlik;
    const no = ++istek;
    $$(".cip[data-k]", gorunum).forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.k === d.kategori)));
    $$(".cip[data-g]", gorunum).forEach((c) => c.setAttribute("aria-pressed", String(Number(c.dataset.g) === d.gun)));
    sonucKutusu().innerHTML = iskelet(4);
    // Öneri için 30 günün tamamı bir kez alınır; tür ve gün süzmesi tarayıcıda yapılır
    const j = await api("etkinlik", { gun: 30, adet: 80 });
    if (no !== istek || aktif !== "etkinlik") return;
    iz(j, ARAC.etkinlik);
    if (!j.ok) {
      $("#senin", gorunum).innerHTML = "";
      $("#buAksam", gorunum).innerHTML = "";
      sonucKutusu().innerHTML = hataKarti(j);
      tekrarBagla(() => this.yukle());
      return;
    }
    this.seninIcin(j.etkinlikler);
    const bugun = izmirTarih();
    // Sekmenin en üstünde: bu akşam (seansı bugün başlayan) etkinlikler ve bugün olan haftalık dans gecesi
    const g = D.etkinlik.gece ?? (D.etkinlik.gece = await api("gece"));
    if (no !== istek || aktif !== "etkinlik") return;
    this.buAksam(j.etkinlikler.filter((e) => e.baslangic?.slice(0, 10) === bugun), g.ok ? g.dans ?? [] : []);
    // Alttaki liste: "Bugün" yalnızca bugün başlayanlar; diğerleri bugünden itibaren N gün
    const sinir = izmirTarih(Date.now() + d.gun * 86_400_000);
    const liste = j.etkinlikler.filter(
      (e) => (d.gun === 0 ? e.baslangic?.slice(0, 10) === bugun : !e.baslangic || e.baslangic.slice(0, 10) <= sinir) && (!d.kategori || e.kategoriler.includes(d.kategori)),
    );
    const aralik = d.gun === 0 ? "bugün" : `önümüzdeki ${d.gun} gün`;
    sonucKutusu().innerHTML = `${bayatKarti(j)}
      <div class="etk-sayac"><b>${liste.length}</b> etkinlik · ${d.kategori || "tüm türler"} · ${aralik} <span class="soluk">· İzmir Büyükşehir Belediyesi</span></div>
      ${
        liste.length
          ? `<div class="etk-izgara">${liste.map((e) => etkKart(e)).join("")}</div>`
          : d.gun === 0
            ? '<div class="durum bos"><h3>Bugün belediyenin listesinde etkinlik yok</h3><p>Önümüzdeki 7 güne bakmak için yukarıdaki "Önümüzdeki 7 gün"e dokun.</p></div>'
            : '<div class="durum bos"><h3>Bu aralıkta etkinlik yok</h3><p>Gün sayısını artırmayı veya türü "Hepsi" yapmayı dene.</p></div>'
      }
      <p class="kucuk-yazi soluk">Tarih, bir sonraki seansı gösterir; sergiler aralık boyunca açıktır. Mekân, açıklamada yazıyorsa gösterilir.</p>`;
  },
  /** Bu akşam: belediye listesinde bugün başlayan etkinlikler + bugün olan haftalık dans gecesi (belediyede yok). */
  buAksam(bugunku, dans) {
    const kutu = $("#buAksam", gorunum);
    if (!kutu) return;
    const gunu = izmirHaftaGunu();
    const dansBugun = dans.filter((m) => m.program?.tip === "etkinlik" && m.program.gunler?.includes(gunu));
    const toplam = bugunku.length + dansBugun.length;
    kutu.innerHTML = `
      <div class="bolum-baslik">🌙 Bugün · ${toplam ? `${toplam} etkinlik` : "etkinlik yok"}</div>
      ${dansBugun
        .map((m) => `<a class="gece-etkinlik" href="https://www.instagram.com/${encodeURIComponent(m.instagram)}/" target="_blank" rel="noopener"><span>💃</span><span><b>${esc(m.ad)} · ${esc(m.program.saat ?? "")}</b><small>${esc(m.semt ?? "")} · Latin dans gecesi · belediye listesinde yok, Instagram'dan</small></span><span class="gece-ok">↗</span></a>`)
        .join("")}
      ${
        bugunku.length
          ? `<div class="etk-izgara bugun">${bugunku.map((e) => etkKart(e)).join("")}</div>`
          : dansBugun.length
            ? ""
            : '<p class="etk-not">Belediyenin listesinde bugün başlayan etkinlik yok. Aşağıdan önümüzdeki günlere bakabilirsin.</p>'
      }`;
  },
  yenile() {
    this.yukle();
  },
};

// ===================== DURAK =====================
SEKMELER.durak = {
  ac() {
    const d = D.durak;
    izmirGenel();
    gorunum.innerHTML = `
      <form class="arama" id="form"><div class="alan">${IKON.ara}<input type="search" id="ad" autocomplete="off" placeholder="Durak veya yer, ör. Fahrettin Altay" aria-label="Durak adı"></div><button class="dugme">Ara</button></form>
      <div class="cipler"><button type="button" class="cip" id="yakin">📍 Yakınımdaki duraklar</button>${["Konak", "Alsancak", "Bornova Metro", "Otogar"].map((y) => `<button type="button" class="cip" data-ad="${y}">${y}</button>`).join("")}</div>
      <div id="sonuc"><div class="durum bos"><h3>Bir durak ara</h3><p>Durak adını yazınca o duraktan geçen hatları ve durağa yaklaşan otobüsleri canlı gösteririm.</p></div></div>`;
    kutuyaYaz($("#ad"), d.ad);
    // Öneriden otobüs durağı seçilirse o durak, başka bir yer seçilirse çevresindeki istasyon ve duraklar
    oneriBagla($("#ad"), { secince: (kod, o) => (o.tur === "otobus" ? this.ara(o.durakAd) : this.yakin(kod)) });
    $("#form").addEventListener("submit", (e) => (e.preventDefault(), this.ara(kutuDegeri($("#ad")))));
    $$(".cip[data-ad]", gorunum).forEach((c) => c.addEventListener("click", () => ((D.durak.ad = c.dataset.ad), kutuyaYaz($("#ad"), c.dataset.ad), this.ara(c.dataset.ad))));
    $("#yakin").addEventListener("click", async () => {
      try {
        const k = await konumAl();
        benGoster(k);
        harita.git({ enlem: k.enlem, boylam: k.boylam, zoom: 15.3 }, 600);
        this.ara(null, k);
      } catch (e) {
        sonucKutusu().innerHTML = `<div class="durum bos"><h3>Konum alınamadı</h3><p>${esc(e.message)} Durak adı yazarak arayabilirsin.</p></div>`;
      }
    });
    if (d.son) this.liste(d.son);
    if (d.secili) this.sec(d.secili);
  },
  async ara(ad, konum) {
    const d = D.durak;
    if (!ad && !konum) return;
    const no = ++istek;
    d.ad = ad ?? d.ad;
    sonucKutusu().innerHTML = iskelet(3);
    const j = await api("durak", konum ? { enlem: konum.enlem, boylam: konum.boylam } : { ad });
    if (no !== istek || aktif !== "durak") return;
    iz(j, ARAC.durak);
    if (!j.ok) {
      sonucKutusu().innerHTML = hataKarti(j);
      return;
    }
    // Ad bir durak değilse (ör. "Yaşar Üniversitesi", "Mavibahçe") o yerin çevresini göster
    if (!j.duraklar.length && ad) return this.yakin(ad);
    d.son = j;
    this.liste(j);
    if (j.duraklar.length === 1 || konum) this.sec(j.duraklar[0]);
  },
  /** Bir yere en yakın metro/İZBAN/tramvay/iskele ve otobüs durakları ("Mavibahçe'ye yakın metro"). */
  async yakin(yer, turler = []) {
    const d = D.durak;
    const no = ++istek;
    d.ad = yer;
    d.secili = null;
    d.son = null;
    if ($("#ad")) kutuyaYaz($("#ad"), yer);
    sonucKutusu().innerHTML = iskelet(3);
    const j = await api("yakin", { yer, tur: turler.join(",") });
    if (no !== istek || aktif !== "durak") return;
    iz(j, ARAC.durak);
    if (!j.ok && /bulunamad/.test(j.hata ?? "")) return bunuMu(j, yerGoster(yer), (kod) => this.yakin(kod, turler));
    if (!j.ok) {
      sonucKutusu().innerHTML = hataKarti(j);
      tekrarBagla(() => this.yakin(yer, turler));
      return;
    }
    for (const m of d.pinler ?? []) m.sil();
    d.pinler = [];
    const TUR_AD = { metro: "metro", izban: "İZBAN", tramvay: "tramvay", vapur: "iskele" };
    const istenenAd = j.turler.length === 4 ? "raylı sistem ve iskele" : j.turler.map((t) => TUR_AD[t]).join(" / ");
    // 2 km'den uzağa yürüme süresi yazmak anlamsız: yalnızca mesafe
    const sure = (s) => (s.mesafe <= 2000 ? `yürüyerek ~${s.yurumeDk} dk` : "yürüme mesafesinde değil");
    const satir = (s) =>
      `<div class="kart"><div class="satir"><span class="hat-no" style="background:${TUR_RENK[s.tur]}">${TUR_SIMGE[s.tur]}</span><div><h3>${esc(s.ad)}</h3><div class="kucuk-yazi soluk">${sure(s)}</div></div><span class="bosluk"></span><span class="mesafe">${mesafeYaz(s.mesafe)}</span></div></div>`;
    const istenenIlk = j.istasyonlar[0];
    const uzak = j.digerleri.length > 0;
    // İstenen tür uzaktaysa başlıkta en yakın raylı seçenek yazar, istenen türün mesafesi uyarıda söylenir
    const ilk = uzak ? j.digerleri[0] : istenenIlk;
    const uzakUyari = uzak
      ? `<div class="durum bayat"><h3>Yakında ${esc(istenenAd)} yok</h3><p>En yakın ${esc(istenenAd)}, ${esc(istenenIlk?.ad ?? "")}, kuş uçuşu ${mesafeYaz(istenenIlk?.mesafe ?? 0)} uzakta. Yürüme mesafesindeki seçenekler:</p></div><div class="liste">${j.digerleri.map(satir).join("")}</div>`
      : "";
    sonucKutusu().innerHTML = `
      <div class="kart ozet-kart"><div class="satir"><div><div class="et">${esc(j.yer.ad)} için en yakın${uzak ? " raylı seçenek" : ""}</div><div class="buyuk" style="font-size:22px">${esc(ilk?.ad ?? "–")}</div></div><span class="bosluk"></span>${ilk ? `<span class="rozet" style="background:rgba(255,255,255,.14);color:#fff">${mesafeYaz(ilk.mesafe)}${ilk.mesafe <= 2000 ? ` · ~${ilk.yurumeDk} dk` : ""}</span>` : ""}</div><div class="ad">Mesafe kuş uçuşu; yürüme süresi tahminidir.</div></div>
      ${uzakUyari}
      <div class="bolum-baslik">${esc(istenenAd)}</div><div class="liste">${j.istasyonlar.map(satir).join("")}</div>
      <div id="yaklasan"></div>
      <div class="bolum-baslik">Yakındaki otobüs durakları</div><div class="liste" id="durakListe">${j.duraklar
        .map(
          (x) => `<div class="kart tikla" data-id="${x.id}"><div class="satir"><div><h3>${esc(x.ad)}</h3><div class="kucuk-yazi soluk">Durak ${x.id}</div></div><span class="bosluk"></span><span class="mesafe">${mesafeYaz(x.mesafe)}</span></div><div class="cipler" style="margin-top:8px;gap:4px">${x.hatlar.slice(0, 9).map((h) => `<span class="rozet">${esc(h)}</span>`).join("")}</div></div>`,
        )
        .join("")}</div>
      <button type="button" class="dugme kucuk ikincil" id="yakinRota" style="margin-top:10px">${IKON.yol}${esc(j.yer.ad)} için rota bul</button>`;
    // Harita: yer (★), istasyonlar (tür rengiyle), otobüs durakları
    d.pinler.push(isaretciEkle({ enlem: j.yer.enlem, boylam: j.yer.boylam, html: '<div class="uc" style="--c:#F2985B">★</div>', ofset: "orta", z: 6 }));
    for (const s of [...j.istasyonlar, ...j.digerleri])
      d.pinler.push(isaretciEkle({ enlem: s.enlem, boylam: s.boylam, html: `<div class="uc" style="--c:${TUR_RENK[s.tur]};width:26px;height:26px;font-size:13px">${TUR_SIMGE[s.tur]}</div>`, ofset: "orta", z: 5 }));
    for (const x of j.duraklar) {
      const m = isaretciEkle({ enlem: x.enlem, boylam: x.boylam, html: '<div class="durak-isaret"></div>', ofset: "orta", z: 4, onclick: () => this.sec(x) });
      m.durakId = x.id;
      d.pinler.push(m);
    }
    const yakinlar = [...(j.digerleri.length ? j.digerleri : j.istasyonlar.slice(0, 2)), ...j.duraklar];
    harita.sigdir([j.yer, ...yakinlar.filter((x) => x.mesafe < 3000)], bosluk());
    $$("#durakListe .kart", gorunum).forEach((k) => k.addEventListener("click", () => this.sec(j.duraklar.find((x) => x.id === Number(k.dataset.id)))));
    $("#yakinRota").addEventListener("click", () => {
      Object.assign(D.rota, { nereden: "", neredenKonum: null, nereye: yer });
      sekmeAc("rota");
    });
  },
  liste(j) {
    const d = D.durak;
    for (const m of d.pinler ?? []) m.sil();
    d.pinler = [];
    const secili = d.secili?.id;
    $("#sonuc", gorunum).innerHTML = j.duraklar.length
      ? `<div id="yaklasan"></div><div class="bolum-baslik">${j.duraklar.length} durak bulundu</div><div class="liste" id="durakListe">${j.duraklar
          .map(
            (x) => `<div class="kart tikla ${x.id === secili ? "sec" : ""}" data-id="${x.id}"><div class="satir"><div><h3>${esc(x.ad)}</h3><div class="kucuk-yazi soluk">Durak ${x.id}</div></div><span class="bosluk"></span>${x.mesafe != null ? `<span class="mesafe">${mesafeYaz(x.mesafe)}</span>` : ""}</div><div class="cipler" style="margin-top:8px;gap:4px">${x.hatlar.slice(0, 9).map((h) => `<span class="rozet">${esc(h)}</span>`).join("")}${x.hatlar.length > 9 ? '<span class="rozet">…</span>' : ""}</div></div>`,
          )
          .join("")}</div>`
      : '<div class="durum bos"><h3>Durak bulunamadı</h3><p>Yazımı değiştirip tekrar dene (Türkçe karakter şart değil).</p></div>';
    for (const x of j.duraklar) {
      const m = isaretciEkle({ enlem: x.enlem, boylam: x.boylam, html: `<div class="durak-isaret ${x.id === secili ? "sec" : ""}"></div>`, ofset: "orta", z: 4, onclick: () => this.sec(x) });
      m.durakId = x.id;
      d.pinler.push(m);
    }
    if (j.duraklar.length > 1) harita.sigdir(j.duraklar, bosluk());
    $$("#durakListe .kart", gorunum).forEach((k) => k.addEventListener("click", () => this.sec(j.duraklar.find((x) => x.id === Number(k.dataset.id)))));
    if (secili) this.yaklasan();
  },
  sec(x) {
    const d = D.durak;
    d.secili = x;
    $$("#durakListe .kart", gorunum).forEach((k) => k.classList.toggle("sec", Number(k.dataset.id) === x.id));
    for (const m of d.pinler ?? []) $(".durak-isaret", m.ic)?.classList.toggle("sec", m.durakId === x.id);
    ortala(x.enlem, x.boylam, 15.5);
    gorunum.scrollTo({ top: 0, behavior: "smooth" });
    this.yaklasan();
    durKur(20000, () => this.yaklasan({ sessiz: true }));
  },
  async yaklasan({ sessiz = false } = {}) {
    const d = D.durak;
    const x = d.secili;
    const kutu = $("#yaklasan", gorunum);
    if (!x || !kutu) return;
    const no = (d.yNo = (d.yNo ?? 0) + 1);
    if (!sessiz) kutu.innerHTML = `<div class="bolum-baslik">${esc(x.ad)} · yaklaşan otobüsler</div>${iskelet(2)}`;
    const j = await api("yaklasan", { id: x.id });
    if (no !== d.yNo || aktif !== "durak" || d.secili !== x) return;
    iz(j, ARAC.yaklasan);
    if (!j.ok) {
      kutu.innerHTML = `<div class="bolum-baslik">${esc(x.ad)} · yaklaşan otobüsler</div>${hataKarti(j)}`;
      tekrarBagla(() => this.yaklasan());
      return;
    }
    kutu.innerHTML = `<div class="bolum-baslik">${esc(x.ad)} · yaklaşan otobüsler ${(j.kaynaklar ?? []).every((k) => k.durum === "canli") ? '<span class="canli-nokta"></span>' : '<span class="nokta bayat"></span>'}</div>${bayatKarti(j)}
      ${
        j.otobusler.length
          ? `<div class="liste">${j.otobusler
              .slice(0, 8)
              .map(
                (o) => `<div class="kart"><div class="satir"><span class="hat-no">${esc(o.hat)}</span><div><h3>${esc(o.hatAdi)}</h3><div class="kucuk-yazi soluk">${o.kalanDurak} durak uzakta${o.engelli ? " · ♿ erişilebilir" : ""}${o.bisiklet ? " · 🚲 aparatlı" : ""}</div></div><span class="bosluk"></span><div class="dk">~${o.dk}<small>DK</small></div>${zilHtml(`otobus:${x.id}:${o.otobusId}`, { tur: "otobus", durakId: x.id, durakAd: x.ad, otobusId: o.otobusId, hat: o.hat, kalanDurak: o.kalanDurak }, `${o.hat} yaklaşınca haber ver`)}</div></div>`,
              )
              .join("")}</div><p class="kucuk-yazi soluk">Süre, kalan durak sayısının yaklaşık değeridir (durak başı ~2 dk); trafiğe göre değişir. 🔔 ile otobüs 2 durak kalınca haber alırsın (Pro, sayfa açıkken).</p>`
          : '<div class="durum bos"><h3>Şu an yaklaşan otobüs yok</h3><p>Gece saatlerinde veya seferler arasındaysa liste boş olabilir.</p></div>'
      }`;
  },
  yenile() {
    this.yaklasan();
  },
};

// ===================== ROTA =====================
D.rota = { nereden: "Bornova", neredenKonum: null, nereye: "Konak", hava: true, sec: 0, mod: "toplu" };
const KONUM_YAZI = "📍 Konumum";
SEKMELER.rota = {
  ac() {
    const d = D.rota;
    const ornekler = [["Bornova", "Konak"], ["Karşıyaka", "Alsancak"], ["Buca", "Konak"], ["Çiğli", "Konak"]];
    gorunum.innerHTML = `
      <form class="rota-form" id="form">
        <div class="alanlar">
          <div class="alan"><span style="--c:#5FD6C8">A</span><input type="text" id="nereden" autocomplete="off" placeholder="Nereden? ör. Bornova, Yaşar Üniversitesi" aria-label="Nereden"></div>
          <div class="alan"><span style="--c:#F2985B">B</span><input type="text" id="nereye" autocomplete="off" placeholder="Nereye? ör. Konak, MaviBahçe" aria-label="Nereye"></div>
        </div>
        <button type="button" class="ikon-dugme degis" id="degis" aria-label="Yerleri değiştir" title="Yerleri değiştir">${IKON.degis}</button>
        <button class="dugme rota-git">${IKON.yol}Rotayı bul</button>
      </form>
      <div class="cipler">${ornekler.map(([a, b]) => `<button type="button" class="cip" data-a="${a}" data-b="${b}">${a} → ${b}</button>`).join("")}<button type="button" class="cip" id="havaAc" aria-pressed="${d.hava}">☁ Varıştaki havayı da göster</button></div>
      <div id="sonuc"></div>`;
    $("#form").addEventListener("submit", (e) => (e.preventDefault(), this.yukle()));
    $("#degis").addEventListener("click", () => {
      const [a, b] = [kutuDegeri($("#nereden")), kutuDegeri($("#nereye"))];
      kutuyaYaz($("#nereden"), b);
      kutuyaYaz($("#nereye"), a === KONUM_YAZI ? "" : a); // konum yalnızca başlangıç olabilir
      d.neredenKonum = null;
    });
    $$(".cip[data-a]", gorunum).forEach((c) => c.addEventListener("click", () => (kutuyaYaz($("#nereden"), c.dataset.a), kutuyaYaz($("#nereye"), c.dataset.b), (d.neredenKonum = null), this.yukle())));
    $("#havaAc").addEventListener("click", (e) => {
      d.hava = !d.hava;
      e.currentTarget.setAttribute("aria-pressed", String(d.hava));
      this.yukle();
    });
    // Konum kullanılıyorsa alanda "📍 Konumum" yazar; kişi alanı değiştirirse konum bırakılır
    kutuyaYaz($("#nereden"), d.nereden);
    kutuyaYaz($("#nereye"), d.nereye);
    if (d.neredenKonum) $("#nereden").value = KONUM_YAZI;
    $("#nereden").addEventListener("input", () => (d.neredenKonum = null));
    // Yazarken öneriler: A seçilince B'ye geç, ikisi de doluysa rotayı bul
    oneriBagla($("#nereden"), { secince: () => ((d.neredenKonum = null), $("#nereye").value.trim() ? this.yukle() : $("#nereye").focus()) });
    oneriBagla($("#nereye"), { secince: () => ($("#nereden").value.trim() || d.neredenKonum ? this.yukle() : $("#nereden").focus()) });
    this.yukle();
  },
  /** Başlangıç belli değilse uydurmak yerine sor: konum ya da yazarak. */
  nereden() {
    const d = D.rota;
    haritayiTemizle();
    sonucKutusu().innerHTML = `<div class="durum bos"><h3>Nereden çıkıyorsun?</h3><p>${esc(d.nereye)} için rota bulmam için başlangıç noktası gerekiyor. Konumunu kullanabilir ya da A alanına bir semt, durak veya yer adı yazabilirsin.</p><button type="button" class="dugme kucuk" id="konumKullan">📍 Konumumu kullan</button></div>`;
    $("#nereden")?.focus();
    $("#konumKullan").addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try {
        const k = await konumAl();
        d.neredenKonum = k;
        $("#nereden").value = KONUM_YAZI;
        this.yukle();
      } catch (err) {
        sonucKutusu().innerHTML = `<div class="durum bos"><h3>Konum alınamadı</h3><p>${esc(err.message)} A alanına nereden çıkacağını yazıp "Rotayı bul"a bas.</p></div>`;
        $("#nereden")?.focus();
      }
    });
  },
  async yukle({ sessiz = false } = {}) {
    const d = D.rota;
    const no = ++istek;
    const alanA = $("#nereden") ? kutuDegeri($("#nereden")) : undefined;
    if (alanA !== undefined && alanA !== KONUM_YAZI) d.nereden = alanA;
    d.nereye = ($("#nereye") && kutuDegeri($("#nereye"))) || d.nereye;
    if (!d.nereden && !d.neredenKonum) return this.nereden();
    const nereden = d.neredenKonum ? `${d.neredenKonum.enlem.toFixed(5)},${d.neredenKonum.boylam.toFixed(5)}` : d.nereden;
    if (!sessiz) {
      d.sec = 0;
      sonucKutusu().innerHTML = iskelet(3);
    }
    // Toplu taşıma, araba (OSRM) ve hava aynı anda istenir; araba servisi çökerse toplu taşıma yine gösterilir
    const [j, hv, ar] = await Promise.all([
      api("rota", { nereden, nereye: d.nereye }),
      d.hava ? api("hava", { yer: d.nereye }) : Promise.resolve(null),
      sessiz && d.arabaSon?.ok && d.arabaAnahtar === `${nereden}|${d.nereye}` ? Promise.resolve(d.arabaSon) : api("araba", { nereden, nereye: d.nereye }),
    ]);
    if (no !== istek || aktif !== "rota") return;
    d.arabaSon = ar;
    d.arabaAnahtar = `${nereden}|${d.nereye}`;
    if (!j.ok) {
      iz(j, ARAC.rota);
      haritayiTemizle();
      // Yer bulunamadıysa hangi taraf olduğunu bul ve "bunu mu demek istediniz?" seçenekleri sun
      if (/bulunamad/.test(j.hata ?? "")) {
        const taraf = j.hata.includes(`"${d.nereden}"`) ? "nereden" : "nereye";
        return bunuMu(j, yerGoster(d[taraf]), (kod) => {
          kutuyaYaz($(`#${taraf}`), kod);
          if (taraf === "nereden") d.neredenKonum = null;
          d[taraf] = kod;
          this.yukle();
        });
      }
      sonucKutusu().innerHTML = hataKarti(j);
      tekrarBagla(() => this.yukle());
      return;
    }
    // Rota + hava iki ayrı MCP aracıyla gelir; "nereden geldi?" satırında ikisini birlikte göster.
    const birlesik = { ...j, arac: hv ? `${ARAC.rota} + ${ARAC.hava}` : ARAC.rota, kaynaklar: [...(j.kaynaklar ?? [])] };
    if (hv?.ok) birlesik.kaynaklar.push(...(hv.kaynaklar ?? []));
    else if (hv) birlesik.kaynaklar.push({ ad: hv.kaynakAdi ?? "Hava servisi", durum: "hata", yasSn: 0 });
    if (ar?.ok) ((birlesik.arac += " + arac_rotasi"), birlesik.kaynaklar.push(...(ar.kaynaklar ?? [])));
    else if (ar) birlesik.kaynaklar.push({ ad: "OSRM araç rotası (OpenStreetMap)", durum: "hata", yasSn: 0 });
    birlesik._url = j._url;
    birlesik._ms = (j._ms ?? 0) + (hv?._ms ?? 0);
    delete birlesik.sureMs;
    iz(birlesik, birlesik.arac);
    d.son = j;
    d.havaSon = hv;
    this.goster({ sessiz });
    durKur(30000, () => this.yukle({ sessiz: true }));
  },
  harita(s, j, sessiz) {
    haritayiTemizle();
    const A = j.nereden;
    const B = j.nereye;
    katmanEkle(cizgiKatmani(s.bacaklar.map((b) => ({ noktalar: b.yol, renk: TUR_RENK[b.tur] ?? "#5FD6C8", kalinlik: 5 }))));
    isaretciEkle({ enlem: A.enlem, boylam: A.boylam, html: '<div class="uc" style="--c:#5FD6C8">A</div>', ofset: "orta", z: 6 });
    isaretciEkle({ enlem: B.enlem, boylam: B.boylam, html: '<div class="uc" style="--c:#F2985B">B</div>', ofset: "orta", z: 6 });
    s.bacaklar.slice(0, -1).forEach((b) => isaretciEkle({ enlem: b.inis.enlem, boylam: b.inis.boylam, html: '<div class="aktarma-nokta"></div>', ofset: "orta", z: 5 }));
    if (!sessiz) harita.sigdir([A, B, ...s.bacaklar.flatMap((b) => b.yol)], bosluk());
  },
  goster({ sessiz = false } = {}) {
    const d = D.rota;
    const j = d.son;
    const hv = d.havaSon;
    const sec = Math.min(d.sec, Math.max(0, j.secenekler.length - 1));
    const s = j.secenekler[sec];
    const bilgiler = [];
    if (j.kullanilamayan?.length) bilgiler.push(`Şu an kullanılamayan seçenekler: ${j.kullanilamayan.map(esc).join("; ")}.`);
    for (const u of j.uyarilar ?? []) bilgiler.push(esc(u.replace(/^⚠️\s*/, "")));
    const bilgiKart = bilgiler.length ? `<div class="durum bayat"><h3>Dikkat</h3><p>${bilgiler.join("<br>")}</p></div>` : "";
    const modBar = this.modCubugu(j, s);
    if (d.mod === "araba" || d.mod === "yuru") return this.digerMod(modBar, sessiz);
    if (!s) {
      haritayiTemizle();
      sonucKutusu().innerHTML = `${modBar}${bilgiKart}<div class="durum bos"><h3>Şu an çalışan bir seçenek yok</h3><p>${esc(j.nereden.ad)} ile ${esc(j.nereye.ad)} arasında en fazla bir aktarmayla uygun bir toplu taşıma bulunamadı. Gece saatlerinde seferler bitmiş olabilir; Konak, Halkapınar veya Bornova Metro üzerinden iki ayrı rota da deneyebilirsin.</p></div>`;
      return;
    }
    this.harita(s, j, sessiz);
    const aktarmaYazi = s.aktarma ? `${s.aktarma} aktarma` : "aktarmasız";
    // Rozet yalnızca seçili seçeneğin kullandığı araç türlerine bakar
    const secTurler = new Set(s.bacaklar.map((b) => b.tur));
    const rotaKaynaklari = (j.kaynaklar ?? []).filter((k) => secTurler.has(k.kaynak));
    const ozet = (x) => x.bacaklar.map((b) => `${TUR_SIMGE[b.tur] ?? ""} ${esc(b.kod)}`).join(" → ");
    const yurume = s.yurumeBasDk + s.yurumeSonDk + (s.aktarma ? s.aktarmaYurumeDk : 0);
    const bacaklar = s.bacaklar
      .map((b, i) => {
        const renk = TUR_RENK[b.tur] ?? "#5FD6C8";
        const aktar = i > 0 ? `<div class="yuru">🔁 Aktarma · ~${s.aktarmaM} m yürü (~${s.aktarmaYurumeDk} dk)</div>` : "";
        const birim = b.tur === "otobus" || b.tur === "tramvay" ? "durak" : b.tur === "vapur" ? "" : "istasyon";
        const not = b.not ? `<span class="b-canli ${b.uyari ? "tahmin" : ""}">${esc(b.not)}</span>` : "";
        const uyari = b.uyari ? `<div class="kucuk-yazi" style="color:var(--uyari);margin-top:4px">${esc(b.uyari.replace(/^⚠️\s*/, ""))}</div>` : "";
        const zil = b.tur === "vapur" && /^\d{1,2}:\d{2}$/.test(b.binisSaat ?? "") ? zilHtml(`vapur:${b.binis.ad}:${b.binisSaat}`, { tur: "vapur", hat: b.hat, iskele: b.binis.ad, saat: b.binisSaat }, "Kalkıştan 10 dk önce hatırlat") : "";
        return `${aktar}<div class="bacak" style="--c:${renk}"><div class="b-ikon">${TUR_SIMGE[b.tur] ?? "•"}</div><div><div class="b-hat">${esc(b.hat)}</div><div class="b-yol">${esc(b.binis.ad)} → ${esc(b.inis.ad)}</div><div class="b-yol">${birim ? `${b.durakSayisi} ${birim} · ` : ""}~${b.surusDk} dk · biniş ~${esc(b.binisSaat)}</div>${not}${uyari}</div>${zil}</div>`;
      })
      .join("");
    const secenekListe = j.secenekler
      .map(
        (x, i) =>
          `<div class="kart tikla ${i === sec ? "sec" : ""}" data-i="${i}" style="padding:10px 14px"><div class="satir"><div class="sure-buyuk">${x.toplamDk}<small>dk</small></div><div style="min-width:0"><div class="kucuk-yazi" style="font-weight:600">${ozet(x)}</div><div class="kucuk-yazi soluk">varış ~${esc(x.varis)} · ${x.aktarma ? `${x.aktarma} aktarma` : "aktarmasız"}</div></div>${i === 0 ? '<span class="bosluk"></span><span class="rozet petrol">en hızlı</span>' : ""}</div></div>`,
      )
      .join("");
    // Varıştaki hava: ikinci veri kaynağı (Open-Meteo, olmazsa MET Norway + İzmir BB ölçümleri)
    let havaKart = "";
    if (hv) {
      if (hv.ok) {
        const ist = hv.istasyonlar.find((x) => x.ad === hv.yakinIstasyon) ?? hv.istasyonlar[0];
        const h = hv.havaDurumu;
        const yagisVar = h?.yagisVar ?? (h?.yagisOlasiligi ?? 0) >= 50;
        const kotu = (ist?.aqi ?? 0) > 40 || yagisVar || (h && (h.derece >= 32 || h.derece <= 3));
        const tavsiye = kotu
          ? `${yurume > 0 ? `Toplam ~${yurume} dk yürüyeceksin. ` : ""}Bu havada ${yagisVar ? "yağış bekleniyor" : "koşullar elverişli değil"}; mümkünse yürüme süresi kısa olan seçeneği tercih et.`
          : yurume > 0
            ? `Toplam ~${yurume} dk yürüyeceksin; hava yürümek için uygun görünüyor.`
            : "Bu rotada yürüyüş gerekmiyor; hava durumu yola çıkmak için uygun görünüyor.";
        havaKart = `${bayatKarti(hv)}<div class="kart varis-hava"><div class="bolum-baslik">Varışta hava · ${esc(j.nereye.ad)}</div>
          <div class="satir"><div class="aqi-yuvarlak" style="--c:${aqiRenk(ist?.aqi)}">${ist?.aqi ?? "–"}</div><div><h3>Hava kalitesi: ${esc(ist?.yorum ?? "veri yok")}</h3><div class="kucuk-yazi soluk">${esc(hv.yakinIstasyon)} istasyonu${h ? ` · ${Math.round(h.derece)}° · ${esc(h.aciklama)} · ${esc(h.yagisYazi ?? `yağış ihtimali %${h.yagisOlasiligi ?? 0}`)}` : ""}</div></div></div>
          <div class="oneri ${kotu ? "orta" : "iyi"}" style="margin-top:10px"><h3>${kotu ? "Rotayı havaya göre seç" : "Yola çıkmak için uygun"}</h3><p>${esc(tavsiye)}</p></div></div>`;
      } else {
        havaKart = `<div class="durum"><h3>Varıştaki hava bilgisi alınamadı</h3><p>${esc(hv.kaynakAdi ? `${hv.kaynakAdi} şu an yanıt vermiyor.` : hv.hata)} Rota yine de gösteriliyor; hava hakkında tahmin yürütmüyoruz.</p></div>`;
      }
    }
    const nerede = sessiz ? gorunum.scrollTop : 0;
    sonucKutusu().innerHTML = `${modBar}${bilgiKart}
      <div class="kart ozet-kart"><div class="satir"><div><div class="buyuk">${s.toplamDk}<span style="font-size:16px;font-weight:600"> dk</span></div><div class="et">varış ~${esc(s.varis)} · ${aktarmaYazi}</div></div><span class="bosluk"></span>${durumRozeti(rotaKaynaklari, `canlı · ${esc(j.rotaSaati)}`, `kısmen tahmini · ${esc(j.rotaSaati)}`)}</div><div class="ad">${esc(j.nereden.ad)} → ${esc(j.nereye.ad)}</div></div>
      <div class="bolum-baslik">Yolculuk adımları</div>
      <div class="kart" id="adimlar">${s.yurumeBasDk > 0 ? `<div class="yuru">🚶 ~${s.yurumeBasDk} dk yürü · ${esc(s.bacaklar[0].binis.ad)}</div>` : ""}${bacaklar}${s.yurumeSonDk > 0 ? `<div class="yuru">🚶 İndikten sonra ~${s.yurumeSonDk} dk yürü</div>` : ""}</div>
      ${havaKart}
      ${j.secenekler.length > 1 ? `<div class="bolum-baslik">Seçenekler</div><div class="liste" id="rotaListe">${secenekListe}</div>` : ""}
      <p class="kucuk-yazi soluk">Süreler tahminidir (otobüste durak başı ~2 dk, yürüme ~75 m/dk). Her 30 sn'de bir canlı verilerle yenilenir.</p>`;
    $$("#rotaListe .kart", gorunum).forEach((k) => k.addEventListener("click", () => ((d.sec = Number(k.dataset.i)), this.goster())));
    $$("[data-tekrar]", gorunum).forEach((b) => b.addEventListener("click", () => this.yukle()));
    if (sessiz) gorunum.scrollTop = nerede;
  },
  /** Üstteki ulaşım şekli seçici: toplu taşıma / araba / yürüyerek, her birinin süresiyle. */
  modCubugu(j, s) {
    const d = D.rota;
    const ar = d.arabaSon;
    const sureYaz = (dk) => (dk >= 60 ? `${Math.floor(dk / 60)} sa${dk % 60 ? ` ${dk % 60} dk` : ""}` : `${dk} dk`);
    const turler = s ? [...new Set(s.bacaklar.map((b) => TUR_SIMGE[b.tur] ?? ""))].join(" ") : "";
    const btn = (mod, ikon, ad, deger, alt) =>
      `<button type="button" class="mod-dugme" data-mod="${mod}" aria-pressed="${(d.mod || "toplu") === mod}"><span class="mod-ust">${ikon} ${ad}</span><b>${deger}</b><small>${alt}</small></button>`;
    return `<div class="mod-sec" role="group" aria-label="Ulaşım şekli">
      ${btn("toplu", "🚌", "Toplu taşıma", s ? sureYaz(s.toplamDk) : "—", s ? `${turler} · ${s.aktarma ? `${s.aktarma} aktarma` : "aktarmasız"}` : "şu an sefer yok")}
      ${btn("araba", "🚗", "Araba", ar?.ok ? sureYaz(ar.sureDk) : "—", ar?.ok ? `${(ar.mesafeM / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km · trafiksiz` : "veri yok")}
      ${btn("yuru", "🚶", "Yürüyerek", ar?.ok || ar?.yuruDk ? sureYaz(ar.yuruDk) : j ? sureYaz(Math.max(1, Math.round((mesafeKm(j.nereden, j.nereye) * 1300) / 75))) : "—", "tahmini")}
    </div>`;
  },
  /** Araba veya yürüyerek seçiliyken: OSRM yolu (araba) ya da kuş uçuşu çizgi (yürüme). */
  digerMod(modBar, sessiz) {
    const d = D.rota;
    const j = d.son;
    const ar = d.arabaSon;
    const A = j.nereden;
    const B = j.nereye;
    const simdi = Date.now();
    const saat = (dk) => new Date(simdi + dk * 60_000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
    const toplu = j.secenekler[0];
    haritayiTemizle();
    const uclar = () => {
      isaretciEkle({ enlem: A.enlem, boylam: A.boylam, html: '<div class="uc" style="--c:#5FD6C8">A</div>', ofset: "orta", z: 6 });
      isaretciEkle({ enlem: B.enlem, boylam: B.boylam, html: '<div class="uc" style="--c:#F2985B">B</div>', ofset: "orta", z: 6 });
    };
    const karsilastir = toplu ? `<p class="kucuk-yazi soluk">Toplu taşımayla ~${toplu.toplamDk} dk (${toplu.bacaklar.map((b) => `${TUR_SIMGE[b.tur] ?? ""} ${esc(b.kod)}`).join(" → ")}).</p>` : "";
    let govde;
    if (d.mod === "araba") {
      if (!ar?.ok) {
        uclar();
        govde = `<div class="durum"><h3>Araç rotası alınamadı</h3><p>${esc(ar?.hata ?? "OSRM araç rotası servisi şu an yanıt vermiyor.")} Süre uydurmuyoruz; toplu taşıma seçeneğine bakabilirsin.</p><button type="button" class="dugme kucuk" data-tekrar>Tekrar dene</button></div>`;
      } else {
        katmanEkle(cizgiKatmani([{ noktalar: ar.yol, renk: "#4C8DFF", kalinlik: 6 }]));
        uclar();
        if (!sessiz) harita.sigdir([A, B, ...ar.yol], bosluk());
        const km = (ar.mesafeM / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
        govde = `<div class="kart ozet-kart"><div class="satir"><div><div class="buyuk">${ar.sureDk}<span style="font-size:16px;font-weight:600"> dk</span></div><div class="et">arabayla · ${km} km · varış ~${saat(ar.sureDk)}</div></div><span class="bosluk"></span><span class="rozet">trafiksiz tahmin</span></div><div class="ad">${esc(A.ad)} → ${esc(B.ad)}</div></div>
          <div class="durum bos"><h3>Bu süreye trafik dahil değil</h3><p>OpenStreetMap yol ağı ve hız sınırlarından hesaplanır. Akşam ve sabah yoğunluğunda daha uzun sürebilir; park yeri aramak da dahil değil.</p></div>
          ${karsilastir}`;
      }
    } else {
      katmanEkle(cizgiKatmani([{ noktalar: [A, B], renk: "#9AA8AD", kalinlik: 4 }]));
      uclar();
      if (!sessiz) harita.sigdir([A, B], bosluk());
      const dk = ar?.yuruDk ?? Math.max(1, Math.round((mesafeKm(A, B) * 1300) / 75));
      const m = ar?.yuruMesafeM ?? Math.round(mesafeKm(A, B) * 1300);
      govde = `<div class="kart ozet-kart"><div class="satir"><div><div class="buyuk">${dk >= 60 ? `${Math.floor(dk / 60)}<span style="font-size:16px;font-weight:600"> sa</span> ${dk % 60}` : dk}<span style="font-size:16px;font-weight:600"> dk</span></div><div class="et">yürüyerek · ~${(m / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km · varış ~${saat(dk)}</div></div><span class="bosluk"></span><span class="rozet">tahmini</span></div><div class="ad">${esc(A.ad)} → ${esc(B.ad)}</div></div>
        <div class="durum bos"><h3>Kaba bir tahmin</h3><p>Kuş uçuşu mesafenin 1,3 katı ve dakikada ~75 m yürüyüşle hesaplandı. Haritadaki çizgi yolu değil, iki noktayı gösterir.</p></div>
        ${dk > 45 ? '<p class="kucuk-yazi" style="color:var(--uyari)">Yürümek için uzun bir mesafe; toplu taşıma veya araba daha uygun olabilir.</p>' : ""}
        ${karsilastir}`;
    }
    sonucKutusu().innerHTML = `${modBar}${govde}`;
    $$("[data-tekrar]", gorunum).forEach((b) => b.addEventListener("click", () => ((d.arabaSon = null), this.yukle())));
  },
  yenile() {
    this.yukle({ sessiz: true });
  },
};
// Ulaşım şekli düğmeleri (rota sonucu her çizildiğinde yeniden oluşur; tek dinleyici yeter)
gorunum.addEventListener("click", (e) => {
  const b = e.target.closest(".mod-dugme");
  if (!b || aktif !== "rota" || !D.rota.son) return;
  D.rota.mod = b.dataset.mod;
  SEKMELER.rota.goster();
});
// İki nokta arası kuş uçuşu km
function mesafeKm(a, b) {
  const r = Math.PI / 180;
  const x = (b.boylam - a.boylam) * r * Math.cos(((a.enlem + b.enlem) / 2) * r);
  const y = (b.enlem - a.enlem) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

// ===================== KAYNAK DURUMU =====================
let derece = null;
let kaynakOzeti = "";
function derecePill() {
  $("#kaynakYazi").innerHTML = `İzmir Canlı · <span id="derece">${derece == null ? "--°" : Math.round(derece) + "°"}</span>${kaynakOzeti ? ` · <span class="soluk">${kaynakOzeti}</span>` : ""}`;
}
const kaynakKutu = $("#kaynakKutu");
const kaynakDugme = $("#kaynakDugme");
let kaynakVeri = null;
async function kaynakYukle() {
  const j = await api("kaynaklar");
  if (!j.ok) {
    kaynakOzeti = "sunucuya ulaşılamadı";
    derecePill();
    $("#kaynakNokta").className = "nokta hata";
    return;
  }
  kaynakVeri = j;
  const ok = j.kaynak.filter((k) => k.durum === "çalışıyor").length;
  kaynakOzeti = `${ok}/${j.kaynak.length} kaynak`;
  derecePill();
  $("#kaynakNokta").className = "nokta " + (ok === j.kaynak.length ? "" : ok === 0 ? "hata" : "bayat");
  if (!kaynakKutu.hidden) kaynakCiz();
}
const MOD = [["normal", "Normal", ""], ["onbellek", "Önbellek", "u"], ["kapali", "Kapalı", "h"]];
function kaynakCiz() {
  const j = kaynakVeri;
  if (!j) return;
  kaynakKutu.innerHTML = `<h4>Veri kaynakları ${j.simulasyon ? '<span class="demo-rozet">DEMO MODU</span>' : ""}</h4>
    ${j.kaynak
      .map(
        (k) => `<div class="k-satir"><span class="nokta ${k.durum === "çalışıyor" ? "" : "hata"}"></span><div><div>${esc(k.kaynak)}</div><div class="ms">${k.durum === "çalışıyor" ? `${k.sureMs} ms` : esc(k.not ?? "yanıt yok")}${k.simule === "onbellek" ? ' · <b style="color:var(--uyari)">önbellekten</b>' : ""}${k.simule === "kapali" ? ' · <b style="color:var(--hata)">kapatıldı</b>' : ""}</div></div>
        ${j.simulasyon ? `<div class="k-sim">${MOD.map(([m, ad, s]) => `<button type="button" class="${s}" data-k="${k.kod}" data-m="${m}" aria-pressed="${k.simule === m}" title="${ad}">${ad[0]}</button>`).join("")}</div>` : '<span class="ms"></span>'}</div>`,
      )
      .join("")}
    <div class="k-satir"><span class="nokta"></span><div>Ulaşım ağı ve ücret belgeleri</div><span class="ms">gömülü</span></div>
    <div class="kaynak-alt">Önbellek: ${j.onbellek === "redis" ? "Redis" : "sunucu belleği"}. ${j.simulasyon ? 'N = normal, Ö = canlı servis düştü ama önbellekte eski veri var, K = hiç veri yok. <button type="button" class="dugme kucuk ikincil" id="hepsiNormal" style="margin-top:8px">Hepsini normale döndür</button>' : "Bir kaynak çökerse önbellekteki son veri uyarıyla gösterilir."}</div>`;
  $$(".k-sim button", kaynakKutu).forEach((b) =>
    b.addEventListener("click", async () => {
      await api("simule", {}, { method: "POST", body: JSON.stringify({ kaynak: b.dataset.k, mod: b.dataset.m }), headers: { "content-type": "application/json" } });
      await kaynakYukle();
      kartlariYukle();
      SEKMELER[aktif]?.yenile?.();
    }),
  );
  $("#hepsiNormal")?.addEventListener("click", async () => {
    await api("simule", {}, { method: "POST", body: JSON.stringify({ kaynak: "hepsi", mod: "normal" }), headers: { "content-type": "application/json" } });
    await kaynakYukle();
    kartlariYukle();
    SEKMELER[aktif]?.yenile?.();
  });
}
kaynakDugme.addEventListener("click", () => {
  kaynakKutu.hidden = !kaynakKutu.hidden;
  kaynakDugme.setAttribute("aria-expanded", String(!kaynakKutu.hidden));
  if (!kaynakKutu.hidden) (kaynakCiz(), kaynakYukle());
});
document.addEventListener("click", (e) => {
  if (!kaynakKutu.hidden && !e.target.closest("#kaynaklar")) {
    kaynakKutu.hidden = true;
    kaynakDugme.setAttribute("aria-expanded", "false");
  }
});

// ===================== ALT KARTLAR =====================
const KART = { otobus: "ocOtobus", eczane: "ocEczane", hava: "ocHava", etkinlik: "ocEtkinlik" };
function kartYaz(sekme, j, deger, alt, renk) {
  const kart = $(`.ozet-cam[data-sekme="${sekme}"]`);
  const nokta = $(".nokta", kart);
  const bayat = (j.kaynaklar ?? []).some((k) => k.durum === "bayat");
  kart.classList.toggle("hata", !j.ok);
  nokta.className = "nokta " + (!j.ok ? "hata" : bayat ? "bayat" : "");
  const el = $("#" + KART[sekme]);
  const altEl = $("#" + KART[sekme] + "Alt");
  if (!j.ok) {
    el.textContent = "Veri yok";
    el.style.color = "";
    altEl.textContent = j.kaynakAdi ? `${j.kaynakAdi} yanıt vermiyor` : "Sunucuya ulaşılamadı";
    return;
  }
  el.innerHTML = deger;
  el.style.color = renk ?? "";
  const eskiMi = bayat ? ` · önbellek ${yas((j.kaynaklar.find((k) => k.durum === "bayat") ?? {}).yasSn ?? 0)} önce` : "";
  altEl.textContent = alt + eskiMi;
}
async function kartlariYukle() {
  const [o, e, h, t] = await Promise.all([api("otobus", { hat: "35" }), api("eczane", { yer: "Konak", adet: 1 }), api("hava", { yer: "Alsancak" }), api("etkinlik", { gun: 7, adet: 80 })]);
  kartYaz("otobus", o, `${o.otobusler?.length ?? 0}<small>otobüs</small>`, `Hat 35 · ${o.hatAdi ? baslik(o.hatAdi) : "canlı konum"}`);
  kartYaz("eczane", e, `${e.toplam}<small>bugün</small>`, e.eczaneler?.[0] ? `Konak'a en yakın: ${e.eczaneler[0].ad}` : "nöbetçi eczane");
  const ist = h.ok ? (h.istasyonlar.find((x) => x.ad === h.yakinIstasyon) ?? h.istasyonlar[0]) : null;
  kartYaz("hava", h, `${ist?.aqi ?? "–"}<small>${esc(ist?.yorum ?? "veri yok")}</small>`, h.ok ? `${h.yakinIstasyon}${h.havaDurumu ? ` · ${Math.round(h.havaDurumu.derece)}°` : ""}` : "", aqiRenk(ist?.aqi));
  const ilgi = ilgiOku();
  const sana = ilgi && !ilgi.atlandi && t.ok ? oner(t.etkinlikler, ilgi, 1)[0] : null;
  kartYaz("etkinlik", t, `${t.toplam}<small>etkinlik · 7 gün</small>`, sana ? `Sana: ${sana.e.ad}` : (t.etkinlikler?.[0]?.ad ?? "yaklaşan etkinlik yok"));
  if (h.ok && h.havaDurumu) {
    derece = h.havaDurumu.derece;
    derecePill();
  }
}

// ===================== KOMUT KUTUSU =====================
// Kural tabanlı: yapay zekâ çağırmaz. Cümleyi komut.js çözer, aynı /api uç noktalarını (yani MCP araçlarının verisini) çağırır.
const komutGiris = $("#komut");
const komutKutu = $("#komutKutu");
let komutZaman = null;
function komutKutuAc(html, sureMs = 0) {
  clearTimeout(komutZaman);
  komutKutu.innerHTML = html;
  komutKutu.hidden = false;
  if (sureMs) komutZaman = setTimeout(() => (komutKutu.hidden = true), sureMs);
}
function ornekler(baslik = "Şunları deneyebilirsin") {
  komutKutuAc(
    `<h4>${esc(baslik)}</h4>${ORNEKLER.map((o) => `<button type="button" class="komut-ornek">${esc(o)}</button>`).join("")}<p class="kucuk-yazi soluk" style="margin:6px 8px 2px">Bu kutu kural tabanlıdır: yapay zekâ çağırmaz, ücretsiz çalışır. Serbest sohbet için bir dil modeli gerekir; o projenin ayrı, ücretli son adımıdır.</p><div class="pro-satir"><span>${hakYazisi()}</span><button type="button" class="pro-gecis">${proMu() ? "Pro'dan çık" : "Pro'ya geç"}</button></div>`,
  );
  $$(".komut-ornek", komutKutu).forEach((b) => b.addEventListener("click", () => ((komutGiris.value = b.textContent), komutCalistir(b.textContent))));
  $(".pro-gecis", komutKutu).addEventListener("click", (e) => {
    e.stopPropagation();
    if (proMu()) {
      proAyarla(false);
      ornekler(baslik);
    } else {
      komutKutu.hidden = true;
      proGoster();
    }
  });
}
function komutCalistir(metin) {
  const r = komutAnla(metin);
  if (!r) {
    ornekler("Bunu anlayamadım");
    komutKutu.insertAdjacentHTML("afterbegin", `<div class="komut-anladim komut-yok" style="margin-bottom:6px"><div><b>"${esc(metin)}"</b> için bir araç eşleştiremedim.</div><p>Uydurma cevap vermek yerine söylüyorum. Şöyle sorabilirsin: "Konak'a nasıl giderim", "Bornova'dan Alsancak'a arabayla", "yakınımdaki eczane", "yarın hava", "bu akşam konser", "35 nerede", "en yakın metro".</p></div>`);
    return;
  }
  // Selamlaşma: hak harcamaz, araç çağırmaz
  if (r.niyet === "selam") {
    komutKutuAc(`<div class="komut-anladim"><div><b>Merhaba!</b> Ben kural tabanlı bir asistanım; İzmir'de ulaşım, eczane, hava ve etkinlik sorularını anlarım.</div><p>Ör. "Karşıyaka'dan Konak'a nasıl giderim", "arabayla Bornova'ya kaç dakika", "bu akşam ne yapsam".</p></div>`, 8000);
    return;
  }
  // Nöbetçi eczane acil olabileceği için hak harcamaz
  if (r.niyet !== "eczane" && !hakKullan()) {
    komutKutu.hidden = true;
    komutGiris.blur();
    proGoster();
    return;
  }
  komutKutuAc(`<div class="komut-anladim"><div>Anladım: <b>${esc(r.ozet)}</b></div><div>Çağrılan MCP aracı: <code>${esc(r.arac)}</code></div><div class="kucuk-yazi soluk">${hakYazisi()}</div></div>`, 6000);
  switch (r.niyet) {
    case "rota":
      Object.assign(D.rota, { nereden: r.nereden, neredenKonum: null, nereye: r.nereye, hava: true, mod: r.mod || "toplu" });
      sekmeAc("rota");
      break;
    case "eczane":
      Object.assign(D.eczane, { konum: null, konumAdi: false });
      if (r.yer) D.eczane.yer = r.yer;
      sekmeAc("eczane");
      if (r.konum) $("#konumum")?.click();
      break;
    case "hava":
      Object.assign(D.hava, { konum: null, konumAdi: false });
      if (r.yer) D.hava.yer = r.yer;
      sekmeAc("hava");
      if (r.konum) $("#konumum")?.click();
      break;
    case "etkinlik":
      Object.assign(D.etkinlik, { kategori: r.kategori, gun: [0, 7, 14, 30].includes(r.gun) ? r.gun : 7 });
      sekmeAc("etkinlik");
      break;
    case "durak":
      D.durak.ad = r.ad;
      sekmeAc("durak");
      SEKMELER.durak.ara(r.ad);
      break;
    case "yakin":
      Object.assign(D.durak, { ad: r.yer, son: null, secili: null });
      sekmeAc("durak");
      if (r.konum)
        konumAl()
          .then((k) => (benGoster(k), SEKMELER.durak.yakin(`Konumum @ ${k.enlem.toFixed(5)},${k.boylam.toFixed(5)}`, r.turler)))
          .catch((e) => (sonucKutusu().innerHTML = `<div class="durum bos"><h3>Konum alınamadı</h3><p>${esc(e.message)} Bir yer adıyla sor, ör. "Konak'a yakın ${r.turler[0] === "vapur" ? "iskele" : "metro"}".</p></div>`));
      else SEKMELER.durak.yakin(r.yer, r.turler);
      break;
    case "otobus":
      D.otobus.hat = r.hat;
      sekmeAc("otobus");
      break;
  }
  komutGiris.blur();
}
$("#komutForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const m = komutGiris.value.trim();
  if (m) komutCalistir(m);
});
// ---------- Sesle sor (tarayıcının ses tanıması; desteklemeyen tarayıcıda düğme görünmez) ----------
const SesTanima = window.SpeechRecognition || window.webkitSpeechRecognition;
const mikDugme = $("#komutMik");
let tanima = null;
if (SesTanima) {
  mikDugme.hidden = false;
  mikDugme.addEventListener("click", (e) => {
    e.stopPropagation();
    if (tanima) return tanima.stop();
    tanima = new SesTanima();
    tanima.lang = "tr-TR";
    tanima.interimResults = true;
    tanima.maxAlternatives = 1;
    let son = "";
    let hata = null;
    tanima.onstart = () => {
      mikDugme.classList.add("dinliyor");
      mikDugme.setAttribute("aria-label", "Dinlemeyi durdur");
      komutGiris.value = "";
      komutKutuAc(`<div class="komut-anladim"><div><b>Dinliyorum…</b> Örneğin "Bornova'dan Konak'a nasıl giderim" de.</div><p>Konuşmayı tarayıcının kendi ses tanıma servisi metne çevirir; ardından kural tabanlı kutu çalışır.</p></div>`);
    };
    tanima.onresult = (ev) => {
      son = [...ev.results].map((r) => r[0].transcript).join(" ").trim();
      komutGiris.value = son;
    };
    tanima.onerror = (ev) => (hata = ev.error);
    tanima.onend = () => {
      mikDugme.classList.remove("dinliyor");
      mikDugme.setAttribute("aria-label", "Sesle sor");
      tanima = null;
      if (son) return komutCalistir(son);
      const MESAJ = {
        "not-allowed": "Mikrofon izni verilmedi. Adres çubuğundaki izinlerden mikrofona izin verip tekrar dene.",
        "service-not-allowed": "Bu tarayıcıda ses tanıma kullanılamıyor. Sorunu yazarak sorabilirsin.",
        "audio-capture": "Mikrofon bulunamadı.",
        network: "Ses tanıma servisine ulaşılamadı (internet gerekiyor). Sorunu yazarak sorabilirsin.",
      };
      const metin = MESAJ[hata] ?? "Ses algılanamadı. Mikrofona biraz daha yakın konuşup tekrar dene.";
      komutKutuAc(`<div class="komut-anladim komut-yok"><div><b>Duyamadım.</b></div><p>${esc(metin)}</p></div>`, 6000);
    };
    try {
      tanima.start();
    } catch {
      tanima = null;
    }
  });
}

komutGiris.addEventListener("focus", () => !komutGiris.value.trim() && ornekler());
komutGiris.addEventListener("input", () => komutGiris.value.trim() && (komutKutu.hidden = true));
komutGiris.addEventListener("keydown", (e) => e.key === "Escape" && ((komutKutu.hidden = true), komutGiris.blur()));
document.addEventListener("click", (e) => !e.target.closest("#komutForm") && (komutKutu.hidden = true));

// ---------- Panel ----------
$("#panelKapat").addEventListener("click", panelKapat);
document.addEventListener("keydown", (e) => e.key === "Escape" && panelAcik() && !e.target.closest("input") && panelKapat());

// ---------- Başlangıç ----------
(async () => {
  const saat = () => ($("#saat").textContent = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date()));
  saat();
  setInterval(saat, 30_000);
  const j = await api("ozet");
  if (j.ok) {
    ozet = j;
    duraklarKatmani = harita.katmanEkle(noktaKatmani(j.duraklar));
  }
  izmirGenel();
  kartlariYukle();
  kaynakYukle();
  setInterval(() => !document.hidden && (kaynakYukle(), kartlariYukle()), 60_000);
  // Bağlantıyla doğrudan açma: ?q=Bornova'dan Konak'a  veya  ?sekme=hava
  const url = new URLSearchParams(location.search);
  if (url.get("q")) ((komutGiris.value = url.get("q")), komutCalistir(url.get("q")));
  else if (SEKMELER[url.get("sekme")]) sekmeAc(url.get("sekme"));
  // İlk girişte kişisel sorular (bir kez; ?ilgi=0 göstermez, ?ilgi=sifirla yeniden sorar)
  else if (!ilgiOku() && url.get("ilgi") !== "0")
    setTimeout(() => sorulariGoster((v) => {
      if (v) sekmeAc("etkinlik");
      kartlariYukle();
    }), 700);
})();
