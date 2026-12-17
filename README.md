# İzmir Açık Veri MCP

İzmir'in açık verisini MCP üzerinden Claude'a bağlayan sunucu. Claude; otobüs, metro, İZBAN, tramvay ve vapuru birlikte değerlendirip
"Bornova'dan Konak'a şu an nasıl giderim?" sorusunu canlı veriyle cevaplar; nöbetçi eczane, hava durumu, hava kalitesi, belediye etkinlikleri
ve ulaşım ücretleri hakkındaki soruları da yanıtlar.

Yaşar Üniversitesi Gen AI Lab, Proje 09.

**İki kullanım şekli:** Claude Desktop'a bağlanan MCP sunucusu (11 araç, 4 prompt) ve ücretsiz çalışan canlı web arayüzü (aşağıda "Web arayüzü" bölümü). İkisi de aynı veri katmanını kullanır.

## Araçlar (11)

| Araç | Ne yapar | Kaynak |
|---|---|---|
| `ulasim_rota` | İki yer arası **aktarmalı** rota: otobüs + metro + İZBAN + tramvay + vapur. Her bacakta canlı bilgi (yaklaşan otobüs, sıradaki vapur/İZBAN, iptaller, sefer sıklığı), varış saati | Gömülü ağ + canlı API'ler |
| `toplu_tasima_seferleri` | Metro ve tramvay sefer sıklığı, İZBAN ve vapur kalkış saatleri, iptal edilen vapur seferleri | `metro/`, `tramvay/`, `izban/`, `izdeniz/` |
| `durak_ara` | Ada göre durak arar; durak no, konum, geçen hatlar. Ad bir yerse (ör. "Yaşar Üniversitesi") en yakın durakları ve metro/İZBAN/tramvay/iskeleyi verir | ESHOT GTFS + bilinen yerler (gömülü) |
| `duraga_yaklasan_otobusler` | Bir durağa şu an yaklaşan otobüsler | `iztek/duragayaklasanotobusler/{durak}` |
| `otobus_konumlari` | Bir hattaki bütün otobüslerin konumu + en yakın durak | `iztek/hatotobuskonumlari/{hat}` |
| `nobetci_eczaneler` | Bir yere en yakın nöbetçi eczaneler (adres, telefon, mesafe) | `ibb/nobetcieczaneler` |
| `hava_durumu` | Şu anki hava, 12 saatlik yağış olasılığı, 7 güne kadar tahmin | Open-Meteo, yanıt vermezse MET Norway |
| `hava_kalitesi` | Resmi istasyon ölçümleri (PM10, SO2) + saatlik güncel EAQI/PM2.5/NO2/O3 | `ibb/cevre/havadegerleri` + Open-Meteo |
| `kultur_sanat_etkinlikleri` | Belediyenin konser, tiyatro, sergi, sinema, atölye ve festivalleri | `acikveriwapi…/KulturSanat/EtkinlikleriGetir` |
| `ulasim_bilgisi_ara` | **RAG:** ücret tarifesi, 90 dk aktarma kuralı, İzmirim Kart SSS ve ulaşım rehberinde arama; cevap kaynak bağlantısıyla | Gömülü belgeler |
| `kaynak_durumu` | Tüm kaynakların çalışıp çalışmadığı ve yanıt süreleri | hepsi |

## Prompt'lar (4)

Claude Desktop'ta mesaj kutusundaki **+** menüsünden seçilen hazır görevler:

| Prompt | Ne yapar |
|---|---|
| `su_an_nasil_giderim` | Canlı rota + yolculuk sırasında yağmur var mı + bilet ücreti |
| `semt_ozeti` | Bir semt için hava, hava kalitesi, nöbetçi eczane, yakın etkinlikler |
| `etkinlige_git` | Bu haftaki belediye etkinliklerinden birini seçip oraya nasıl gidileceği |
| `kaynak_kontrolu` | Kaynakları kontrol edip çalışmayanların etkisini anlatır |

