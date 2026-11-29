'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GraduationCap, RotateCcw, LogOut } from 'lucide-react';
import {
  isTrainingModeActive,
  resetTrainingSandboxData,
  exitTrainingSession,
} from '../../lib/training-sandbox';

export function TrainingModeBanner() {
  const router = useRouter();
  const [isTraining, setIsTraining] = useState(false);

  useEffect(() => {
    setIsTraining(isTrainingModeActive());
  }, []);

  if (!isTraining) return null;

  const handleReset = () => {
    resetTrainingSandboxData();
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  const handleExit = () => {
    exitTrainingSession();
    router.push('/login');
  };

  return (
    <div className="w-full bg-gradient-to-r from-amber-500 via-amber-600 to-violet-700 text-white px-3 sm:px-5 py-2 shadow-md z-40 shrink-0 border-b border-amber-300/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-1 rounded-lg bg-white/20 shrink-0">
            <GraduationCap className="w-4 h-4 text-white" />
          </span>
          <p className="text-[11px] sm:text-xs font-extrabold tracking-tight leading-snug">
            TRAINING / PRACTICE MODE — All bills, stock edits, and shift actions stay in this browser only and DO NOT affect live Deegayu Weda Madhura records.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-[11px] font-bold text-white transition-all cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Practice Data</span>
          </button>
          <button
            type="button"
            onClick={handleExit}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/70 hover:bg-slate-900 border border-white/20 text-[11px] font-bold text-white transition-all cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            <span>Exit Training Mode</span>
          </button>
        </div>
      </div>
    </div>
  );
}
