# راهنمای نصب QORLITH روی cPanel (بدون ترمینال)

QORLITH یک برنامه Flask + SQLite است. هیچ دیتابیس خارجی، Redis، Node یا سرویس پولی لازم نیست.

## پیش‌نیاز
هاست cPanel که گزینه **Setup Python App** (Phusion Passenger / CloudLinux) را دارد و پایتون ۳٫۹ یا بالاتر.

## مراحل
1. **آپلود:** فایل ZIP را در File Manager داخل پوشه خانگی (مثلاً `/home/USER/qorlith_app`) آپلود و Extract کن.
   ⚠️ **داخل `public_html` نگذار.** دیتابیس و کلید مخفی باید بیرون از بخش عمومی باشند.
2. **ساخت اپ:** cPanel ← *Setup Python App* ← *Create Application*
   - Python version: ۳٫۹ یا بالاتر
   - Application root: `qorlith_app`
   - Application URL: دامنه یا زیردامنه دلخواه
   - Application startup file: `passenger_wsgi.py`
   - Application Entry point: `application`
3. **نصب وابستگی‌ها:** در همان صفحه، بخش *Configuration files* فایل `requirements.txt` را اضافه و **Run Pip Install** را بزن.
4. **Restart:** دکمه *Restart* را بزن و آدرس سایت را باز کن.
5. **ثبت‌نام:** اولین حساب را بساز. دیتابیس `instance/qorlith.db` در اولین اجرا خودکار ساخته و مهاجرت‌ها (Migration) اعمال می‌شود.
6. **بستن ثبت‌نام (توصیه‌شده):** اگر برنامه فقط برای خودت است، فایل `instance/config.py.example` را به `instance/config.py` تغییر نام بده و `ALLOW_REGISTRATION = False` را در آن فعال کن، سپس Restart.

## داده‌ها و پشتیبان‌گیری
- دیتابیس: `instance/qorlith.db` — کلید مخفی: `instance/secret_key` (هرگز حذف نکن؛ حذفش همه نشست‌ها را باطل می‌کند).
- پشتیبان خودکار روزانه در `instance/backups/` ساخته می‌شود و قبل از هر مهاجرت ساختار دیتابیس و قبل از حذف حساب هم نسخه جدا گرفته می‌شود.
- **هنگام به‌روزرسانی برنامه، پوشه `instance/` را جایگزین یا حذف نکن.** فقط بقیه فایل‌ها را روی هم بریز.
- گاهی پوشه `instance/backups` را از File Manager روی سیستم خودت دانلود کن.

## به‌روزرسانی
فایل‌های جدید را روی قبلی‌ها کپی کن (به‌جز `instance/`) و Restart بزن. مهاجرت‌ها خودکار و با پشتیبان قبلی اجرا می‌شوند.

## داده نمونه (اختیاری)
اگر ترمینال داری: `python seed_demo.py` یک کاربر جدا به نام `demo` (رمز `demo12345`) با داده نمونه می‌سازد؛ با `python seed_demo.py --remove` پاک می‌شود. داده نمونه هرگز با داده واقعی ترکیب نمی‌شود.

## دستیار هوش مصنوعی بیرونی (اختیاری)
بدون هیچ تنظیمی، دستیار محلی و آفلاین کار می‌کند. برای مدل بیرونی، در `instance/config.py` مقدارهای `AI_API_KEY` و … را بگذار. کلید فقط روی سرور می‌ماند و کاربر باید در تنظیمات صراحتاً اجازه ارسال داده بدهد.

## عیب‌یابی
- صفحه ۵۰۰ یا سفید: در *Setup Python App* لاگ را ببین؛ مطمئن شو `Run Pip Install` موفق بوده.
- `ZoneInfo`/منطقه زمانی خطا داد: بسته `tzdata` در requirements.txt نصب شود.
- بررسی سلامت: آدرس `/healthz` باید `ok` برگرداند.
- تغییر ندیدی؟ در *Setup Python App* دکمه Restart را بزن (Ctrl+F5 هم در مرورگر).
