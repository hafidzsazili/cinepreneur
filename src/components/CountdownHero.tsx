import React, { useEffect, useState } from 'react';
import { Clock, Calendar } from 'lucide-react';
import { EVENT_CONFIG } from '../lib/config';
import { getCountdownSnapshot, padTwoDigits } from '../lib/countdown';

export const CountdownHero: React.FC = () => {
  const [snapshot, setSnapshot] = useState(() => getCountdownSnapshot(EVENT_CONFIG.eventStartIso));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSnapshot(getCountdownSnapshot(EVENT_CONFIG.eventStartIso));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const units = [
    { label: 'Hari', value: String(snapshot.days).padStart(2, '0') },
    { label: 'Jam', value: padTwoDigits(snapshot.hours) },
    { label: 'Menit', value: padTwoDigits(snapshot.minutes) },
    { label: 'Detik', value: padTwoDigits(snapshot.seconds) },
  ];

  return (
    <div className="p-4 sm:p-5 rounded-3xl bg-[#e6eef8] shadow-[inset_4px_4px_8px_#c3d1e5,inset_-4px_-4px_8px_#ffffff] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
          <Clock className="w-4 h-4 text-sky-600" />
          <span>Hitung Mundur Menuju Acara</span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-700 bg-[#e6eef8] px-3 py-1 rounded-2xl shadow-[3px_3px_6px_#c3d1e5,-3px_-3px_6px_#ffffff]">
          <Calendar className="w-3.5 h-3.5 text-sky-600" />
          {snapshot.isEnded ? '10 Desember 2026 (Berlangsung / Selesai)' : '10 Des 2026 • 08.00 WIB'}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-2.5 sm:gap-4">
        {units.map((unit) => (
          <div
            key={unit.label}
            className="rounded-2xl bg-[#e6eef8] shadow-[6px_6px_12px_#c3d1e5,-6px_-6px_12px_#ffffff] py-3 sm:py-4 px-2 text-center"
          >
            <div className="text-2xl sm:text-4xl font-extrabold font-mono text-sky-600 tracking-tight tabular-nums">
              {unit.value}
            </div>
            <div className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">
              {unit.label}
            </div>
          </div>
        ))}
      </div>

      {snapshot.isEnded && (
        <p className="text-[11px] text-slate-600 text-center font-medium">
          Jadwal utama Cinepreneur 2026 (Kamis, 10 Desember 2026 pukul 08.00 WIB) telah tiba. Portal registrasi &amp; E-Pass tetap dapat diakses.
        </p>
      )}
    </div>
  );
};
