const KEYWORDS = {
  java: new Set([
    'package', 'import', 'public', 'private', 'protected', 'class', 'interface', 'enum', 'record',
    'extends', 'implements', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break',
    'try', 'catch', 'finally', 'throw', 'throws', 'new', 'void', 'final', 'static', 'abstract',
    'null', 'true', 'false', 'this', 'super', 'int', 'double', 'long', 'boolean', 'float', 'var',
  ]),
  kt: new Set([
    'package', 'import', 'fun', 'val', 'var', 'class', 'data', 'object', 'interface', 'sealed',
    'return', 'if', 'else', 'when', 'for', 'while', 'try', 'catch', 'throw', 'null', 'true', 'false',
    'suspend', 'override', 'private', 'public', 'internal', 'open', 'companion',
  ]),
  go: new Set([
    'package', 'import', 'func', 'type', 'struct', 'interface', 'map', 'chan', 'var', 'const',
    'return', 'if', 'else', 'for', 'range', 'switch', 'case', 'default', 'select', 'go', 'defer',
    'break', 'continue', 'nil', 'true', 'false', 'error', 'string', 'int', 'int64', 'bool', 'byte',
  ]),
  js: new Set([
    'import', 'export', 'default', 'from', 'const', 'let', 'var', 'function', 'class', 'extends',
    'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'new', 'true', 'false',
    'null', 'undefined', 'typeof', 'instanceof', 'async', 'await', 'try', 'catch', 'finally', 'throw',
  ]),
  ts: new Set([
    'import', 'export', 'default', 'from', 'const', 'let', 'var', 'function', 'class', 'extends',
    'implements', 'interface', 'type', 'enum', 'readonly', 'private', 'public', 'protected', 'as',
    'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'new', 'true', 'false',
    'null', 'undefined', 'typeof', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'void',
  ]),
  py: new Set([
    'import', 'from', 'as', 'def', 'async', 'await', 'class', 'return', 'yield', 'if', 'elif', 'else',
    'for', 'in', 'while', 'try', 'except', 'finally', 'raise', 'with', 'pass', 'break', 'continue',
    'and', 'or', 'not', 'is', 'lambda', 'None', 'True', 'False', 'self', 'cls',
  ]),
  php: new Set([
    'namespace', 'use', 'class', 'interface', 'trait', 'extends', 'implements', 'public', 'private',
    'protected', 'static', 'function', 'return', 'if', 'else', 'elseif', 'foreach', 'for', 'while',
    'switch', 'case', 'try', 'catch', 'finally', 'throw', 'new', 'null', 'true', 'false', 'array',
  ]),
  rs: new Set([
    'use', 'mod', 'pub', 'fn', 'struct', 'enum', 'impl', 'trait', 'for', 'in', 'while', 'loop',
    'match', 'if', 'else', 'let', 'mut', 'const', 'static', 'return', 'async', 'await', 'move',
    'self', 'Self', 'true', 'false', 'Ok', 'Err', 'Some', 'None', 'where', 'type',
  ]),
  rb: new Set([
    'require', 'module', 'class', 'def', 'end', 'return', 'if', 'elsif', 'else', 'unless', 'case',
    'when', 'do', 'begin', 'rescue', 'ensure', 'raise', 'nil', 'true', 'false', 'self', 'private',
  ]),
  sql: new Set([
    'USE', 'SET', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'TABLE', 'INDEX', 'INSERT', 'INTO', 'VALUES',
    'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON', 'GROUP', 'ORDER', 'BY', 'LIMIT',
    'UPDATE', 'DELETE', 'ADD', 'COLUMN', 'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES',
  ]),
};

function normalizeLang(ext) {
  const e = (ext || '').toLowerCase();
  if (e === 'tsx' || e === 'mts') return 'ts';
  if (e === 'jsx' || e === 'mjs' || e === 'cjs') return 'js';
  if (e === 'htm' || e === 'vue' || e === 'svelte' || e === 'xml') return 'html';
  return e;
}

