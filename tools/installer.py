#!/usr/bin/env python3
"""Build "RL Career Casters Setup <version>.exe": the casters plus a pick of public voice packs.

    python3 tools/installer.py --exe "RL Career Casters.exe" --version 2.4.0

--exe is a built release exe (tools/build.py). The installer puts it, the launchers, the
replay converter and the user guide in a folder of the player's choice, adds Start menu
shortcuts and an uninstaller, and downloads the voice packs they tick. The packs come from
windows/installer/packs.json: add a public pack there and build again. Needs NSIS 3
(apt install nsis, or makensis on Windows).
"""
import argparse, json, os, shutil, subprocess, sys, tempfile, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
WIN = os.path.join(ROOT, 'windows')
# launchers that only make sense for one person's own packs
SKIP_BATS = {'Combine all 3 voice packs.bat'}


def nsis_str(s):
    # a string inside "..." in an NSIS script
    return s.replace('$', '$$').replace('"', '$\\"').replace('\r', '').replace('\n', '$\\r$\\n')


def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read().decode('utf-8-sig')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--exe', required=True, help='a built RL Career Casters exe')
    ap.add_argument('--version', required=True)
    ap.add_argument('--settings', default=os.path.join(ROOT, 'app', 'settings.exe'), help='the settings window exe (default: the one tools/build.py made)')
    ap.add_argument('--out', help='default: "RL Career Casters Setup <version>.exe" here')
    ap.add_argument('--packs', default=os.path.join(WIN, 'installer', 'packs.json'))
    ap.add_argument('--verbose', action='store_true', help='show all of makensis\'s output')
    ap.add_argument('--license', action='append', default=[], metavar='NAME=FILE',
                    help="a pack's license from a file instead of its license URL")
    a = ap.parse_args()
    out = os.path.abspath(a.out or f'RL Career Casters Setup {a.version}.exe')
    local = dict(x.split('=', 1) for x in a.license)
    packs = json.load(open(a.packs, encoding='utf-8'))

    src = tempfile.mkdtemp(prefix='casters-setup-')
    try:
        shutil.copyfile(a.exe, os.path.join(src, 'RL Career Casters.exe'))
        # the settings window, next to the exe (built with it: tools/build.py)
        shutil.copyfile(a.settings, os.path.join(src, 'RL Career Casters Settings.exe'))
        guide = open(os.path.join(ROOT, 'docs', 'USER-GUIDE.txt'), encoding='utf-8').read()
        open(os.path.join(src, 'README.txt'), 'w', encoding='utf-8', newline='\r\n').write(guide)
        shutil.copyfile(os.path.join(WIN, 'installer', 'casters.ico'), os.path.join(src, 'RL Career Casters.ico'))
        bats = sorted(f for f in os.listdir(WIN) if f.endswith('.bat') and f not in SKIP_BATS)
        for f in bats:
            shutil.copyfile(os.path.join(WIN, f), os.path.join(src, f))
        os.makedirs(os.path.join(src, 'converter'))
        shutil.copyfile(os.path.join(ROOT, 'sim', 'replay2stream.py'), os.path.join(src, 'converter', 'replay2stream.py'))

        # one section per pack, and what the uninstaller removes
        nsh, desc, anysel, licenses, rows, vars_ = [], [], [], [], [], []
        for i, p in enumerate(packs):
            sec = f'SecPack{i}'
            mb = round(p['bytes'] / 1e6)
            vars_ += [f'Var PackBar{i}', f'Var PackLabel{i}']
            nsh += [
                f'Section {"" if p.get("checked") else "/o "}"{nsis_str(p["name"])}" {sec}',
                f'  AddSize {p["bytes"] // 1024}',
                f'  StrCpy $dlUrl "{nsis_str(p["url"])}"',
                f'  StrCpy $dlFile "$INSTDIR\\{nsis_str(p["file"])}"',
                f'  StrCpy $dlAlt "$INSTDIR\\{nsis_str(p["url"].rsplit("/", 1)[-1])}"',
                f'  StrCpy $dlName "{nsis_str(p["name"])}"',
                f'  StrCpy $dlPage "{nsis_str(p["page"])}"',
                f'  StrCpy $dlBytes {p["bytes"]}',
                f'  StrCpy $dlMB "{mb:,}"',
                f'  StrCpy $dlBar $PackBar{i}',
                f'  StrCpy $dlLabel $PackLabel{i}',
                '  Call DownloadPack',
                'SectionEnd', '',
            ]
            rows.append(f'  ${{If}} ${{SectionIsSelected}} ${{{sec}}}\n'
                        f'    StrCpy $pkText "{nsis_str(p["name"])} voice pack: waiting to download"\n'
                        f'    Call Look.PackRow\n    StrCpy $PackLabel{i} $pkLabel\n    StrCpy $PackBar{i} $pkBar\n  ${{EndIf}}')
            desc.append(f'  !insertmacro MUI_DESCRIPTION_TEXT ${{{sec}}} "{nsis_str(p["about"])} {mb:,} MB download."')
            anysel.append(f'  ${{If}} ${{SectionIsSelected}} ${{{sec}}}\n    StrCpy ${{var}} 1\n  ${{EndIf}}')
            text = open(local[p['name']], encoding='utf-8-sig').read() if p['name'] in local else fetch(p['license'])
            licenses.append(f'{p["name"]} voice pack\n{"=" * (len(p["name"]) + 11)}\n{p["page"]}\n\n{text.strip()}\n')
        # packs.nsh is included near the top: its variables first, the sections in a macro
        nsh = vars_ + ['', '!macro PACK_SECTIONS'] + nsh + ['!macroend', '']
        nsh += ['!macro PACK_DESCRIPTIONS'] + desc + ['!macroend', '']
        nsh += ['!macro PACK_ROWS'] + rows + ['!macroend', '']
        nsh += ['!macro ANY_PACK_SELECTED var'] + anysel + ['!macroend', '']
        nsh += ['!macro DELETE_BATS'] + [f'  Delete "$INSTDIR\\{nsis_str(f)}"' for f in bats] + ['!macroend', '']
        open(os.path.join(src, 'packs.nsh'), 'w', encoding='utf-8-sig').write('\n'.join(nsh))
        # the license page reads UTF-16 text reliably
        open(os.path.join(src, 'packs-license.txt'), 'w', encoding='utf-16', newline='\r\n').write('\n\n'.join(licenses))

        app_kb = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(src) for f in fs) // 1024
        cmd = ['makensis', '-V4' if a.verbose else '-V2', '-INPUTCHARSET', 'UTF8', f'-DVERSION={a.version}', f'-DSRC={src}', f'-DOUT={out}',
               f'-DAPPKB={app_kb}', os.path.join(WIN, 'installer', 'installer.nsi')]
        subprocess.run(cmd, check=True)
        print(f'{out}  ({os.path.getsize(out) / 1e6:.1f} MB, {len(packs)} voice pack{"" if len(packs) == 1 else "s"} to pick from)')
    finally:
        shutil.rmtree(src, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
