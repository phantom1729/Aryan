
import React from 'react';

interface VoiceVisualizerProps {
  isActive: boolean;
  color: string;
}

const VoiceVisualizer: React.FC<VoiceVisualizerProps> = ({ isActive, color }) => {
  return (
    <div className="flex items-center justify-center gap-[2px] h-6 overflow-hidden">
      {[...Array(15)].map((_, i) => (
        <div
          key={i}
          className={`voice-bar w-[2px] rounded-full ${color} ${isActive ? 'opacity-100' : 'opacity-20'}`}
          style={{
            height: isActive ? `${Math.max(20, Math.random() * 100)}%` : '4px',
            transition: 'height 0.1s ease-in-out',
            animation: isActive ? `voice-anim 0.4s ease-in-out infinite alternate ${i * 0.05}s` : 'none'
          }}
        />
      ))}
      <style>{`
        @keyframes voice-anim {
          from { height: 20%; }
          to { height: 100%; }
        }
      `}</style>
    </div>
  );
};

export default VoiceVisualizer;
