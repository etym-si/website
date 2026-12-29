import { nextId, s } from './dom';

/** Keep paint servers internal: authored illustrations cannot supply IDs, URLs or definitions. */
export function lightSun(picture: SVGGElement): void {
  const disc = nextId('disc');
  const halo = nextId('halo');
  const stop = (offset: number, color: string, opacity = 1) =>
    s('stop', { offset, 'stop-color': color, 'stop-opacity': opacity });
  picture.prepend(s('defs', {},
    s('radialGradient', { id: halo },
      stop(0, '#ffe397'), stop(0.59, '#ffbe59', 0.8), stop(0.64, '#ffad46', 0.52),
      stop(0.74, '#ffb455', 0.25), stop(1, '#ffd68c', 0)),
    s('linearGradient', { id: disc, x1: 0, x2: 0, y1: 0, y2: 1 },
      stop(0, '#fff5bc'), stop(0.28, '#ffda78'), stop(0.66, '#ff9545'), stop(1, '#ea5431')),
  ));
  picture.querySelector('.pic-halo')?.setAttribute('fill', `url(#${halo})`);
  picture.querySelector('.pic-disc')?.setAttribute('fill', `url(#${disc})`);
}
