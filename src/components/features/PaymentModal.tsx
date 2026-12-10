import { useEffect } from 'react';

import { AppSettings } from '@/types';
import PaymentFlow from '@/components/features/PaymentFlow';

interface PaymentModalProps {
  onClose: () => void;
  amount: number;
  planName: string;
  type: string;
  settings: AppSettings;
  onSuccess?: () => void;
}

export default function PaymentModal({
  onClose,
  amount,
  planName,
  type,
  settings,
  onSuccess,
}: PaymentModalProps) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-[#07060d] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Malipo ya huduma"
    >
      <div className="min-h-dvh w-full">
        <PaymentFlow
          settings={settings}
          type={type}
          amount={amount}
          planName={planName}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </div>
    </div>
  );
}
