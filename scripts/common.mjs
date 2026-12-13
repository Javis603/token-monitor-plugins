import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ids = ['magpie-routes', 'ai-clock-bridge'];
export const authors = Object.freeze({ 'magpie-routes': 'Javis603', 'ai-clock-bridge': 'Le0v1n' });
export function pluginTypes(m) {
  const surfaces = (m.views || []).flatMap(view => view.surfaces || []);
  return [
    surfaces.some(surface => ['home', 'tray', 'edgeDock', 'notch'].includes(surface)) && 'widget',
    (surfaces.includes('page') || (m.views || []).some(view => view.targets?.length)) && 'page',
    (m.skins || []).length > 0 && 'appearance',
    m.category === 'automation' && 'automation',
    (m.limits || []).length > 0 && 'limits'
  ].filter(Boolean);
}
export const manifest = id => JSON.parse(fs.readFileSync(path.join(root, 'plugins', id, 'manifest.json'), 'utf8'));
export function option(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? '' : process.argv[index + 1] || '';
}
