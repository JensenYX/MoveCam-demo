"""Create a static site archive and a self-contained offline copy of the same page."""
import argparse
import base64
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
MIME = {'.svg':'image/svg+xml', '.woff2':'font/woff2', '.mp4':'video/mp4', '.webp':'image/webp'}

def encode(file):
    return base64.b64encode(file.read_bytes()).decode('ascii')

def uri(file):
    return 'data:' + MIME[file.suffix] + ';base64,' + encode(file)

def export(out):
    out.mkdir(parents=True, exist_ok=True)
    index = ROOT/'index.html'
    assets = ROOT/'assets'
    files = [index] + sorted(p for folder in (assets, ROOT/'media') for p in folder.rglob('*')
                              if p.is_file() and p.suffix in (*MIME, '.js', '.css', '.txt'))
    archive = out/'MoveCam-demo.zip'
    with ZipFile(archive, 'w') as z:
        for file in files:
            z.writestr(ZipInfo(file.relative_to(ROOT).as_posix()), file.read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(archive) as z:
        assert z.testzip() is None
    css = (assets/'site.css').read_text()
    css = re.sub(r'url\((fonts/[^)]+)\)', lambda m:'url('+uri(assets/m[1])+')',css)
    licenses = '\n'.join(f.read_text() for f in sorted((assets/'fonts').glob('*.txt')))
    html = index.read_text().replace('assets/mark.svg',uri(assets/'mark.svg'))
    # Paint the cover before parsing the embedded video payload.
    poster=ROOT/'media/hero/poster.webp'
    html=html.replace('src="media/hero/poster.webp"',f'src="{uri(poster)}"')
    html = html.replace('<link rel="stylesheet" href="assets/site.css">',
                        '<style>\n'+css+'\n/*\n'+licenses+'\n*/\n</style>')
    pattern = r'  <script defer src="([^"]+)"></script>\n'
    order = re.findall(pattern, html)
    html = re.sub(pattern, '', html)
    media = {file.relative_to(ROOT).as_posix(): [MIME[file.suffix], encode(file)]
             for file in files if file!=poster and (file.suffix in ('.webp','.mp4') or file.parent == assets/'brands')}
    # Decode each video or image on first use and reuse its short URL across view changes.
    setup = """window.embeddedMedia = new Proxy(%s,{
  get(files,key){
    const entry=files[key];
    if(!Array.isArray(entry))return entry;
    const bytes=Uint8Array.from(atob(entry[1]), c=>c.charCodeAt(0));
    return files[key]=URL.createObjectURL(new Blob([bytes],{type:entry[0]}));
  }
});""" % json.dumps(media,separators=(',',':'))
    scripts = [setup] + [(ROOT/name).read_text() for name in order]
    assert order and all('</script' not in text.lower() for text in scripts)
    html = html.replace('</body>', ''.join('<script>\n'+js+'\n</script>\n' for js in scripts)+'</body>')
    offline = out/'MoveCam.html'
    offline.write_text(html)
    for f in (offline,archive):
        print(f'{f}  {f.stat().st_size/1e6:.1f} MB')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination',type=Path, nargs='?',default=ROOT/'dist')
    export(parser.parse_args().destination)
