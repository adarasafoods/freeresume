export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { sendMail } = await import('./server/mail');
  setInterval(() => void sendMail().catch((e) => console.error('[mail]', e.message)), 5000).unref();
}
