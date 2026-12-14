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

// Kesmesiz yönelme/ayrılma eki: "Üniversitesine" / "Üniversitesinden" → "Üniversitesi"
const yonelmeAt = (ifade) => ifade.replace(/(s[iıuü])n[ae]$/iu, "$1");
const ayrilmaAt = (ifade) => ifade.replace(/(s[iıuü])nd[ae]n$/iu, "$1");
// "Bornova'dan", kesmesiz "bornovadan", "üniversitesinden". Kısa kelimeler ("neden", "beden") sayılmaz.
const ayrilmaMi = (k) => /'(?:dan|den|tan|ten)$/iu.test(k) || (sade(k).length > 6 && /(?:dan|den|tan|ten)$/iu.test(k));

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
  const ilk = String(girdi ?? "").trim();
  if (ilk.length < 2) return null;
  const s0 = sade(ilk);

  // Selamlaşma: araç çağırmadan kısa bir cevap
  if (/^(selam|merhaba|mrb|slm|hey|selamlar|iyi gunler|gunaydin|iyi aksamlar|nasilsin)\b/.test(s0) && s0.split(" ").length <= 4) {
    return { niyet: "selam", arac: "", ozet: "Merhaba" };
  }

  // Ulaşım şekli: "arabayla", "araba ile", "taksiyle", "yürüyerek", "metroyla"... Bu sözler yer adından ayıklanır.
  const mod = MOD_ARABA.test(s0) ? "araba" : MOD_YURU.test(s0) ? "yuru" : "";
  const toplu = /\b(otobus|metro|vapur|izban|tramvay|feribot)(?:la|le|yla|yle| ile)\b/.test(s0);
  const ham = bol(ilk)
    .filter((k) => !MOD_SOZ.has(sade(kokAl(k))) && !MOD_SOZ.has(sade(k)))
    .join(" ");
  if (!ham) return null;
  const s = sade(ham);
  const kelimeler = bol(ham);
  const konumla = /\b(yakinimda|yakinimdaki|yakinimizdaki|cevremde|cevremdeki|etrafimda|etrafimdaki|buralarda|bulundugum|konumuma|konumumdan|bana en yakin|bana yakin|en yakin)\b/.test(s);
  const hava = /\b(hava|havasi|havalar|aqi|sicaklik|yagmur|yagis|derece|kirlilik|kirliligi|nefes|semsiye|mont)\b/.test(s) || /\bdisari(?:da|ya)? (?:cik|ciksam|cikmak|cikilir|cikabilir)/.test(s);

  // 0) Yakındaki istasyon: "Mavibahçe'ye yakın metro durağı", "Yaşar Üniversitesi'ne en yakın İZBAN", "Kültürpark yakınında tramvay var mı"
  if (/\byakin(?:da|inda|indaki|daki|ina)?\b/.test(s) && /\b(metro|izban|banliyo|tramvay|iskele|vapur|istasyon|dura[kg])/.test(s) && !/nasil (?:giderim|gidilir|gidebilirim)/.test(s)) {
    const turler = [];
    if (/\bmetro/.test(s)) turler.push("metro");
    if (/\b(izban|banliyo)/.test(s)) turler.push("izban");
    if (/\btramvay/.test(s)) turler.push("tramvay");
    if (/\b(iskele|vapur)/.test(s)) turler.push("vapur");
    if (!turler.length && /\bistasyon/.test(s)) turler.push("metro", "izban");
    const TUR_SOZ = ["metro", "metroya", "metrosu", "izban", "banliyo", "tramvay", "tramvaya", "iskele", "iskelesi", "vapur", "istasyon", "istasyonu", "istasyonlari", "durak", "duragi", "duraklari", "duraga", "en", "yakin", "yakinda", "yakinina", "yakininda", "yakinindaki", "yakindaki", "ver", "bul", "listele", "goster", "nerede", "var", "mi", "hangisi"];
    const sozler = bol(ham);
    const yakIdx = sozler.findIndex((k) => /^yakin/.test(sade(k)));
    const parca = (dizi) => yerCikar(dizi.join(" "), TUR_SOZ);
    const yer = yonelmeAt(parca(sozler.slice(0, yakIdx)) || parca(sozler.slice(yakIdx + 1)).replace(/^(?:bana|benim|ben)$/i, ""));
    const turAd = { metro: "metro", izban: "İZBAN", tramvay: "tramvay", vapur: "iskele" };
    const turYazi = turler.length ? turler.map((t) => turAd[t]).join(" / ") : "istasyon ve duraklar";
    if (yer && !/^(?:bana|benim|ben)$/i.test(yer)) return { niyet: "yakin", arac: "durak_ara", yer, turler, ozet: `${yer} yakınındaki ${turYazi}` };
    // "en yakın metro", "yakınımdaki tramvay": yer yok → konum
    return { niyet: "yakin", arac: "durak_ara", yer: "", konum: true, turler, ozet: `Konumuna en yakın ${turYazi}` };
  }

  // Varış ekli tek yer: "Yaşar Üniversitesi'ne nasıl giderim?", "Konak'a git", "Konak'a ne kadar sürer" (nereden yok → konum ya da soru)
  const gitmek =
    !!mod ||
    toplu ||
    /\b(nasil (?:giderim|gidilir|gidebilirim|gidiyorum|ulasirim|ulasilir|gidecegim)|yol tarifi|tarif|ulasirim|ulasilir|ulasim|git|gitmek|gidecegim|gitmem|gitmeliyim|gidelim|gidiyorum|gidilir|ne kadar surer|surer|kac dakika|kac dk|kac saat|ne kadar suruyor|yolu)\b/.test(s);
  const dIdx = kelimeler.findIndex((k) => /'(?:y?[ae]|n[ae])$/iu.test(k) || /(?:s[iu]|s[ıu])n[ae]$/iu.test(k));
  const ablatif = kelimeler.some(ayrilmaMi);
  if (gitmek && dIdx >= 0 && !ablatif) {
    const parcalar = [];
    for (let j = dIdx; j >= 0 && !DOLGU.has(sade(kelimeler[j])); j--) parcalar.unshift(j === dIdx ? kokAl(kelimeler[j]) : kelimeler[j]);
    const nereye = yonelmeAt(parcalar.join(" ").trim());
    if (nereye) return rota("", nereye, hava, mod);
  }

  // 1) Rota: "Bornova'dan Konak'a nasıl giderim", "Bornova Konak rota", "Bornova → Konak"
  const ok = ham.split(/\s*(?:->|→|—|>|\bto\b)\s*/i);
  if (ok.length === 2 && ok[0].length >= 2 && ok[1].length >= 2 && !/eczane|etkinlik/.test(s)) {
    const nereden = yerCikar(ok[0]);
    const nereye = yerCikar(ok[1]);
    if (nereden && nereye) return rota(nereden, nereye, hava, mod);
  }
  const i = kelimeler.findIndex((k, j) => ayrilmaMi(k) && j < kelimeler.length - 1);
  if (i >= 0 && !/eczane|etkinlik|dura[kg]/.test(s)) {
    // Kesmesiz yazımda ("bornovadan") ekin sunucu tarafında da çözülmesi için tam kelimeyi koruruz; "-sinden" ise burada atılır.
    const kaynak = kelimeler[i].includes("'") ? kokAl(kelimeler[i]) : ayrilmaAt(kelimeler[i]);
    const onceki = kelimeler.slice(0, i).filter((k) => !DOLGU.has(sade(k)));
    const ad1 = [...onceki, kaynak].join(" ").trim();
    const sonra = [];
    for (const k of kelimeler.slice(i + 1)) {
      if (DOLGU.has(sade(k)) || /^(?:hava|aqi)$/.test(sade(k))) break;
      sonra.push(kokAl(k));
    }
    const nereye = yonelmeAt(sonra.join(" ").trim());
    if (ad1 && nereye) return rota(ad1, nereye, hava, mod);
  }
  if (gitmek || /\b(rota|nasil giderim|nasil gidilir|nasil gidebilirim)\b/.test(s)) {
    const yerler = bol(ham).filter((k) => !DOLGU.has(sade(k)) && !EK_DOLGU.has(sade(k))).map(kokAl);
    if (yerler.length === 2) return rota(yerler[0], yerler[1], hava, mod);
    // Kesmesiz tek varış: "mistrale nasıl giderim" (eki sunucu çözer)
    if (gitmek && yerler.length >= 1 && yerler.length <= 3) return rota("", yonelmeAt(yerler.join(" ")), hava, mod);
  }
  // İki semt adı yan yana: "Bornova Konak", "karşıyaka alsancak"
  const iki = kelimeler.map((k) => sade(kokAl(k)));
  if (iki.length === 2 && iki.every((k) => SEMTLER.has(k))) return rota(kokAl(kelimeler[0]), kokAl(kelimeler[1]), hava, mod);

  // 2) Nöbetçi eczane
  if (/\beczane/.test(s)) {
    const yer = yerCikar(ham, KONUM_SOZ);
    if (!yer && konumla) return { niyet: "eczane", arac: "nobetci_eczaneler", yer: "", konum: true, ozet: "Konumuna en yakın nöbetçi eczaneler" };
    return { niyet: "eczane", arac: "nobetci_eczaneler", yer: yer || "", ozet: `Nöbetçi eczaneler${yer ? ` · ${yer}` : ""}` };
  }

  // 3) Hava
  if (hava) {
    const yer = yerCikar(ham, [...KONUM_SOZ, ...HAVA_SOZ]);
    if (!yer && konumla) return { niyet: "hava", arac: "hava_kalitesi + hava_durumu", yer: "", konum: true, ozet: "Bulunduğun yerde hava" };
    return { niyet: "hava", arac: "hava_kalitesi + hava_durumu", yer: yer || "", ozet: `Hava kalitesi ve hava durumu${yer ? ` · ${yer}` : ""}` };
  }

  // 4) Etkinlik
  const tur = ETKINLIK_TURLERI.find(([k]) => s.includes(k));
  if (tur || /\b(etkinlik|etkinlikler|ne var|hafta sonu|festival|ne yapsam|ne yapabilirim|ne yapalim|nereye gitsem|nereye gidelim|eglence|eglenmek|eglenceli|gece hayati|gece kulubu|kulup|bar|parti|dj|gosteri|oyun|muzik|canli muzik|bu aksam|bu gece|cumartesi|pazar)\b/.test(s)) {
    const gun = /\b(bugun|bu aksam|bu gece)\b/.test(s) ? 0 : /\b(bu ay|ay boyunca)\b/.test(s) ? 30 : /\b(iki hafta|2 hafta)\b/.test(s) ? 14 : 7;
    return { niyet: "etkinlik", arac: "kultur_sanat_etkinlikleri", kategori: tur ? tur[1] : "", gun, ozet: `Etkinlikler${tur ? ` · ${tur[1]}` : ""} · ${gun === 0 ? "bugün" : `${gun} gün`}` };
  }

  // Vapur / iskele: "vapur saatleri", "Karşıyaka vapuru ne zaman" → en yakın iskele ve seferleri
  if (/\b(vapur\w*|feribot\w*|iskele\w*)\b/.test(s) && !/\d/.test(s)) {
    const yer = yerCikar(ham, ["vapur", "vapuru", "vapurlari", "vapurlar", "feribot", "iskele", "iskelesi", "saat", "saatleri", "sefer", "seferleri", "zaman", "kalkar", "kalkiyor", "kalkis"]);
    if (yer) return { niyet: "yakin", arac: "durak_ara", yer, turler: ["vapur"], ozet: `${yer} yakınındaki iskele` };
    return { niyet: "yakin", arac: "durak_ara", yer: "", konum: true, turler: ["vapur"], ozet: "Konumuna en yakın iskele" };
  }

  // 5) Durak / istasyon / iskele adı: "Konak durağı", "Fahrettin Altay metro", "Alsancak garı", "Bostanlı iskelesi"
  if (/\b(dura[kg]\w*|metro\w*|istasyon\w*|gar|gari|garina|iskele\w*|izban)\b/.test(s) && !/\d/.test(s)) {
    const ad = yerCikar(ham, ["durak", "duragi", "duragina", "duraga", "yaklasan", "metro", "metrosu", "istasyon", "istasyonu", "gar", "gari", "garina", "iskele", "iskelesi", "izban", "saat", "saatleri", "sefer", "seferleri", "zaman", "gelir", "kalkar"]);
    if (ad) return { niyet: "durak", arac: "durak_ara + duraga_yaklasan_otobusler", ad, ozet: `Durak ara · ${ad}` };
  }

  // 6) Otobüs hattı: "35", "35 nerede", "otobüs 35", "202 otobüsü ne zaman gelir"
  const no = /\b(\d{1,4})\b/.exec(s);
  if (no && (/\b(otobus\w*|hat|hatti|hattı|nerede|nerde|numarali|nolu|konum|canli|gelir|geliyor|ne zaman)\b/.test(s) || /^\d{1,4}$/.test(s))) {
    return { niyet: "otobus", arac: "otobus_konumlari", hat: no[1], ozet: `${no[1]} numaralı hattın otobüsleri` };
  }

  // 7) Tek başına bir yer adı ("Bornova", "Yaşar Üniversitesi"): çevresindeki istasyon ve duraklar
  const kalan = yerCikar(ham);
  if (kalan && bol(kalan).length <= 3 && !/\d/.test(kalan) && !EYLEM.test(sade(kalan))) {
    return { niyet: "yakin", arac: "durak_ara", yer: kalan, turler: [], ozet: `${kalan} çevresindeki istasyon ve duraklar` };
  }
  return null;
}

