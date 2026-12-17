// Web arayüzü sunucusu: tarayıcıdan açılan canlı İzmir haritası.
//
// MCP araçlarıyla AYNI veri katmanını (kaynak.ts: önbellek, yeniden deneme, devre kesici, bayat veri) kullanır;
// farkı, cevabı Claude için metin değil arayüz için JSON olarak vermesidir. Yapay zekâ modeli gerekmez, ücretsizdir.
//
//   GET  /                 arayüz (public/)
//   GET  /api/ozet         durak ağı + hat listesi + sürüm
//   GET  /api/otobus?hat=35
//   GET  /api/eczane?yer=Bornova   (veya enlem=..&boylam=..)
//   GET  /api/hava?yer=Alsancak
//   GET  /api/etkinlik?gun=7&kategori=Konser
//   GET  /api/durak?ad=Fahrettin   (veya enlem/boylam: yakındaki duraklar)
//   GET  /api/yaklasan?id=10368
//   GET  /api/rota?nereden=Bornova&nereye=Konak   (canlı, aktarmalı rota; ulasim_rota aracıyla aynı hesap)
//   GET  /api/yakin?yer=Mavibahçe&tur=metro   (en yakın metro/İZBAN/tramvay/iskele + otobüs durakları; tur boşsa hepsi)
//   GET  /api/yer-ara?q=yasar univ   (yazarken yer önerileri: gömülü veri + Photon/OpenStreetMap)
//        Seçilen öneri diğer uçlara "Ad @ enlem,boylam" biçiminde yer adı olarak verilebilir.
//   GET  /api/kaynaklar    kaynak sağlığı
//   POST /api/simule       {"kaynak":"eczane","mod":"normal|onbellek|kapali"}  (sadece WEB_SIMULASYON=1 iken)
//
// Ortam değişkenleri: PORT (varsayılan 8080), HOST, WEB_SIMULASYON=1 (demoda kaynak kapatma düğmesi)

import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { DUGUMLER, dugumAdi, hatAdi, noktaBul, yakinIstasyonlar, type Nokta, type RayliTur } from "./ag.js";
import { dkSaat, diziMi, yaklasanOtobusler, type OtobusKonum } from "./canli.js";
import { rotaCanli } from "./araclar/ulasim.js";
import { ETKINLIK_API, IZMIR_API, KAYNAKLAR, KaynakHatasi, SIMULE_COKUS, SIMULE_KAPALI, getir, yokla, type KaynakAdi, type Sonuc } from "./kaynak.js";
import { onbellek } from "./onbellek.js";
import { PHOTON_API, yerAra } from "./yerara.js";
import { aqiYorum, duzMetin, havaKodu, tarihYaz, type Eczane, type Etkinlik, type HavaOlcum, type Tahmin } from "./araclar/sehir.js";
import { HAVA_DURUMU_API, HAVA_YEDEK_API, HAVA_YEDEK_KIMLIK, havaTahmini } from "./havadurumu.js";
import { izmirSaati, mesafeM, sadelestir, sayi } from "./ortak.js";
import { DURAKLAR, GTFS_TARIHI, HATLAR, HAVA_ISTASYONLARI, durak, durakAra, durakHatlariListesi, yakinDuraklar } from "./veri.js";

const KOK = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = join(KOK, "public");
// Gece mekânları: OpenStreetMap'ten bir kez alınmış liste (data/gece.json). Etkinlik takvimi değildir, yalnızca mekân.
const GECE = JSON.parse(readFileSync(join(KOK, "data", "gece.json"), "utf8")) as { kaynak: string; tarih: string; lisans: string; mekanlar: { ad: string; tur: string; enlem: number; boylam: number }[] };
const SURUM: string = (JSON.parse(readFileSync(join(KOK, "package.json"), "utf8")) as { version: string }).version;
const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1"); // barındırmada dışarıya açık, yerelde sadece bu bilgisayar
const SIMULASYON = process.env.WEB_SIMULASYON === "1";
const HAVA_KALITE_API = process.env.HAVA_KALITE_API_URL ?? "https://air-quality-api.open-meteo.com/v1/air-quality";
const DURAK_BASI_DK = 2; // ulasim.ts ile aynı tahmin: durak başına ~2 dk
const KONAK = { ad: "İzmir merkez (Konak)", enlem: 38.4189, boylam: 27.1287 };
// Araç rotası: OSRM (OpenStreetMap yol ağı). Genel demo sunucusu anahtarsız ama "makul kullanım" şartlı; çok kullanıcıda kendi OSRM'ni kur.
const OSRM_API = process.env.OSRM_API_URL ?? "https://router.project-osrm.org/route/v1/driving";

class Hata extends Error {
  constructor(
    public kod: number,
    mesaj: string,
  ) {
    super(mesaj);
  }
}

interface KaynakBilgi {
  kaynak: KaynakAdi;
  ad: string;
  /** canlı: az önce alındı (veya taze önbellek). bayat: kaynak çöktü, eski veri gösteriliyor. hata: veri yok. */
  durum: "canli" | "bayat" | "hata";
  yasSn: number;
  not?: string;
}
const bilgi = (kaynak: KaynakAdi, r: Sonuc<unknown>): KaynakBilgi => ({ kaynak, ad: KAYNAKLAR[kaynak], durum: r.bayat ? "bayat" : "canli", yasSn: r.yasSn });
const hataBilgi = (kaynak: KaynakAdi, e: unknown): KaynakBilgi => ({
  kaynak,
  ad: KAYNAKLAR[kaynak],
  durum: "hata",
  yasSn: 0,
  not: e instanceof KaynakHatasi ? e.sebep : (e as Error).message,
});

const sinirla = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));
const sayiParam = (q: URLSearchParams, ad: string) => {
  const v = q.get(ad);
  if (v === null || v.trim() === "") return undefined;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};

