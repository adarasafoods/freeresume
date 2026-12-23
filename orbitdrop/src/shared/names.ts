export const cleanName = (n: string) => {
  const s = n.normalize('NFC').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[/\\]/g, '_').trim();
  const t = s.replace(/^\.+$/, '') || 'file';
  if (t.length <= 200) return t;
  const e = (/\.[^.]*$/.exec(t)?.[0] ?? '').slice(0, 12);
  return t.slice(0, 200 - e.length) + e;
};
