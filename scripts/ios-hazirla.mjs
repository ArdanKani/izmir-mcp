// iOS uygulaması için arayüzü hazırlar: public/ → www-ios/, API adresini sayfaya yazar.
// Kullanım: IZMIR_WEB_URL=https://izmir-canli-web.onrender.com node scripts/ios-hazirla.mjs && npx cap sync ios
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const url = (process.env.IZMIR_WEB_URL ?? "").replace(/\/+$/, "");
if (!/^https:\/\/\S+$/.test(url)) {
  console.error("IZMIR_WEB_URL eksik: web sunucusunun https adresini verin (ör. https://izmir-canli-web.onrender.com).");
  process.exit(1);
}

rmSync("www-ios", { recursive: true, force: true });
cpSync("public", "www-ios", { recursive: true });

const yol = "www-ios/index.html";
const html = readFileSync(yol, "utf8");
const etiket = `<script>window.IZMIR_API = ${JSON.stringify(url)};</script>\n`;
if (!html.includes('<script type="module"')) throw new Error("index.html içinde modül betiği bulunamadı.");
// Uygulamada sayfa yakınlaştırılmasın (kutulara dokununca iOS'un yakınlaştırıp sağa sola kaydırmasını da önler)
const sabit = html.replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">');
if (sabit === html) throw new Error("index.html içinde viewport etiketi bulunamadı.");
writeFileSync(yol, sabit.replace('<script type="module"', etiket + '<script type="module"'));
console.error(`www-ios hazır, API: ${url}`);
