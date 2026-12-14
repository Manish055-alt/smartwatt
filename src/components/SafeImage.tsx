import React, { useState } from 'react';
import { Cpu } from 'lucide-react';

export const GENERATED_IMAGES = {
  campusBlockA: '/src/assets/images/campus_energy_lab_1793813609967.jpg',
  room101Lab: '/src/assets/images/room_101_computer_lab_1793813609919.jpg',
  esp32Node: '/src/assets/images/esp32_relay_node_1793813609994.jpg',
} as const;

interface SafeImageProps {
  src: string;
  alt: string;
  fallbackTitle: string;
  className?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  fallbackTitle,
  className = 'w-full h-full object-cover',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-slate-900 to-emerald-950 text-slate-200 p-6 text-center ${className}`}
      >
        <Cpu className="w-8 h-8 text-emerald-400 mb-2 shrink-0" />
        <span className="text-sm font-medium">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
