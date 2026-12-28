import { renderComputerSurface } from './computer-surface.js';

export { renderComputerSurface, resetComputerSessionViewForTests } from './computer-surface.js';

export function renderComputer(host, deps = {}) {
  return renderComputerSurface(host, { surfaceMode: 'computer', lockedKind: null, ...deps });
}