## Demo Day senaryoları

| Senaryo | Claude'a sorulacak | Ne olur |
|---|---|---|
| a) Canlı rota | "Bornova'dan Konak'a şu an nasıl giderim?" | M1 metro (8 istasyon, şu anki sefer aralığı, varış saati) + aktarmalı otobüs seçenekleri ve otobüsün kaç durak uzakta olduğu |
| b) İki kaynak | "Karşıyaka'dan Konak'a gideceğim, yağmur var mı, vapur mu otobüs mü?" veya "Öğrenci kartıyla Narlıdere'den Bostanlı'ya kaça ve nasıl giderim?" | `ulasim_rota` + `hava_durumu` / `ulasim_rota` + `ulasim_bilgisi_ara` |
| c) Kaynak çöktü | Sunucuyu `SIMULE_KAPALI=vapur` ile başlatıp "Karşıyaka'dan Konak'a vapurla gidebilir miyim?" | Vapur bacağı "servis yanıt vermiyor, bekleme tahmini" uyarısıyla döner; Claude bunu söyler, diğer seçeneklerle devam eder |

Gerçek hayatta da sık oluyor: İzmir API'si ara ara 10-20 sn yanıt vermiyor.

## Rota nasıl bulunuyor?

```
yer adı ──▶ koordinat (istasyon / iskele / durak / bilinen yer adı)
                 │
                 ▼
  700 m içindeki tüm duraklar, istasyonlar, iskeleler (yürüme süresiyle)
                 │
                 ▼
  ağda arama: aktarmasız + tek aktarmalı (aktarma = 300 m'ye kadar yürüyüş)
  ┌───────────────────────────────────────────────────────────────┐
  │ 11.868 durak/istasyon/iskele · 888 hat-yön                    │
  │ ESHOT otobüs (GTFS) · M1 metro · İZBAN · 5 tramvay hattı      │
  │ İZDENİZ: 11 iskele, 36 bağlantı                               │
  └───────────────────────────────────────────────────────────────┘
                 │  en iyi 7 aday (bekleme varsayımlarıyla)
                 ▼
  canlı bekleme: yaklaşan otobüs · sıradaki vapur/İZBAN (iptaller) · metro/tramvay sıklığı
                 │
                 ▼
  gerçek varış saatine göre yeniden sırala, ilk 4'ü göster
```

Arama 1-10 ms sürer; süreyi canlı API çağrıları belirler (paralel yapılır, aynı istek tekrarlanmaz).

## RAG: ulaşım bilgi belgeleri

`ulasim_bilgisi_ara`, açık veri kataloğunda listelenen ulaşım sayfalarından derlenen 64 parçada arar:

- İzmirim Kart tarife ve ücretlendirme (tüm fiyat tarifeleri, 90 dk aktarma, halk taşıt, Baykuş gece seferleri)
- İzmirim Kart sıkça sorulan sorular (kayıp kart, başvuru, bakiye…)
- İzmir BB ulaşım rehberi (havalimanı, otogar…)

Arama **BM25** ile yapılır: embedding servisi ya da API anahtarı gerektirmez, internetsiz çalışır. Türkçe ekler için kelimelerin ilk 5 harfi
karşılaştırılır ("öğrenciler" ve "öğrenciye" → "ogren"). Sorunun kelimelerinin en az yarısı parçada yoksa araç "belgelerde yok" der; Claude uydurmaz.

