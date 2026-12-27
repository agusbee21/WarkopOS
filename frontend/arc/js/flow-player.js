import { h, createPane } from './dom.js';
import { renderSourceCode } from './code.js';
import { CONFIG } from './config.js';
import { FLOWS, STATE_KEYS, stateAt, findNeedleRow } from './scenarios.js';

const STEP_MS = 2300;
export const MARK = { fail: '✗', wait: '…' };

function isFailChip(val) {
  const s = String(val || '').toUpperCase();
  return /\b[45]\d\d\b/.test(s) || s.includes('FAIL') || s.includes('ERROR') || s.includes('EXPIRED') || s.includes('REJECT');
}

export function mountFlowPlayer(app, container, [flowArg, stepArg], { windowId, stageName, centerWidth, stage }) {
  const data = app.data;
  const flow = FLOWS.find((f) => f.id === flowArg) || FLOWS[0];
  const ui = CONFIG.ui || {};

  const listPane = createPane('flows');
  const stagePane = createPane(stageName);
  const codePane = createPane('code');
  const infoPane = createPane('step');

  container.style.gridTemplateColumns = `minmax(230px, 0.42fr) ${centerWidth || 'minmax(0, 1.45fr)'} minmax(300px, 1fr)`;

  const col1 = h('div', { class: 'col' }, listPane.root);
  const col2 = h('div', { class: 'col' }, stagePane.root);
  const col3 = h('div', { class: 'col', style: 'grid-template-rows: 56% 44%;' }, codePane.root, infoPane.root);
  container.replaceChildren(col1, col2, col3);

  let step = stepArg !== undefined ? Math.min(flow.steps.length - 1, Math.max(-1, Number(stepArg) - 1)) : 0;
  if (Number.isNaN(step)) step = 0;
  let timer = null;

  const btnPrev = h('button', { class: 'ctrl-btn', title: 'Previous step (p / ←)', onclick: () => go(step - 1) }, '← prev');
  const btnPlay = h('button', { class: 'ctrl-btn', title: 'Play / Pause (Space)', onclick: () => togglePlay() }, '▶ play');
  const btnNext = h('button', { class: 'ctrl-btn', title: 'Next step (n / →)', onclick: () => go(step + 1) }, 'next →');
  const btnReset = h('button', { class: 'ctrl-btn', title: 'Restart (0)', onclick: () => { stopPlay(); go(0); } }, '↺');
  stagePane.ctrl.append(btnPrev, btnPlay, btnNext, btnReset);

  function drawList() {
    let group = null;
    const items = [];
    FLOWS.forEach((f) => {
      if (f.group !== group) {
        group = f.group;
        items.push(h('li', { class: 'group' }, `-- ${group}`));
      }
      const hasFail = f.steps.some((st) => st.outcome === 'fail');
      items.push(
        h('li', {
          class: f.id === flow.id ? 'sel' : '',
          onclick: () => app.go(windowId, f.id, '1'),
        }, hasFail ? h('span', { class: 'badge-fail' }, '✗ ') : '', f.title)
      );
    });
    listPane.body.replaceChildren(h('ul', { class: 'list' }, ...items));
    listPane.setExtra(`${FLOWS.length} ${ui.scenariosLabel || 'scenarios'}`);
  }

  const stateEl = h('div', { class: 'state' });
  const stageEl = h('div', { class: `stage ${windowId}` });
  stagePane.body.classList.add(`${windowId}-body`);
  stagePane.body.replaceChildren(
    h('div', { class: 'flow-head' },
      h('div', { class: 'flow-title' }, flow.title),
      h('div', { class: 'flow-summary' }, flow.summary),
      flow.breaks && h('div', { class: 'flow-meta' }, h('span', { class: 'o-fail' }, 'breaks at  '), flow.breaks),
      flow.recovery && h('div', { class: 'flow-meta' }, h('span', { class: 'o-ok' }, 'recovery   '), flow.recovery),
      stateEl),
    stageEl
  );

  const stageView = stage({ app, data, flow, el: stageEl, pane: stagePane, go: (i) => { stopPlay(); go(i); } });

  function paintState() {
    const now = stateAt(flow, step);
    const before = stateAt(flow, step - 1);
    stateEl.replaceChildren(
      ...STATE_KEYS.map((k) => {
        const val = now[k] ?? '-';
        const changed = step >= 0 && val !== (before[k] ?? '-');
        const fail = isFailChip(val);
        return h('span', { class: `chip${changed ? (fail ? ' fail' : ' changed') : ''}` },
          h('span', { class: 'dim' }, `${k} `), val);
      })
    );
  }

  function paintCode(st) {
    const node = app.nodeById.get(st.node);
    if (!node || !node.file) {
      codePane.setExtra(st.node);
      codePane.body.replaceChildren(h('div', { class: 'info dim' }, `Symbol ${st.node} is not mapped to a file.`));
      return;
    }
    const text = data.sources[node.file] || '';
    const row = findNeedleRow(node, text, st.line);
    const lang = node.file.split('.').pop();
    codePane.setExtra(`${node.file}:${row + 1}`);
    renderSourceCode(codePane.body, {
      text,
      lang,
      focusRange: [node.row, node.endRow],
      cursorRow: row,
      needle: st.line,
      isFail: st.outcome === 'fail',
    });
  }

  function paintInfo(st) {
    const node = app.nodeById.get(st.node);
    const lineNum = node?.file ? findNeedleRow(node, data.sources[node.file], st.line) + 1 : 1;
    infoPane.body.replaceChildren(
      h('div', { class: 'info' },
        h('h3', {}, `${ui.stepLabel || 'Step'} ${step + 1}/${flow.steps.length}  ·  ${st.from} -> ${st.to}`),
        h('div', { class: `step-lbl${st.outcome ? ` o-${st.outcome}` : ''}` },
          `${MARK[st.outcome] ? `${MARK[st.outcome]} ` : ''}${st.label}`),
        h('section', {}, h('div', { class: 'why' }, st.text)),
        st.sees && h('section', {},
          h('div', { class: 'h' }, ui.seesHeading || '-- user / client sees'),
          h('div', { class: 'why sees' }, st.sees)),
        h('section', {},
          h('div', { class: 'h' }, ui.sourceHeading || '-- source location'),
          h('table', {},
            h('tr', {}, h('td', {}, 'symbol'), h('td', {}, node ? node.name : st.node)),
            node?.signature && h('tr', {}, h('td', {}, 'signature'), h('td', { class: 'dim' }, node.signature)),
            node?.file && h('tr', {}, h('td', {}, 'file'), h('td', {},
              h('a', { href: `#/code/${encodeURIComponent(node.file)}/${lineNum}` }, `${node.file}:${lineNum}`))),
            h('tr', {}, h('td', {}, 'view'), h('td', {},
              h('a', { href: `#/${windowId === 'flows' ? 'iso' : 'flows'}/${flow.id}/${step + 1}` },
                windowId === 'flows' ? 'open in 3D Isometric (2:iso)' : 'open in Sequence Diagram (1:flows)'))))))
    );
  }

  function paintStep() {
    stageView.paint(step);
    paintState();
    const st = flow.steps[step];
    if (st) {
      paintInfo(st);
      paintCode(st);
      app.setStatus({
        mode: windowId,
        b: `${flow.id} [${step + 1}/${flow.steps.length}]`,
        c: `${st.from} -> ${st.to}  ${st.label}`,
        y: timer ? 'PLAYING' : 'PAUSED',
      });
    } else {
      infoPane.body.replaceChildren(
        h('div', { class: 'info' },
          h('h3', {}, flow.title),
          h('section', {}, h('div', { class: 'why' }, flow.summary)),
          h('section', {}, h('div', { class: 'dim' }, 'Press Space to auto-play, n / → for next step, p / ← for previous, or click any step.')))
      );
      codePane.setExtra('select step');
      codePane.body.replaceChildren(h('div', { class: 'info dim' }, 'Click a step or press Space / n to inspect its source code.'));
      app.setStatus({ mode: windowId, b: flow.id, c: 'ready (Space / n)', y: 'READY' });
    }
    app.replace(windowId, flow.id, String(step + 1));
  }

  function go(next) {
    step = Math.min(flow.steps.length - 1, Math.max(-1, next));
    paintStep();
  }

  function stopPlay() {
    if (timer) {
      clearInterval(timer);
      timer = null;
      btnPlay.textContent = '▶ play';
      btnPlay.classList.remove('playing');
    }
  }

  function togglePlay() {
    if (timer) {
      stopPlay();
      paintStep();
      return;
    }
    if (step >= flow.steps.length - 1) step = -1;
    btnPlay.textContent = '❚❚ pause';
    btnPlay.classList.add('playing');
    go(step + 1);
    timer = setInterval(() => {
      if (step >= flow.steps.length - 1) {
        stopPlay();
        paintStep();
      } else {
        go(step + 1);
      }
    }, STEP_MS);
  }

  drawList();
  paintStep();

  return {
    destroy() {
      stopPlay();
      stageView.destroy?.();
    },
    key(e) {
      if (e.key === ' ') { togglePlay(); return true; }
      if (e.key === 'n' || e.key === 'j' || e.key === 'ArrowRight' || e.key === 'ArrowDown') { stopPlay(); go(step + 1); return true; }
      if (e.key === 'p' || e.key === 'k' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') { stopPlay(); go(step - 1); return true; }
      if (e.key === '0') { stopPlay(); go(0); return true; }
      if (e.key === 'J') {
        const idx = (FLOWS.indexOf(flow) + 1) % FLOWS.length;
        app.go(windowId, FLOWS[idx].id, '1');
        return true;
      }
      if (e.key === 'K') {
        const idx = (FLOWS.indexOf(flow) - 1 + FLOWS.length) % FLOWS.length;
        app.go(windowId, FLOWS[idx].id, '1');
        return true;
      }
      return false;
    },
  };
}
