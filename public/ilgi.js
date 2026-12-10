// Kişisel ilgi soruları ve kişiye özel etkinlik önerisi.
// Cevaplar yalnızca bu tarayıcıda (localStorage "izmir-ilgi") saklanır, sunucuya gönderilmez.
// Öneriler belediyenin gerçek etkinlik listesinden puanlanarak seçilir; veride olmayan etkinlik uydurulmaz.

const ANAHTAR = "izmir-ilgi";

export const SORULAR = [
  {
    id: "tur",
    baslik: "Ne tür etkinliklere gidersin?",
    alt: "Birden fazla seçebilirsin.",
    coklu: true,
    secenekler: [
      ["Konser", "🎵 Konser"],
      ["Tiyatro", "🎭 Tiyatro"],
      ["Sergi", "🖼 Sergi"],
      ["Sinema", "🎬 Sinema"],
      ["Festival", "🎪 Festival"],
      ["Atölye", "✏️ Atölye"],
      ["gece", "🌙 Gece hayatı / kulüp"],
      ["dans", "💃 Latin dans / salsa"],
    ],
  },
  {
    id: "muzik",
    baslik: "Hangi müzikleri seversin?",
    alt: "Konser önerileri buna göre sıralanır.",
    coklu: true,
    secenekler: [
      ["klasik", "🎻 Klasik / senfoni"],
      ["turk", "🪕 Türk müziği / halk"],
      ["akustik", "🎸 Akustik / caz"],
      ["pop", "🎤 Pop / rock"],
      ["elektronik", "🎧 Elektronik / DJ"],
    ],
  },
  {
    id: "zaman",
    baslik: "Genelde ne zaman çıkarsın?",
    coklu: false,
    secenekler: [
      ["aksam", "Hafta içi akşam"],
      ["hsgunduz", "Hafta sonu gündüz"],
      ["hsgece", "Hafta sonu gece"],
      ["fark", "Fark etmez"],
    ],
  },
  {
    id: "kim",
    baslik: "Kiminle gidiyorsun?",
    coklu: false,
    secenekler: [
      ["yalniz", "Yalnız"],
      ["arkadas", "Arkadaşlarla"],
      ["sevgili", "Sevgilimle"],
      ["aile", "Çocuklarla / ailemle"],
    ],
  },
];

const MUZIK_KELIME = {
  klasik: ["senfoni", "orkestra", "oda orkestra", "barok", "piyano", "keman", "viyolonsel", "opera", "arya", "resital", "klasik"],
  turk: ["türk müziği", "türk sanat", "halk", "türkü", "koro", "fasıl", "saz", "ney", "mevlana", "tasavvuf"],
  akustik: ["akustik", "caz", "jazz", "gitar", "blues"],
  // Yalnızca türün adı geçerse: "sahne", "dans", "festival" gibi genel sözler senfoniyi de pop sanıyordu
  pop: ["pop", "rock", "indie", "rap", "hip hop", "alternatif"],
  elektronik: ["dj", "elektronik", "techno", "house", "parti"],
};

const kucuk = (s) => (s ?? "").toLocaleLowerCase("tr");

