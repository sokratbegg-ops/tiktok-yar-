// ====== OYUN AYARLARI ======
// Bu dosyayı düzenleyerek takımları, hediyeleri ve kuralları değiştirebilirsin.
//
// hediye    : O takıma puan veren TikTok hediyesinin İngilizce adı (Rose, TikTok, GG, Heart Me ...)
// hediyeId  : Hediyenin TikTok numarası (adı farklı gelse de tanınsın diye)
// hediyeAdi : Ekranda yazacak hediye adı (Türkçe) — bu adla gelen hediye de sayılır
// hediyeIkon: Hediyenin simgesi: resim dosyası (ör. "gul.png") ya da emoji
// kelimeler : Yorumda bunlardan biri yazılırsa takıma "yorumPuani" kadar puan eklenir.
//             Yorum yazan izleyicinin beğenileri de bundan sonra o takıma sayılır.
// hayvan    : "aslan", "kurt", "kanarya" veya "kartal"
// bayrak    : Takımın yanında görünen simge (emoji)
// renkler   : Forma renkleri (dikey çubuklar) · sort/corap: şort ve tozluk rengi
// muzik     : Şarkıyı oyunun açılış ekranındaki "Müzik seç" butonundan telefonundan seçersin.

window.OYUN = {
  baslik: "Hangi takım kazanır? Hediye at, takımını öne geçir!",
  yorumPuani: 1,             // takım adı yorumu kaç puan (0 = kapalı)
  hediyeCoinIleCarp: true,   // true: pahalı hediye daha çok puan verir (coin x adet)
  begeniBasinaPuan: 50,
  golPuani: 100,             // kaç puan (1 coinlik hediye = 1 puan) = 1 gol      // kaç beğeni = 1 puan (beğeniler, izleyicinin yorumda seçtiği takıma gider)

  ulkeler: [
    { ad: "Galatasaray", bayrak: "💛❤️", hayvan: "aslan",   renkler: ["#fdb912", "#a90432"], sort: "#a90432", corap: "#a90432", numara: "10",
      hediye: "Rose",     hediyeId: 5655, hediyeAdi: "Gül",      hediyeIkon: "gul.png",
      kelimeler: ["galatasaray", "gs", "cimbom", "cimbombom", "aslan"], muzik: "" },
    { ad: "Fenerbahçe",  bayrak: "💛💙", hayvan: "kanarya", renkler: ["#ffed00", "#13235b", "#ffed00", "#13235b"], sort: "#13235b", corap: "#ffed00", numara: "10",
      hediye: "TikTok",   hediyeId: 5269, hediyeAdi: "TikTok",   hediyeIkon: "tiktok.png",
      kelimeler: ["fenerbahçe", "fenerbahce", "fb", "fener", "kanarya"], muzik: "" },
    { ad: "Beşiktaş",    bayrak: "🖤🤍", hayvan: "kartal",  renkler: ["#111111", "#ffffff", "#111111", "#ffffff"], sort: "#111111", corap: "#111111", numara: "10",
      hediye: "GG",       hediyeId: 6064, hediyeAdi: "GG",       hediyeIkon: "gg.png",
      kelimeler: ["beşiktaş", "besiktas", "bjk", "kartal", "karakartal"], muzik: "" },
    { ad: "Trabzonspor", bayrak: "❤️💙", hayvan: "kurt",    renkler: ["#7a1a3a", "#6cb4e4"], sort: "#7a1a3a", corap: "#6cb4e4", numara: "10",
      hediye: "Ice Cream Cone", hediyeId: 5827, hediyeAdi: "Dondurma", hediyeIkon: "🍦", hediyeAdlari: ["ice cream", "icecream", "dondurma"],
      kelimeler: ["trabzonspor", "ts", "trabzon", "bordomavi"], muzik: "" },
  ],
};
