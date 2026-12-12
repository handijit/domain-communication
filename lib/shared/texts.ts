import type { TextOverrides } from "@handijitcom/app-kit";

// Every text a user reads, in one place: the defaults are Turkish and a program overrides any
// of them (a sector's own word) through app-kit's one pattern (`mergeTexts` in the service).
// `{name}` marks a value filled in at run time (app-kit's `fillText`).

const COMMUNICATION_TEXTS = {
  templateKinds: {
    informational: "Bilgilendirme",
    commercial: "Ticari ileti",
  },
  channels: {
    sms: "SMS",
    whatsapp: "WhatsApp",
    email: "E-posta",
  },
  interactionChannels: {
    phone: "Telefon",
    sms: "SMS",
    whatsapp: "WhatsApp",
    email: "E-posta",
    visit: "Ziyaret",
    note: "Not",
    other: "Diğer",
  },
  directions: {
    in: "Gelen",
    out: "Giden",
  },
  campaignStatuses: {
    draft: "Taslak",
    running: "Gönderiliyor",
    paused: "Duraklatıldı",
    done: "Tamamlandı",
    cancelled: "İptal edildi",
  },
  campaignOrders: {
    name: "Ada göre",
    region: "Bölgeye göre",
  },
  recipientStatuses: {
    pending: "Sırada",
    submitted: "Gönderime verildi",
    skipped: "Atlandı",
  },
  extractKinds: {
    phone: "Telefon numarası",
    email: "E-posta adresi",
    plate: "Plaka",
    date: "Tarih",
    keyword: "Anahtar sözcük",
    pattern: "Kendi kalıbım",
  },
  sources: {
    party: "Cari kişiler",
  },
  skip: {
    "no-address": "{name} için {channels} adresi yok.",
    "no-template":
      "“{code}” mesajının {name} kişisine uyan etkin şablonu yok ({channels}).",
    "missing-fields":
      "“{code}” şablonunda {name} için değeri olmayan alanlar var: {fields}.",
    "missing-data":
      "“{code}” şablonunun okuduğu alanların gönderimin kendi verisinde değeri yok: {fields}.",
    "render-error": "“{code}” şablonu {name} için yazılamadı: {problem}",
    "no-sender":
      "Ticari ileti için gönderen bilgisi ve {channel} ret satırı ayarlanmamış.",
    "no-consent":
      "{name} kişisinin {channel} için ticari ileti izni yok; ticari ileti kuyruğa alınmadı.",
  },
  outboxStatuses: {
    queued: "Kuyrukta",
    sent: "Gönderildi",
    failed: "Gönderilemedi",
    cancelled: "İptal edildi",
    expired: "Süresi doldu",
    no_consent: "İzin yok",
  },
  recipientTypes: {
    BIREYSEL: "Bireysel",
    TACIR: "Tacir",
  },
  outbox: {
    addonInactive:
      "Mesaj eklentisi etkin değil: mesajlar kuyrukta bekliyor, hiçbiri gönderilmedi. Metni kopyalayıp kendiniz iletebilir ya da eklentiyi etkinleştirebilirsiniz.",
    expired: "Geçerlilik süresi dolduğu için gönderilmedi.",
    noConsent: "Ticari ileti izni geri alındığı için gönderilmedi.",
    senderFailed: "Mesaj eklentisi mesajı gönderemedi: {reason}",
    cancelled: "Kullanıcı iptal etti.",
    inFlight: "Gönderiliyor",
  },
  task: {
    lowScore: "Düşük memnuniyet: {score}/{max}",
  },
  voided: "Düzeltme: {reason}",
  /**
   * Added to `campaignNotOwner` (its `{devral}`) only when the program tells what a restored
   * file replaced (the `renewal` option): without it nothing can be adopted, so it is not offered.
   */
  adoptHint:
    " O kurulum bu dosyanın geri yüklenmeden önceki hâliyse ve artık çalışmıyorsa, eşitleme yeniden kurulduktan sonra kampanyayı devralın.",
  errors: {
    invalidInput: "Bilgiler eksik ya da hatalı; işaretli alanları düzeltin.",
    templateNotFound: "Şablon bulunamadı.",
    triggerNotFound: "Tetikleyici bulunamadı.",
    audienceNotFound: "Duyuru listesi bulunamadı.",
    campaignNotFound: "Kampanya bulunamadı.",
    interactionNotFound: "Görüşme kaydı bulunamadı.",
    satisfactionNotFound: "Memnuniyet kaydı bulunamadı.",
    extractRuleNotFound: "Ayıklama kuralı bulunamadı.",
    duplicateTemplate:
      "“{code}” kodunun {channel} ({locale}) şablonu zaten var.",
    templateInUse:
      "“{code}” mesajını kullanan tetikleyici ya da bitmemiş kampanya bu değişiklikten sonra bazı alıcılarına uyan etkin şablon bulamaz; önce aynı kanalda ve dilde etkin bir şablon ekleyin ya da onları değiştirin.",
    unknownEvent: "“{event}” olayı bu programda tanımlı değil.",
    unknownSource: "“{source}” kaynağı bu programda tanımlı değil.",
    noContacts: "Cari kişilere ulaşılamıyor; program cari modülünü bağlamamış.",
    audienceTooLarge:
      "Liste {limit} kişiden fazlasını seçiyor; süzgeci daraltın.",
    audienceEmpty: "Liste kimseyi seçmiyor; kampanya başlatılamaz.",
    audienceInUse:
      "Bu listeyi kullanan, bitmemiş bir kampanya var; önce onu bitirin.",
    campaignNotDraft: "Yalnız taslak kampanya değiştirilebilir.",
    campaignState: "Kampanya “{status}” durumundayken bu yapılamaz.",
    campaignNotOwner:
      "Bu kampanya başka bir kurulumun; değiştirme, başlatma, durdurma, sürdürme ve iptal yalnız o kurulumda yapılabilir.{devral}",
    campaignAdoptUnsupported:
      "Bu program, dosyanın yedekten geri yüklenip yüklenmediğini ve yerini aldığı kurulumu henüz bildirmiyor; bu yüzden kampanya burada devralınamaz.",
    campaignNotAdoptable:
      "Bu kampanya başka bir kurulumun ve o kurulum bu dosyanın geri yüklenmeden önceki hâli değil; yalnız geri yüklenen dosya kendi eski kampanyalarını devralabilir, şube kopyası devralamaz.",
    campaignPreviousNodeLive:
      "Yedeğin alındığı kurulum hâlâ çalışıyor ve bu kampanyayı gönderiyor olabilir; kampanya yalnız o kurulumun artık çalışmadığı onaylandıysa devralınabilir.",
    campaignAdoptTooEarly:
      "Eşitleme yeniden kurulup eşin tam görüntüsü gelmeden kampanya devralınamaz: yedekten sonra gönderilenler ve verilen retler henüz bu dosyada yok.",
    senderMissing:
      "Ticari ileti için gönderen bilgisi ve {channel} ret satırı ayarlanmamış; kampanya başlatılamaz ya da sürdürülemez.",
    templateMissing:
      "“{code}” mesajının {count} alıcıya uyan etkin şablonu yok (ilki: {name}, {channels}); şablon eklenmeden kampanya başlatılamaz ya da sürdürülemez.",
    alreadyRated:
      "Bu kaydın memnuniyet puanı zaten girilmiş; var olanı düzeltin.",
    alreadyVoided: "Bu görüşme kaydı zaten düzeltilmiş.",
    messageNotFound: "Mesaj bulunamadı; listeyi yenileyip yeniden seçin.",
    messageNotQueued:
      "Mesaj “{status}” durumunda; yalnız kuyrukta bekleyen mesaj iptal edilir.",
    messageNotOwner:
      "Bu mesaj başka bir kurulumun kuyruğunda; yalnız o kurulumda iptal edilebilir.",
  },
  validation: {
    required: "Bu alan zorunludur.",
    tooLong: "En çok {max} karakter olabilir.",
    invalidChoice: "Geçerli bir seçim yapın.",
    invalidCode:
      "Küçük harf, rakam ve _ kullanın; harfle başlasın (en çok {max} karakter).",
    invalidLocale: "Dil kodu “tr”, “en” ya da “en_US” biçiminde olmalı.",
    invalidRecordType: "Kayıt türü “paket.varlik” biçiminde olmalı.",
    invalidId: "Geçerli bir kayıt kimliği değil.",
    invalidHours: "1 ile {max} saat arasında bir tam sayı girin.",
    invalidWhatsappName:
      "Onaylı şablon adı küçük harf, rakam ve _ ile yazılır.",
    whatsappRequired: "WhatsApp şablonu için onaylı şablon adı gerekir.",
    subjectRequired: "E-posta şablonunun konusu olmalı.",
    notOnChannel: "Bu alan yalnız {channel} şablonunda kullanılır.",
    invalidCondition: "Koşul okunamadı: {detail}",
    conditionValues:
      "Koşulun okuduğu değerler programdan eksik ya da hatalı geldi: {detail}",
    invalidStatus: "Bu olay “{status}” durumunu bilmiyor.",
    invalidStage: "Bu olay “{stage}” aşamasını bilmiyor.",
    unknownSubject: "“{subject}” konu türü bu programda tanımlı değil.",
    undeclaredFields: "Bu konunun şablonunda olmayan değişkenler: {fields}.",
    noChannel: "En az bir kanal seçin.",
    duplicateChannel: "Bir kanal bir kez seçilir.",
    invalidCap: "1 ile {max} arasında bir tam sayı girin.",
    invalidTime: "Saat “SS:DD” biçiminde olmalı.",
    invalidInstant: "Geçerli bir zaman değil.",
    invalidScore: "{min} ile {max} arasında bir puan girin.",
    invalidPattern: "Kalıp okunamadı.",
    riskyPattern:
      "Bu kalıp metni çok uzun süre deneyebilir (iç içe tekrar, geri başvuru ya da çok sayıda tekrar); daha sade yazın.",
    patternRequired: "Bu kural türü bir kalıp ister.",
    keywordsRequired: "En az bir anahtar sözcük girin.",
    tooMany: "En çok {max} tane olabilir.",
    invalidPriority: "-1000 ile 1000 arasında bir tam sayı girin.",
    notAnObject: "Süzgeç bir nesne olmalı.",
  },
};

/** Every text of the module (see `COMMUNICATION_TEXTS`). */
type CommunicationTexts = typeof COMMUNICATION_TEXTS;

/** A program's words over `COMMUNICATION_TEXTS` (app-kit's `mergeTexts`). */
type CommunicationTextOverrides = TextOverrides<CommunicationTexts>;

export { COMMUNICATION_TEXTS };
export type { CommunicationTextOverrides, CommunicationTexts };
