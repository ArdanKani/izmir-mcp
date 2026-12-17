// Hava tahmini: önce Open-Meteo, o cevap vermezse (ör. ortak IP kotası dolunca HTTP 429) MET Norway.
// MET Norway yağış İHTİMALİ vermez, yalnızca beklenen miktarı (mm) verir; ihtimal uydurulmaz, null kalır.

import type { Tahmin } from "./araclar/sehir.js";
import { getir, type KaynakAdi, type Sonuc } from "./kaynak.js";

export const HAVA_DURUMU_API = process.env.HAVA_DURUMU_API_URL ?? "https://api.open-meteo.com/v1/forecast";
export const HAVA_YEDEK_API = process.env.HAVA_YEDEK_API_URL ?? "https://api.met.no/weatherapi/locationforecast/2.0/complete";
/** MET Norway, isteği yapan uygulamanın kendini tanıtmasını şart koşuyor. */
export const HAVA_YEDEK_KIMLIK = "izmir-acik-veri-mcp/1.0 (+https://izmir-mcp-thzm.onrender.com)";

interface MetDonem {
  summary: { symbol_code: string };
  details?: { precipitation_amount?: number; air_temperature_max?: number; air_temperature_min?: number };
}
interface MetKayit {
  time: string;
  data: {
    instant: { details: { air_temperature: number; apparent_air_temperature?: number; relative_humidity: number; wind_speed: number } };
    next_1_hours?: MetDonem;
    next_6_hours?: MetDonem;
  };
}
interface MetCevap {
  properties: { timeseries: MetKayit[] };
}

/** MET Norway simge adı → WMO hava kodu (arayüz ve havaKodu() WMO kullanıyor). */
export function metKodu(simge: string): number {
  const s = simge.replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return 95;
  const hafif = s.startsWith("light");
  const kuvvetli = s.startsWith("heavy");
  if (s.includes("sleet")) return 68;
  if (s.includes("snowshowers")) return kuvvetli ? 86 : 85;
  if (s.includes("snow")) return hafif ? 71 : kuvvetli ? 75 : 73;
  if (s.includes("rainshowers")) return hafif ? 80 : kuvvetli ? 82 : 81;
  if (s.includes("rain")) return hafif ? 61 : kuvvetli ? 65 : 63;
  return { clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45 }[s] ?? 3;
}

const yuvarla = (n: number) => Math.round(n * 10) / 10;
const izmirZamani = (ms: number) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 16); // Türkiye yıl boyu UTC+3

/** MET Norway cevabını Open-Meteo biçimine çevirir. Günlük değerler şu andan itibaren hesaplanır (geçmiş saatler cevapta yok). */
export function metCevir(v: MetCevap, simdi = Date.now()): Tahmin {
  const seri = v.properties.timeseries;
  const i0 = Math.max(0, seri.filter((k) => Date.parse(k.time) <= simdi).length - 1);
  const kayitlar = seri
    .slice(i0)
    .map((k) => {
      const saatlik = k.data.next_1_hours;
      const donem = saatlik ?? k.data.next_6_hours;
      const d = k.data.instant.details;
      return {
        zaman: izmirZamani(Date.parse(k.time)),
        saatlik: !!saatlik,
        derece: d.air_temperature,
        hissedilen: d.apparent_air_temperature ?? d.air_temperature,
        nem: Math.round(d.relative_humidity),
        ruzgar: yuvarla(d.wind_speed * 3.6), // m/sn → km/sa
        mm: donem?.details?.precipitation_amount ?? 0,
        kod: donem ? metKodu(donem.summary.symbol_code) : null,
        // 6 saatlik dönemlerde aradaki en düşük/en yüksek değer ayrıca geliyor
        enDusuk: Math.min(d.air_temperature, saatlik ? Infinity : (donem?.details?.air_temperature_min ?? Infinity)),
        enYuksek: Math.max(d.air_temperature, saatlik ? -Infinity : (donem?.details?.air_temperature_max ?? -Infinity)),
      };
    })
    .filter((k) => k.kod !== null) as { zaman: string; saatlik: boolean; derece: number; hissedilen: number; nem: number; ruzgar: number; mm: number; kod: number; enDusuk: number; enYuksek: number }[];

  const simdiki = kayitlar[0];
  const saatler = kayitlar.filter((k) => k.saatlik);
  const gunler = [...new Set(kayitlar.map((k) => k.zaman.slice(0, 10)))].slice(0, 7).map((gun) => ({ gun, k: kayitlar.filter((x) => x.zaman.startsWith(gun)) }));
  return {
    current: {
      time: simdiki.zaman,
      temperature_2m: simdiki.derece,
      apparent_temperature: simdiki.hissedilen,
      precipitation: simdiki.mm,
      weather_code: simdiki.kod,
      wind_speed_10m: simdiki.ruzgar,
      relative_humidity_2m: simdiki.nem,
    },
    hourly: {
      time: saatler.map((k) => k.zaman),
      temperature_2m: saatler.map((k) => k.derece),
      precipitation_probability: saatler.map(() => null),
      precipitation: saatler.map((k) => k.mm),
      weather_code: saatler.map((k) => k.kod),
    },
    daily: {
      time: gunler.map((g) => g.gun),
      temperature_2m_min: gunler.map((g) => Math.min(...g.k.map((x) => x.enDusuk))),
      temperature_2m_max: gunler.map((g) => Math.max(...g.k.map((x) => x.enYuksek))),
      precipitation_probability_max: gunler.map(() => null),
      precipitation_sum: gunler.map((g) => yuvarla(g.k.reduce((t, x) => t + x.mm, 0))),
      weather_code: gunler.map((g) => Math.max(...g.k.map((x) => x.kod))),
      wind_speed_10m_max: gunler.map((g) => Math.max(...g.k.map((x) => x.ruzgar))),
    },
  };
}

const metGecerli = (v: unknown) => ((v as MetCevap)?.properties?.timeseries?.length ? null : "beklenmeyen cevap biçimi");

export async function havaTahmini(enlem: number, boylam: number): Promise<Sonuc<Tahmin> & { kaynak: KaynakAdi }> {
  // 2 hane ≈ 1 km: hava için yeterli; yakın konumlar aynı önbelleği paylaşır, kota daha az harcanır.
  const [e, b] = [enlem.toFixed(2), boylam.toFixed(2)];
  const asil = await getir<Tahmin>({
    kaynak: "havaDurumu",
    url:
      `${HAVA_DURUMU_API}?latitude=${e}&longitude=${b}` +
      `&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,relative_humidity_2m` +
      `&hourly=temperature_2m,precipitation_probability,weather_code` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max` +
      `&timezone=Europe%2FIstanbul&forecast_days=7`,
    tazeSn: 1800,
    bayatSn: 6 * 3600,
    enFazlaMs: 4000,
  }).then(
    (r) => ({ ...r, kaynak: "havaDurumu" as const }),
    (hata: unknown) => ({ hata }),
  );
  if (!("hata" in asil) && !asil.bayat) return asil;
  try {
    const r = await getir<MetCevap>({ kaynak: "havaYedek", url: `${HAVA_YEDEK_API}?lat=${e}&lon=${b}`, tazeSn: 1800, bayatSn: 6 * 3600, dogrula: metGecerli, kimlik: HAVA_YEDEK_KIMLIK });
    if (r.bayat && !("hata" in asil)) return asil;
    return { ...r, veri: metCevir(r.veri), kaynak: "havaYedek" };
  } catch {
    if ("hata" in asil) throw asil.hata;
    return asil;
  }
}
