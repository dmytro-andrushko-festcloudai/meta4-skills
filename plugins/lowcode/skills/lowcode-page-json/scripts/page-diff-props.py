import json
import sys


def index(node, path, out):
    if isinstance(node, dict):
        if 'type' in node and isinstance(node.get('props'), dict):
            p = node['props']
            label = f"{node['type']}:{p.get('name') or p.get('id')}"
            for k, v in p.items():
                if isinstance(v, list) and v and isinstance(v[0], dict) and 'type' in v[0]:
                    for c in v:
                        index(c, path, out)
                else:
                    out[(label, k)] = v
        else:
            for k, v in node.items():
                index(v, path + [k], out)
    elif isinstance(node, list):
        for v in node:
            index(v, path, out)


def main(before_path, after_path):
    before, after = {}, {}
    a = json.load(open(before_path))
    b = json.load(open(after_path))
    index(a, [], before)
    index(b, [], after)
    rest_a = {k: v for k, v in a.items() if k not in ('content', 'zones')}
    rest_b = {k: v for k, v in b.items() if k not in ('content', 'zones')}
    if rest_a != rest_b:
        print('CHANGED outside content/zones (root props, queries or scripts)')
    changed = 0
    for key in sorted(set(before) | set(after)):
        if before.get(key) != after.get(key):
            changed += 1
            print(f'{key[0]}  {key[1]}: {json.dumps(before.get(key), ensure_ascii=False)} -> {json.dumps(after.get(key), ensure_ascii=False)}')
    print(f'\n{changed} prop(s) changed')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