/** Yer adını çözer; bulamazsa Türkçe hâl ekini atıp tekrar dener ("konaka" → "konak", "alsancakta" → "alsancak"). */
function yerCoz(ad: string): Nokta | undefined {
  // Arayüz "Konumumu kullan" deyince "38.42,27.14", öneri listesinden seçilen yer için "Ad @ 38.42,27.14" gönderir
  const k = /^(?:(.+?)\s*@\s*)?(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)$/.exec(ad.trim());
  if (k) {
    const [enlem, boylam] = [Number(k[2]), Number(k[3])];
    if (enlem < 35 || enlem > 43 || boylam < 24 || boylam > 31) throw new Hata(400, "Konum Türkiye'nin batısı dışında görünüyor.");
    return { ad: k[1]?.trim().slice(0, 80) || "Konumun", enlem, boylam };
  }
  const dogrudan = noktaBul(ad);
  if (dogrudan) return dogrudan;
  for (const ek of [/['’]?(?:dan|den|tan|ten)$/iu, /['’]?(?:ya|ye)$/iu, /['’]?(?:da|de|ta|te)$/iu, /['’]?(?:nin|nın|nun|nün)$/iu, /['’]?(?:a|e)$/iu]) {
    const kok = ad.replace(ek, "");
    if (kok !== ad && kok.length >= 3) {
      const n = noktaBul(kok);
      if (n) return n;
    }
  }
  return undefined;
}

function konumParam(q: URLSearchParams, varsayilan?: Nokta): Nokta | undefined {
  const enlem = sayiParam(q, "enlem");
  const boylam = sayiParam(q, "boylam");
  if (enlem !== undefined && boylam !== undefined) {
    if (enlem < 35 || enlem > 43 || boylam < 24 || boylam > 31) throw new Hata(400, "Konum Türkiye'nin batısı dışında görünüyor.");
    return { ad: "Konumun", enlem, boylam };
  }
  const yer = q.get("yer")?.trim();
  if (yer) {
    const n = yerCoz(yer);
    if (!n) throw new Hata(404, `"${yer}" yeri bulunamadı. Bir semt, durak, istasyon ya da bilinen bir yer (üniversite, AVM, hastane) dene.`);
    return n;
  }
  return varsayilan;
}

// ---------- Uç noktalar ----------

type Cevap = Record<string, unknown> & { arac: string; kaynaklar?: KaynakBilgi[] };

let ozetOnbellek: string | null = null;
function ozet(): Cevap {
  if (!ozetOnbellek) {
    const hatlar = new Map<string, string>();
    for (const h of HATLAR) if (!hatlar.has(h.hatNo) || h.yon === 0) hatlar.set(h.hatNo, h.ad);
    ozetOnbellek = JSON.stringify({
      duraklar: DURAKLAR.map((d) => [Math.round(d.enlem * 1e4) / 1e4, Math.round(d.boylam * 1e4) / 1e4]),
      hatlar: [...hatlar].map(([hatNo, ad]) => ({ hatNo, ad })).sort((a, b) => Number(a.hatNo) - Number(b.hatNo) || a.hatNo.localeCompare(b.hatNo)),
    });
  }
  const { duraklar, hatlar } = JSON.parse(ozetOnbellek) as { duraklar: number[][]; hatlar: { hatNo: string; ad: string }[] };
  return {
    arac: "gömülü veri",
    surum: SURUM,
    gtfs: GTFS_TARIHI,
    durakSayisi: duraklar.length,
    hatSayisi: hatlar.length,
    simulasyon: SIMULASYON,
    simule: simuleDurumu(),
    duraklar,
    hatlar,
    istasyonlar: HAVA_ISTASYONLARI.map((i) => ({ ad: i.ad, enlem: i.enlem, boylam: i.boylam })),
  };
}

async function otobus(q: URLSearchParams): Promise<Cevap> {
  const hat = (q.get("hat") ?? "").trim();
  if (!/^\d{1,4}$/.test(hat)) throw new Hata(400, "Hat numarası bir sayı olmalı (ör. 35).");
  const r = await getir<{ HataMesaj?: string; HatOtobusKonumlari?: OtobusKonum[] }>({
    kaynak: "otobus",
    url: `${IZMIR_API}/iztek/hatotobuskonumlari/${hat}`,
    tazeSn: 30,
    bayatSn: 600,
    dogrula: (v) => ((v as { HataMesaj?: string })?.HataMesaj ? (v as { HataMesaj: string }).HataMesaj : null),
  });
  const kayitlar = r.veri.HatOtobusKonumlari ?? [];
  const gorulen = new Set<number>();
  const otobusler = kayitlar
    .filter((o) => (gorulen.has(o.OtobusId) ? false : (gorulen.add(o.OtobusId), true)))
    .map((o) => {
      const enlem = sayi(o.KoorX);
      const boylam = sayi(o.KoorY);
      const yakin = yakinDuraklar(enlem, boylam, 1)[0];
      return { id: o.OtobusId, yon: o.Yon, enlem, boylam, yakinDurak: yakin?.ad ?? null, yakinMesafe: yakin?.mesafe ?? null };
    })
    .filter((o) => Number.isFinite(o.enlem) && Number.isFinite(o.boylam));
  const guzergah = HATLAR.filter((h) => String(h.hatNo) === hat).map((h) => ({
    yon: h.yon,
    ad: h.ad,
    duraklar: h.duraklar.flatMap((id) => {
      const d = durak(id);
      return d ? [{ id: d.id, ad: d.ad, enlem: d.enlem, boylam: d.boylam }] : [];
    }),
  }));
  return { arac: "otobus_konumlari", hat, hatAdi: guzergah[0]?.ad ?? null, otobusler, kayitSayisi: kayitlar.length, guzergah, kaynaklar: [bilgi("otobus", r)] };
}

async function eczane(q: URLSearchParams): Promise<Cevap> {
  const adet = sinirla(Number(q.get("adet") ?? 8), 1, 20);
  const konum = konumParam(q, { ad: KONAK.ad, enlem: KONAK.enlem, boylam: KONAK.boylam });
  const r = await getir<Eczane[]>({ kaynak: "eczane", url: `${IZMIR_API}/ibb/nobetcieczaneler`, tazeSn: 1800, bayatSn: 12 * 3600, dogrula: diziMi });
  const liste = r.veri
    .map((e) => {
      const enlem = sayi(e.LokasyonX);
      const boylam = sayi(e.LokasyonY);
      const konumVar = Number.isFinite(enlem) && Number.isFinite(boylam) && enlem > 0 && boylam > 0;
      return {
        ad: (e.Adi ?? "").trim(),
        telefon: (e.Telefon ?? "").trim(),
        adres: (e.Adres ?? "").trim(),
        bolge: (e.Bolge ?? "").trim(),
        bolgeAciklama: (e.BolgeAciklama ?? "").trim(),
        enlem: konumVar ? enlem : null,
        boylam: konumVar ? boylam : null,
        mesafe: konum && konumVar ? mesafeM(konum.enlem, konum.boylam, enlem, boylam) : null,
      };
    })
    .sort((a, b) => (a.mesafe ?? Infinity) - (b.mesafe ?? Infinity))
    .slice(0, adet);
  return { arac: "nobetci_eczaneler", yer: konum?.ad ?? null, konum: konum ?? null, toplam: r.veri.length, eczaneler: liste, kaynaklar: [bilgi("eczane", r)] };
}

type HavaNokta = { current: { time: string; european_aqi: number | null; pm2_5: number | null; pm10: number | null; nitrogen_dioxide: number | null; ozone: number | null } };

function havaOnerisi(aqi: number | null, t: Tahmin | null): { seviye: "iyi" | "orta" | "kotu"; baslik: string; metin: string } | null {
  if (aqi === null) return null;
  const i0 = t ? Math.max(0, t.hourly.time.findIndex((z) => z.slice(0, 13) === t.current.time.slice(0, 13))) : 0;
  const yagis = t ? Math.max(0, ...t.hourly.precipitation_probability.slice(i0, i0 + 6).map((o) => o ?? 0)) : 0;
  const yagisMm = t?.hourly.precipitation?.slice(i0, i0 + 6).reduce((a, b) => a + b, 0) ?? 0;
  const derece = t?.current.temperature_2m;
  const nedenler: string[] = [];
  if (yagis >= 50) nedenler.push(`önümüzdeki saatlerde yağış ihtimali %${yagis}`);
  if (yagisMm >= 1) nedenler.push("önümüzdeki saatlerde yağış bekleniyor");
  if (derece !== undefined && derece >= 32) nedenler.push(`hava sıcak (${derece}°C)`);
  if (derece !== undefined && derece <= 3) nedenler.push(`hava soğuk (${derece}°C)`);
  if (aqi <= 40) {
    return nedenler.length
      ? { seviye: "orta", baslik: "Hava temiz ama dikkat", metin: `Hava kalitesi ${aqiYorum(aqi)}, fakat ${nedenler.join(" ve ")}. Dışarıdaki aktiviteni buna göre planla.` }
      : { seviye: "iyi", baslik: "Dışarı çıkmak için güzel bir an", metin: `Hava kalitesi ${aqiYorum(aqi)}; koşu, bisiklet ve yürüyüş için uygun görünüyor.` };
  }
  if (aqi <= 60) return { seviye: "orta", baslik: "Hafif aktiviteler uygun", metin: "Hava kalitesi orta. Hassas gruplar (astım, kalp hastalığı) uzun süre dışarıda kalmamalı; yoğun egzersizi kısa tut." };
  return { seviye: "kotu", baslik: "Yoğun dış mekân egzersizinden kaçın", metin: `Hava kalitesi ${aqiYorum(aqi)}. Mümkünse yoğun egzersizi içeride yap, hassas grupların dışarı çıkışını azaltması iyi olur.` };
}

async function hava(q: URLSearchParams): Promise<Cevap> {
  const konum = konumParam(q, { ad: KONAK.ad, enlem: KONAK.enlem, boylam: KONAK.boylam })!;
  const enlemler = HAVA_ISTASYONLARI.map((i) => i.enlem.toFixed(4)).join(",");
  const boylamlar = HAVA_ISTASYONLARI.map((i) => i.boylam.toFixed(4)).join(",");
  const resmiIstek = { kaynak: "hava" as const, url: `${IZMIR_API}/ibb/cevre/havadegerleri/${izmirSaati().tarih}`, tazeSn: 3600, bayatSn: 3 * 24 * 3600, dogrula: diziMi };
  const [model, resmiIlk, durumu] = await Promise.allSettled([
    getir<unknown>({
      kaynak: "havaCanli",
      url: `${HAVA_KALITE_API}?latitude=${enlemler}&longitude=${boylamlar}&current=european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone&timezone=Europe%2FIstanbul`,
      tazeSn: 900,
      bayatSn: 6 * 3600,
    }),
    // Belediye ölçümü sadece ek bilgi (günlük PM10); servis sık sık askıda kaldığı için sayfayı ona bekletme.
    getir<HavaOlcum[]>({ ...resmiIstek, enFazlaMs: 2000 }),
    havaTahmini(konum.enlem, konum.boylam),
  ]);
  // Model de yoksa elde tek kaynak belediye: o zaman süren isteği sonuna kadar bekle.
  const resmi = model.status === "rejected" && resmiIlk.status === "rejected" ? (await Promise.allSettled([getir<HavaOlcum[]>(resmiIstek)]))[0] : resmiIlk;
  const kaynaklar: KaynakBilgi[] = [
    model.status === "fulfilled" ? bilgi("havaCanli", model.value) : hataBilgi("havaCanli", model.reason),
    resmi.status === "fulfilled" ? bilgi("hava", resmi.value) : hataBilgi("hava", resmi.reason),
    durumu.status === "fulfilled" ? bilgi(durumu.value.kaynak, durumu.value) : hataBilgi("havaDurumu", durumu.reason),
  ];
  if (model.status === "rejected" && resmi.status === "rejected") {
    throw model.reason instanceof KaynakHatasi ? model.reason : new Hata(503, "Hava kalitesi kaynaklarının ikisi de şu an yanıt vermiyor.");
  }

  const dizi: (HavaNokta | undefined)[] = model.status === "fulfilled" ? (Array.isArray(model.value.veri) ? (model.value.veri as HavaNokta[]) : [model.value.veri as HavaNokta]) : [];
  const resmiVeri = resmi.status === "fulfilled" ? resmi.value.veri : [];
  const istasyonlar = HAVA_ISTASYONLARI.map((ist, i) => {
    const c = dizi[i]?.current;
    const olc = resmiVeri.filter((o) => o.BolgeId === ist.bolgeId);
    const pm10 = olc.find((o) => o.GazAdi === "PM10")?.OlcumDegeri;
    const resmiPm10 = pm10 ? sayi(pm10) : NaN;
    return {
      ad: ist.ad,
      ilce: ist.ilce,
      enlem: ist.enlem,
      boylam: ist.boylam,
      mesafe: mesafeM(konum.enlem, konum.boylam, ist.enlem, ist.boylam),
      aqi: c?.european_aqi ?? null,
      yorum: c?.european_aqi != null ? aqiYorum(c.european_aqi) : null,
      pm25: c?.pm2_5 ?? null,
      pm10: c?.pm10 ?? null,
      no2: c?.nitrogen_dioxide ?? null,
      o3: c?.ozone ?? null,
      resmiPm10: Number.isFinite(resmiPm10) ? resmiPm10 : null,
      zaman: c?.time ?? null,
    };
  });
  const yakin = [...istasyonlar].sort((a, b) => a.mesafe - b.mesafe)[0];
  const t = durumu.status === "fulfilled" ? durumu.value.veri : null;
  const ihtimal = t?.daily.precipitation_probability_max[0] ?? null;
  const mm = t?.daily.precipitation_sum[0] ?? 0;
  const havaDurumu = t
    ? {
        derece: t.current.temperature_2m,
        hissedilen: t.current.apparent_temperature,
        aciklama: havaKodu(t.current.weather_code),
        kod: t.current.weather_code,
        ruzgar: t.current.wind_speed_10m,
        nem: t.current.relative_humidity_2m,
        enDusuk: t.daily.temperature_2m_min[0],
        enYuksek: t.daily.temperature_2m_max[0],
        yagisOlasiligi: ihtimal, // yedek kaynakta null
        yagisYazi: ihtimal !== null ? `yağış ihtimali %${ihtimal}` : mm >= 0.2 ? `beklenen yağış ${mm} mm` : "yağış beklenmiyor",
        yagisVar: ihtimal !== null ? ihtimal >= 50 : mm >= 1,
        yedek: durumu.status === "fulfilled" && durumu.value.kaynak === "havaYedek",
      }
    : null;
  return {
    arac: "hava_kalitesi + hava_durumu",
    konum,
    yakinIstasyon: yakin.ad,
    istasyonlar,
    havaDurumu,
    oneri: havaOnerisi(yakin.aqi, t),
    kaynaklar,
  };
}

/** Mekân: önce açıklamadaki "Yer: ..." satırı, yoksa metinde adı geçen bilinen bir salon; ikisi de yoksa null (uydurma yok). */
const BILINEN_MEKANLAR = [
  "Ahmed Adnan Saygun Sanat Merkezi",
  "Elhamra",
  "Aziz Vukolos",
  "Atlas Pavyonu",
  "Pakistan Pavyonu",
  "Göl Gazinosu",
  "Kültürpark",
  "Konak Metro Sanat Galerisi",
  "Bıçakçı Han",
  "Karşıyaka İskele Galeri",
  "Tarih ve Sanat Müzesi",
  "Kordon",
];
function etkinlikYeri(e: Etkinlik): string | null {
  const ham = `${e.kisaAciklama ?? ""}\n${(e.aciklama ?? "").replace(/<\/(p|li|div)>|<br\s*\/?>/gi, "\n")}`;
  const satir = duzMetin(ham.match(/\bYER\s*:\s*([^\n]{3,120})/i)?.[1] ?? "", 200)
    .split(/\s+(?:Ziyaret|Giriş|Saat|Tarih|Bilet|Ücret)\b|[|•]/i)[0]
    .trim();
  if (satir.length >= 3) return satir.slice(0, 70);
  const duz = duzMetin(ham, 3000).toLocaleLowerCase("tr");
  return BILINEN_MEKANLAR.find((m) => duz.includes(m.toLocaleLowerCase("tr"))) ?? null;
}

async function etkinlik(q: URLSearchParams): Promise<Cevap> {
  const gun = sinirla(Number(q.get("gun") ?? 7), 1, 90);
  const kategori = q.get("kategori")?.trim() || undefined;
  const arama = q.get("arama")?.trim() || undefined;
  const adet = sinirla(Number(q.get("adet") ?? 12), 1, 80);
  const r = await getir<Etkinlik[]>({ kaynak: "etkinlik", url: ETKINLIK_API, tazeSn: 3600, bayatSn: 2 * 24 * 3600, dogrula: diziMi });
  const bugun = izmirSaati().tarih;
  const bitisSiniri = new Date(Date.parse(bugun) + gun * 86_400_000).toISOString().slice(0, 10);
  const aranan = arama ? sadelestir(arama) : "";
  const liste = r.veri
    .filter((e) => {
      const bas = (e.sonrakiSeansBaslangic ?? "").slice(0, 10);
      const bit = (e.sonrakiSeansBitis ?? e.sonrakiSeansBaslangic ?? "").slice(0, 10);
      if (!bas || bit < bugun || bas > bitisSiniri) return false;
      if (kategori && !(e.kategoriler ?? []).some((k) => k.ad === kategori)) return false;
      if (aranan && !sadelestir(`${e.ad} ${e.kisaAciklama ?? ""} ${e.aciklama ?? ""}`).includes(aranan)) return false;
      return true;
    })
    .sort((a, b) => (a.sonrakiSeansBaslangic ?? "").localeCompare(b.sonrakiSeansBaslangic ?? ""));
  return {
    arac: "kultur_sanat_etkinlikleri",
    gun,
    toplam: liste.length,
    etkinlikler: liste.slice(0, adet).map((e) => {
      const bas = e.sonrakiSeansBaslangic;
      const bit = e.sonrakiSeansBitis;
      return {
        id: e.id ?? null,
        ad: e.ad.trim(),
        baslangic: bas,
        bitis: bit,
        yer: etkinlikYeri(e),
        // Görsel yalnızca belediyenin kendi sunucusundan gelirse gösterilir
        gorsel: /^https:\/\/kultursanatapi\.izmir\.bel\.tr\//.test(e.gorselUrl ?? "") ? e.gorselUrl : null,
        metin: duzMetin(`${e.kisaAciklama ?? ""} ${e.aciklama ?? ""}`, 700),
        kategoriler: (e.kategoriler ?? []).map((k) => k.ad),
        tarih: bit && bit.slice(0, 10) !== bas?.slice(0, 10) ? `${tarihYaz(bas)} – ${tarihYaz(bit)}` : tarihYaz(bas),
        yas: e.yasSiniriAdi,
        duzenleyen: e.organizator?.ad ?? null,
        ozet: duzMetin(e.kisaAciklama || e.aciklama, 220),
      };
    }),
    kaynaklar: [bilgi("etkinlik", r)],
  };
}

function durakAraEndpoint(q: URLSearchParams): Cevap {
  const ad = q.get("ad")?.trim();
  const enlem = sayiParam(q, "enlem");
  const boylam = sayiParam(q, "boylam");
  const duraklar =
    ad
      ? durakAra(ad, 8).map((d) => ({ id: d.id, ad: d.ad, enlem: d.enlem, boylam: d.boylam, mesafe: null as number | null }))
      : enlem !== undefined && boylam !== undefined
        ? yakinDuraklar(enlem, boylam, 6).map((d) => ({ id: d.id, ad: d.ad, enlem: d.enlem, boylam: d.boylam, mesafe: d.mesafe as number | null }))
        : null;
  if (!duraklar) throw new Hata(400, "Durak adı veya konum gerekli.");
  return { arac: "durak_ara", duraklar: duraklar.map((d) => ({ ...d, hatlar: durakHatlariListesi(d.id).slice(0, 14) })) };
}

/** Yazarken yer önerileri: gömülü veri + Photon (OpenStreetMap). ?q=yasar univ */
async function yerAraEndpoint(q: URLSearchParams): Promise<Cevap> {
  const sorgu = (q.get("q") ?? "").trim();
  if (sorgu.length < 2) return { arac: "yer_ara", yerel: [], osm: [] };
  const r = await yerAra(sorgu);
  const photon: KaynakBilgi =
    r.photon === "canli"
      ? { kaynak: "photon", ad: KAYNAKLAR.photon, durum: "canli", yasSn: 0 }
      : { kaynak: "photon", ad: KAYNAKLAR.photon, durum: r.photon === "onbellek" ? "bayat" : "hata", yasSn: 0, not: r.photonNot };
  return { arac: "yer_ara", yerel: r.yerel, osm: r.osm, kaynaklar: [photon] };
}

const RAYLI_TURLER: RayliTur[] =["metro", "izban", "tramvay", "vapur"];
/** Bir yere en yakın metro/İZBAN/tramvay/iskele (ve otobüs durakları). ?yer=Mavibahçe&tur=metro */
function yakin(q: URLSearchParams): Cevap {
  const istenen = (q.get("tur") ?? "").split(",").filter((t): t is RayliTur => (RAYLI_TURLER as string[]).includes(t));
  const turler = istenen.length ? istenen : RAYLI_TURLER;
  const n = konumParam(q);
  if (!n) throw new Hata(400, "Yer adı veya konum gerekli.");
  const istasyonlar = yakinIstasyonlar(n.enlem, n.boylam, turler, 4);
  // İstenen tür uzaktaysa (ör. Karşıyaka'da metro yok) diğer raylı/iskele seçeneklerini de öner
  const uzak = istenen.length > 0 && (istasyonlar[0]?.mesafe ?? Infinity) > 1500;
  return {
    arac: "durak_ara", // MCP'de aynı cevabı durak_ara verir (ad bir durak değil de yer olduğunda)
    yer: n,
    turler,
    istasyonlar,
    digerleri: uzak ? yakinIstasyonlar(n.enlem, n.boylam, RAYLI_TURLER.filter((t) => !istenen.includes(t)), 3) : [],
    duraklar: yakinDuraklar(n.enlem, n.boylam, 3).map((d) => ({ id: d.id, ad: d.ad, enlem: d.enlem, boylam: d.boylam, mesafe: d.mesafe, hatlar: durakHatlariListesi(d.id).slice(0, 10) })),
  };
}

async function rota(q: URLSearchParams): Promise<Cevap> {
  const nereden = q.get("nereden")?.trim();
  const nereye = q.get("nereye")?.trim();
  if (!nereden || !nereye) throw new Hata(400, "Nereden ve nereye gerekli (ör. Bornova → Konak).");
  const A = yerCoz(nereden);
  const B = yerCoz(nereye);
  if (!A || !B) throw new Hata(404, `"${!A ? nereden : nereye}" için durak, istasyon veya iskele bulunamadı. Bir semt, durak, metro/İZBAN istasyonu, iskele ya da bilinen bir yer (üniversite, AVM, hastane) dene.`);
  const h = await rotaCanli(A, B);
  const secenekler = h.gecerli.slice(0, 4).map((c) => ({
    toplamDk: c.toplamDk,
    varis: dkSaat(c.varisDk),
    aktarma: c.rota.bacaklar.length - 1,
    yurumeBasDk: c.rota.yurumeBasDk,
    yurumeSonDk: c.rota.yurumeSonDk,
    aktarmaYurumeDk: c.rota.aktarmaYurumeDk,
    aktarmaM: c.rota.aktarmaM,
    bacaklar: c.bacaklar.map((b) => {
      const i0 = b.hat.dugumler.indexOf(b.binis.i);
      const i1 = b.hat.dugumler.indexOf(b.inis.i, Math.max(i0, 0));
      const yol = (i0 >= 0 && i1 >= i0 ? b.hat.dugumler.slice(i0, i1 + 1) : [b.binis.i, b.inis.i]).map((i) => ({ enlem: DUGUMLER[i].enlem, boylam: DUGUMLER[i].boylam }));
      return {
        tur: b.hat.tur,
        hat: hatAdi(b),
        kod: b.hat.kod,
        binis: { ad: dugumAdi(b.binis), enlem: b.binis.enlem, boylam: b.binis.boylam },
        inis: { ad: dugumAdi(b.inis), enlem: b.inis.enlem, boylam: b.inis.boylam },
        durakSayisi: b.durakSayisi,
        surusDk: Math.round(b.surus),
        beklemeDk: Math.round(b.bekleme),
        binisSaat: dkSaat(b.binisDk),
        not: b.not,
        uyari: b.uyari ?? null,
        yol,
      };
    }),
  }));
  // Kaynak durumu: rotada kullanılan her tür için (canlı / önbellek / yanıt yok)
  const kaynakTurleri = new Map<KaynakAdi, string | null>();
  for (const s of secenekler)
    for (const b of s.bacaklar) {
      const k = b.tur as KaynakAdi;
      if (!kaynakTurleri.has(k) || (b.uyari && !kaynakTurleri.get(k))) kaynakTurleri.set(k, b.uyari);
    }
  const kaynaklar: KaynakBilgi[] = [...kaynakTurleri].map(([kaynak, uyari]) => {
    if (!uyari) return { kaynak, ad: KAYNAKLAR[kaynak], durum: "canli", yasSn: 0 };
    const dk = /(\d+) dakika önce/.exec(uyari);
    return dk ? { kaynak, ad: KAYNAKLAR[kaynak], durum: "bayat", yasSn: Number(dk[1]) * 60 } : { kaynak, ad: KAYNAKLAR[kaynak], durum: "hata", yasSn: 0, not: "tahmini bekleme süresi kullanıldı" };
  });
  return {
    arac: "ulasim_rota",
    nereden: A,
    nereye: B,
    rotaSaati: h.saat,
    secenekler,
    kullanilamayan: h.kullanilamayan,
    uyarilar: h.uyarilar,
    kaynaklar,
  };
}

interface OsrmCevap {
  code: string;
  routes: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[];
}

/** Arabayla süre ve yol (OSRM). Trafik hesaba katılmaz; bu yüzden arayüz "trafiksiz" diye yazar. Yürüme süresi kuş uçuşundan tahmindir. */
async function araba(q: URLSearchParams): Promise<Cevap> {
  const ad1 = q.get("nereden")?.trim();
  const ad2 = q.get("nereye")?.trim();
  if (!ad1 || !ad2) throw new Hata(400, "nereden ve nereye gerekli.");
  const A = yerCoz(ad1);
  const B = yerCoz(ad2);
  if (!A) throw new Hata(404, `"${ad1}" için yer bulunamadı.`);
  if (!B) throw new Hata(404, `"${ad2}" için yer bulunamadı.`);
  const kus = mesafeM(A.enlem, A.boylam, B.enlem, B.boylam);
  const yuruDk = Math.max(1, Math.round((kus * 1.3) / 75)); // sokaklar düz değil: kuş uçuşu × 1,3; ~75 m/dk
  const url = `${OSRM_API}/${A.boylam.toFixed(5)},${A.enlem.toFixed(5)};${B.boylam.toFixed(5)},${B.enlem.toFixed(5)}?overview=full&geometries=geojson`;
  const r = await getir<OsrmCevap>({
    kaynak: "araba",
    url,
    tazeSn: 1800,
    bayatSn: 7 * 24 * 3600,
    dogrula: (v) => ((v as OsrmCevap)?.code === "Ok" && (v as OsrmCevap).routes?.length ? null : "araç rotası bulunamadı"),
  });
  const rt = r.veri.routes[0];
  return {
    arac: "arac_rotasi",
    nereden: A,
    nereye: B,
    mesafeM: Math.round(rt.distance),
    sureDk: Math.max(1, Math.round(rt.duration / 60)),
    yol: rt.geometry.coordinates.map(([boylam, enlem]) => ({ enlem, boylam })),
    yuruDk,
    yuruMesafeM: Math.round(kus * 1.3),
    kaynaklar: [bilgi("araba", r)],
  };
}

async function yaklasan(q: URLSearchParams): Promise<Cevap> {
  const id = Number(q.get("id"));
  if (!Number.isInteger(id) || id <= 0) throw new Hata(400, "Geçerli bir durak numarası gerekli.");
  const d = durak(id);
  if (!d) throw new Hata(404, "Bu numarada bir durak bulunamadı.");
  const r = await yaklasanOtobusler(id);
  const otobusler = r.veri
    .map((o) => ({
      hat: String(o.HatNumarasi),
      hatAdi: o.HatAdi,
      yon: o.HattinYonu,
      kalanDurak: o.KalanDurakSayisi,
      dk: o.KalanDurakSayisi * DURAK_BASI_DK,
      otobusId: o.OtobusId,
      engelli: !!o.EngelliMi,
      bisiklet: !!o.BisikletAparatliMi,
    }))
    .sort((a, b) => a.kalanDurak - b.kalanDurak);
  return { arac: "duraga_yaklasan_otobusler", durak: { id: d.id, ad: d.ad, enlem: d.enlem, boylam: d.boylam, hatlar: durakHatlariListesi(d.id) }, otobusler, kaynaklar: [bilgi("otobus", r)] };
}

/** Sağlık kontrolü her sayfa açılışında çağrılıyor; sonucu kısa süre paylaş ki dış servislerin kotası buna gitmesin. */
const SAGLIK_TAZE_MS = 2 * 60_000;
let saglik: { zaman: number; cevap: Promise<Cevap> } | null = null;

function kaynaklar(): Promise<Cevap> {
  if (SIMULASYON) return kaynaklariYokla();
  if (!saglik || Date.now() - saglik.zaman > SAGLIK_TAZE_MS) saglik = { zaman: Date.now(), cevap: kaynaklariYokla() };
  return saglik.cevap;
}

async function kaynaklariYokla(): Promise<Cevap> {
  const liste: { kod: KaynakAdi; url: string; kimlik?: string }[] = [
    { kod: "otobus", url: `${IZMIR_API}/iztek/hatotobuskonumlari/35` },
    { kod: "metro", url: `${IZMIR_API}/metro/sefersaatleri` },
    { kod: "tramvay", url: `${IZMIR_API}/tramvay/seferler/1` },
    { kod: "izban", url: `${IZMIR_API}/izban/istasyonlar` },
    { kod: "vapur", url: `${IZMIR_API}/izdeniz/iskeleler` },
    { kod: "eczane", url: `${IZMIR_API}/ibb/nobetcieczaneler` },
    { kod: "hava", url: `${IZMIR_API}/ibb/cevre/havadegerleri/${izmirSaati().tarih}` },
    { kod: "havaCanli", url: `${HAVA_KALITE_API}?latitude=38.42&longitude=27.14&current=european_aqi` },
    { kod: "havaDurumu", url: `${HAVA_DURUMU_API}?latitude=38.42&longitude=27.14&current=temperature_2m` },
    { kod: "havaYedek", url: `${HAVA_YEDEK_API}?lat=38.42&lon=27.13`, kimlik: HAVA_YEDEK_KIMLIK },
    { kod: "etkinlik", url: ETKINLIK_API },
    { kod: "photon", url: `${PHOTON_API}?q=konak&limit=1` },
    { kod: "araba", url: `${OSRM_API}/27.1287,38.4189;27.1440,38.4322?overview=false` },
  ];
  const sonuc = await Promise.all(liste.map(async (k) => ({ kod: k.kod, ...(await yokla(k.kod, k.url, k.kimlik)), simule: SIMULE_KAPALI.has(k.kod) ? "kapali" : SIMULE_COKUS.has(k.kod) ? "onbellek" : "normal" })));
  return { arac: "kaynak_durumu", kaynak: sonuc, onbellek: (await onbellek()).tur, simulasyon: SIMULASYON };
}

function simuleDurumu(): Record<string, "kapali" | "onbellek"> {
  return { ...Object.fromEntries([...SIMULE_COKUS].map((k) => [k, "onbellek"])), ...Object.fromEntries([...SIMULE_KAPALI].map((k) => [k, "kapali"])) } as Record<string, "kapali" | "onbellek">;
}

async function simule(govde: unknown): Promise<Cevap> {
  if (!SIMULASYON) throw new Hata(403, "Simülasyon kapalı. Sunucuyu WEB_SIMULASYON=1 ile başlat (npm run web:demo).");
  const { kaynak, mod } = (govde ?? {}) as { kaynak?: string; mod?: string };
  if (kaynak === "hepsi" && mod === "normal") {
    SIMULE_KAPALI.clear();
    SIMULE_COKUS.clear();
    return { arac: "simulasyon", simule: simuleDurumu() };
  }
  if (!kaynak || !(kaynak in KAYNAKLAR)) throw new Hata(400, `Bilinmeyen kaynak. Geçerliler: ${Object.keys(KAYNAKLAR).join(", ")}`);
  if (mod !== "normal" && mod !== "onbellek" && mod !== "kapali") throw new Hata(400, "mod: normal, onbellek veya kapali olmalı.");
  SIMULE_KAPALI.delete(kaynak);
  SIMULE_COKUS.delete(kaynak);
  if (mod === "kapali") SIMULE_KAPALI.add(kaynak);
  if (mod === "onbellek") SIMULE_COKUS.add(kaynak);
  return { arac: "simulasyon", simule: simuleDurumu() };
}

// ---------- HTTP ----------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// Hız: istemci gzip kabul ediyorsa (tarayıcılar ve iOS uygulaması eder) JSON ve dosyalar sıkıştırılıp gönderilir.
const gzipIster = new WeakSet<ServerResponse>();

function json(res: ServerResponse, kod: number, govde: unknown) {
  const metin = Buffer.from(JSON.stringify(govde));
  const baslik: Record<string, string | number> = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "accept-encoding" };
  if (metin.length > 1024 && gzipIster.has(res)) {
    const sikisik = gzipSync(metin);
    res.writeHead(kod, { ...baslik, "content-encoding": "gzip", "content-length": sikisik.length });
    res.end(sikisik);
    return;
  }
  res.writeHead(kod, { ...baslik, "content-length": metin.length });
  res.end(metin);
}

// Barındırmada dış servisleri yormamak için basit hız sınırı: IP başına dakikada 120 istek.
const sayac = new Map<string, { n: number; bitis: number }>();
function hizSiniri(req: IncomingMessage): boolean {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
  const simdi = Date.now();
  const k = sayac.get(ip);
  if (!k || k.bitis < simdi) {
    if (sayac.size > 5000) sayac.clear();
    sayac.set(ip, { n: 1, bitis: simdi + 60_000 });
    return true;
  }
  return ++k.n <= 120;
}

async function govdeOku(req: IncomingMessage): Promise<unknown> {
  let s = "";
  for await (const parca of req) {
    s += parca;
    if (s.length > 10_000) throw new Hata(413, "İstek çok büyük.");
  }
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    throw new Hata(400, "Geçersiz JSON.");
  }
}

