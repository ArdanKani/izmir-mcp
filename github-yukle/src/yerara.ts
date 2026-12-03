// Yer adı önerileri (yazarken "bunu mu demek istediniz?"): önce gömülü veri, sonra Photon.
//
// 1) Yerel: bilinen yerler (data/yerler.json), metro/İZBAN/tramvay/iskele ve ESHOT durakları. Ağ gerektirmez, anında döner.
// 2) Photon (photon.komoot.io): OpenStreetMap verisiyle yazarken öneri için yapılmış ücretsiz servis, anahtar istemez.
//    Nominatim yazarken öneri için kullanılamaz (kullanım kuralları yasaklıyor), bu yüzden Photon.
//    Kısa zaman aşımı, bellek önbelleği ve basit devre kesici var; Photon çökerse yalnızca yerel öneriler döner.

import { fetch } from "undici";
import { DUGUMLER, dugumAdi } from "./ag.js";
import { dispatcher } from "./dns.js";
import { SIMULE_COKUS, SIMULE_KAPALI } from "./kaynak.js";
import { mesafeM, sadelestir } from "./ortak.js";
import { YER_ISARETLERI, durakAra, durakHatlariListesi } from "./veri.js";

export const PHOTON_API = process.env.PHOTON_API_URL ?? "https://photon.komoot.io/api/";
// İzmir ili kabaca (batı, güney, doğu, kuzey) ve Konak'a yakınlık önceliği
const IZMIR_KUTU = "26.2,37.8,28.5,39.4";
const ZAMAN_ASIMI_MS = 3_000;
const DEVRE_ACIK_MS = 30_000;

export type OneriTur = "yer" | "metro" | "izban" | "tramvay" | "vapur" | "otobus" | "osm";
export interface Oneri {
  ad: string;
  /** ikinci satır: tür, ilçe */
  alt: string;
  tur: OneriTur;
  enlem: number;
  boylam: number;
  /** otobüs durağı önerisinde durak adı (durak sekmesi bu adla arar) */
  durakAd?: string;
}

/** Puan: tam eşleşme > başlıyor > bir kelimesi başlıyor > içinde geçiyor */
function puan(ad: string, q: string): number {
  if (ad === q) return 100;
  if (ad.startsWith(q)) return 80;
  if (` ${ad}`.includes(` ${q}`)) return 60;
  if (q.length >= 4 && ad.includes(q)) return 30;
  return 0;
}

const TUR_ALT: Record<string, string> = { metro: "Metro istasyonu", izban: "İZBAN istasyonu", tramvay: "Tramvay durağı", vapur: "İskele" };

export function yerelOneriler(sorgu: string, adet = 6): Oneri[] {
  const q = sadelestir(sorgu);
  if (q.length < 2) return [];
  const aday: (Oneri & { p: number })[] = [];
  for (const y of YER_ISARETLERI) {
    const p = Math.max(...[y.ad, ...y.esAdlar].map((a) => puan(sadelestir(a), q)));
    if (p) aday.push({ ad: y.ad, alt: y.tur.charAt(0).toLocaleUpperCase("tr") + y.tur.slice(1), tur: "yer", enlem: y.enlem, boylam: y.boylam, p: p + 15 });
  }
  const gorulen = new Set<string>();
  for (const d of DUGUMLER) {
    if (d.tur === "otobus") continue;
    const p = puan(sadelestir(d.ad), q);
    const k = `${d.tur}:${sadelestir(d.ad)}`;
    if (!p || gorulen.has(k)) continue;
    gorulen.add(k);
    aday.push({ ad: d.tur === "vapur" ? `${d.ad} İskelesi` : dugumAdi(d), alt: TUR_ALT[d.tur], tur: d.tur, enlem: d.enlem, boylam: d.boylam, p: p + 10 });
  }
  // Otobüs durakları: aynı adlı (yolun iki yanı) duraklardan biri yeter
  const duraklar = new Map<string, ReturnType<typeof durakAra>[number]>();
  for (const d of durakAra(sorgu, 30)) if (!duraklar.has(sadelestir(d.ad))) duraklar.set(sadelestir(d.ad), d);
  // Durak adları çok ("Fahrettin Altay Meydan 2, 3, 5..."): en fazla 2 tane ve istasyon/yerlerin altında
  for (const d of [...duraklar.values()].slice(0, 2)) {
    const hatlar = durakHatlariListesi(d.id);
    aday.push({ ad: `${d.ad}`, alt: `Otobüs durağı${hatlar.length ? ` · ${hatlar.slice(0, 4).join(", ")}${hatlar.length > 4 ? "…" : ""}` : ""}`, tur: "otobus", enlem: d.enlem, boylam: d.boylam, durakAd: d.ad, p: Math.min(d.puan, 100) * 0.7 });
  }
  return aday
    .sort((a, b) => b.p - a.p || a.ad.length - b.ad.length)
    .slice(0, adet)
    .map(({ p: _p, ...o }) => o);
}

// ---------- Photon ----------
const onbellek = new Map<string, { zaman: number; oneriler: Oneri[] }>();
let sonCokus = 0;

