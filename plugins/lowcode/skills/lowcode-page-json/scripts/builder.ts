import { randomUUID } from 'node:crypto';

import { shapeOf } from '@lowcode/runtime/registry/blocks';
import { withDefaults } from '@lowcode/runtime/shape-info';

export type Node = { props: Record<string, unknown>; type: string };
export type Props = Record<string, unknown>;

export type Script = { code: string; folderId?: string; name: string };
export type Module = { code: string; name: string };
export type Query = {
  body?: string;
  endpoint?: string;
  folderId?: string;
  headers: string;
  kind: 'graphql' | 'rest';
  method?: 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';
  name: string;
  operation?: 'mutation' | 'query' | 'subscription';
  query?: string;
  runOnPageLoad: boolean;
  url?: string;
  variables?: string;
};

const counters: Record<string, number> = {};
const folderIds = new Map<string, string>();

/** Id of the code-panel folder with this name, created on first use. Folders are flat and shared by scripts and queries. */
export const folderId = (name: string): string => {
  const known = folderIds.get(name);

  if (known) return known;

  const id = randomUUID();

  folderIds.set(name, id);

  return id;
};

export const v = (token: string) => `var(--color-${token})`;

export const node = (type: string, props: Props = {}): Node => {
  const shape = shapeOf(type);

  if (!shape) throw new Error(`Unknown block "${type}"`);

  counters[type] = (counters[type] ?? 0) + 1;

  const { name, ...rest } = props;

  return {
    type,
    props: { ...withDefaults(rest, shape), id: `${type}-${randomUUID()}`, name: name ?? `${type}${counters[type]}` },
  };
};

export const stack = (props: Props, children: Node[] = []) => node('Stack', { children, ...props });

export const text = (value: string, variant: string, color: string, props: Props = {}) =>
  node('Text', { text: value, variant, color: v(color), ...props });

export const icon = (name: string, props: Props = {}) => node('Icon', { icon: name, ...props });

export const button = (label: string, props: Props = {}) => node('Button', { text: label, ...props });

/**
 * A form Modal: the title and the actions stay fixed, only `body` scrolls. `body` and `footer` are the
 * children of the two inner Stacks; the Modal draws its own close button, so there is no close Icon.
 */
export const formModal = (parts: {
  body: Node[];
  footer: Node[];
  name?: string;
  onClose?: string;
  title: string;
  width?: string;
}) =>
  node('Modal', {
    ...(parts.name ? { name: parts.name } : {}),
    children: [
      stack({ direction: 'column', gap: '16px', widthMode: 'fill', customCss: 'max-height: calc(90vh - 48px); overflow: hidden;' }, [
        text(parts.title, 'heading4-sb', 'text-title', { customCss: 'overflow-wrap: anywhere;', padding: '0 32px 0 0' }),
        stack({ direction: 'column', gap: '16px', widthMode: 'fill', customCss: 'flex: 1 1 auto; min-height: 0; overflow-y: auto;' }, parts.body),
        stack({ direction: 'row', gap: '12px', horizontalAlign: 'end', widthMode: 'fill' }, parts.footer),
      ]),
    ],
    height: '',
    maxHeight: '90vh',
    onClose: parts.onClose ?? '',
    padding: '24',
    width: parts.width ?? '560',
  });

/** The content of one tab: a Stack with padding, so it never sits flush under the tab strip. */
export const tabContent = (children: Node[], padding = '8px 0 0') =>
  stack({ direction: 'column', gap: '16px', padding, widthMode: 'fill' }, children);

export const PAGE_PADDING = '16px 32px 8px 24px';
export const PAGE_PADDING_MOBILE = '0px 16px 8px 16px';
export const PAGE_BOTTOM_SPACE = '48px';

/** The root container every page wraps its UI in; modals, drawers and action bars stay outside it, as siblings. A 'form' page (form, list, preview, tabs) also gets 48px at the bottom and scrolls when it overflows; a 'table' page gets only the padding. */
export const pageContainer = (children: Node[], kind: 'form' | 'table' = 'table', props: Props = {}) =>
  stack(
    {
      name: 'StackPage',
      direction: 'column',
      gap: '0px',
      horizontalAlign: 'stretch',
      verticalAlign: 'start',
      widthMode: 'fill',
      heightMode: 'hug',
      padding: PAGE_PADDING,
      ...(kind === 'form' ? { margin: `0 0 ${PAGE_BOTTOM_SPACE}`, customCss: 'overflow-x: hidden;\noverflow-y: auto;' } : {}),
      adaptive: { mobile: { padding: PAGE_PADDING_MOBILE, ...(kind === 'form' ? { margin: '0' } : {}) } },
      ...props,
    },
    children
  );

export const hug: Props = { widthMode: 'hug' };

export const fixed = (width: string, height?: string): Props => ({
  widthMode: 'fixed',
  width,
  ...(height ? { heightMode: 'fixed', height } : {}),
});

export const graphqlQuery = (
  name: string,
  query: string,
  options: { folder?: string; runOnPageLoad?: boolean; variables?: string } = {}
): Query & { id: string } => ({
  id: randomUUID(),
  ...(options.folder ? { folderId: folderId(options.folder) } : {}),
  kind: 'graphql',
  name,
  endpoint: '{{ constants.GRAPHQL_URL }}',
  operation: query.trimStart().startsWith('mutation') ? 'mutation' : 'query',
  query,
  variables: options.variables ?? '{}',
  headers: '{{ { "Authorization": `Bearer ${app.token}` } }}',
  runOnPageLoad: options.runOnPageLoad ?? true,
});

export const script = (name: string, code: string, folder?: string): Script & { id: string } => ({
  id: randomUUID(),
  name,
  code,
  ...(folder ? { folderId: folderId(folder) } : {}),
});

export const page = (parts: {
  content: Node[];
  init?: string;
  modules?: Module[];
  queries?: Array<Query & { id: string }>;
  scripts?: Array<Script & { id: string }>;
}) => ({
  root: {
    props: {
      queries: parts.queries ?? [],
      modules: parts.modules ?? [],
      scripts: parts.scripts ?? [],
      ...(parts.init?.trim() ? { init: parts.init } : {}),
      ...(folderIds.size > 0 ? { folders: [...folderIds].map(([name, id]) => ({ id, name })) } : {}),
    },
  },
  content: parts.content,
  zones: {},
});
