import { useEffect, useMemo, useRef, useState } from 'react';
import './MagicBento.css';

const MOBILE_BREAKPOINT = 768;

function MagicBentoCard({
  item,
  index,
  enableSpotlight,
  enableBorderGlow,
  enableTilt,
  enableMagnetism,
  clickEffect,
  spotlightRadius,
  disableAnimations,
}) {
  const cardRef = useRef(null);
  const frameRef = useRef(null);
  const [isMobile, setIsMobile] = useState(false);
  const [ripples, setRipples] = useState([]);

  useEffect(() => {
    const syncViewport = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  const motionDisabled = disableAnimations || isMobile;

  const resetCard = () => {
    if (!cardRef.current) return;
    cardRef.current.style.setProperty('--mx', '50%');
    cardRef.current.style.setProperty('--my', '50%');
    cardRef.current.style.setProperty('--rx', '0deg');
    cardRef.current.style.setProperty('--ry', '0deg');
    cardRef.current.style.setProperty('--tx', '0px');
    cardRef.current.style.setProperty('--ty', '0px');
    cardRef.current.style.setProperty('--glow-alpha', '0');
  };

  const handlePointerMove = (event) => {
    if (!cardRef.current || motionDisabled) return;
    const element = cardRef.current;
    const rect = element.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const px = `${(x / rect.width) * 100}%`;
    const py = `${(y / rect.height) * 100}%`;

    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      element.style.setProperty('--mx', px);
      element.style.setProperty('--my', py);
      element.style.setProperty('--glow-alpha', '1');

      if (enableTilt) {
        const rotateY = ((x / rect.width) - 0.5) * 7;
        const rotateX = (0.5 - y / rect.height) * 7;
        element.style.setProperty('--rx', `${rotateX.toFixed(2)}deg`);
        element.style.setProperty('--ry', `${rotateY.toFixed(2)}deg`);
      }

      if (enableMagnetism) {
        const translateX = ((x / rect.width) - 0.5) * 8;
        const translateY = ((y / rect.height) - 0.5) * 8;
        element.style.setProperty('--tx', `${translateX.toFixed(2)}px`);
        element.style.setProperty('--ty', `${translateY.toFixed(2)}px`);
      }
    });
  };

  const handlePointerLeave = () => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    resetCard();
  };

  const handleClick = (event) => {
    if (!clickEffect || motionDisabled || !cardRef.current) {
      item.onClick?.();
      return;
    }

    const rect = cardRef.current.getBoundingClientRect();
    const nextRipple = {
      id: Date.now() + Math.random(),
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };

    setRipples((current) => [...current, nextRipple]);
    window.setTimeout(() => {
      setRipples((current) => current.filter((ripple) => ripple.id !== nextRipple.id));
    }, 700);

    item.onClick?.();
  };

  return (
    <button
      ref={cardRef}
      className={`magic-bento-card magic-bento-card--${index + 1}`}
      type="button"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      style={{
        '--spotlight-radius': `${spotlightRadius}px`,
        '--spotlight-opacity': enableSpotlight && !motionDisabled ? 1 : 0,
        '--border-opacity': enableBorderGlow && !motionDisabled ? 1 : 0,
      }}
    >
      <div className="magic-bento-card__header">
        <span>{item.label}</span>
      </div>

      {item.enableStars ? (
        <div className="magic-bento-card__particles" aria-hidden="true">
          {Array.from({ length: 8 }, (_, particleIndex) => (
            <span key={particleIndex} />
          ))}
        </div>
      ) : null}

      <div className="magic-bento-card__footer">
        <div className="magic-bento-card__content">
          <div className="magic-bento-card__copy">
            <strong>{item.title}</strong>
            <p>{item.description}</p>
          </div>
        </div>
        {item.value !== null && item.value !== undefined && item.value !== '' ? <em>{item.value}</em> : null}
      </div>

      {ripples.map((ripple) => (
        <span
          key={ripple.id}
          className="magic-bento-card__ripple"
          style={{ left: ripple.x, top: ripple.y }}
        />
      ))}
    </button>
  );
}

export function MagicBento({
  items,
  className = '',
  enableSpotlight = true,
  enableBorderGlow = true,
  enableTilt = true,
  enableMagnetism = true,
  clickEffect = true,
  spotlightRadius = 300,
  disableAnimations = false,
}) {
  const cards = useMemo(() => items.slice(0, 6), [items]);

  return (
    <div className={`magic-bento-grid ${className}`.trim()}>
      {cards.map((item, index) => (
        <MagicBentoCard
          key={`${item.title}-${index}`}
          item={item}
          index={index}
          enableSpotlight={enableSpotlight}
          enableBorderGlow={enableBorderGlow}
          enableTilt={enableTilt}
          enableMagnetism={enableMagnetism}
          clickEffect={clickEffect}
          spotlightRadius={spotlightRadius}
          disableAnimations={disableAnimations}
        />
      ))}
    </div>
  );
}

export default MagicBento;
