'use client';
import { FAMILY } from './core';
import type { Item } from './model';

/** How an edit looks before saving. It mirrors engine/pdf.py, which writes the real thing. */
export function Draw({ i }: { i: Item }) {
  const o = i.opacity ?? 1;
  const turn = 'rotate' in i && i.rotate ? `rotate(${i.rotate} ${i.x + i.w / 2} ${i.y + i.h / 2})` : undefined;
  switch (i.type) {
    case 'text':
      return <g opacity={o} transform={turn}>{i.bg && <rect x={i.x} y={i.y} width={i.w} height={i.h} fill={i.bg} />}{i.text.split('\n').map((l, k) => <text key={k} x={i.align === 'center' ? i.x + i.w / 2 : i.align === 'right' ? i.x + i.w : i.x} y={i.y + i.size * (0.95 + 1.2 * k)} textAnchor={i.align === 'center' ? 'middle' : i.align === 'right' ? 'end' : 'start'} fontSize={i.size} fill={i.color} fontFamily={FAMILY[i.font]} fontWeight={i.bold ? 700 : 400} fontStyle={i.italic ? 'italic' : undefined} style={{ whiteSpace: 'pre' }}>{l}</text>)}</g>;
    case 'image':
      return <image href={i.img} x={i.x} y={i.y} width={i.w} height={i.h} preserveAspectRatio="none" opacity={o} transform={turn} />;
    case 'rect':
      return <rect x={i.x} y={i.y} width={i.w} height={i.h} stroke={i.stroke ? i.color : 'none'} strokeWidth={i.stroke} fill={i.fill ?? 'transparent'} opacity={o} />;
    case 'ellipse':
      return <ellipse cx={i.x + i.w / 2} cy={i.y + i.h / 2} rx={i.w / 2} ry={i.h / 2} stroke={i.stroke ? i.color : 'none'} strokeWidth={i.stroke} fill={i.fill ?? 'transparent'} opacity={o} />;
    case 'line':
      return <line x1={i.x1} y1={i.y1} x2={i.x2} y2={i.y2} stroke={i.color} strokeWidth={i.stroke} strokeLinecap="round" opacity={o} />;
    case 'arrow': {
      const a = Math.atan2(i.y2 - i.y1, i.x2 - i.x1), h = Math.max(8, i.stroke * 4), P = (s: number) => `${i.x2 - h * Math.cos(a + s)},${i.y2 - h * Math.sin(a + s)}`;
      return <g opacity={o} fill={i.color} stroke={i.color}><line x1={i.x1} y1={i.y1} x2={i.x2 - h * 0.8 * Math.cos(a)} y2={i.y2 - h * 0.8 * Math.sin(a)} strokeWidth={i.stroke} /><polygon strokeWidth={0.5} points={`${P(0.45)} ${i.x2},${i.y2} ${P(-0.45)}`} /></g>;
    }
    case 'highlight':
      return <g fill={i.color} opacity={o} style={{ mixBlendMode: 'multiply' }}>{i.rects.map((r, k) => <rect key={k} x={r[0]} y={r[1]} width={r[2]} height={r[3]} />)}</g>;
    case 'underline':
    case 'strike':
      return <g stroke={i.color} opacity={o} strokeWidth={1.2}>{i.rects.map((r, k) => { const y = r[1] + r[3] * (i.type === 'strike' ? 0.55 : 0.92); return <line key={k} x1={r[0]} x2={r[0] + r[2]} y1={y} y2={y} />; })}</g>;
    case 'ink':
      return <g fill="none" stroke={i.color} strokeWidth={i.stroke} strokeLinecap="round" strokeLinejoin="round" opacity={o}>{i.points.map((s, k) => <polyline key={k} points={(s.length === 1 ? [s[0], [s[0][0] + 0.1, s[0][1]]] : s).map((p) => p.join(',')).join(' ')} />)}</g>;
    case 'note':
      return <g opacity={o}><rect x={i.x} y={i.y} width={20} height={18} rx={3} fill={i.color} stroke="#5b4a00" strokeWidth={0.8} /><path d={`M${i.x + 4} ${i.y + 6}h12M${i.x + 4} ${i.y + 10}h12M${i.x + 4} ${i.y + 14}h7`} stroke="#5b4a00" strokeWidth={1.1} /></g>;
    case 'stamp': {
      const pad = i.h * 0.18;
      return <g opacity={o} transform={turn}><rect x={i.x} y={i.y} width={i.w} height={i.h} rx={Math.min(i.w, i.h) * 0.12} fill="transparent" stroke={i.color} strokeWidth={Math.max(1.2, i.h * 0.05)} /><StampText i={i} pad={pad} /></g>;
    }
    case 'redact':
      return <rect x={i.x} y={i.y} width={i.w} height={i.h} fill={i.fill} />;
    case 'formtext':
    case 'formdate':
      return <g><rect x={i.x} y={i.y} width={i.w} height={i.h} fill="#e8efff" stroke="#66739a" strokeWidth={0.75} /><text x={i.x + 4} y={i.y + i.h / 2 + 3.5} fontSize={9} fill="#50597a">{i.name || (i.type === 'formdate' ? 'Date' : 'Text field')}</text></g>;
    case 'formcheck':
      return <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="#e8efff" stroke="#66739a" strokeWidth={1} />;
    case 'textedit': {
      const [x0, y0, x1, y1] = i.bbox;
      const mono = i.flags & 8, serif = i.flags & 4;
      return <g><rect x={x0 - 0.5} y={y0} width={x1 - x0 + 1} height={y1 - y0} fill="#fff" /><text x={i.origin[0]} y={i.origin[1]} fontSize={i.size} fill={i.color} fontFamily={FAMILY[mono ? 'mono' : serif ? 'serif' : 'sans']} fontWeight={i.flags & 16 ? 700 : 400} fontStyle={i.flags & 2 ? 'italic' : undefined} style={{ whiteSpace: 'pre' }}>{i.text}</text></g>;
    }
  }
}
function StampText({ i, pad }: { i: Extract<Item, { type: 'stamp' }>; pad: number }) {
  // 0.72 em is the average width of capitals in bold Liberation Sans, close enough for a preview.
  const size = Math.min((i.h - 2 * pad) / 0.95, (i.w - 2 * pad) / Math.max(0.01, i.text.length * 0.72));
  return <text x={i.x + i.w / 2} y={i.y + i.h / 2 + size * 0.35} textAnchor="middle" fontSize={size} fontWeight={700} fill={i.color} fontFamily={FAMILY.sans}>{i.text}</text>;
}