Canlı veri için RAG kullanılmaz (sefer saatleri, eczaneler API'den gelir); RAG sadece durağan belgeler içindir.

## Hata yönetimi ve önbellek

```
istek ─▶ önbellekte taze kayıt var mı? ── evet ─▶ dön
              │ hayır
              ▼
        devre kesici açık mı? (kaynak son 30 sn'de çöktü mü) ── evet ─┐
              │ hayır                                                 │
              ▼                                                       ▼
        API'yi dene (6 sn zaman aşımı, 3 deneme) ── çöktü ─▶ önbellekte eski kayıt var mı?
              │ başarılı                                    evet: "⚠️ X dk önceki veri" notuyla dön
              ▼                                             hayır: anlaşılır hata (isError)
        önbelleğe yaz, dön
```

- **Önbellek süreleri:** canlı otobüs 30 sn, vapur seferleri 30 dk (iptaller), eczane 30 dk, hava 15-60 dk, etkinlikler 1 saat, metro/tramvay/İZBAN tarifesi 6 saat.
- **Bayat veri sınırı:** canlı otobüs konumu 10 dakikadan eskiyse kullanılmaz.
- **Gömülü veri:** ulaşım ağı (durak, hat, istasyon, iskele), metro tarifesi ve ulaşım belgeleri sunucuyla gelir. API tamamen çökse bile rota bulma ve ücret soruları çalışır.
- **Kısmi çöküş:** `ulasim_rota` ve `hava_kalitesi` birden fazla kaynak kullanır; biri çökerse diğerleriyle cevap verir ve hangisinin eksik olduğunu yazar.
- **Önbellek:** `REDIS_URL` verilirse Redis, yoksa sunucu hafızası.
- **DNS önbelleği:** Bazı ağlarda DNS sunucusu çok yavaş (testte 3-33 sn); işletim sisteminin önbelleği dolunca tüm istekler aynı anda askıda kalıyordu. Sunucu adresleri kendi tutar, açılışta önceden çözer, süresi dolunca eskisini verip arka planda yeniler. Son adresler geçici klasöre (`izmir-mcp-dns.json`) de yazılır.

## Kurulum (yerel)

Gereken: Node.js 20+

```bash
npm install
npm run build
npm test
```

`npm test` sunucuyu gerçek bir MCP istemcisiyle başlatır, 11 aracı ve 4 prompt'u dener, Demo Day senaryolarını çalıştırır. Çıktıların tamamını görmek için `npm test -- --ayrinti`. Claude olmadan elle denemek için:

```bash
npm run inspect
```

### Claude Desktop'a bağlama

Claude Desktop → **Ayarlar → Developer → Edit Config** ile ayar dosyasını açın ve yolu kendi klasörünüze göre değiştirin:

```json
{
  "mcpServers": {
    "izmir-acik-veri": {
      "command": "node",
      "args": ["C:\\yol\\izmir-mcp\\build\\index.js"]
    }
  }
}
```

macOS'ta yol şöyle olur: `"/Users/kullanici/izmir-mcp/build/index.js"`. Senaryo (c) için aynı bloğa `"env": { "SIMULE_KAPALI": "vapur" }` ekleyin.

Sonra Claude Desktop'ı tamamen kapatıp açın (Windows'ta sistem tepsisinden, macOS'ta Cmd+Q ile).

#### macOS notları (Claude Desktop yeni sürüm)

- Ayarlarda **Developer → Edit Config** yoksa dosyayı Terminal'den oluşturun. Önce `which node` ile Node'un tam yolunu öğrenin (örn. `/usr/local/bin/node`), sonra `"command"` alanına `"node"` yerine bu tam yolu yazın.
- Dosya yoksa klasörü ve dosyayı şöyle oluşturabilirsiniz: `mkdir -p ~/Library/Application\ Support/Claude`, sonra `open -e` ile açıp JSON'u yapıştırın.
- Bağlantı çalışıyorsa sunucu **Ayarlar → Customize → Connectors** altında `izmir-acik-veri` olarak görünür.

### Claude Code'a bağlama

```bash
claude mcp add izmir-acik-veri --scope user -- node "$(pwd)/build/index.js"
```

## Web arayüzü (İzmir Canlı)

Claude Desktop olmadan, tarayıcıdan açılan koyu temalı canlı bir harita. Aynı veri katmanını kullanır, ama **hiçbir yapay zekâ modeli çağırmaz**, bu yüzden ücretsizdir.

```bash
npm install && npm run build
npm run web          # http://localhost:8080
npm run web:demo     # aynısı + kaynak kapatma düğmeleri (demo için)
```

**Neler var**

- **Katman sekmeleri:** Otobüs, Rota, Eczane, Hava, Etkinlik, Durak. Her sekme haritada ve yan panelde kendi verisini gösterir.
- **Komut kutusu:** "Bornova'dan Konak'a nasıl giderim?", "Alsancak'ta nöbetçi eczane", "Alsancak hava durumu", "bu hafta etkinlik", "35 numaralı otobüs" gibi Türkçe cümleler yazılır. Kutu cümleyi **kurallarla** (anahtar kelime ve yer adı eşleştirme) ilgili MCP aracına çevirir. Anlamadığı cümlede uydurmaz, "anlayamadım" der ve örnekler gösterir. Kutunun yanındaki mikrofon düğmesiyle soru sesle de sorulabilir (tarayıcının ses tanıması kullanılır; Chrome, Edge ve Safari'de çalışır, Chrome'da internet gerekir).
- **Rota:** `ulasim_rota` aracının aynı hesabını kullanır (metro, İZBAN, tramvay, vapur, otobüs; aktarmalı). Haritada A-B çizgisi, yolculuk adımları, alternatifler ve isteğe bağlı olarak varıştaki hava durumu gösterilir. "Yaşar Üniversitesi'ne nasıl giderim?" gibi başlangıcı olmayan sorularda tahmin etmez, "Nereden çıkıyorsun?" diye sorar ve konumu kullanmayı önerir.
- **Yazarken yer önerileri:** Rota, eczane, hava ve durak kutularına yazmaya başlayınca "bunu mu demek istediniz?" listesi açılır (ok tuşları ve Enter ile de seçilir). Öneriler önce gömülü veriden (durak, istasyon, bilinen yerler), sonra [Photon](https://photon.komoot.io) üzerinden OpenStreetMap'ten gelir; kafe, okul, sokak gibi her yer aranabilir. Seçilen yerin koordinatı doğrudan kullanılır. Yazılan ad bulunamazsa sonuç alanında seçenekler gösterilir. Photon anahtar istemez; çökerse yalnızca gömülü öneriler gösterilir (kaynak panelinde "Photon yer arama").
- **Bilinen yerler ve yakın istasyon:** Durak verisinde adı geçmeyen üniversite, AVM ve hastaneler (Yaşar Üniversitesi, MaviBahçe, Forum Bornova, Bayraklı Şehir Hastanesi...) `data/yerler.json` dosyasındadır (koordinatlar OpenStreetMap'ten). "Mavibahçe'ye yakın metro durağı" gibi sorularda en yakın metro, İZBAN, tramvay ve iskele mesafesiyle gösterilir; istenen tür yakında yoksa bunu açıkça söyler ve yürüme mesafesindeki seçenekleri önerir.
- **Alt kartlar:** otobüs, nöbetçi eczane, hava kalitesi ve etkinlik için tek bakışta özet. Karta tıklayınca ilgili panel açılır.
- **"Nereden geldi?" satırı:** her sonucun altında hangi MCP aracının, hangi kaynaktan, kaç ms'de cevap verdiğini gösterir.
- **Kaynak paneli** (sağ üst, "İzmir Canlı · 11/11 kaynak"; 10 veri kaynağı + Photon yer arama): `kaynak_durumu` gibi çalışır. Bir kaynak çökerse kartta "Veri yok" veya "eski veri" rozeti görünür, sayfa bozulmaz. `web:demo` modunda her kaynak için **Normal**, **Önbellek** (canlı servis düştü, eski veri gösterilir) ve **Kapalı** (hiç veri yok) düğmeleri vardır.
- **Ücretsiz / Pro (demo):** komut kutusunda 3 soru ücretsiz, sonra örnek Pro ekranı (5 $/ay; ödeme alınmaz). Harita, sekmeler ve nöbetçi eczane her zaman ücretsiz.
- **Bildirimler (Pro):** duraktaki yaklaşan otobüslerde 🔔 ile otobüs 2 durak kalınca, rotadaki vapur bacağında kalkıştan 10 dk önce haber verilir. Sayfa açıkken çalışır; tarayıcı izin verirse sistem bildirimi de çıkar.
- **Kişiye özel etkinlikler:** ilk girişte 4 kısa soru (sevdiğin türler, müzik, zaman, kiminle) sorulur; Etkinlik sekmesinde "Senin için" bölümü belediyenin gerçek listesinden uygun konser, tiyatro ve diğer etkinlikleri neden önerildiğiyle gösterir. Cevaplar yalnızca tarayıcıda kalır (`?ilgi=sifirla` yeniden sorar). Gece kulübü etkinlikleri açık veride olmadığı için önerilmez; yerine geç saatli konserler öne alınır.
- **Gece mekânları:** "Gece hayatı" seçenler için OpenStreetMap'teki gece kulübü, pub ve barlar (`data/gece.json`, © OpenStreetMap katkıda bulunanlar, ODbL) listelenir. Belediye verisinde gece etkinliği olmadığı için program bilgisi gösterilmez; mekâna tıklayınca Instagram hesabı veya sitesi açılır (bilinmiyorsa Instagram'da aranır). Etkinlik kartlarına tıklayınca belediyenin Kültürsanat sitesindeki ilan ve bilet sayfası açılır.
- **Araba ve yürüme:** Rota sonucunun üstünde toplu taşıma, araba ve yürüyerek süreleri yan yana görünür. Araba süresi OSRM'den (OpenStreetMap yol ağı) gelir ve trafiği içermez; yürüme süresi kaba bir tahmindir. Eczanedeki "Yol tarifi" artık uygulamanın içinde rota çizer.
- **Tasarım:** siyah zeminli, cam efektsiz, tek turuncu vurgulu sade görünüm (`tasarim2.css`).
- Mobilde de çalışır (sekmeler ikon olur, panel alttan açılır).

**Ücretsiz adım ile ücretli adım**

| | Web arayüzü (bu bölüm) | Claude Desktop / MCP istemcisi |
|---|---|---|
| Cümleyi anlayan | Kural tabanlı komut kutusu | Claude (LLM) |
| Maliyet | Ücretsiz | Model kullanımı ücretli |
| Veri katmanı | `src/kaynak.ts` (önbellek, yeniden deneme, devre kesici) | Aynı |
| Ne zaman | Hızlı bakış, demo, internetten herkese açık gösterim | Serbest sorular ("yağmur var mı, vapur mu otobüs mü?") |

Web arayüzü bir MCP istemcisi değildir. Bir LLM'in araçları kendisinin seçip çağırdığı sürüm Claude Desktop'tur (yukarıdaki kurulum).

**Teknik notlar**

- Sunucu `src/web.ts`, arayüz `public/` altındadır (kütüphane yok: harita, komut ayrıştırıcı ve arayüz saf JavaScript).
- Uç noktalar: `/api/ozet`, `/api/otobus?hat=35`, `/api/eczane?yer=Bornova`, `/api/hava?yer=Alsancak`, `/api/etkinlik?gun=7`, `/api/durak?ad=...`, `/api/yaklasan?id=...`, `/api/rota?nereden=Bornova&nereye=Konak`, `/api/yakin?yer=Mavibahçe&tur=metro`, `/api/yer-ara?q=yasar univ`, `/api/kaynaklar`.
- Ortam değişkenleri: `PORT` (8080), `HOST`, `WEB_SIMULASYON=1`, `PHOTON_API_URL` (kendi Photon sunucunuz için). Barındırmada IP başına dakikada 120 istek sınırı vardır.
- Harita karoları OpenStreetMap'tendir (anahtar gerekmez); koyu görünüm tarayıcıda renk çevirerek elde edilir. Yazılar net kalsın diye harita durunca tam sayı yakınlaştırmaya oturur ve gri yer adları açılır (`?yazi=0` kapatır). Binalarda ve yerleşim alanlarında seyrek, sıcak pencere ışıkları vardır (adrese `?isik=0` eklenince kapanır). © OpenStreetMap katkıda bulunanlar.

## Canlı yayına alma (uzak sürüm)

`build/http.js`, Streamable HTTP üzerinden çalışır ve API anahtarı ister.

| Uç nokta | Açıklama |
|---|---|
| `POST /mcp` | MCP. Başlık: `Authorization: Bearer <anahtar>` (veya `x-api-key: <anahtar>`) |
| `GET /saglik` | Sağlık kontrolü, anahtar gerekmez |

### Render ile (önerilen, ücretsiz plan)

Repodaki `render.yaml` sunucuyu ve Redis'i birlikte kurar, API anahtarını da kendisi üretir.

1. Repoyu GitHub'a gönderin (`https://github.com/ArdanKani/izmir-mcp`).
2. https://render.com → hesap açın → **New → Blueprint** → repoyu seçin → **Apply**.
3. Kurulum bitince `izmir-acik-veri-mcp` servisine girin. **Environment** sekmesinden `MCP_API_KEY` değerini kopyalayın, servis adresini (`https://….onrender.com`) not edin.
4. Kontrol: tarayıcıda `https://….onrender.com/saglik` adresi `{"durum":"ok",…}` dönmeli.
5. Claude Desktop'ı bu adrese bağlayın (aşağıda).

Not: Ücretsiz planda servis bir süre kullanılmazsa uyku moduna geçer; ilk istek uyanma yüzünden yavaş olabilir. Demo öncesi `/saglik` adresini bir kez açmak yeterli.

### Docker ile (kendi sunucunuzda, Redis dahil)

```bash
cp .env.example .env
```

`.env` içindeki `MCP_API_KEY`'i doldurun (üretmek için: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`), sonra:

```bash
docker compose up -d --build
```

Docker olmadan: `MCP_API_KEY=... npm run start:http`. Kimlik doğrulama testi: `npm run test:http`.

### Claude Desktop'ı uzak sunucuya bağlama

```json
{
  "mcpServers": {
    "izmir-acik-veri-uzak": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://SUNUCU-ADRESI/mcp", "--header", "Authorization:Bearer ${IZMIR_MCP_KEY}"],
      "env": { "IZMIR_MCP_KEY": "anahtariniz" }
    }
  }
}
```

### Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `MCP_API_KEY` | - | Uzak sürüm için zorunlu; virgülle birden fazla anahtar |
| `PORT` | 3000 | HTTP portu (Render kendisi verir); web arayüzünde varsayılan 8080 |
| `REDIS_URL` | - | Verilirse Redis önbellek |
| `ZAMAN_ASIMI_MS` | 6000 | Her API denemesi için zaman aşımı |
| `DENEME_SAYISI` | 3 | API deneme sayısı |
| `SIMULE_KAPALI` | - | Demo: `otobus,metro,tramvay,izban,vapur,eczane,hava,havaCanli,havaDurumu,etkinlik,photon` içinden çökmüş sayılacaklar |
| `PHOTON_API_URL` | `https://photon.komoot.io/api/` | Web arayüzündeki yer önerileri için Photon adresi (kendi Photon sunucunuz varsa) |
| `OSRM_API_URL` | `https://router.project-osrm.org/route/v1/driving` | Rotadaki araba süresi için OSRM adresi (genel demo sunucusu makul kullanım şartlı; kendi OSRM sunucunuz varsa) |

## Veriyi güncelleme

Gömülü veri dosyaları `data/` klasöründedir. Hatlar, iskeleler veya fiyatlar değişince:

| Veri | Komut |
|---|---|
| ESHOT durak/hat (`data/eshot.json`) | https://www.eshot.gov.tr/gtfs/bus-eshot-gtfs.zip indirip açın, `npm run gtfs -- <klasör>` |
| Tramvay + vapur ağı (`data/ag.json`) | https://www.tramizmir.com/gtfs/rail-tramizmir-gtfs.zip indirip açın, `npm run ag -- <klasör>` (vapur bağlantıları API'den çekilir) |
| Ücret ve kart belgeleri (`data/belgeler.json`) | `npm run belgeler` |

Sonra `npm run build`.

## Proje yapısı

```
src/
  index.ts          stdio girişi (Claude Desktop / Code)
  http.ts           uzak sürüm: Express + Streamable HTTP + API anahtarı
  web.ts            web arayüzü sunucusu: /api/* JSON uç noktaları + public/
  sunucu.ts         sunucu, kaynak_durumu aracı
  araclar/
    ulasim.ts       rota, sefer saatleri, durak, yaklaşan otobüs, otobüs konumu
    sehir.ts        eczane, hava durumu, hava kalitesi, etkinlikler
    bilgi.ts        RAG: ulaşım belgelerinde BM25 arama
  promptlar.ts      4 hazır prompt
  ag.ts             çok türlü ulaşım ağı ve aktarmalı rota arama
  canli.ts          canlı kaynak çağrıları, tarife hesapları
  kaynak.ts         fetch + yeniden deneme + devre kesici + bayat veri yedeği
  yerara.ts         yazarken yer önerileri: gömülü veri + Photon (OpenStreetMap)
  dns.ts            DNS önbelleği
  onbellek.ts       Redis veya hafıza önbelleği
  veri.ts           gömülü veri: duraklar, istasyonlar, bilinen yerler, durak arama
  ortak.ts          Türkçe metin, mesafe, İzmir saati
public/             web arayüzü (index.html, app.js, komut.js, oneri.js, map.js, app.css, pro.js, pro.css, bildirim.js, tasarim.js, tasarim2.css, ilgi.js, ilgi.css)
data/               eshot.json, ag.json, rayli.json, belgeler.json, yerler.json
scripts/            gtfs-hazirla, ag-hazirla, belge-hazirla, test, test-http
render.yaml         Render Blueprint
Dockerfile, docker-compose.yml
```

## API notları

- Otobüs API'sinde `KoorX` = enlem, `KoorY` = boylam; ondalık ayracı virgül (`"38,42"`).
- Durağa yaklaşan otobüs API'si durak numarası olarak GTFS `stop_id` kullanır (ör. Bornova Metro 30009).
- Metro ve tramvay `sefersaatleri`/`seferler`: `TarifeId` 1 = hafta içi, 2 = cumartesi, 3 = pazar. Tramvay API hat no: Konak 1/2, Karşıyaka 3/4, Çiğli iç 5, dış 6, Turuncu 7/8.
- İZDENİZ `vapursaatleri/{kalkış}/{varış}/{gün}/{detay}`: gün Pazartesi=1 … Pazar=7; seferlerde `IptalMi` alanı var.
- İZBAN ana hattı Alsancak'a uğramaz; Alsancak, Halkapınar'dan ayrılan koldur.
- `havadegerleri/{bugün}` bir önceki günün günlük ortalamasını döner (PM10, SO2).
- İZDENİZ GTFS dosyası (`ship-izdeniz-gtfs.zip`) zip değil HTML dönüyor; vapur ağı bu yüzden API'den kuruldu.
- `ibb/cbs/noktayayakinduraklar` ve ESHOT hat duyuruları dosyası testlerde erişilemedi.
- Veri kataloğu: https://acikveri.bizizmir.com

## Lisans

[MIT](LICENSE)
