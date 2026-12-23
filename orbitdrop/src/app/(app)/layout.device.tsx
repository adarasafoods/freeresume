import { Gate } from '@/components/device/gate';
import { Shell } from '@/components/shell';

/** The app's pages hold no data of their own: everything is read from this device after the code has been entered. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Gate><Shell>{children}</Shell></Gate>;
}