interface PhotonOzellik {
  name?: string;
  street?: string;
  housenumber?: string;
  district?: string;
  locality?: string;
  city?: string;
  county?: string;
  osm_key?: string;
  osm_value?: string;
  countrycode?: string;
}

const OSM_TUR: Record<string, string> = {
  university: "Üniversite", college: "Yüksekokul", school: "Okul", hospital: "Hastane", clinic: "Klinik", mall: "AVM", cafe: "Kafe",
  restaurant: "Restoran", park: "Park", stadium: "Stadyum", museum: "Müze", theatre: "Tiyatro", cinema: "Sinema", hotel: "Otel",
  pharmacy: "Eczane", supermarket: "Market", station: "İstasyon", bus_stop: "Durak", residential: "Yerleşim", suburb: "Mahalle",
  neighbourhood: "Mahalle", quarter: "Mahalle", city: "Şehir", town: "İlçe", village: "Köy",
  place_of_worship: "İbadethane", library: "Kütüphane", bank: "Banka",
};

function photonCevir(f: { properties: PhotonOzellik; geometry: { coordinates: [number, number] } }): Oneri | null {
  const p = f.properties;
  const sokak = p.street ? `${p.street}${p.housenumber ? ` ${p.housenumber}` : ""}` : "";
  const ad = p.name ?? sokak;
  if (!ad || (p.countrycode && p.countrycode !== "TR")) return null;
  const tur = p.osm_key === "highway" ? "Yol" : (OSM_TUR[p.osm_value ?? ""] ?? "");
  const yerler = [p.district ?? p.locality, p.city ?? p.county].filter((x, i, a) => x && a.indexOf(x) === i);
  return { ad, alt: [tur, p.name && sokak ? sokak : "", ...yerler].filter(Boolean).join(" · "), tur: "osm", enlem: f.geometry.coordinates[1], boylam: f.geometry.coordinates[0] };
}

export async function photonAra(sorgu: string, adet = 6): Promise<{ oneriler: Oneri[]; durum: "canli" | "onbellek" | "hata"; not?: string }> {
  const q = sorgu.trim().slice(0, 80);
  const anahtar = sadelestir(q);
  if (anahtar.length < 3) return { oneriler: [], durum: "canli" };
  const kayit = onbellek.get(anahtar);
  const kapali = SIMULE_KAPALI.has("photon") || SIMULE_COKUS.has("photon");
  if (kayit && Date.now() - kayit.zaman < 24 * 3600_000 && !kapali) return { oneriler: kayit.oneriler, durum: "canli" };
  try {
    if (kapali) throw new Error("simülasyon: kaynak kapalı");
    if (Date.now() - sonCokus < DEVRE_ACIK_MS) throw new Error(`${Math.round((Date.now() - sonCokus) / 1000)} sn önce de yanıt vermedi`);
    const url = `${PHOTON_API}?${new URLSearchParams({ q, limit: String(adet + 2), bbox: IZMIR_KUTU, lat: "38.42", lon: "27.14" })}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(ZAMAN_ASIMI_MS), dispatcher, headers: { accept: "application/json", "user-agent": "izmir-acik-veri-mcp" } });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { features?: Parameters<typeof photonCevir>[0][] };
    const oneriler = (j.features ?? []).map(photonCevir).filter((x): x is Oneri => !!x).slice(0, adet);
    onbellek.set(anahtar, { zaman: Date.now(), oneriler });
    if (onbellek.size > 1000) onbellek.delete(onbellek.keys().next().value!);
    return { oneriler, durum: "canli" };
  } catch (e) {
    sonCokus = Date.now();
    const err = e as Error;
    const not = err.name === "TimeoutError" ? `${ZAMAN_ASIMI_MS / 1000} sn içinde cevap gelmedi` : err.message;
    // Önbellekte eski sonuç varsa (Ö simülasyonu dahil) onu kullan
    if (kayit && !SIMULE_KAPALI.has("photon")) return { oneriler: kayit.oneriler, durum: "onbellek", not };
    return { oneriler: [], durum: "hata", not };
  }
}

/** Yerel + Photon, tekrarlar atılmış. Yerel öneriler önce gelir. */
export async function yerAra(sorgu: string) {
  const yerel = yerelOneriler(sorgu, 6);
  const p = await photonAra(sorgu, 6);
  const bitisik = (o: Oneri) => sadelestir(o.ad).replace(/ /g, "");
  const ayni = (a: Oneri, b: Oneri) => bitisik(a).includes(bitisik(b)) || bitisik(b).includes(bitisik(a));
  const gorulen = new Set<string>();
  const osm = p.oneriler.filter((o) => {
    const k = `${o.ad}|${o.alt}`; // OSM'de aynı yer bazen iki kez (nokta + alan) çıkar
    if (gorulen.has(k)) return false;
    gorulen.add(k);
    return !yerel.some((y) => ayni(y, o) && mesafeM(y.enlem, y.boylam, o.enlem, o.boylam) < 400);
  });
  return { yerel, osm: osm.slice(0, Math.max(3, 8 - yerel.length)), photon: p.durum, photonNot: p.not };
}
