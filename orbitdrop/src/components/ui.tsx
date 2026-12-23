'use client';
import clsx from 'clsx';
import { AlertDialog as A, Dialog as D, DropdownMenu as M, Slider as Sl, Switch as Sw } from 'radix-ui';
import { Loader2, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';

type Look = 'primary' | 'plain' | 'ghost' | 'danger';
export function Button({ look = 'plain', size = 'md', icon: Icon, busy, className, children, ...p }: ComponentProps<'button'> & { look?: Look; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon; busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy} className={btn(look, size, !children, className)}>
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-[1.15em] shrink-0" aria-hidden />}
      {children}
    </button>
  );
}
export const btn = (look: Look = 'plain', size: 'sm' | 'md' | 'lg' = 'md', square = false, className?: string) =>
  clsx(
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap transition-colors select-none disabled:opacity-50 disabled:cursor-not-allowed',
    { sm: 'min-h-9 text-sm', md: 'min-h-11 text-[15px]', lg: 'min-h-13 text-base' }[size],
    square ? { sm: 'w-9', md: 'w-11', lg: 'w-13' }[size] : { sm: 'px-3', md: 'px-4', lg: 'px-6' }[size],
    { primary: 'bg-blue text-white hover:bg-[#2459d4]', plain: 'bg-raised border border-line hover:border-soft/60', ghost: 'hover:bg-raised', danger: 'bg-[#c2273a] text-white hover:bg-[#a51f30]' }[look],
    className,
  );

export function Dialog({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <D.Content aria-describedby={undefined} className={clsx('fixed z-50 card flex flex-col max-h-[92dvh] w-full bottom-0 left-0 rounded-b-none sm:rounded-[18px] sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:-translate-1/2', wide ? 'sm:max-w-4xl' : 'sm:max-w-lg')}>
          <div className="flex items-center justify-between gap-3 pl-5 pr-2 py-2 border-b border-line">
            <D.Title className="text-lg truncate">{title}</D.Title>
            <D.Close asChild><Button look="ghost" icon={X} aria-label="Close" /></D.Close>
          </div>
          <div className="p-5 overflow-y-auto overscroll-contain">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 p-4 border-t border-line pb-safe">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** Asks before anything that cannot be undone. */
export function Confirm({ trigger, title, body, action, onYes }: { trigger: ReactNode; title: string; body?: string; action: string; onYes: () => void }) {
  return (
    <A.Root>
      <A.Trigger asChild>{trigger}</A.Trigger>
      <A.Portal>
        <A.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <A.Content className="fixed z-50 card top-1/2 left-1/2 -translate-1/2 w-[calc(100%-2rem)] max-w-sm p-5 grid gap-4">
          <A.Title className="text-lg font-semibold">{title}</A.Title>
          <A.Description className={body ? 'text-soft' : 'sr-only'}>{body ?? title}</A.Description>
          <div className="flex justify-end gap-2">
            <A.Cancel className={btn()}>Keep it</A.Cancel>
            <A.Action className={btn('danger')} onClick={onYes}>{action}</A.Action>
          </div>
        </A.Content>
      </A.Portal>
    </A.Root>
  );
}
export type Entry = { label: string; icon?: LucideIcon; run: () => void; danger?: boolean } | false | null | undefined;
export function Menu({ trigger, items, align = 'end' }: { trigger: ReactNode; items: Entry[]; align?: 'start' | 'end' }) {
  return (
    <M.Root modal={false}>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align={align} sideOffset={6} collisionPadding={10} className="z-50 card p-1.5 min-w-48 max-h-[60vh] overflow-y-auto shadow-xl">
          {items.map((i) => i && (
            <M.Item key={i.label} onSelect={i.run} className={clsx('flex items-center gap-3 min-h-10 px-3 rounded-lg outline-none cursor-pointer data-highlighted:bg-raised', i.danger && 'text-bad')}>
              {i.icon && <i.icon className="size-4" aria-hidden />} {i.label}
            </M.Item>
          ))}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
export const Toggle = ({ on, set, label, id }: { on: boolean; set: (v: boolean) => void; label?: string; id?: string }) => (
  <Sw.Root id={id} checked={on} onCheckedChange={set} aria-label={label} className="relative h-7 w-12 shrink-0 rounded-full bg-line data-[state=checked]:bg-blue transition-colors">
    <Sw.Thumb className="block size-5.5 translate-x-0.75 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-5.75" />
  </Sw.Root>
);
export const Range = ({ value, set, min, max, step = 1, label }: { value: number; set: (n: number) => void; min: number; max: number; step?: number; label: string }) => (
  <Sl.Root value={[value]} onValueChange={([v]) => set(v)} min={min} max={max} step={step} className="relative flex h-9 w-full touch-none items-center select-none">
    <Sl.Track className="relative h-1.5 grow rounded-full bg-line"><Sl.Range className="absolute h-full rounded-full bg-blue" /></Sl.Track>
    <Sl.Thumb aria-label={label} className="block size-5.5 rounded-full border-[3px] border-blue bg-white shadow" />
  </Sl.Root>
);
export const Label = ({ text, help, children, row, htmlFor }: { text: string; help?: string; children: ReactNode; row?: boolean; htmlFor?: string }) => {
  const Tag = htmlFor ? 'div' : 'label';
  return (
    <div>
      <Tag className={clsx('block', row && 'flex items-center justify-between gap-4 min-h-11')}>
        {htmlFor ? <label htmlFor={htmlFor} className="text-sm font-medium">{text}</label> : <span className="text-sm font-medium">{text}</span>}
        <div className={row ? 'shrink-0' : 'mt-1.5'}>{children}</div>
      </Tag>
      {help && <p className={clsx('text-[13px] text-soft', !row && 'mt-1.5')}>{help}</p>}
    </div>
  );
};
export const Bar = ({ value, tone = 'blue', label }: { value: number; tone?: 'blue' | 'good' | 'bad'; label: string }) => (
  <div role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 rounded-full bg-line overflow-hidden">
    <div className={clsx('h-full rounded-full transition-[width] duration-300', { blue: 'bg-linear-to-r from-blue to-violet', good: 'bg-good', bad: 'bg-bad' }[tone])} style={{ width: `${value}%` }} />
  </div>
);
export const Head = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => (
  <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-5">
    <div className="min-w-0"><h1 className="text-2xl sm:text-[28px]">{title}</h1>{text && <p className="text-soft mt-1 max-w-[60ch]">{text}</p>}</div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </header>
);
export const Empty = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => (
  <div className="grid justify-items-center gap-2 text-center py-12 px-4"><p className="font-medium text-lg">{title}</p>{text && <p className="text-soft max-w-[46ch]">{text}</p>}{children && <div className="mt-2">{children}</div>}</div>
);
export const Note = ({ tone = 'warn', children }: { tone?: 'warn' | 'bad' | 'good' | 'info'; children: ReactNode }) => (
  <p className={clsx('rounded-xl border px-4 py-3 text-sm', { warn: 'border-[#e0a02e]/60 bg-[#ffb82e]/12', bad: 'border-bad/40 bg-bad/10', good: 'border-good/40 bg-good/10', info: 'border-line bg-raised' }[tone])}>{children}</p>
);
export function useMedia(q: string) {
  const [m, set] = useState(false);
  useEffect(() => {
    const l = matchMedia(q);
    const f = () => set(l.matches);
    f();
    l.addEventListener('change', f);
    return () => l.removeEventListener('change', f);
  }, [q]);
  return m;
}
