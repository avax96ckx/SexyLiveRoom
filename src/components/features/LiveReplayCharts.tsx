import { TrendingUp } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Area, AreaChart } from 'recharts';

type Metric = 'comments' | 'gifts' | 'viewers';

function CustomTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl px-3 py-2 text-xs border" style={{ background: 'rgba(10,3,15,0.95)', border: '1px solid rgba(255,20,147,0.3)' }}>
      <p className="text-gray-400 mb-1">{label}</p>
      {payload.map((p: any) => (
        <p key={p.name} style={{ color: p.color }} className="font-bold">
          {p.name === 'comments' ? '💬' : p.name === 'gifts' ? '🎁' : '👁'} {p.value}
        </p>
      ))}
    </div>
  );
}

export default function LiveReplayCharts({ data, metric, onMetricChange, durationMinutes, peakViewers, formatCoins }: {
  data: Array<{ label: string; comments: number; gifts: number; viewers: number }>;
  metric: Metric;
  onMetricChange: (metric: Metric) => void;
  durationMinutes: number;
  peakViewers: number;
  formatCoins: (value: number) => string;
}) {
  const colors = { comments: '#FF1493', gifts: '#FFD700', viewers: '#00BFFF' };
  const labels = { comments: 'Maoni', gifts: 'Zawadi', viewers: 'Watazamaji' };
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2"><TrendingUp className="w-4 h-4 text-primary" /><p className="text-white font-bold">Mwelekeo wa Live</p></div>
      <div className="flex gap-2">
        {(['comments', 'gifts', 'viewers'] as const).map(m => (
          <button key={m} onClick={() => onMetricChange(m)}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all border ${metric === m ? 'text-white border-transparent' : 'border-white/10 text-gray-500'}`}
            style={metric === m ? { background: colors[m] + '33', borderColor: colors[m] + '66', color: colors[m] } : {}}>
            {m === 'comments' ? '💬 Maoni' : m === 'gifts' ? '🎁 Zawadi' : '👁 Viewers'}
          </button>
        ))}
      </div>
      {data.length > 0 ? (
        <div className="bg-[#1a0a1a] rounded-2xl p-4 border border-white/5">
          <p className="text-gray-500 text-xs mb-4">{labels[metric]} wakati wa live · kila sehemu ≈ {durationMinutes}m</p>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={data} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <defs><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={colors[metric]} stopOpacity={0.3} /><stop offset="95%" stopColor={colors[metric]} stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
              <XAxis dataKey="label" tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Area type="monotone" dataKey={metric} stroke={colors[metric]} strokeWidth={2.5} fill="url(#areaGrad)" dot={{ fill: colors[metric], r: 3, strokeWidth: 0 }} activeDot={{ r: 5, strokeWidth: 0 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="bg-[#1a0a1a] rounded-2xl p-8 border border-white/5 text-center"><p className="text-gray-500 text-sm">Hakuna data ya kutosha kwa chart</p></div>
      )}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Peak Maoni/min', value: data.length ? Math.max(...data.map(d => d.comments)) : 0, emoji: '💬', color: colors.comments },
          { label: 'Peak Zawadi/min', value: data.length ? Math.max(...data.map(d => d.gifts)) : 0, emoji: '🎁', color: colors.gifts },
          { label: 'Peak Viewers', value: peakViewers || 0, emoji: '👁', color: colors.viewers },
        ].map(stat => <div key={stat.label} className="bg-[#1a0a1a] rounded-xl p-3 border border-white/5 text-center"><span className="text-lg">{stat.emoji}</span><p className="font-black text-lg mt-1" style={{ color: stat.color }}>{formatCoins(stat.value)}</p><p className="text-gray-600 text-[9px]">{stat.label}</p></div>)}
      </div>
      {data.length > 0 && (
        <div className="bg-[#1a0a1a] rounded-2xl p-4 border border-white/5">
          <p className="text-gray-500 text-xs mb-4">Kulinganisha vipimo vyote</p>
          <ResponsiveContainer width="100%" height={160}>
            <LineChart data={data} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
              <XAxis dataKey="label" tick={{ fill: '#6b7280', fontSize: 9 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#6b7280', fontSize: 9 }} axisLine={false} tickLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Line type="monotone" dataKey="comments" stroke={colors.comments} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="gifts" stroke={colors.gifts} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="viewers" stroke={colors.viewers} strokeWidth={1.5} dot={false} strokeDasharray="4 2" />
            </LineChart>
          </ResponsiveContainer>
          <div className="flex justify-center gap-4 mt-2">{[{ color: colors.comments, label: 'Maoni' }, { color: colors.gifts, label: 'Zawadi' }, { color: colors.viewers, label: 'Viewers' }].map(item => <div key={item.label} className="flex items-center gap-1"><div className="w-3 h-0.5 rounded-full" style={{ background: item.color }} /><span className="text-gray-500 text-[9px]">{item.label}</span></div>)}</div>
        </div>
      )}
    </div>
  );
}
