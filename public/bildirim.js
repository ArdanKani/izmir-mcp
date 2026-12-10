// Otobüs ve vapur bildirimleri (Pro özelliği).
//
// Otobüs: duraktaki "yaklaşan otobüsler" listesinden bir otobüs seçilir; 20 sn'de bir aynı canlı veri (/api/yaklasan,
// MCP'deki duraga_yaklasan_otobusler) sorulur ve otobüs 2 durak kalınca haber verilir.
// Vapur: rotadaki vapur bacağında "kalkıştan 10 dk önce hatırlat"; kalkış saati rotanın İZDENİZ verisinden gelir.
//
// Bildirimler sayfa açıkken çalışır (sunucu tarafında bildirim servisi yok). Tarayıcı izin verirse sistem bildirimi,
// vermezse yalnızca sayfa içi bildirim gösterilir (sayfa içi bildirim her durumda çıkar). Veri alınamazsa bunu söyler, tahminle "geldi" demez.

const OTOBUS_ESIK = 2; // kaç durak kalınca haber verilsin
const VAPUR_ONCE_DK = 10;
const OTOBUS_ARALIK_MS = 20_000;
const EN_FAZLA_MS = 90 * 60_000;

let getir = null;
/** app.js'deki api() yardımcısını verir (iOS uygulamasında sunucu adresi farklı olduğu için). */
export function bildirimKur(api) {
  getir = api;
}

const izlenen = new Map(); // anahtar -> { iptal() }

export const izleniyorMu = (anahtar) => izlenen.has(anahtar);

export function izlemeBitir(anahtar) {
  izlenen.get(anahtar)?.iptal();
  izlenen.delete(anahtar);
  degisti();
}

function degisti() {
  dispatchEvent(new CustomEvent("bildirim-degisti"));
}

