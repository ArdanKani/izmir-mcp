// Tek tasarım: Poppy yönü (tasarim2.css, body.t2). Eski koyu cam tasarım ve T1/T2 düğmesi kaldırıldı (10 Aralık 2026).
document.body.classList.add("t2");
document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0b0b0c");
try {
  localStorage.removeItem("izmir-tasarim"); // eski seçim kalmasın
} catch {
  /* gizli pencere */
}
dispatchEvent(new Event("harita-ciz"));