async function api(req: IncomingMessage, res: ServerResponse, yol: string, q: URLSearchParams) {
  const t = Date.now();
  try {
    let c: Cevap;
    if (req.method === "POST" && yol === "/api/simule") c = await simule(await govdeOku(req));
    else if (req.method !== "GET") throw new Hata(405, "Sadece GET desteklenir.");
    else if (yol === "/api/ozet") c = ozet();
    else if (yol === "/api/otobus") c = await otobus(q);
    else if (yol === "/api/eczane") c = await eczane(q);
    else if (yol === "/api/hava") c = await hava(q);
    else if (yol === "/api/etkinlik") c = await etkinlik(q);
    else if (yol === "/api/durak") c = durakAraEndpoint(q);
    else if (yol === "/api/yaklasan") c = await yaklasan(q);
    else if (yol === "/api/rota") c = await rota(q);
    else if (yol === "/api/araba") c = await araba(q);
    else if (yol === "/api/gece") c = { arac: "gece_mekanlari", ...GECE, toplam: GECE.mekanlar.length };
    else if (yol === "/api/yakin") c = yakin(q);
    else if (yol === "/api/yer-ara") c = await yerAraEndpoint(q);
    else if (yol === "/api/kaynaklar") c = await kaynaklar();
    else throw new Hata(404, "Böyle bir uç nokta yok.");
    json(res, 200, { ok: true, sureMs: Date.now() - t, saat: izmirSaati().saat, ...c });
  } catch (e) {
    if (e instanceof Hata) return json(res, e.kod, { ok: false, hata: e.message });
    if (e instanceof KaynakHatasi) {
      // Veri servisi çökmüş ve önbellekte de yok: arayüz bunu "kaynak çöktü" kartı olarak gösterir.
      return json(res, 503, { ok: false, hata: `${e.message} Önbellekte de kullanılabilir veri yok.`, kaynak: e.kaynak, kaynakAdi: KAYNAKLAR[e.kaynak], sureMs: Date.now() - t });
    }
    console.error("Beklenmeyen hata:", e);
    json(res, 500, { ok: false, hata: "Beklenmeyen bir hata oluştu." });
  }
}

