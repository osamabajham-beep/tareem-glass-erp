import React from 'react';
import { createPortal } from 'react-dom';

/**
 * يرسم مستند الطباعة خارج شجرة التطبيق (داخل <body> مباشرة)
 * حتى لا تتأثر الطباعة بأي `display:none` على حاوية الواجهة أو
 * بارتفاع/تمرير الصفحة أو هوامش الـ main.
 */
export default function PrintPortal({ children }: { children: React.ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(<div className="print-portal">{children}</div>, document.body);
}
