import React from 'react';
import { residentSprite, spriteBackground } from './resident-visuals.mjs';

export default function ResidentAvatar({ id, className = '' }) {
  const sprite = residentSprite(id);
  return (
    <span
      className={`resident-avatar ${className}`}
      aria-hidden="true"
      style={{
        backgroundImage: `url(${import.meta.env.BASE_URL}tiles/${sprite.file})`,
        ...spriteBackground(sprite),
      }}
    />
  );
}
