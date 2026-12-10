import { AppSettings } from '@/types';
import PaymentFlow from '@/components/features/PaymentFlow';

type Props = { settings: AppSettings; onBack: () => void; onSubmitted: () => void };

export default function ManualDepositExperience({ settings, onBack, onSubmitted }: Props) {
  return <PaymentFlow settings={settings} type="deposit" onClose={onBack} onSuccess={onSubmitted} />;
}
