import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { analyzeCode, compileFailure } from '@lowcode/engine/eval/compile';
import { analyzeScript } from '@lowcode/engine/scripts/analysis';
import { blocks, shapeOf } from '@lowcode/runtime/registry/blocks';
import { shapeInfo, slotsOf } from '@lowcode/runtime/shape-info';

type PageNode = { props: Record<string, unknown>; type: string };

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const problems: string[] = [];
const warnings: string[] = [];
const referenced = new Set<string>();
let nodes = 0;
let bindings = 0;

const checkBinding = (value: string, where: string) => {
  for (const match of value.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
    bindings += 1;

    const failure = compileFailure(match[1], 'expression', {});

    if (failure) problems.push(`${where}: binding "${match[1].trim()}" -> ${JSON.stringify(failure)}`);
  }
};

const FIELD_BLOCKS = new Set([
  'Checkbox',
  'CheckboxGroup',
  'DatePicker',
  'Dropzone',
  'Input',
  'MultiSelect',
  'PhoneInput',
  'RadioGroup',
  'Select',
  'Switch',
]);
const SCROLLS = /overflow-y:\s*auto/;

const collectNodes = (value: unknown, out: PageNode[] = []): PageNode[] => {
  if (isNode(value)) {
    out.push(value);
    collectNodes(value.props, out);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectNodes(item, out));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectNodes(item, out));
  }

  return out;
};

// The right padding in px of a CSS padding shorthand ('8px', '0 32px 0 0', ...); 0 when unset or not in px.
const rightPadding = (padding: string): number => {
  const parts = padding.trim().split(/\s+/).filter(Boolean);
  const right = parts.length === 1 ? parts[0] : parts[1];

  return Number.parseFloat(right ?? '') || 0;
};

// A Modal keeps its header and actions fixed and scrolls only the fields, references/blocks/overlays.md.
const checkModal = (n: PageNode, where: string) => {
  const { height, maxHeight } = n.props;
  const inner = collectNodes(n.props.children);
  const scrollers = inner.filter((item) => item.type === 'Stack' && SCROLLS.test(String(item.props.customCss ?? '')));
  const top = Array.isArray(n.props.children) ? (n.props.children as PageNode[])[0] : undefined;

  if (height !== '' || !maxHeight) problems.push(`${where}: a Modal needs height '' and a maxHeight such as '90vh'`);

  if (inner.filter((item) => FIELD_BLOCKS.has(item.type)).length >= 3 && scrollers.length === 0) {
    problems.push(`${where}: a Modal with several fields must scroll them in an inner Stack (customCss "overflow-y: auto")`);
  }

  if (top && scrollers.includes(top)) {
    problems.push(`${where}: the top Stack scrolls, so the header and the actions scroll too; scroll only an inner Stack`);
  }

  const title = top ? collectNodes(top).find((item) => item.type === 'Text') : undefined;

  if (title && rightPadding(String(title.props.padding ?? '')) < 32) {
    problems.push(`${where}: the title "${title.props.name}" needs padding: '0 32px 0 0' so it wraps before the close button`);
  }

  const unbreakable = inner.find(
    (item) => item.type === 'Text' && String(item.props.text ?? '').includes('{{') && !/overflow-wrap/.test(String(item.props.customCss ?? ''))
  );

  if (unbreakable) {
    problems.push(`${where}: the bound text "${unbreakable.props.name}" needs customCss "overflow-wrap: anywhere;" so a long name without spaces wraps`);
  }

  if (inner.some((item) => item.type === 'Icon' && item.props.icon === 'X' && /close/i.test(String(item.props.onClick ?? '')))) {
    problems.push(`${where}: the Modal draws its own close button, remove the extra close Icon`);
  }
};

// Every tab's content is one Stack with padding, so it never sits flush under the tab strip (references/blocks/tabs.md).
const checkTabs = (n: PageNode, where: string) => {
  const tabs = Array.isArray(n.props.tabs) ? (n.props.tabs as Array<{ content?: PageNode[]; label?: string }>) : [];

  tabs.forEach((tab) => {
    const content = Array.isArray(tab.content) ? tab.content : [];

    if (content.length === 0) return;

    const [first] = content;

    if (content.length !== 1 || first.type !== 'Stack' || !String(first.props.padding ?? '').trim()) {
      problems.push(`${where}: tab "${tab.label}" content must be one Stack with padding (for example '8px 0 0')`);
    }
  });
};

const repoRoot = process.env.META4_ROOT ?? process.cwd();

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);

    if (statSync(full).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(full);

    return /Contract\.ts$|\.contract\.ts$/.test(entry) ? [full] : [];
  });

