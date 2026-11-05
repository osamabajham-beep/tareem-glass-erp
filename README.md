# تريم للزجاج — نظام إدارة ورشة الزجاج (Tareem ERP)

نظام محاسبي متكامل لورشة زجاج: فواتير بالمقاسات، مخزون بالصناديق والمتر المربع،
مشتريات، سندات قبض وصرف، كشوف حساب، تقارير، وطباعة A4. واجهة عربية RTL.

## التشغيل
    cd web && npm install && npm run build
    cd .. && python3 server/seed.py
    PORT=5060 python3 server/app.py

## الحسابات
admin/admin123 · accountant/acc123 · sales/sales123 · store/store123

## البنية
- server/db.py — المخطط (SQLite) + المستخدمون + التسلسلات + الإعدادات
- server/accounts.py — محرك الحسابات والأرصدة والكشوف والتقارير
- server/app.py — REST API + خدمة الواجهة
- server/migrate.py — الاستيراد والتحقق
- tools/extract_excel.py — استخراج بيانات .xlsm إلى JSON
- web/ — React + TS + Tailwind + Recharts

## مطابقة الاستيراد
7 فواتير · 88 بند · 1 سند · 92 حركة مخزون · 3 منتجات
المبيعات 9,792.60 ✓ · رصيد العميل 4,792.60 ✓ · المخزون 42.5782/195.5236/223.26 ✓
