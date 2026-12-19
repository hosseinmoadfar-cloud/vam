نسخه آنلاین نرم‌افزار وام و اقساط (فقط برای یک نفر: خودت)
اطلاعات روی دیتابیس D1 کلادفلر ذخیره می‌شود و با رمز عبور محافظت شده است.

راه‌اندازی (یک‌بار، رایگان):

۱) ثبت‌نام در dash.cloudflare.com

۲) ساخت دیتابیس
   توی پنل برو سراغ بخش D1 (معمولاً زیر Storage & Databases) و Create database بزن.
   اسمش را مثلاً loans-db بگذار. جدول‌ها را خود برنامه می‌سازد.

۳) ساخت سایت
   Workers & Pages  >  Create application  >  Pages  >  Upload assets
   (یا «Drag and drop your files»؛ اسم گزینه‌ها ممکن است کمی فرق کند)
   یک اسم بده و همین فایل زیپ را (بدون بازکردن) در کادر بینداز و Deploy بزن.

۴) وصل کردن دیتابیس
   پروژه‌ات را باز کن:  Settings  >  Bindings  >  Add  >  D1 database
   Variable name را دقیقاً  DB  بنویس و دیتابیس loans-db را انتخاب کن.

۵) گذاشتن رمز
   Settings  >  Variables and Secrets  >  Add
   Name:  APP_PASSWORD     Type: Secret     Value: یک رمز قوی (حداقل ۱۲ حرف)

۶) دوباره Deploy کن (لازم است تا مرحله ۴ و ۵ اعمال شود)
   تب Deployments  >  Create new deployment  >  همان زیپ را دوباره آپلود کن.

۷) آدرس your-name.pages.dev را باز کن، با رمز وارد شو.
   برای نصب مثل اپ: اندروید (کروم) «Add to Home screen» / آیفون (Safari) Share > «Add to Home Screen».

نکات
- رمز را عوض کنی: APP_PASSWORD را تغییر بده و دوباره Deploy کن.
- بعد از ۵ رمز اشتباه، ۱۵ دقیقه ورود قفل می‌شود.
- اگر هم‌زمان از دو دستگاه تغییر بدهی، دومی پیام «از دستگاه دیگر تغییر کرده» می‌گیرد، آخرین نسخه بارگذاری می‌شود و باید تغییرش را دوباره بزند.
- بدون اینترنت فقط می‌توانی آخرین اطلاعات را ببینی (نه تغییر بدهی).
- دکمه پشتیبان‌گیری هنوز یک فایل کامل به تو می‌دهد؛ گاهی بگیرش.

بازیابی از نسخه‌های خودکار سرور (فقط اگر اشتباه بزرگی شد):
برنامه روی سرور حداکثر ساعتی یک نسخه ذخیره می‌کند و ۴۰ تای آخر را نگه می‌دارد.
در D1 > دیتابیس > Console:
   SELECT id, created_at FROM snapshots ORDER BY id DESC;
   UPDATE app_state SET data=(SELECT data FROM snapshots WHERE id=<شماره>), version=version+1 WHERE id=1;
