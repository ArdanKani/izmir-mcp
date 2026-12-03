// Yazarken yer önerileri ("bunu mu demek istediniz?"): bir metin kutusunun altına açılan liste.
// Öneriler /api/yer-ara'dan gelir: önce gömülü veri (durak, istasyon, bilinen yerler), sonra Photon (OpenStreetMap).
// Seçilen yer kutuda adıyla görünür; koordinatı input.dataset.kod'da "Ad @ enlem,boylam" olarak saklanır ve sunucu bunu doğrudan kullanır.
// Kişi kutuya yeniden yazınca kod silinir, yazılan metin her zamanki gibi adla aranır.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const SIMGE = { yer: "⭐", metro: "🚇", izban: "🚆", tramvay: "🚊", vapur: "⛴️", otobus: "🚏", osm: "📍" };
const KOD = /\s*@\s*-?\d{1,2}\.\d+,\s*-?\d{1,3}\.\d+$/;

/** API sunucusu: web'de aynı adres (""), iOS uygulamasında ios-hazirla.mjs'in yazdığı window.IZMIR_API */
export const API = globalThis.IZMIR_API ?? "";

/** "Ad @ 38.4,27.1" → "Ad" (kutuda ve başlıklarda göstermek için) */
export const yerGoster = (s) => String(s ?? "").replace(KOD, "");
/** Kutunun değeri: seçilmiş bir öneri varsa koordinatlı kod, yoksa yazılan metin */
export const kutuDegeri = (input) => input?.dataset.kod || input?.value.trim() || "";
export const oneriKodu = (o) => `${o.ad} @ ${o.enlem.toFixed(5)},${o.boylam.toFixed(5)}`;

/** Kutuya önceden seçilmiş bir değer yerleştir (sekme yeniden açılınca) */
export function kutuyaYaz(input, deger) {
  input.value = yerGoster(deger);
  if (KOD.test(deger ?? "")) input.dataset.kod = deger;
  else delete input.dataset.kod;
}

export async function yerAra(q, sinyal) {
  const r = await fetch(`${API}/api/yer-ara?${new URLSearchParams({ q })}`, { signal: sinyal });
  const j = await r.json();
  return { oneriler: [...(j.yerel ?? []), ...(j.osm ?? [])], osmVar: (j.osm ?? []).length > 0, photon: j.kaynaklar?.[0] };
}

export function satirHtml(o, i, aktif = -1) {
  return `<button type="button" role="option" class="oneri-satir ${i === aktif ? "aktif" : ""}" data-i="${i}" aria-selected="${i === aktif}"><span class="oneri-simge" aria-hidden="true">${SIMGE[o.tur] ?? "📍"}</span><span class="oneri-metin"><b>${esc(o.ad)}</b><small>${esc(o.alt)}</small></span></button>`;
}
export const OSM_TELIF = '<div class="oneri-telif">Öneriler: gömülü durak verisi ve © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> katkıda bulunanlar (Photon)</div>';

let liste = null; // tek bir açık liste yeter
function listeAl() {
  if (!liste) {
    liste = document.createElement("div");
    liste.className = "oneri-liste";
    liste.id = "oneriListe";
    liste.setAttribute("role", "listbox");
    liste.hidden = true;
    document.body.append(liste);
  }
  return liste;
}

/**
 * Kutuya öneri listesi bağlar.
 * @param {HTMLInputElement} input
 * @param {{ secince?: (kod: string, oneri: object) => void }} secenek
 */
export function oneriBagla(input, { secince } = {}) {
  const L = listeAl();
  let oneriler = [];
  let aktif = -1;
  let zaman = 0;
  let iptal = null;
  let sahip = false; // liste şu an bu kutuya mı ait

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "oneriListe");
  input.setAttribute("aria-expanded", "false");

  const konumla = () => {
    const r = input.getBoundingClientRect();
    L.style.left = `${Math.max(8, r.left)}px`;
    L.style.top = `${r.bottom + 6}px`;
    L.style.width = `${Math.max(260, r.width)}px`;
  };
  const kapat = () => {
    if (!sahip) return;
    L.hidden = true;
    sahip = false;
    aktif = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const ciz = (osmVar, durumNot) => {
    if (!oneriler.length) {
      L.innerHTML = `<div class="oneri-bos">Öneri yok${durumNot ? ` · ${esc(durumNot)}` : ""}. Yazdığın adla aramak için Enter'a bas.</div>`;
    } else {
      L.innerHTML = oneriler.map((o, i) => satirHtml(o, i, aktif)).join("") + (durumNot ? `<div class="oneri-bos">${esc(durumNot)}</div>` : "") + (osmVar ? OSM_TELIF : "");
    }
    sahip = true;
    konumla();
    L.hidden = false;
    input.setAttribute("aria-expanded", "true");
    L.onpointerdown = (e) => {
      const b = e.target.closest(".oneri-satir");
      if (!b) return;
      e.preventDefault(); // kutu odağı kaybetmesin
      sec(Number(b.dataset.i));
    };
  };
  const sec = (i) => {
    const o = oneriler[i];
    if (!o) return;
    const kod = oneriKodu(o);
    input.value = o.ad;
    input.dataset.kod = kod;
    kapat();
    secince?.(kod, o);
  };
  const ara = async () => {
    const q = input.value.trim();
    iptal?.abort();
    if (q.length < 2) return kapat();
    iptal = new AbortController();
    try {
      const r = await yerAra(q, iptal.signal);
      if (input.value.trim() !== q || document.activeElement !== input) return;
      oneriler = r.oneriler;
      aktif = -1;
      const not = r.photon && r.photon.durum === "hata" ? "Harita araması (Photon) şu an yanıt vermiyor; yalnızca durak ve istasyonlar" : "";
      ciz(r.osmVar, not);
    } catch (e) {
      if (e.name !== "AbortError") kapat();
    }
  };

  input.addEventListener("input", () => {
    delete input.dataset.kod; // kişi yeniden yazıyor: önceki seçim geçersiz
    clearTimeout(zaman);
    zaman = setTimeout(ara, 250);
  });
  input.addEventListener("keydown", (e) => {
    if (!sahip || L.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = oneriler.length;
      if (!n) return;
      aktif = e.key === "ArrowDown" ? (aktif + 1) % n : (aktif - 1 + n) % n;
      $$satir().forEach((b, i) => {
        b.classList.toggle("aktif", i === aktif);
        b.setAttribute("aria-selected", String(i === aktif));
        b.id = i === aktif ? "oneriAktif" : "";
      });
      input.setAttribute("aria-activedescendant", "oneriAktif");
      $$satir()[aktif]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && aktif >= 0) {
      e.preventDefault();
      sec(aktif);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      kapat();
    }
  });
  // Enter'la form gönderilirse açık liste kapansın
  input.form?.addEventListener("submit", kapat);
  input.addEventListener("blur", () => setTimeout(kapat, 120));
  addEventListener("resize", () => sahip && konumla());
  input.closest(".gorunum, #panel")?.addEventListener("scroll", () => sahip && konumla(), { passive: true });

  function $$satir() {
    return [...L.querySelectorAll(".oneri-satir")];
  }
}