const DOSYA_ONBELLEK = new Map<string, { mtime: number; ham: Buffer; gz: Buffer | null; etag: string }>();

async function statik(res: ServerResponse, pathname: string, istek?: IncomingMessage) {
  let yol: string;
  try {
    yol = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (yol.endsWith("/")) yol += "index.html";
  const tam = normalize(join(PUBLIC, yol));
  if (!tam.startsWith(PUBLIC)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const bilgi = await stat(tam);
    let kayit = DOSYA_ONBELLEK.get(tam);
    if (!kayit || kayit.mtime !== bilgi.mtimeMs) {
      const dosya = await readFile(tam);
      const metinMi = /\.(html|js|css|json|svg)$/.test(tam);
      kayit = {
        mtime: bilgi.mtimeMs,
        ham: dosya,
        gz: metinMi && dosya.length > 1024 ? gzipSync(dosya) : null,
        etag: `"${createHash("sha1").update(dosya).digest("base64url").slice(0, 16)}"`,
      };
      DOSYA_ONBELLEK.set(tam, kayit);
    }
    const baslik: Record<string, string | number> = {
      "content-type": MIME[extname(tam)] ?? "application/octet-stream",
      "cache-control": "no-cache", // her seferinde sor, değişmediyse 304 dön
      etag: kayit.etag,
      vary: "accept-encoding",
    };
    if (istek?.headers["if-none-match"] === kayit.etag) {
      res.writeHead(304, baslik).end();
      return;
    }
    if (kayit.gz && gzipIster.has(res)) {
      res.writeHead(200, { ...baslik, "content-encoding": "gzip", "content-length": kayit.gz.length });
      res.end(kayit.gz);
    } else {
      res.writeHead(200, { ...baslik, "content-length": kayit.ham.length });
      res.end(kayit.ham);
    }
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Bulunamadı");
  }
}

const sunucu = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://yerel");
  if (/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) gzipIster.add(res);
  if (url.pathname === "/saglik") return json(res, 200, { durum: "ok", surum: SURUM });
  if (url.pathname.startsWith("/api/")) {
    // iOS uygulaması (Capacitor) ve GitHub Pages sürümü arayüzü kendi yerinden açar, API'yi bu sunucudan ister.
    const koken = req.headers.origin;
    if (koken === "capacitor://localhost" || koken === "https://ardankani.github.io") {
      res.setHeader("access-control-allow-origin", koken);
      res.setHeader("vary", "origin");
    }
    if (!hizSiniri(req)) return json(res, 429, { ok: false, hata: "Çok fazla istek; bir dakika sonra tekrar dene." });
    void api(req, res, url.pathname, url.searchParams);
    return;
  }
  void statik(res, url.pathname, req);
});

await onbellek();
sunucu.listen(PORT, HOST, () => {
  console.error(`İzmir canlı arayüz: http://localhost:${PORT}${SIMULASYON ? "  (simülasyon düğmesi açık)" : ""}`);
});
