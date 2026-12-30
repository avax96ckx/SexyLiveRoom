import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const PLAYER_BASE = 'https://creative.septaent.com/widgets/Player';
const AFFILIATE_USER_ID = '24f02826f75cd22ddfc38c695feaee17558f56730b9fad5eaaca35d392d60df0';

type Props = { modelName: string; className?: string };

function buildPlayerUrl(modelName: string) {
  const url = new URL(PLAYER_BASE);
  url.searchParams.set('modelName', modelName);
  url.searchParams.set('userId', AFFILIATE_USER_ID);
  // Allow the official widget to recover if the selected model changes status.
  url.searchParams.set('strict', '1');
  url.searchParams.set('autoplay', 'all');
  return url.toString();
}

export default function StripchatPlayer({ modelName, className = '' }: Props) {
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const src = useMemo(() => buildPlayerUrl(modelName), [modelName, reloadKey]);
  if (!modelName) return <div className={`flex h-full w-full items-center justify-center bg-black text-sm text-gray-400 ${className}`}>Live haipatikani.</div>;
  return <div className={`relative h-full w-full overflow-hidden bg-black ${className}`}>
    <iframe key={`${modelName}-${reloadKey}`} src={src} title={`WORLD LIVE SEXY - ${modelName}`} onLoad={() => setIsLoading(false)} className="block h-full min-h-[280px] w-full border-0 bg-black" allow="autoplay *; fullscreen *; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="eager" />
    {isLoading && <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-full border border-pink-400/25 bg-black/75 px-2.5 py-1.5 text-[10px] font-semibold text-pink-200" role="status" aria-label="Player inafunguka"><span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-pink-300/30 border-t-pink-400" /><span>Inaunganisha...</span></div>}
    <button type="button" onClick={() => { setIsLoading(true); setReloadKey(value => value + 1); }} className="absolute right-3 top-3 rounded-full border border-white/20 bg-black/75 p-2 text-white backdrop-blur" aria-label="Pakia upya player"><RefreshCw className="h-4 w-4" /></button>
  </div>;
}
