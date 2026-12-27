import { h, createPane } from './dom.js';
import { CONFIG } from './config.js';

export function mountMap(app, container) {
  const m = CONFIG.map;
  const mapPane = createPane('architecture map');
  container.style.gridTemplateColumns = '1fr';
  container.replaceChildren(h('div', { class: 'col' }, mapPane.root));
  mapPane.setExtra(CONFIG.ui?.mapHint || 'click any card to open its source file in 4:code');

  mapPane.body.replaceChildren(
    h('div', { class: 'map-wrap' },
      h('div', { class: 'map-title' }, m.title),
      h('div', { class: 'map-sub' }, m.subtitle),
      h('div', { class: 'map-tiers' },
        ...m.tiers.map((tier) =>
          h('div', { class: 'map-tier' },
            h('div', { class: 'map-tier-head', style: `color:${tier.color}` }, tier.title),
            ...tier.items.map((it) =>
              h('a', { class: 'map-card', href: `#/code/${encodeURIComponent(it.file)}/${it.line || 1}` },
                h('div', { class: 'mc-name' }, it.name),
                h('div', { class: 'mc-meta' }, it.meta)))))))
  );

  app.setStatus({ mode: 'map', b: CONFIG.project, c: m.status || `${m.tiers.length} layers`, y: 'MAP' });
  return {};
}
