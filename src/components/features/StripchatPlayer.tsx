import { useMemo, useState } from 'react';

const PLAYER_BASE = 'https://creative.septaent.com/widgets/Player';
const AFFILIATE_USER_ID = '24f02826f75cd22ddfc38c695feaee17558f56730b9fad5eaaca35d392d60df0';

type Props = {
  modelName: string;
  className?: string;
};

function buildPlayerUrl(modelName: string) {
  const url = new URL(PLAYER_BASE);
  url.searchParams.set('modelName', modelName);
  url.searchParams.set('userId', AFFILIATE_USER_ID);
  url.searchParams.set('strict', '1');
  url.searchParams.set('autoplay', 'playButton');
  return url.toString();
}

/**
 * Uses Stripcash's documented iframe player mode.
 * This avoids relying on a JS global that the hosted lib.js may not expose
 * in every browser/build, while keeping playback on the official provider.
 */
export default function StripchatPlayer({ modelName, className = '' }: Props) {
  const [reloadKey, setReloadKey] = useState(0);
  const src = useMemo(() => buildPlayerUrl(modelName), [modelName, reloadKey]);

  if (!modelName) {
    return <div className={`flex aspect-video w-full items-center justify-center rounded-xl bg-black text-sm text-gray-400 ${className}`}>Model username haipo.</div>;
  }

  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-white/10 bg-black ${className}`}>
      <iframe
        key={`${modelName}-${reloadKey}`}
        src={src}
        title={`WORLD LIVE SEXY - ${modelName}`}
        className="block aspect-video min-h-[260px] w-full border-0 bg-black"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="eager"
      />
      <button
        type="button"
        onClick={() => setReloadKey(value => value + 1)}
        className="absolute right-2 top-2 rounded-full border border-white/20 bg-black/75 px-3 py-1.5 text-[10px] font-bold text-white backdrop-blur"
      >
        Pakia upya player
      </button>
    </div>
  );
}
