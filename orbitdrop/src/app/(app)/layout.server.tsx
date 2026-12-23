import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Shell } from '@/components/shell';
import { COOKIE } from '@/server/api/util';
import { sha256 } from '@/server/crypto';
import { get } from '@/server/db';

export const dynamic = 'force-dynamic';
/** Signed-out visitors never receive an app page. The API checks the session again on every request. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t || !get('SELECT 1 FROM sessions WHERE hash=? AND expires>?', sha256(t), Date.now())) redirect('/login');
  return <Shell>{children}</Shell>;
}
