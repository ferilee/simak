import * as webpush from "web-push";

// Dijalankan manual oleh pemilik di komputernya sendiri. Kunci hanya
// dicetak ke terminal itu; salin ke environment Arcane/.env dan jangan
// commit atau kirim private key lewat chat.
const keys = webpush.generateVAPIDKeys();
console.log("Salin tiga baris ini ke environment API SIMAK:");
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("VAPID_SUBJECT=mailto:admin@smkpasirian-lmj.sch.id");
