import React from 'react';

export const StrategyAmbientBackdrop: React.FC<{ shouldAnimate?: boolean }> = ({
  shouldAnimate = true,
}) => (
  <div
    className={`pointer-events-none fixed inset-0 overflow-hidden z-0 ${
      shouldAnimate ? '' : 'destria-motion-paused'
    }`}
    aria-hidden="true"
  >
    <div className="absolute -top-40 right-[-8rem] w-[36rem] h-[36rem] rounded-full bg-[#D4A843]/8 blur-3xl" />
    <div className="absolute top-1/3 -left-32 w-[28rem] h-[28rem] rounded-full bg-[#1C4D80]/20 blur-3xl" />
    <div className="absolute bottom-0 right-1/4 w-[24rem] h-[24rem] rounded-full bg-[#0E3156]/25 blur-3xl" />
  </div>
);
