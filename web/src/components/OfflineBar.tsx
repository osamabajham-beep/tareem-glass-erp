import React, { useEffect, useState } from 'react';
import { Icon } from '../components/ui';
import { flushQueue, onOfflineChange, queueAll, queueCount, type QueueItem } from '../lib/offline';

/**
 * مؤشّر حالة الاتصال + طابور العمليات المعلّقة.
 * يظهر أعلى الشاشة عندما ينقطع الاتصال أو توجد عمليات بانتظار المزامنة.
 */
export default function OfflineBar() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<QueueItem[]>([]);

  useEffect(() => onOfflineChange((o, p) => { setOnline(o); setPending(p); }), []);

  useEffect(() => {
    queueCount().then(setPending).catch(() => {});
  }, []);

  const sync = async () => {
    setBusy(true);
    try {
      await flushQueue();
      setPending(await queueCount());
    } finally {
      setBusy(false);
    }
  };

  const showList = async () => {
    const rows = await queueAll();
    setItems(rows);
    setOpen((v) => !v);
  };

  if (online && pending === 0) return null;

  return (
    <div className="no-print sticky top-0 z-[60]" dir="rtl">
      <div className={`flex flex-wrap items-center gap-2 px-3 py-1.5 text-[12px] font-bold border-b ${
        online ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-red-50 text-red-800 border-red-200'
      }`}>
        <span className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${online ? 'bg-amber-500' : 'bg-red-500 animate-pulse'}`} />
          {online ? 'متصل' : 'غير متصل — يعمل التطبيق محليًا'}
        </span>

        {pending > 0 && (
          <>
            <span className="opacity-40">|</span>
            <button onClick={showList} className="underline underline-offset-2 hover:opacity-80">
              {pending} عملية بانتظار الإرسال
            </button>
            {online && (
              <button
                onClick={sync}
                disabled={busy}
                className="ms-auto flex items-center gap-1 px-2 h-6 rounded-md bg-white/70 border border-amber-300 hover:bg-white"
              >
                <Icon name="backup" size={12} />
                {busy ? 'جارٍ الإرسال…' : 'إرسال الآن'}
              </button>
            )}
          </>
        )}
      </div>

      {open && items.length > 0 && (
        <div className="bg-white border-b border-ink-100 shadow-sm px-3 py-2 max-h-[40vh] overflow-y-auto">
          {items.map((it) => (
            <div key={it.id} className="flex items-center justify-between py-1 border-b border-ink-50 last:border-0">
              <span className="text-[11.5px] font-semibold text-ink-700">{it.label}</span>
              <span className="text-[10.5px] text-ink-400">
                {new Date(it.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
