// Komut kutusu: yazılan Türkçe cümleyi, hangi MCP aracının hangi parametrelerle çağrılacağına çevirir.
// KURAL TABANLIDIR: yapay zekâ modeli çağırmaz, ücretsizdir ve internetsiz de çalışır. Anlayamazsa uydurmaz, "anlayamadım" der.
// (Serbest sohbet, yani Claude gibi bir modelin araçları kendisinin seçmesi, projenin ayrı ve ücretli son adımıdır.)

const HARF = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
const sade = (s) =>
  String(s ?? "")
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => HARF[c])
    .replace(/[’`´]/g, "'")
    .replace(/[?!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Başlık yazarken orijinal yazımı (büyük harf, Türkçe karakter) korumak için kelime kelime ilerlerken sade halini karşılaştırırız.
const bol = (s) => String(s ?? "").replace(/[?!.,;:]+/g, " ").replace(/[’`´]/g, "'").trim().split(/\s+/).filter(Boolean);

const kokAl = (kelime) => {
  // Sadece kesme işaretiyle ayrılmış ekleri atarız (Bornova'dan → Bornova). Kesmesiz ekleri sunucu çözer.
  const i = kelime.indexOf("'");
  return i > 0 ? kelime.slice(0, i) : kelime;
};

const DOLGU = new Set(
  "nasil gidilir giderim gidebilirim gideyim git gitmek ulasim ulasirim rota yol kac ne nerede nerde hangi var mi mu mı mü bana goster gosterir misin soyler misin icin ile ve su an simdi bugun yakin yakinda en bir lutfen acik olan nobetci nobetciler eczane eczaneler eczanesi hava havasi kalitesi durumu nasildir nedir olur mu otobus otobusler hat numarali nolu no".split(" "),
);

function yerCikar(metin, ekDolgu = []) {
  const at = new Set([...DOLGU, ...ekDolgu]);
  const kelimeler = bol(metin).filter((k) => !at.has(sade(k)));
  return kelimeler.map(kokAl).join(" ").trim();
}

const ETKINLIK_TURLERI = [
  ["konser", "Konser"],
  ["tiyatro", "Tiyatro"],
  ["sergi", "Sergi"],
  ["sinema", "Sinema"],
  ["film", "Sinema"],
  ["atolye", "Atölye"],
  ["festival", "Festival"],
];

/**
 * @returns {null | {niyet: string, arac: string, ozet: string, [k: string]: any}}
 */
export function komutAnla(girdi) {
  const ham = String(girdi ?? "").trim();
  if (ham.length < 2) return null;
  const s = sade(ham);
  const kelimeler = bol(ham);
  const hava = /\b(hava|aqi|sicaklik|yagmur|yagis|derece|kirlilik|nefes)\b/.test(s);

  // 1) Rota: "Bornova'dan Konak'a nasıl giderim", "Bornova Konak rota", "Bornova → Konak"
  const ok = ham.split(/\s*(?:->|→|—|>|\bto\b)\s*/i);
  if (ok.length === 2 && ok[0].length >= 2 && ok[1].length >= 2 && !/eczane|etkinlik/.test(s)) {
    const nereden = yerCikar(ok[0]);
    const nereye = yerCikar(ok[1]);
    if (nereden && nereye) return rota(nereden, nereye, hava);
  }
  const i = kelimeler.findIndex((k, j) => /(?:'|\b)(?:dan|den|tan|ten)$/iu.test(k) && (k.includes("'") || sade(k).length > 6) && j < kelimeler.length - 1);
  if (i >= 0 && !/eczane|etkinlik|dura[kg]/.test(s)) {
    // Kesmesiz yazımda ("bornovadan") ekin sunucu tarafında da çözülmesi için tam kelimeyi koruruz.
    const kaynak = kelimeler[i].includes("'") ? kokAl(kelimeler[i]) : kelimeler[i];
    const onceki = kelimeler.slice(0, i).filter((k) => !DOLGU.has(sade(k)));
    const ad1 = [...onceki, kaynak].join(" ").trim();
    const sonra = [];
    for (const k of kelimeler.slice(i + 1)) {
      if (DOLGU.has(sade(k)) || /^(?:hava|aqi)$/.test(sade(k))) break;
      sonra.push(kokAl(k));
    }
    const nereye = sonra.join(" ").trim();
    if (ad1 && nereye) return rota(ad1, nereye, hava);
  }
  if (/\b(rota|nasil giderim|nasil gidilir|nasil gidebilirim)\b/.test(s)) {
    const yerler = bol(ham).filter((k) => !DOLGU.has(sade(k))).map(kokAl);
    if (yerler.length === 2) return rota(yerler[0], yerler[1], hava);
  }

  // 2) Nöbetçi eczane
  if (/\beczane/.test(s)) {
    const yer = yerCikar(ham);
    return { niyet: "eczane", arac: "nobetci_eczaneler", yer: yer || "", ozet: `Nöbetçi eczaneler${yer ? ` · ${yer}` : ""}` };
  }

  // 3) Hava
  if (hava) {
    const yer = yerCikar(ham, ["yagmur", "yagis", "sicaklik", "derece", "kirlilik", "aqi", "nefes", "yagacak", "yagar", "var"]);
    return { niyet: "hava", arac: "hava_kalitesi + hava_durumu", yer: yer || "", ozet: `Hava kalitesi ve hava durumu${yer ? ` · ${yer}` : ""}` };
  }

  // 4) Etkinlik
  const tur = ETKINLIK_TURLERI.find(([k]) => s.includes(k));
  if (tur || /\b(etkinlik|ne var|hafta sonu|festival)\b/.test(s)) {
    const gun = /\bbugun\b/.test(s) ? 1 : /\b(bu ay|ay boyunca)\b/.test(s) ? 30 : /\bhafta sonu\b/.test(s) ? 7 : /\b(iki hafta|2 hafta)\b/.test(s) ? 14 : 7;
    return { niyet: "etkinlik", arac: "kultur_sanat_etkinlikleri", kategori: tur ? tur[1] : "", gun, ozet: `Etkinlikler${tur ? ` · ${tur[1]}` : ""} · ${gun === 1 ? "bugün" : `${gun} gün`}` };
  }

  // 5) Durak
  if (/\bdura[kg]/.test(s)) {
    const ad = yerCikar(ham, ["durak", "duragi", "duragina", "duraga", "yaklasan"]);
    if (ad) return { niyet: "durak", arac: "durak_ara + duraga_yaklasan_otobusler", ad, ozet: `Durak ara · ${ad}` };
  }

  // 6) Otobüs hattı: "35", "35 nerede", "otobüs 35", "35 numaralı hat"
  const no = /\b(\d{1,4})\b/.exec(s);
  if (no && (/\b(otobus|hat|nerede|nerde|numarali|nolu|konum|canli)\b/.test(s) || /^\d{1,4}$/.test(s))) {
    return { niyet: "otobus", arac: "otobus_konumlari", hat: no[1], ozet: `${no[1]} numaralı hattın otobüsleri` };
  }

  // 7) Tek bir yer adı yazıldıysa durak aramasına yönlendir
  return null;
}

function rota(nereden, nereye, hava) {
  return { niyet: "rota", arac: hava ? "ulasim_rota + hava_kalitesi" : "ulasim_rota", nereden, nereye, hava, ozet: `${nereden} → ${nereye}${hava ? " · hava durumuyla" : ""}` };
}

export const ORNEKLER = ["Bornova'dan Konak'a nasıl giderim?", "Alsancak'ta nöbetçi eczane", "Bornova'da hava nasıl?", "Bu hafta konser var mı?", "35 numaralı otobüs nerede?"];
