// Ücretsiz / Pro sınırı (DEMO). Komut kutusunda (yazı ve ses) 3 soru ücretsizdir, sonra Pro ekranı açılır.
// Gerçek ödeme alınmaz, kart bilgisi istenmez. Sayaç yalnızca bu tarayıcıda tutulur; gerçek bir ücretli sürümde
// sınır sunucuda denetlenmelidir. Sekmeler, harita ve nöbetçi eczane soruları hiç sınırlanmaz.
// Sunum için sıfırlama: adrese ?hak=sifirla ekle.

export const UCRETSIZ_HAK = 3;
const ANAHTAR = "izmir-pro";

let bellek = { kullanilan: 0, pro: false };
function oku() {
  try {
    return { ...bellek, ...JSON.parse(localStorage.getItem(ANAHTAR) ?? "{}") };
  } catch {
    return bellek;
  }
}
function yaz(durum) {
  bellek = durum;
  try {
    localStorage.setItem(ANAHTAR, JSON.stringify(durum));
  } catch {
    /* gizli pencere: sayaç yalnızca bellekte kalır */
  }
}

if (new URLSearchParams(location.search).get("hak") === "sifirla") yaz({ kullanilan: 0, pro: false });

/** Bir hak harcar. Hak kalmadıysa false döner. */
export function hakKullan() {
  const d = oku();
  if (d.pro) return true;
  if (d.kullanilan >= UCRETSIZ_HAK) return false;
  yaz({ ...d, kullanilan: d.kullanilan + 1 });
  return true;
}

export const proMu = () => oku().pro;

/** Demo: Pro'yu açar veya kapatır. Kapatınca kullanılmış haklar geri gelmez. */
export function proAyarla(acik) {
  yaz({ ...oku(), pro: !!acik });
}

export function hakYazisi() {
  const d = oku();
  if (d.pro) return "Pro (demo): sınırsız soru";
  return `Ücretsiz soru hakkı: ${Math.max(0, UCRETSIZ_HAK - d.kullanilan)} / ${UCRETSIZ_HAK}`;
}

export function proGoster() {
  if (document.getElementById("proEkran")) return;
  const el = document.createElement("div");
  el.id = "proEkran";
  el.innerHTML = `
    <div class="pro-kart" role="dialog" aria-modal="true" aria-labelledby="proBaslik">
      <h2 id="proBaslik">${UCRETSIZ_HAK} ücretsiz sorunu kullandın</h2>
      <p>Harita, sekmeler ve nöbetçi eczane ücretsiz kalmaya devam ediyor.</p>
      <div class="pro-fiyat"><b>İzmir Canlı Pro</b><span>5 $ / ay · örnek fiyat</span></div>
      <ul>
        <li>Sınırsız yazılı ve sesli soru</li>
        <li>Otobüs yaklaşınca ve vapur kalkmadan haber</li>
      </ul>
      <button type="button" class="pro-al">Pro'yu dene (demo)</button>
      <button type="button" class="pro-kapat">Şimdi değil</button>
      <small>Bu bir gösterim ekranıdır: ödeme alınmaz, kart bilgisi istenmez.</small>
    </div>`;
  const kapat = () => {
    el.remove();
    document.removeEventListener("keydown", tus, true);
  };
  const tus = (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    kapat();
  };
  el.addEventListener("click", (e) => (e.target === el || e.target.closest(".pro-kapat")) && kapat());
  el.querySelector(".pro-al").addEventListener("click", () => {
    yaz({ ...oku(), pro: true });
    el.querySelector(".pro-kart").innerHTML = `<h2>Pro açıldı (demo)</h2><p>Ödeme alınmadı. Artık sınırsız soru sorabilirsin.</p><button type="button" class="pro-al pro-kapat">Devam et</button>`;
  });
  document.addEventListener("keydown", tus, true);
  document.body.append(el);
  el.querySelector(".pro-al").focus();
}
