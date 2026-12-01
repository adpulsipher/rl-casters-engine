#!/usr/bin/env python3
"""Build "RL Career Casters <version>.zip": the casters without an installer, for people who'd
rather unzip them anywhere. The same files Setup installs (tools/installer.py), in one folder.

usage:  python tools/package_zip.py --exe "RL Career Casters.exe" --settings "RL Career Casters Settings.exe" --version 2.6.0
"""
import argparse, os, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
WIN = os.path.join(ROOT, 'windows')
SKIP_BATS = {'Combine all 3 voice packs.bat'}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--exe', required=True)
    ap.add_argument('--settings', default=os.path.join(ROOT, 'app', 'settings.exe'))
    ap.add_argument('--version', required=True)
    ap.add_argument('--out')
    a = ap.parse_args()
    top = f'RL Career Casters {a.version}'
    out = os.path.abspath(a.out or f'{top}.zip')
    guide = open(os.path.join(ROOT, 'docs', 'USER-GUIDE.txt'), encoding='utf-8').read().replace('\r\n', '\n').replace('\n', '\r\n')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(a.exe, f'{top}/RL Career Casters.exe')
        z.write(a.settings, f'{top}/RL Career Casters Settings.exe')
        z.writestr(f'{top}/README.txt', guide)
        for f in sorted(os.listdir(WIN)):
            if f.endswith('.bat') and f not in SKIP_BATS:
                z.write(os.path.join(WIN, f), f'{top}/{f}')
        z.write(os.path.join(ROOT, 'sim', 'replay2stream.py'), f'{top}/converter/replay2stream.py')
    print('built', out)


if __name__ == '__main__':
    main()
