# QA_TEST_MANAGER — Merkezi Android Test Otomasyonu

NİYET, EŞİK ve CV Radar uygulamalarının derleme, Android emülatör smoke testleri, Supabase sonuç kaydı ve günlük test planını tek merkezden yönetir.

## Kapsam

- **3 uygulama:** NİYET, EŞİK, CV Radar.
- **12 Android profili:** API 30–35; uygulama başına 12 cihaz profili, toplam 36 uygulama/cihaz eşleştirmesi.
- **Günlük çalışma:** Her gün 07:30, Türkiye saati (Europe/Istanbul).
- **Yedek kontrol:** 07:45 watchdog; günlük planlanan çalışma başlamadıysa veya başarısız olduysa yedek çalıştırma.
- **Sonuçlar:** Supabase qa_test_runs ve qa_test_events tablolarına kaydedilir.
- **Tanılama:** Başarısız cihazlarda ADB, Android servisleri, logcat, paket bilgisi ve ekran/UI kayıtları artifact olarak saklanır.
- **Merkezi mimari:** Üç uygulamanın kaynak depoları ayrı kalır; app CI iş akışları bu depodaki ortak reusable QA workflow'unu çağırır.

## Çalıştırma ve izleme

- [GitHub Actions çalıştırmaları](https://github.com/slhkurt/QA_TEST_MANAGER/actions)
- [Merkezi QA orchestrator](https://github.com/slhkurt/QA_TEST_MANAGER/blob/main/.github/workflows/app-qa-orchestrator.yml)
- [Ortak Android QA workflow](https://github.com/slhkurt/QA_TEST_MANAGER/blob/main/.github/workflows/app-qa-reusable-v2.yml)
- [QA hesap ve Play katılım paneli](https://slhkurt.github.io/NIYET_V1/qa-manager/)
- [Mimari, test sınırları ve gerekli ayarlar](https://github.com/slhkurt/QA_TEST_MANAGER/blob/main/qa-platform/README.md)

## Mevcut test sınırı

Derleme, APK kurulumu, Android servis sağlığı, uygulama açılışı, süreç devamlılığı, paket bilgisi ve tanılama otomatik kontrol edilir. Gerçek kullanıcı girişi henüz başarılı kabul edilmez: 12 test e-posta kaydının posta kutusu/Google doğrulama durumları henüz unknown, hesap kayıtları pending ve Supabase Auth bağlantıları henüz oluşturulmamış. NİYET ve EŞİK Supabase Auth, CV Radar Firebase/Google kullanır. Giriş testleri, gerekli gerçek test hesapları ve güvenli kimlik bilgileri hazır olduğunda açılacaktır.

## E-posta raporu

Birleştirilmiş rapor GitHub Actions ve Supabase'e hazırlanır. E-posta gönderimi için bu depoda şu Actions secrets değerleri gerekir:

- QA_REPORT_GMAIL_USER
- QA_REPORT_GMAIL_APP_PASSWORD
- QA_REPORT_RECIPIENT

Gönderici için normal Gmail parolası değil, Google App Password kullanılmalıdır. Bu secrets henüz tanımlı olmadığından otomatik e-posta gönderimi şu anda etkin değildir.

## Güvenlik

Service-role anahtarı yalnızca GitHub Actions secrets ve Supabase Edge Function ortamında tutulur. Test e-posta adresleri merkezi Git deposuna yazılmaz; CI loglarında tam e-posta adresleri gösterilmez. Uygulama kaynak depoları QA merkezine kopyalanmaz veya taşınmaz.
