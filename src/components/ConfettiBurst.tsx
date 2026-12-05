import React, { useEffect, useState } from 'react';

interface ConfettiBurstProps {
  triggerKey: number;
}

interface Piece {
  id: number;
  left: number;
  delay: number;
  duration: number;
  color: string;
  rotate: number;
  size: number;
}

const COLORS = ['#FACC15', '#10B981', '#F97316', '#FFFFFF', '#38BDF8', '#EF4444'];

export const ConfettiBurst: React.FC<ConfettiBurstProps> = ({ triggerKey }) => {
  const [pieces, setPieces] = useState<Piece[]>([]);

  useEffect(() => {
    if (triggerKey <= 0) return;
    const generated: Piece[] = Array.from({ length: 34 }, (_, idx) => ({
      id: idx,
      left: 6 + Math.random() * 88,
      delay: Math.random() * 220,
      duration: 1100 + Math.random() * 700,
      color: COLORS[idx % COLORS.length],
      rotate: Math.floor(Math.random() * 360),
      size: 6 + (idx % 5) * 2,
    }));
    setPieces(generated);
    const timer = window.setTimeout(() => setPieces([]), 2100);
    return () => window.clearTimeout(timer);
  }, [triggerKey]);

  if (pieces.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <style>{`
        @keyframes confettiFall {
          0% { transform: translateY(-10vh) rotate(0deg) scale(1); opacity: 1; }
          80% { opacity: 1; }
          100% { transform: translateY(95vh) rotate(540deg) scale(0.85); opacity: 0; }
        }
      `}</style>
      {pieces.map((p) => (
        <span
          key={`${triggerKey}-${p.id}`}
          style={{
            position: 'absolute',
            top: 0,
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${Math.round(p.size * 1.4)}px`,
            backgroundColor: p.color,
            borderRadius: '2px',
            transform: `rotate(${p.rotate}deg)`,
            animation: `confettiFall ${p.duration}ms cubic-bezier(0.2, 0.7, 0.3, 1) ${p.delay}ms forwards`,
          }}
        />
      ))}
    </div>
  );
};
