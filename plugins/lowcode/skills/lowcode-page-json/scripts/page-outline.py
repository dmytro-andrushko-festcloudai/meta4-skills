import json
import sys

KEYS = ('heightMode', 'widthMode', 'padding', 'margin', 'verticalAlign', 'maxWidth', 'adaptive', 'customCss', 'visible')
WATCH = {'Table', 'List', 'Tabs', 'Repeater'}
OVERLAYS = {'Modal', 'Drawer', 'ActionBar'}


def props_of(block):
    p = block.get('props', {})
    out = {}
    for k in KEYS:
        v = p.get(k)
        if v in ('', None, False):
            continue
        if k == 'customCss':
            v = v[:80].replace('\n', ' ') + ('…' if len(v) > 80 else '')
        if k == 'visible' and v is True:
            continue
        out[k] = v
    return out


def children(block):
    for v in block.get('props', {}).values():
        if isinstance(v, list):
            for c in v:
                if isinstance(c, dict) and 'type' in c and 'props' in c:
                    yield c


def walk(block, depth, found):
    if block['type'] in WATCH:
        found.append((depth, block))
    for c in children(block):
        walk(c, depth + 1, found)


def label(block):
    return f"{block['type']} {block['props'].get('name')}"


def main(path):
    d = json.load(open(path))
    page = [b for b in d['content'] if b['type'] not in OVERLAYS]
    overlays = [b for b in d['content'] if b['type'] in OVERLAYS]

    if len(page) == 1:
        root = page[0]
        print('ROOT', label(root), props_of(root))
        for c in children(root):
            print('  ', label(c), props_of(c))
    else:
        print(f'NO WRAPPING CONTAINER: {len(page)} page blocks at the top level (ask before wrapping them):')
        for b in page:
            print('  ', label(b), props_of(b))

    found = []
    for b in page:
        walk(b, 0, found)
    if found:
        print('\nTables / lists / tabs / repeaters:')
        for depth, b in found:
            print('  ' * (depth + 1), label(b), props_of(b))

    tables = [b for _, b in found if b['type'] == 'Table']
    print('\nLooks like:', 'TABLE page' if tables else 'FORM / LIST page')
    if overlays:
        print('Modals, drawers, action bars (not touched):', ', '.join(label(b) for b in overlays))


if __name__ == '__main__':
    main(sys.argv[1])
