import React, { useCallback, useEffect, useState } from 'react';
import { api, apiUrl } from '../lib/api';
import { useApp } from '../lib/store';
import { Card, Icon, Loading, Empty, Confirm, Field } from '../components/ui';
import { useAutoRefresh } from '../lib/refresh';

type Backup = {
  name: string; created_at: number; created_at_str: string;
  size: number; size_h: string; reason: string;
  invoices: number | null; customers: number | null;
};

const REASON_LABEL: Record<string, string> = {
  'يدوي': 'يدوي', 'تلقائي': 'تلقائي', 'اختبار': 'اختبار',
  'قبل الاستعادة': 'أمان — قبل استعادة',
};

export default function Backup() {
  const { toast, can } = useApp();
  const [items, setItems] = useState<Backup[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<Backup | null>(null);
  const [delTarget, setDelTarget] = useState<Backup | null>(null);
  const [cfg, setCfg] = useState<any>({ BackupAuto: 'نعم', BackupFreq: 'daily', BackupHour: '23', BackupKeep: '30' });
  const [cfgDirty, setCfgDirty] = useState(false);

  const load = useCallback(async () => {
    try {
      const [l, s] = await Promise.all([
        api.get<{ items: Backup[] }>('backups'),
        api.get<any>('backups/stats'),
      ]);
      setItems(l.items);
      setStats(s);
      if (!cfgDirty) setCfg(s.settings || cfg);
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, cfgDirty]);

  useEffect(() => { load(); }, []);
  useAutoRefresh(load);

  const createNow = async () => {
    setBusy(true);
    try {
      const r = await api.post('backups', { reason: 'يدوي' });
      toast(`تم إنشاء نسخة احتياطية (${r.backup.size_h})`);
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const download = async (b: Backup) => {
    try {
      const token = localStorage.getItem('tareem_token') || '';
      const res = await fetch(apiUrl(`backups/download/${encodeURIComponent(b.name)}`), {
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!res.ok) throw new Error('تعذّر تنزيل النسخة');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = b.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('تم تنزيل النسخة');
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const doRestore = async () => {
    if (!restoreTarget) return;
    setBusy(true);
    try {
      const r = await api.post(`backups/restore/${encodeURIComponent(restoreTarget.name)}`);
      toast(`تمت الاستعادة من ${restoreTarget.name}${r.safety ? ' — وأُخذت نسخة أمان' : ''}`);
      setRestoreTarget(null);
      setTimeout(() => window.location.reload(), 1200);
    } catch (e: any) { toast(e.message, 'error'); setRestoreTarget(null); }
    finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (!delTarget) return;
    try {
      await api.del(`backups/${encodeURIComponent(delTarget.name)}`);
      toast('تم حذف النسخة');
      setDelTarget(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); setDelTarget(null); }
  };

  const saveCfg = async () => {
    setBusy(true);
    try {
      await api.post('backups/settings', cfg);
      setCfgDirty(false);
      toast('تم حفظ إعدادات النسخ التلقائي');
      await load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const upd = (k: string, v: string) => { setCfg({ ...cfg, [k]: v }); setCfgDirty(true); };

  return (
    <div className="space-y-3 max-w-[1100px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[21px] font-extrabold text-ink-900">النسخ الاحتياطي</h1>
          <p className="text-[12px] text-ink-400 mt-0.5">
            نسخ تلقائية يومية لقاعدة البيانات — مع تنزيل واستعادة بضغطة
          </p>
        </div>
        {can('*') && (
          <button className="btn-primary" onClick={createNow} disabled={busy}>
            <Icon name="backup" size={15} /> {busy ? 'جارٍ النسخ...' : 'نسخة احتياطية الآن'}
          </button>
        )}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5">
          <p className="text-[11.5px] font-bold text-ink-400">عدد النسخ</p>
          <p className="text-[18px] font-extrabold text-ink-900 mt-1 tabular-nums">{stats?.count ?? '—'}</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11.5px] font-bold text-ink-400">الحجم الكلي</p>
          <p className="text-[18px] font-extrabold text-brand-800 mt-1 tabular-nums">{stats?.total_size_h ?? '—'}</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11.5px] font-bold text-ink-400">آخر نسخة</p>
          <p className="text-[13px] font-extrabold text-ink-800 mt-1 break-words">{stats?.latest?.created_at_str || 'لا يوجد'}</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11.5px] font-bold text-ink-400">الجدولة</p>
          <p className="text-[13px] font-extrabold text-emerald-700 mt-1">
            {cfg.BackupAuto === 'نعم' ? 'تلقائي مُفعّل' : 'متوقف'}
          </p>
        </Card>
      </div>

      {/* Settings */}
      {can('*') && (
        <Card className="p-4">
          <h2 className="text-[14px] font-extrabold text-ink-900 mb-3">إعدادات النسخ التلقائي</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="التشغيل">
              <select className="field" value={cfg.BackupAuto} onChange={(e) => upd('BackupAuto', e.target.value)}>
                <option value="نعم">مُفعّل</option>
                <option value="لا">متوقف</option>
              </select>
            </Field>
            <Field label="التكرار">
              <select className="field" value={cfg.BackupFreq} onChange={(e) => upd('BackupFreq', e.target.value)}>
                <option value="daily">يومي</option>
                <option value="weekly">أسبوعي (السبت)</option>
                <option value="hourly">كل ساعة</option>
              </select>
            </Field>
            <Field label="ساعة التنفيذ" hint="0–23">
              <input type="number" min={0} max={23} className="field" value={cfg.BackupHour}
                onChange={(e) => upd('BackupHour', e.target.value)} />
            </Field>
            <Field label="عدد النسخ المحفوظة" hint="يُحذف الأقدم تلقائياً">
              <input type="number" min={1} max={365} className="field" value={cfg.BackupKeep}
                onChange={(e) => upd('BackupKeep', e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end mt-3">
            <button className="btn-soft btn-sm" onClick={saveCfg} disabled={busy || !cfgDirty}>
              <Icon name="check" size={14} /> حفظ الإعدادات
            </button>
          </div>
        </Card>
      )}

      {/* List */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-100 flex items-center justify-between">
          <h2 className="text-[14px] font-extrabold text-ink-900">النسخ المتاحة</h2>
          <button className="btn-ghost btn-sm" onClick={load}><Icon name="backup" size={13} /> تحديث</button>
        </div>
        {loading ? <Loading rows={5} /> : items.length === 0 ? (
          <Empty msg="لا توجد نسخ احتياطية بعد — اضغط «نسخة احتياطية الآن»" icon="backup" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="th">التاريخ والوقت</th>
                  <th className="th">النوع</th>
                  <th className="th">الفواتير</th>
                  <th className="th">الحجم</th>
                  <th className="th w-28"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.name} className="hover:bg-ink-50/40">
                    <td className="td font-bold text-ink-800">{b.created_at_str}</td>
                    <td className="td">
                      <span className={`chip ${/أمان|قبل الاستعادة/.test(b.reason) ? 'bg-amber-50 text-amber-700' : b.reason === 'تلقائي' ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-600'}`}>
                        {REASON_LABEL[b.reason] || b.reason || 'يدوي'}
                      </span>
                    </td>
                    <td className="td tabular-nums">{b.invoices ?? '—'}</td>
                    <td className="td tabular-nums text-ink-500">{b.size_h}</td>
                    <td className="td">
                      <div className="flex items-center gap-1">
                        <button title="تنزيل" onClick={() => download(b)}
                          className="w-7 h-7 rounded-lg hover:bg-ink-100 text-ink-500 flex items-center justify-center">
                          <Icon name="download" size={14} />
                        </button>
                        {can('*') && (
                          <button title="استعادة" onClick={() => setRestoreTarget(b)}
                            className="w-7 h-7 rounded-lg hover:bg-amber-50 text-amber-600 flex items-center justify-center">
                            <Icon name="backup" size={14} />
                          </button>
                        )}
                        {can('*') && (
                          <button title="حذف" onClick={() => setDelTarget(b)}
                            className="w-7 h-7 rounded-lg hover:bg-red-50 text-ink-400 hover:text-red-600 flex items-center justify-center">
                            <Icon name="trash" size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-4 bg-amber-50/50 border-amber-100">
        <p className="text-[12px] text-amber-800 leading-relaxed">
          <strong>ملاحظة مهمة:</strong> عند الاستعادة يُؤخذ نسخة أمان من الحالة الحالية أولاً،
          فإذا حدث خطأ يمكنك الرجوع إليها. النسخ تُخزَّن في <code className="font-mono text-[11px]">data/backups</code>
          على الخادم — ننصح بتنزيل نسخة أسبوعياً على جهازك أو Google Drive.
        </p>
      </Card>

      <Confirm
        open={Boolean(restoreTarget)}
        title="استعادة نسخة احتياطية"
        message={`سيتم استبدال البيانات الحالية ببيانات النسخة ${restoreTarget?.created_at_str} (${restoreTarget?.invoices ?? '—'} فاتورة). ستُؤخذ نسخة أمان من الحالة الحالية تلقائياً قبل الاستبدال. هل تريد المتابعة؟`}
        confirmText="نعم، استعادة"
        danger
        onConfirm={doRestore}
        onCancel={() => setRestoreTarget(null)}
      />

      <Confirm
        open={Boolean(delTarget)}
        title="حذف نسخة"
        message={`سيتم حذف النسخة ${delTarget?.created_at_str} نهائياً. لا يمكن التراجع.`}
        confirmText="نعم، حذف"
        danger
        onConfirm={doDelete}
        onCancel={() => setDelTarget(null)}
      />
    </div>
  );
}