function esc(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightLine(line, rawLang) {
  const lang = normalizeLang(rawLang);
  if (lang === 'html') {
    return esc(line)
      .replace(/(&lt;!--.*?--&gt;)/g, '<span class="tok-com">$1</span>')
      .replace(/(&lt;\/?[\w:-]+)/g, '<span class="tok-tag">$1</span>')
      .replace(/(th:[\w-]+|v-[\w-]+|@[\w-]+|data-[\w-]+)/g, '<span class="tok-ann">$1</span>')
      .replace(/(&quot;[^&]*?&quot;|"[^"]*?")/g, '<span class="tok-str">$1</span>');
  }

  const trimmed = line.trimStart();
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('--') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*') ||
    ((lang === 'py' || lang === 'rb' || lang === 'sh' || lang === 'yaml' || lang === 'yml' || lang === 'toml' || lang === 'properties') && trimmed.startsWith('#'))
  ) {
    return `<span class="tok-com">${esc(line)}</span>`;
  }

  const kwSet = KEYWORDS[lang];
  const tokens = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      let j = i + 1;
      while (j < line.length && (line[j] !== q || line[j - 1] === '\\')) j++;
      const lit = line.slice(i, j + 1);
      tokens.push(`<span class="tok-str">${esc(lit)}</span>`);
      i = j + 1;
      continue;
    }
    if (ch === '@' && (lang === 'java' || lang === 'kt' || lang === 'py' || lang === 'ts')) {
      let j = i + 1;
      while (j < line.length && /[\w.]/.test(line[j])) j++;
      tokens.push(`<span class="tok-ann">${esc(line.slice(i, j))}</span>`);
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[\w]/.test(line[j])) j++;
      const word = line.slice(i, j);
      const lookup = lang === 'sql' ? word.toUpperCase() : word;
      if (kwSet && kwSet.has(lookup)) {
        tokens.push(`<span class="tok-kw">${esc(word)}</span>`);
      } else if ((lang === 'java' || lang === 'kt' || lang === 'ts' || lang === 'go' || lang === 'rs') && /^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push(`<span class="tok-type">${esc(word)}</span>`);
      } else {
        tokens.push(esc(word));
      }
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[0-9._]/.test(line[j])) j++;
      tokens.push(`<span class="tok-num">${esc(line.slice(i, j))}</span>`);
      i = j;
      continue;
    }
    tokens.push(esc(ch));
    i++;
  }
  return tokens.join('');
}

export function renderSourceCode(container, { text, lang, focusRange, cursorRow, needle, isFail }) {
  const lines = (text || '').split('\n');
  const wrap = document.createElement('div');
  wrap.className = 'code-wrap';

  lines.forEach((raw, idx) => {
    const rowEl = document.createElement('div');
    const inFocus = !focusRange || (idx >= focusRange[0] && idx <= focusRange[1]);
    const isCursor = idx === cursorRow;
    rowEl.className = `code-line${inFocus ? '' : ' dim-line'}${isCursor ? ' cursor' : ''}${isCursor && isFail ? ' fail' : ''}`;
    rowEl.dataset.row = String(idx);

    const ln = document.createElement('span');
    ln.className = 'ln';
    ln.textContent = String(idx + 1);

    const src = document.createElement('span');
    src.className = 'src';
    let html = highlightLine(raw, lang);
    if (isCursor && needle && raw.includes(needle)) {
      const escapedNeedle = esc(needle);
      if (html.includes(escapedNeedle)) {
        html = html.replace(escapedNeedle, `<span class="tok-hi${isFail ? ' fail' : ''}">${escapedNeedle}</span>`);
      }
    }
    src.innerHTML = html || ' ';

    rowEl.append(ln, src);
    wrap.append(rowEl);
  });

  container.replaceChildren(wrap);
  const target = wrap.querySelector('.code-line.cursor') || (focusRange && wrap.querySelector(`[data-row="${focusRange[0]}"]`));
  if (target) {
    requestAnimationFrame(() => target.scrollIntoView({ block: 'center', behavior: 'instant' }));
  }
}
