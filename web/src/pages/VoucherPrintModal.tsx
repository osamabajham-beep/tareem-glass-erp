import React from 'react';
import VoucherPrint from '../components/VoucherPrint';

export default function VoucherPrintModal({
  voucher, settings, currency, onClose,
}: { voucher: any; settings: any; currency: string; onClose: () => void }) {
  return <VoucherPrint voucher={voucher} settings={settings} currency={currency} onClose={onClose} />;
}
