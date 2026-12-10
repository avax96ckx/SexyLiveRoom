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

export default function PaymentModal({ onClose, amount, planName, type, settings, onSuccess }: PaymentModalProps) {
  return <PaymentFlow settings={settings} type={type} amount={amount} planName={planName} onClose={onClose} onSuccess={onSuccess} />;
}
