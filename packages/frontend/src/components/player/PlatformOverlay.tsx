import {
  Heart, MessageCircle, Bookmark, Forward, Send, MoreHorizontal, Music2, Home, Search, Plus, User,
  MessageSquare, Users, ThumbsUp, ThumbsDown, Repeat2, Camera, Play, Library,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type SafePlatform = 'none' | 'tiktok' | 'reels' | 'shorts';

export const SAFE_PLATFORMS: Array<{ value: SafePlatform; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'reels', label: 'Reels' },
  { value: 'shorts', label: 'Shorts' },
];

/**
 * What each app draws over a vertical video, so you can see what your title
 * and captions will be hidden behind. Generic icons in each app's layout
 * (no logos); sizes are percentages of the frame, so it works at any size.
 * Shaded areas are where the interface covers the video.
 */
export function PlatformOverlay({ platform }: { platform: SafePlatform }) {
  if (platform === 'none') return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 select-none overflow-hidden text-white" style={{ containerType: 'size', filter: 'drop-shadow(0 1px 1.5px rgba(0,0,0,.55))' }}>
      {platform === 'tiktok' && <TikTok />}
      {platform === 'reels' && <Reels />}
      {platform === 'shorts' && <Shorts />}
    </div>
  );
}

const u = (n: number) => `${n}cqw`; // size relative to the frame width

function Rail({ bottom, children }: { bottom: number; children: ReactNode }) {
  return (
    <div className="absolute flex flex-col items-center" style={{ right: u(2.5), bottom: `${bottom}%`, gap: u(4.2), width: u(12) }}>
      {children}
    </div>
  );
}
function RailItem({ icon, label }: { icon: ReactNode; label?: string }) {
  return (
    <div className="flex flex-col items-center" style={{ gap: u(0.8) }}>
      <span style={{ width: u(8.5), height: u(8.5) }} className="[&>svg]:h-full [&>svg]:w-full">{icon}</span>
      {label && <span style={{ fontSize: u(2.8) }} className="font-semibold">{label}</span>}
    </div>
  );
}
function Line({ w, h = 2.6, o = 1 }: { w: number; h?: number; o?: number }) {
  return <span className="block rounded-full bg-white" style={{ width: u(w), height: u(h), opacity: o }} />;
}
function NavBar({ items, dark = true }: { items: ReactNode[]; dark?: boolean }) {
  return (
    <div className={cn('absolute inset-x-0 bottom-0 flex items-center justify-around', dark ? 'bg-black/85' : 'bg-black/40')} style={{ height: '7.5%' }}>
      {items.map((it, i) => <span key={i} style={{ width: u(6.5), height: u(6.5) }} className="[&>svg]:h-full [&>svg]:w-full">{it}</span>)}
    </div>
  );
}

function TikTok() {
  return <>
    <div className="absolute inset-x-0 flex items-center justify-center font-semibold" style={{ top: '4.5%', gap: u(5), fontSize: u(4) }}>
      <span className="opacity-70">Following</span><span className="border-b-2 border-white pb-[1%]">For You</span>
      <Search className="absolute" style={{ right: u(4), width: u(6), height: u(6) }} />
    </div>
    <Rail bottom={13}>
      <div className="relative rounded-full bg-white/80" style={{ width: u(10), height: u(10) }}>
        <span className="absolute left-1/2 flex -translate-x-1/2 items-center justify-center rounded-full bg-[#fe2c55]" style={{ bottom: `-${u(2)}`, width: u(4.4), height: u(4.4) }}><Plus style={{ width: u(3.4), height: u(3.4) }} /></span>
      </div>
      <RailItem icon={<Heart fill="white" />} label="482K" />
      <RailItem icon={<MessageCircle fill="white" />} label="3,118" />
      <RailItem icon={<Bookmark fill="white" />} label="51K" />
      <RailItem icon={<Forward fill="white" />} label="12K" />
      <span className="rounded-full border-[0.8cqw] border-neutral-700 bg-neutral-500" style={{ width: u(10), height: u(10) }} />
    </Rail>
    <div className="absolute flex flex-col" style={{ left: u(3.5), bottom: '10%', gap: u(1.6), fontSize: u(3.6) }}>
      <span className="font-bold">@yourhandle</span>
      <Line w={62} o={0.85} /><Line w={44} o={0.85} />
      <span className="flex items-center font-medium" style={{ gap: u(1.5), fontSize: u(3.2) }}><Music2 style={{ width: u(3.6), height: u(3.6) }} /> original sound</span>
    </div>
    <NavBar items={[<Home key="h" />, <Users key="f" />, <span key="p" className="flex items-center justify-center rounded-md" style={{ width: u(9), height: u(6), background: '#fff', color: '#000' }}><Plus style={{ width: u(4), height: u(4) }} /></span>, <MessageSquare key="i" />, <User key="u" />]} />
  </>;
}