export function ilgiOku() {
  try {
    const v = JSON.parse(localStorage.getItem(ANAHTAR) ?? "null");
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}
function ilgiYaz(v) {
  try {
    localStorage.setItem(ANAHTAR, JSON.stringify(v));
  } catch {
    /* gizli pencere: bu oturumda yine çalışır */
  }
}
if (new URLSearchParams(location.search).get("ilgi") === "sifirla") {
  try {
    localStorage.removeItem(ANAHTAR);
  } catch {
    /* yok say */
  }
}

/** Etkinliği kişinin cevaplarına göre puanlar; puan ve "neden" etiketleri döner. Uygun değilse null. */
export function puanla(e, ilgi) {
  const neden = [];
  let p = 0;
  const metin = kucuk(`${e.ad} ${e.metin ?? e.ozet ?? ""}`);
  const turler = ilgi.tur ?? [];
  const bas = e.baslangic ? new Date(e.baslangic) : null;
  const saat = bas ? bas.getHours() : null;
  const haftaSonu = bas ? [0, 6].includes(bas.getDay()) : false;
  const sergiGibi = e.kategoriler.includes("Sergi") && e.bitis && e.bitis.slice(0, 10) !== e.baslangic?.slice(0, 10);

  // Yaş sınırı: aileyle gidiliyorsa 13+/16+/18+ etkinlikler önerilmez
  const yas = Number((e.yas ?? "").match(/(\d+)\s*yaş/)?.[1] ?? 0);
  if (ilgi.kim === "aile" && yas >= 13) return null;

  const tur = e.kategoriler.find((k) => turler.includes(k));
  if (tur) {
    p += 4;
    neden.push(tur);
  }
  // Gece hayatı: belediye verisinde kulüp yok; 20:00 ve sonrası başlayan konser/festival en yakın karşılık
  if (turler.includes("gece") && saat !== null && saat >= 20 && e.kategoriler.some((k) => k === "Konser" || k === "Festival")) {
    p += 2;
    neden.push("gece");
  }
  if (e.kategoriler.includes("Konser") || e.kategoriler.includes("Festival")) {
    // Klasik eser (orkestra, senfoni) başka bir türle etiketlenmesin
    const klasikMi = MUZIK_KELIME.klasik.some((k) => metin.includes(k));
    for (const m of ilgi.muzik ?? []) {
      if (klasikMi && m !== "klasik") continue;
      if (MUZIK_KELIME[m]?.some((k) => metin.includes(k))) {
        p += 3;
        neden.push(SORULAR[1].secenekler.find(([id]) => id === m)[1].replace(/^\S+\s/, ""));
        break;
      }
    }
  }
  if (!sergiGibi && saat !== null) {
    const uyar =
      ilgi.zaman === "fark" ||
      (ilgi.zaman === "aksam" && !haftaSonu && saat >= 17) ||
      (ilgi.zaman === "hsgunduz" && haftaSonu && saat < 18) ||
      (ilgi.zaman === "hsgece" && haftaSonu && saat >= 18);
    if (uyar && ilgi.zaman !== "fark") {
      p += 2;
      neden.push(ilgi.zaman === "aksam" ? "hafta içi akşam" : haftaSonu && saat < 18 ? "hafta sonu gündüz" : "hafta sonu gece");
    }
  } else if (sergiGibi && ilgi.zaman !== "aksam") p += 0.5; // sergi her gün gezilebilir
  if (ilgi.kim === "sevgili" && /mum ışığında|akustik|barok|romant|(^|[\s"'“(])aşk/.test(metin)) {
    p += 2;
    neden.push("ikili için");
  }
  if (ilgi.kim === "aile" && /çocuk|aile|atölye|masal/.test(metin)) {
    p += 3;
    neden.push("aileyle");
  }
  if (ilgi.kim === "arkadas" && e.kategoriler.includes("Festival")) {
    p += 1;
    neden.push("arkadaşlarla");
  }
  if (/ücretsiz/.test(metin)) neden.push("ücretsiz");
  return p > 0 ? { p, neden } : null;
}

/** Listeden en uygun etkinlikleri seçer; aynı adlı tekrar eden seansların yalnızca ilkini alır. */
export function oner(liste, ilgi, adet = 4) {
  const gorulen = new Set();
  return liste
    .map((e, i) => ({ e, i, s: puanla(e, ilgi) }))
    .filter((x) => x.s)
    .sort((a, b) => b.s.p - a.s.p || a.i - b.i)
    .filter((x) => {
      const k = kucuk(x.e.ad).replace(/\s+/g, " ").slice(0, 40);
      if (gorulen.has(k)) return false;
      gorulen.add(k);
      return true;
    })
    .reduce((secilen, x, _, hepsi) => {
      // Çeşitlilik: seçilen her türün en iyi etkinliği önce girer, kalan yerler puan sırasıyla dolar
      if (!secilen.length) {
        for (const t of ilgi.tur ?? []) {
          const ilk = hepsi.find((y) => y.e.kategoriler.includes(t) && !secilen.includes(y));
          if (ilk && secilen.length < adet) secilen.push(ilk);
        }
      }
      if (!secilen.includes(x) && secilen.length < adet) secilen.push(x);
      return secilen;
    }, [])
    .sort((a, b) => b.s.p - a.s.p || a.i - b.i);
}

/** Soru ekranını açar. Bitince ya da atlanınca kapat(sonuc) çağrılır (atlanırsa null). */
export function sorulariGoster(kapat = () => {}) {
  document.getElementById("ilgiEkran")?.remove();
  const eski = ilgiOku() ?? {};
  const cevap = { tur: [...(eski.tur ?? [])], muzik: [...(eski.muzik ?? [])], zaman: eski.zaman ?? "", kim: eski.kim ?? "" };
  let adim = 0;
  const kok = document.createElement("div");
  kok.id = "ilgiEkran";
  kok.setAttribute("role", "dialog");
  kok.setAttribute("aria-modal", "true");
  kok.setAttribute("aria-labelledby", "ilgiBaslik");
  document.body.append(kok);

  const bitir = (kaydet) => {
    removeEventListener("keydown", tus);
    kok.remove();
    if (kaydet) {
      const v = { ...cevap, tarih: new Date().toISOString() };
      ilgiYaz(v);
      kapat(v);
    } else {
      if (!ilgiOku()) ilgiYaz({ atlandi: true, tarih: new Date().toISOString() });
      kapat(null);
    }
  };
  const tus = (e) => e.key === "Escape" && bitir(false);
  addEventListener("keydown", tus);

  const ciz = () => {
    const s = SORULAR[adim];
    const secili = (id) => (s.coklu ? cevap[s.id].includes(id) : cevap[s.id] === id);
    const bos = s.coklu ? cevap[s.id].length === 0 : !cevap[s.id];
    kok.innerHTML = `
      <div class="ilgi-kart">
        <div class="ilgi-ust">
          <span class="ilgi-adim">${adim + 1} / ${SORULAR.length}</span>
          <div class="ilgi-cubuk"><i style="width:${((adim + 1) / SORULAR.length) * 100}%"></i></div>
          <button type="button" class="ilgi-atla">Atla</button>
        </div>
        ${adim === 0 ? '<p class="ilgi-giris">Sana uygun tiyatro, konser ve gece etkinliklerini önerelim. 4 kısa soru.</p>' : ""}
        <h2 id="ilgiBaslik">${s.baslik}</h2>
        ${s.alt ? `<p class="ilgi-alt">${s.alt}</p>` : ""}
        <div class="ilgi-secenekler ${s.coklu ? "coklu" : ""}">
          ${s.secenekler.map(([id, ad]) => `<button type="button" class="ilgi-secenek" data-id="${id}" aria-pressed="${secili(id)}">${ad}</button>`).join("")}
        </div>
        <div class="ilgi-alt-satir">
          ${adim > 0 ? '<button type="button" class="dugme ikincil ilgi-geri">Geri</button>' : "<span></span>"}
          <button type="button" class="dugme ilgi-ileri" ${bos ? "disabled" : ""}>${adim === SORULAR.length - 1 ? "Önerilerimi göster" : "Devam"}</button>
        </div>
        <p class="ilgi-not">Cevapların yalnızca bu tarayıcıda saklanır. Etkinlikler sekmesinden istediğin zaman değiştirebilirsin.</p>
      </div>`;
    kok.querySelector(".ilgi-atla").onclick = () => bitir(false);
    kok.querySelector(".ilgi-geri")?.addEventListener("click", () => (adim--, ciz()));
    kok.querySelector(".ilgi-ileri").onclick = () => (adim < SORULAR.length - 1 ? (adim++, ciz()) : bitir(true));
    for (const b of kok.querySelectorAll(".ilgi-secenek")) {
      b.onclick = () => {
        const id = b.dataset.id;
        if (s.coklu) {
          const a = cevap[s.id];
          a.includes(id) ? a.splice(a.indexOf(id), 1) : a.push(id);
          ciz();
        } else {
          cevap[s.id] = id;
          // Tek seçimli sorularda seçince kendiliğinden ilerle
          if (adim < SORULAR.length - 1) (adim++, ciz());
          else ciz();
        }
      };
    }
    kok.querySelector(".ilgi-ileri:not([disabled])")?.focus({ preventScroll: true });
  };
  ciz();
}