async function izinIste() {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    return (await Notification.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

export function bildir(baslik, metin, tur = "") {
  if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
    try {
      new Notification(baslik, { body: metin, tag: baslik });
    } catch {
      /* bazı tarayıcılar sayfadan doğrudan bildirime izin vermez; sayfa içi bildirim yine gösterilir */
    }
  }
  let kutu = document.getElementById("bildirimler");
  if (!kutu) {
    kutu = document.createElement("div");
    kutu.id = "bildirimler";
    kutu.setAttribute("aria-live", "assertive");
    document.body.append(kutu);
  }
  const el = document.createElement("div");
  el.className = `bildirim ${tur}`;
  el.innerHTML = `<b></b><span></span><button type="button" aria-label="Kapat">×</button>`;
  el.querySelector("b").textContent = baslik;
  el.querySelector("span").textContent = metin;
  el.querySelector("button").addEventListener("click", () => el.remove());
  kutu.append(el);
  setTimeout(() => el.remove(), 15_000);
}

/** Bir durağa yaklaşan belirli bir otobüsü izler. */
export function otobusIzle({ durakId, durakAd, otobusId, hat, kalanDurak }) {
  const anahtar = `otobus:${durakId}:${otobusId}`;
  if (izlenen.has(anahtar)) return izlemeBitir(anahtar);
  izinIste(); // cevabı beklemeden izlemeye başla (izin penceresi açık kalsa da çalışsın)
  const bas = Date.now();
  let zaman = 0;
  let hataSayisi = 0;
  let enAz = kalanDurak ?? 99;
  const bitir = () => izlemeBitir(anahtar);

  const kontrol = async () => {
    if (!izlenen.has(anahtar)) return;
    if (Date.now() - bas > EN_FAZLA_MS) {
      bildir(`${hat} izlemesi bitti`, "90 dakika geçti; otobüs bu sürede durağa yaklaşmadı.", "uyari");
      return bitir();
    }
    const j = await getir("yaklasan", { id: durakId });
    if (!izlenen.has(anahtar)) return;
    if (!j.ok) {
      // Tek bir hatada vazgeçme; üst üste 3 hatada kullanıcıya söyle
      if (++hataSayisi === 3) bildir(`${hat} izlenemiyor`, "Canlı otobüs verisi şu an alınamıyor. Veri gelince izlemeye devam ediyoruz.", "uyari");
    } else {
      hataSayisi = 0;
      const o = j.otobusler.find((x) => x.otobusId === otobusId);
      if (!o) {
        // Liste dışına çıktı: çok yaklaşmıştıysa durağa gelmiş olabilir, değilse sefer değişmiş olabilir
        bildir(
          enAz <= OTOBUS_ESIK + 1 ? `${hat} durağa ulaştı` : `${hat} listeden çıktı`,
          enAz <= OTOBUS_ESIK + 1 ? `${durakAd} durağına gelmiş olmalı.` : `Bu otobüs artık ${durakAd} durağına yaklaşanlar arasında görünmüyor.`,
          enAz <= OTOBUS_ESIK + 1 ? "" : "uyari",
        );
        return bitir();
      }
      enAz = Math.min(enAz, o.kalanDurak);
      if (o.kalanDurak <= OTOBUS_ESIK) {
        bildir(`${hat} geliyor`, `${durakAd} durağına ${o.kalanDurak === 0 ? "geldi" : `${o.kalanDurak} durak kaldı (~${o.dk} dk)`}. Hazırlan!`);
        return bitir();
      }
    }
    zaman = setTimeout(kontrol, OTOBUS_ARALIK_MS);
  };

  izlenen.set(anahtar, { iptal: () => clearTimeout(zaman) });
  degisti();
  bildir(
    `${hat} izleniyor`,
    `${durakAd} durağına ${OTOBUS_ESIK} durak kalınca haber vereceğim. Sayfa açık kalmalı.`,
    "bilgi",
  );
  if (enAz <= OTOBUS_ESIK) kontrol();
  else zaman = setTimeout(kontrol, OTOBUS_ARALIK_MS);
}

/** "15:30" gibi bir kalkış saatinden VAPUR_ONCE_DK dakika önce hatırlatır. Saat İzmir saatidir. */
export function vapurHatirlat({ hat, iskele, saat }) {
  const anahtar = `vapur:${iskele}:${saat}`;
  if (izlenen.has(anahtar)) return izlemeBitir(anahtar);
  const [s, d] = String(saat).split(":").map(Number);
  if (!Number.isFinite(s) || !Number.isFinite(d)) return bildir("Hatırlatma kurulamadı", "Bu seferin kalkış saati bilinmiyor.", "uyari");
  // İzmir saatiyle şimdiki dakika (cihazın saat dilimi farklı olabilir)
  const [is, id] = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date())
    .split(":")
    .map(Number);
  let kalanDk = s * 60 + d - (is * 60 + id);
  if (kalanDk < -60) kalanDk += 24 * 60; // gece yarısını geçen sefer
  if (kalanDk <= 0) return bildir("Vapur kalkmış olabilir", `${iskele} ${saat} seferinin saati geçti.`, "uyari");

  izinIste();
  const gecikmeMs = Math.max(0, (kalanDk - VAPUR_ONCE_DK) * 60_000);
  const zaman = setTimeout(() => {
    bildir(`${hat}`, `${iskele} iskelesinden kalkışa ${Math.min(VAPUR_ONCE_DK, kalanDk)} dk kaldı (${saat}).`);
    izlemeBitir(anahtar);
  }, gecikmeMs);
  izlenen.set(anahtar, { iptal: () => clearTimeout(zaman) });
  degisti();
  bildir(
    "Vapur hatırlatması kuruldu",
    gecikmeMs
      ? `${saat} kalkışından ${VAPUR_ONCE_DK} dk önce haber vereceğim. Sayfa açık kalmalı.`
      : `Kalkışa ${kalanDk} dk kaldı.`,
    "bilgi",
  );
}