function Reels() {
  return <>
    <div className="absolute inset-x-0 flex items-center justify-between font-bold" style={{ top: '4%', padding: `0 ${u(4)}`, fontSize: u(5) }}>
      <span>Reels</span><Camera style={{ width: u(6.5), height: u(6.5) }} />
    </div>
    <Rail bottom={12}>
      <RailItem icon={<Heart />} label="91.4K" />
      <RailItem icon={<MessageCircle />} label="802" />
      <RailItem icon={<Send />} label="5,640" />
      <RailItem icon={<MoreHorizontal />} />
      <span className="rounded-md border-[0.6cqw] border-white bg-neutral-600" style={{ width: u(7.5), height: u(7.5) }} />
    </Rail>
    <div className="absolute flex flex-col" style={{ left: u(3.5), bottom: '10%', gap: u(1.8), fontSize: u(3.6) }}>
      <span className="flex items-center font-semibold" style={{ gap: u(2) }}>
        <span className="rounded-full bg-white/80" style={{ width: u(7), height: u(7) }} /> yourhandle
        <span className="rounded-md border border-white/80 font-semibold" style={{ padding: `${u(0.6)} ${u(2.2)}`, fontSize: u(3.2) }}>Follow</span>
      </span>
      <Line w={58} o={0.85} />
      <span className="flex items-center" style={{ gap: u(1.5), fontSize: u(3.1) }}><Music2 style={{ width: u(3.4), height: u(3.4) }} /> yourhandle · Original audio</span>
    </div>
    <NavBar items={[<Home key="h" />, <Search key="s" />, <Plus key="p" />, <Play key="r" />, <User key="u" />]} />
  </>;
}

function Shorts() {
  return <>
    <div className="absolute flex items-center" style={{ top: '4%', right: u(4), gap: u(5) }}>
      <Search style={{ width: u(6.5), height: u(6.5) }} /><MoreHorizontal style={{ width: u(6.5), height: u(6.5) }} />
    </div>
    <Rail bottom={12}>
      <RailItem icon={<ThumbsUp fill="white" />} label="38K" />
      <RailItem icon={<ThumbsDown fill="white" />} label="Dislike" />
      <RailItem icon={<MessageSquare fill="white" />} label="1,204" />
      <RailItem icon={<Forward fill="white" />} label="Share" />
      <RailItem icon={<Repeat2 />} label="Remix" />
      <span className="rounded-md bg-neutral-500" style={{ width: u(8), height: u(8) }} />
    </Rail>
    <div className="absolute flex flex-col" style={{ left: u(3.5), bottom: '10%', gap: u(2), fontSize: u(3.6) }}>
      <span className="flex items-center font-semibold" style={{ gap: u(2) }}>
        <span className="rounded-full bg-white/80" style={{ width: u(7), height: u(7) }} /> @yourhandle
        <span className="rounded-full font-semibold" style={{ padding: `${u(0.8)} ${u(2.6)}`, fontSize: u(3.2), background: '#fff', color: '#0f0f0f' }}>Subscribe</span>
      </span>
      <Line w={60} o={0.85} /><Line w={40} o={0.85} />
    </div>
    <NavBar items={[<Home key="h" />, <Play key="s" />, <Plus key="p" />, <Library key="l" />, <User key="u" />]} />
  </>;
}