// The declaration of a remote block lives in its app, as defineBlock({ id, value, ... }) next to remote.descriptor.ts.
const remoteContract = (remote: string, id: string): { found: boolean; hasValue: boolean } => {
  const dir = path.join(repoRoot, 'apps', remote);

  try {
    for (const file of sourceFiles(dir)) {
      const text = readFileSync(file, 'utf8');

      if (new RegExp(`\\bid:\\s*['"]${id}['"]`).test(text)) return { found: true, hasValue: /\bvalue:\s*['"]/.test(text) };
    }
  } catch {
    return { found: false, hasValue: false };
  }

  return { found: false, hasValue: false };
};

// A remote_<app>__<block> or module_<id> block has no entry in the block registry: its inputs come from the app's descriptor or from the module JSON.
const visitForeign = (n: PageNode, where: string) => {
  const remote = /^remote_(.+?)__(.+)$/.exec(n.type);

  if (remote) {
    const contract = remoteContract(remote[1], remote[2]);

    if (contract.found && contract.hasValue && !String(n.props.recordId ?? '').trim()) {
      problems.push(`${where}: a remote block with a value renders nothing without recordId`);
    }
  }

  referenced.add(String(n.props.name));

  for (const [key, value] of Object.entries(n.props)) {
    if (typeof value === 'string') checkBinding(value, `${where}.${key}`);

    visitEmbedded(value, `${where}.${key}`);
  }
};

// A device holds only fields the declaration marks `adaptive: true`, and only for tablet and mobile (desktop is the base props); tablet values fall through to mobile.
const checkAdaptive = (n: PageNode, shape: Record<string, { adaptive?: boolean }>, where: string) => {
  const adaptive = n.props.adaptive;

  if (adaptive === undefined) return;

  if (!adaptive || typeof adaptive !== 'object' || Array.isArray(adaptive)) {
    problems.push(`${where}: adaptive must be an object like { "tablet": {...}, "mobile": {...} }`);

    return;
  }

  const allowed = Object.entries(shape)
    .filter(([key, field]) => key !== 'adaptive' && field?.adaptive)
    .map(([key]) => key);

  for (const [device, values] of Object.entries(adaptive as Record<string, unknown>)) {
    if (device !== 'tablet' && device !== 'mobile') {
      problems.push(`${where}: adaptive.${device} is not a device, use "tablet" or "mobile"`);
      continue;
    }

    for (const key of Object.keys((values ?? {}) as Record<string, unknown>)) {
      if (!allowed.includes(key)) problems.push(`${where}: adaptive.${device}.${key} is not adaptive on ${n.type} (adaptive: ${allowed.join(', ')})`);
    }
  }
};

const visit = (n: PageNode, path: string) => {
  nodes += 1;

  if (/^(remote_.+?__|module_)/.test(n.type)) return visitForeign(n, `${path}/${n.type}(${n.props.name})`);

  const shape = shapeOf(n.type);

  if (!shape) return void problems.push(`${path}: unknown block "${n.type}"`);

  const info = shapeInfo(shape);
  const known = new Set([...Object.keys(info.defaults), ...Object.keys(shape)]);
  const slotInfos = slotsOf(shape);
  // A slot inside an array field (Tabs `tabs[].content`) is keyed by its container.
  const slots = new Set(slotInfos.map((slot) => slot.container ?? slot.key));
  const where = `${path}/${n.type}(${n.props.name})`;

  if (referenced.has(String(n.props.name))) problems.push(`${where}: duplicate name "${n.props.name}"`);

  referenced.add(String(n.props.name));

  checkAdaptive(n, shape as unknown as Record<string, { adaptive?: boolean }>, where);

  if (n.type === 'Modal') checkModal(n, where);

  if (n.type === 'Tabs') checkTabs(n, where);

  for (const key of Object.keys(n.props)) {
    if (key !== 'id' && key !== 'name' && !known.has(key) && !slots.has(key)) problems.push(`${where}: unknown prop "${key}"`);
  }

  for (const key of Object.keys(info.defaults)) {
    if (!(key in n.props) && !slots.has(key)) problems.push(`${where}: missing prop "${key}"`);
  }

  for (const [key, value] of Object.entries(n.props)) {
    if (typeof value === 'string') checkBinding(value, `${where}.${key}`);
  }

  for (const { container, key } of slotInfos) {
    const values = container
      ? (Array.isArray(n.props[container]) ? (n.props[container] as Record<string, unknown>[]) : []).map((item) => item?.[key])
      : [n.props[key]];

    for (const value of values) {
      if (value === undefined) continue;

      if (!Array.isArray(value)) {
        problems.push(`${where}: slot "${container ? `${container}[].` : ''}${key}" is not an array`);
        continue;
      }

      value.forEach((child) => visit(child, `${where}.${key}`));
    }
  }

  for (const [key, value] of Object.entries(n.props)) {
    if (!slots.has(key)) visitEmbedded(value, `${where}.${key}`);
  }
};

const isNode = (value: unknown): value is PageNode =>
  Boolean(value) && typeof value === 'object' && typeof (value as PageNode).type === 'string' && 'props' in (value as object);

const visitEmbedded = (value: unknown, path: string) => {
  if (isNode(value)) visit(value, path);
  else if (Array.isArray(value)) value.forEach((item) => visitEmbedded(item, path));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => visitEmbedded(item, `${path}.${key}`));
};

data.content.forEach((n: PageNode) => visit(n, 'content'));

const root = data.root?.props ?? {};

const FILE_MODE = /^\s*export\s|\bstate\(/m;
const isFileMode = (code: string) => FILE_MODE.test(code);

for (const s of root.scripts ?? []) {
  if (isFileMode(s.code)) {
    const analysis = analyzeScript(s.code);

    if ('message' in analysis) problems.push(`script ${s.name}: ${JSON.stringify(analysis)}`);

    continue;
  }

  if (/\bthis\./.test(s.code) || /^ {2}(async\s+)?\w+\([^)]*\)\s*\{/m.test(s.code)) {
    problems.push(`script ${s.name}: old return-object script with methods; write it as export const x = state(...) and export function (references/scripts-and-queries.md)`);
  }

  const failure = compileFailure(s.code, 'statement', { async: false });

  if (failure) problems.push(`script ${s.name}: ${JSON.stringify(failure)}`);
}

if (typeof root.init === 'string' && root.init.trim()) {
  const failure = compileFailure(root.init, 'statement', {});

  if (failure) problems.push(`init: ${JSON.stringify(failure)}`);
}

if ((root.scripts ?? []).some((s: { name: string }) => s.name === 'init')) {
  problems.push('script init: the entry point is root.props.init (page({ init })), not a js file named init');
}

for (const m of root.modules ?? []) {
  const failure = compileFailure(m.code, 'statement', { async: false });

  if (failure) problems.push(`module ${m.name}: ${JSON.stringify(failure)}`);
}

for (const q of root.queries ?? []) {
  for (const field of ['endpoint', 'headers', 'variables', 'url', 'body']) {
    if (typeof q[field] === 'string') checkBinding(q[field], `query ${q.name}.${field}`);
  }
}

const defined = new Set<string>([
  ...referenced,
  ...(root.scripts ?? []).map((s: { name: string }) => s.name),
  ...(root.queries ?? []).map((q: { name: string }) => q.name),
  ...(root.modules ?? []).map((m: { name: string }) => m.name),
]);
const RESERVED_NAMES = new Set(['app', 'currentIndex', 'currentItem', 'inputs', 'params', 'parent', 'self', 'top']);
const blockPrefix = new RegExp(`^(${Object.keys(blocks).join('|')})[A-Za-z0-9]*$`);
const queryCall = /\b([A-Za-z_]\w*)\.(?:run|data|loading|error)\b/g;
// Names the engine provides to every expression and js file, besides the page's own blocks, queries and js files.
const SCOPE_NAMES = new Set(['app', 'computed', 'currentIndex', 'currentItem', 'effect', 'inputs', 'params', 'signal', 'state', 'update']);
const blockCall =
  /\b([A-Z]\w*)\.(?:value|values|setValue|setValues|reset|valid|dirty|page|pageSize|setPage|open|setOpen|selectedValue|setSelectedValue|selectedRow)\b/g;

const exportsOf = new Map<string, Set<string>>();

for (const s of root.scripts ?? []) {
  if (!isFileMode(s.code)) continue;

  const analysis = analyzeScript(s.code);

  if ('exported' in analysis) exportsOf.set(s.name, new Set(analysis.exported));
}

const scriptMember = /(?<![.\w])([A-Za-z_]\w*)\.([A-Za-z_]\w*)/g;
// A name the code declares itself (a local, a parameter, a destructured field) hides the script of the same name.
const declaresLocally = (code: string, name: string) =>
  new RegExp(`(?:\\b(?:const|let|var|function)\\s+|[(,{]\\s*)${name}\\s*(?:[,)=}:]|=>)|\\b${name}\\s*=>|\\{[^{}]*\\b${name}\\b[^{}]*\\}\\s*=[^=]`).test(code);

// Query calls (`getX.run()`), block methods (`Table1.setPage(1)`) and what a script exports (`table.rows`) must point at something on the page.
const checkCalls = (code: string, where: string) => {
  const flag = (pattern: RegExp, kind: string, accept: (name: string) => boolean) => {
    for (const match of code.matchAll(pattern)) {
      if (accept(match[1]) && !defined.has(match[1])) problems.push(`${where}: ${kind} "${match[1]}" is not defined on this page`);
    }
  };

  flag(queryCall, 'query', (name) => /^(get|create|update|delete|save|remove|fetch|load)[A-Z]/.test(name));
  flag(blockCall, 'block', (name) => blockPrefix.test(name));

  const withoutStrings = code.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, (text) => ' '.repeat(text.length));

  for (const match of withoutStrings.matchAll(scriptMember)) {
    const exported = exportsOf.get(match[1]);

    if (exported && !exported.has(match[2]) && !declaresLocally(code, match[1])) problems.push(`${where}: script "${match[1]}" does not export "${match[2]}"`);
  }
};

// `strict` is off for event handlers: their payload (`id`, `value`, ...) is a free name the page does not declare.
const checkReferences = (code: string, where: string, mode: 'expression' | 'statement', strict = true) => {
  if (strict) {
    const analyzed = analyzeCode(code, mode, mode === 'statement' ? { async: false } : {});

    if ('refs' in analyzed) {
      for (const name of analyzed.refs) {
        if (!SCOPE_NAMES.has(name) && !defined.has(name)) problems.push(`${where}: "${name}" is not defined on this page`);
      }
    }
  }

  checkCalls(code, where);
};

const scan = (value: unknown, where: string, key = '') => {
  if (typeof value === 'string' && value.includes('{{')) {
    for (const match of value.matchAll(/\{\{([\s\S]*?)\}\}/g)) checkReferences(match[1], where, 'expression', !/^on[A-Z]/.test(key));
  } else if (Array.isArray(value)) {
    value.forEach((item) => scan(item, where, key));
  } else if (value && typeof value === 'object') {
    Object.entries(value).forEach(([name, item]) => scan(item, where, name));
  }
};

scan(data.content, 'content');

for (const s of root.scripts ?? []) {
  if (!isFileMode(s.code)) {
    checkReferences(s.code, `script ${s.name}`, 'statement');

    continue;
  }

  const analysis = analyzeScript(s.code);

  if ('refs' in analysis) {
    for (const name of analysis.refs) {
      if (!SCOPE_NAMES.has(name) && !defined.has(name)) problems.push(`script ${s.name}: "${name}" is not defined on this page`);
    }

    for (const name of analysis.declared) {
      const taken = [...referenced, ...(root.queries ?? []).map((q: { name: string }) => q.name)].includes(name);

      if (taken || RESERVED_NAMES.has(name)) problems.push(`script ${s.name}: declares "${name}", a name the page or the engine already uses; rename it`);
    }

    for (const shadow of analysis.shadows) problems.push(`script ${s.name}: assignment to "${shadow.name}" lands on a local that hides a script variable`);
  }

  checkCalls(s.code, `script ${s.name}`);
}

if (typeof root.init === 'string' && root.init.trim()) checkReferences(root.init, 'init', 'statement');

for (const q of root.queries ?? []) {
  for (const field of ['endpoint', 'headers', 'variables', 'url', 'body']) scan(q[field], `query ${q.name}.${field}`);
}

const OVERLAYS = new Set(['Modal', 'Drawer', 'ActionBar']);
const pageBlocks = data.content.filter((n: PageNode) => !OVERLAYS.has(n.type));
const rootBlock = pageBlocks[0] as PageNode | undefined;
const rootPadding = String(rootBlock?.props.padding ?? rootBlock?.props.margin ?? '').trim();

if (pageBlocks.length > 0 && (pageBlocks.length !== 1 || rootBlock?.type !== 'Stack' || !rootPadding || rootPadding === '0')) {
  warnings.push(
    `page: wrap the UI in one root Stack with padding '16px 32px 8px 24px' (phone '0px 16px 8px 16px'), modals and drawers stay outside it; use pageContainer() (references/page-container.md)`
  );
}

console.log(`nodes: ${nodes}, bindings: ${bindings}, scripts: ${(root.scripts ?? []).length}, queries: ${(root.queries ?? []).length}`);
if (warnings.length) console.log(`WARNINGS (${warnings.length}):\n${warnings.join('\n')}`);
console.log(problems.length ? `PROBLEMS (${problems.length}):\n${problems.join('\n')}` : 'no problems');
process.exitCode = problems.length ? 1 : 0;