// Ulaşım şekli sözleri: yer adından ayıklanır
const MOD_ARABA = /\b(araba\w*|arac(?:la|imla)?|otomobil\w*|taksi\w*|surerek|kendi aracimla)\b/;
const MOD_YURU = /\b(yuruyerek|yayan|yurumek|yururek|yuruyus)\b/;
const MOD_SOZ = new Set(
  "araba arabayla arabamla arabam aracla aracimla arac otomobil otomobille otomobilimle taksi taksiyle surerek yuruyerek yayan yurumek yururek otobusle otobusla metroyla metroile vapurla izbanla tramvayla feribotla toplu tasima tasimayla".split(" "),
);
const KONUM_SOZ = ["yakinimda", "yakinimdaki", "yakinimizdaki", "cevremde", "cevremdeki", "etrafimda", "etrafimdaki", "buralarda", "burada", "bulundugum", "yer", "konumuma", "bana", "en", "yakin", "acik"];
const HAVA_SOZ = ["yagmur", "yagis", "sicaklik", "derece", "kirlilik", "kirliligi", "aqi", "nefes", "yagacak", "yagar", "var", "yarin", "bugun", "durumu", "kalitesi", "nasil", "olacak", "semsiye", "mont", "almali", "miyim", "disari", "disarida", "cikmak", "cikabilir", "cikilir", "guvenli", "sicak", "soguk", "havalar"];
const EK_DOLGU = new Set(["surer", "suruyor", "dakika", "dk", "saat", "kadar", "gitmek", "istiyorum", "gidecegim", "gitmem", "lazim", "gitmeliyim", "gidelim", "gidiyorum", "tarif", "tarifi", "yolu", "ulasilir"]);
const EYLEM = /\b(cagir|yap|ac|kapat|soyle|anlat|kimsin|nedir|neden|niye|tesekkur|sagol|tamam|evet|hayir)\b/;
const SEMTLER = new Set(
  "konak alsancak bornova karsiyaka buca cigli bayrakli karabaglar gaziemir balcova narlidere guzelbahce goztepe hatay bostanli mavisehir ucyol halkapinar basmane kemeralti urla cesme menemen torbali sirinyer evka3 manavkuyu kordon inciralti uckuyular fahrettin otogar".split(" "),
);

function rota(nereden, nereye, hava, mod = "") {
  if (!nereye || EYLEM.test(sade(nereye))) return null; // "taksi çağır" bir yer değil
  const modYazi = mod === "araba" ? " · arabayla" : mod === "yuru" ? " · yürüyerek" : "";
  return { niyet: "rota", arac: hava ? "ulasim_rota + hava_kalitesi" : "ulasim_rota", nereden, nereye, hava, mod, ozet: `${nereden || "Nereden?"} → ${nereye}${modYazi}${hava ? " · hava durumuyla" : ""}` };
}

export const ORNEKLER = ["Bornova'dan Konak'a nasıl giderim?", "Yaşar Üniversitesi'ne yakın metro durağı", "Alsancak'ta nöbetçi eczane", "Bornova'da hava nasıl?", "Bu hafta konser var mı?", "35 numaralı otobüs nerede?"];
