import type { TextOverrides } from "@handijitcom/app-kit";

// Every text a user reads, in one place: the defaults are Turkish and a program overrides any
// of them (a sector's own word) through app-kit's one pattern (`mergeTexts` in the service).
// `{name}` marks a value filled in at run time (app-kit's `fillText`).

const COMMUNICATION_TEXTS = {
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
  extractKinds: {
    phone: "Telefon numarası",
    email: "E-posta adresi",
    plate: "Plaka",
    date: "Tarih",
    keyword: "Anahtar sözcük",
    pattern: "Kendi kalıbım",
  },
  task: {
    lowScore: "Düşük memnuniyet: {score}/{max}",
  },
  voided: "Düzeltme: {reason}",
  errors: {
    invalidInput: "Bilgiler eksik ya da hatalı; işaretli alanları düzeltin.",
    templateNotFound: "Şablon bulunamadı.",
    triggerNotFound: "Tetikleyici bulunamadı.",
    interactionNotFound: "Görüşme kaydı bulunamadı.",
    satisfactionNotFound: "Memnuniyet kaydı bulunamadı.",
    extractRuleNotFound: "Ayıklama kuralı bulunamadı.",
    duplicateTemplate:
      "“{code}” kodunun {channel} ({locale}) şablonu zaten var.",
    templateInUse:
      "“{code}” mesajını kullanan tetikleyici bu değişiklikten sonra bazı kişilere uyan etkin şablon bulamaz; önce aynı kanalda ve dilde etkin bir şablon ekleyin ya da tetikleyiciyi değiştirin.",
    unknownEvent: "“{event}” olayı bu programda tanımlı değil.",
    noContacts: "Cari kişilere ulaşılamıyor; program cari modülünü bağlamamış.",
    alreadyRated:
      "Bu kaydın memnuniyet puanı zaten girilmiş; var olanı düzeltin.",
    alreadyVoided: "Bu görüşme kaydı zaten düzeltilmiş.",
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
    invalidInstant: "Geçerli bir zaman değil.",
    invalidScore: "{min} ile {max} arasında bir puan girin.",
    invalidPattern: "Kalıp okunamadı.",
    riskyPattern:
      "Bu kalıp metni çok uzun süre deneyebilir (iç içe tekrar, geri başvuru ya da çok sayıda tekrar); daha sade yazın.",
    patternRequired: "Bu kural türü bir kalıp ister.",
    keywordsRequired: "En az bir anahtar sözcük girin.",
    tooMany: "En çok {max} tane olabilir.",
    invalidPriority: "-1000 ile 1000 arasında bir tam sayı girin.",
  },
};

/** Every text of the module (see `COMMUNICATION_TEXTS`). */
type CommunicationTexts = typeof COMMUNICATION_TEXTS;

/** A program's words over `COMMUNICATION_TEXTS` (app-kit's `mergeTexts`). */
type CommunicationTextOverrides = TextOverrides<CommunicationTexts>;

export { COMMUNICATION_TEXTS };
export type { CommunicationTextOverrides, CommunicationTexts };
