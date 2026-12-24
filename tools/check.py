"""Audit the static export against the manuscript and decode every published clip."""
from pathlib import Path
import re
import json
import subprocess
import imageio_ffmpeg
from PIL import Image
from gallery_picks import GROUPS

ROOT = Path(__file__).resolve().parents[1]
PAPER = ROOT.parent/'MoveCam/ICMLpaper'

def read(path):
    return json.loads(path.read_text().split('=',1)[1].strip().removesuffix(';'))

def check_film(path):
    result=subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-nostdin','-v','info','-threads','2','-i',str(path),
                           '-f','null','-'],capture_output=True,check=True,text=True)
    log=result.stderr
    assert 'Audio:' not in log and '24 fps' in log and re.search(r'frame=\s*96\s',log),path

def check_image(path,size=None):
    with Image.open(path) as im:
        im.load()
        if size:assert im.size==size,(path,im.size,size)

board=read(ROOT/'assets/boardData.js')
assert sum(row[1] for row in board['sets'].values())==690
assert len(board['sets'])==13
lines=[row for row in (PAPER/'tables/leaderboard.tex').read_text().splitlines() if row.startswith(r'\mcbrand')]
assert len(lines)==len(board['models'])==15
for line,model in zip(lines,board['models']):
    cells=line.split(' & ')
    assert cells[1].replace('~',' ')==model['name']
    numbers=[float(re.findall(r'\d+(?:\.\d+)?',x)[-1]) for x in cells[2:]]
    r=model['results']['all']
    values=[r['n'],*[round(r[key],2) for key in ['seen','novel','gap']]]
    keys=list(board['sets'])
    for tier in (keys[:5], keys[5:8], keys[8:]):
        rows=[model['results'][k] for k in tier]
        values.append(round(sum(j['novel']*j['n'] for j in rows)/sum(j['n'] for j in rows),2))
    values.extend([round(r['novel60'],2),round(r['f5diag'],2),model['cm'],round(r['pass60']*100)])
    assert values==numbers,(model['name'],numbers,values)
    assert all(abs(x['seen']-x['novel']-x['gap'])<1e-5 for x in model['results'].values())
print('Table 2 verified for 15 models, including tier means and pass rates.')
geometry=(PAPER/'tables/geometry.tex').read_text()
for name,*scores in board['vision']:
    label=name.replace('π³',r'$\pi^3$').replace('Astra 6.3','Astra~6.3')
    row=next(line for line in geometry.splitlines() if label in line)
    assert [float(re.findall(r'\d+\.\d+',s)[0]) for s in row.split(' & ')[1:4]]==[round(x,2) for x in scores]
print('Table 5 verified for the ground-plane comparison.')
orbit=read(ROOT/'assets/orbitData.js')
curves=json.loads((PAPER/'data/case-orbit.json').read_text())['curves']
assert len(orbit)==181
for i,(contour,astra,qwen) in enumerate(orbit):
    assert contour and [astra,qwen]==[round(curves[k][i],2) for k in ['gpt-6-astra','qwen4-max']]
    assert (ROOT/f'media/orbit/{i//16}.webp').is_file()
scenes={s.parent.name: read(s) for s in (ROOT/'media').glob('*/data.js')}
assert len(scenes)==10
for side in ['input','cam3','cam1','cam0','cam2','moved']:
    scores=scenes['banana']['scores']
    assert (scores['a'][side]>scores['b'][side])==(side=='input')
for key,data in scenes.items():
    assert len(data['times'])==8
    for name,marks in data['video'].items():
        assert len(set(marks))==8 and 0==min(marks) and max(marks)<96
        p=ROOT/'media'/key/(name+'.mp4')
        assert p.with_name(name+'-cover.webp').is_file()
        check_film(p)
    for name,paths in data['outlines'].items():
        assert len(paths)==8 and all(paths)
        for track in data['scores'] or ('visible','reference'):
            assert (ROOT/'media'/key/f'{name}-{track}.webp').exists()
for file in (ROOT/'media').glob('*/*.webp'):
    size=(640,480) if 'cover' in file.stem else (2560,960)
    check_image(file,None if file.parent.name=='orbit' else size)
print('Orbit, scores, timelines and media verified for all ten examples.')

gallery=read(ROOT/'assets/galleryData.js')
assert gallery['groups']=={name:[r[0] for r in rows] for name,rows in GROUPS.items()}
assert len(GROUPS)==12 and all(len(rows)==4 for rows in GROUPS.values())
picks={row[0]:row for group in GROUPS.values() for row in group}
assert set(picks)==set(gallery['clips']) and len({row[1] for row in picks.values()})==48
assert {d['source'] for d in gallery['clips'].values()}=={row[0] for row in board['sets'].values()}
assert gallery['models']==['Astra 6.3','Sol 6.2','Opus 5.5']
for key,data in gallery['clips'].items():
    assert data['name']==picks[key][3]
    n=16 if data['measured']==1 else data['measured']
    assert n in (4,8,16) and len(data['marks'])==len(data['times'])==n
    assert data['marks']==sorted(set(data['marks'])) and data['marks'][0]==0 and data['marks'][-1]<96
    assert data['times']==sorted(set(data['times']))
    assert len(data['scores'])==3 and all(len(row)==3 and all(0<=v<=1 for v in row) for row in data['scores'])
    folder=ROOT/'media/gallery'/key
    check_film(folder/'input.mp4')
    check_image(folder/'cover.webp',(512,384))
    check_image(folder/'thumb.webp',(248,186))
    for tag,count in [('input',n),('test',data['measured'])]:
        outlines=data['outlines'][tag]
        assert len(outlines)==count and all(outlines)
        for model in range(len(gallery['models'])):
            check_image(folder/f'{tag}-{model}.webp',(min(count,4)*512,((count+3)//4)*384))
            assert all(0<=i<count for i in data['outside'].get(f'{tag}-{model}',[]))

analytics=read(ROOT/'assets/analyticsData.js')
assert [m['name'] for m in analytics['models']]==[m['name'] for m in board['models']]
assert sum(1 for m in analytics['models'] if not m['open'] and m['sub']['all']['cost']>0)==12
assert all(m['sub']['all']['tok']>0 and m['sub']['all']['wall_s']>0 for m in analytics['models'])
all_fam=next(f for f in analytics['families'] if f['code']=='all')
assert (all_fam['fail'],all_fam['good'])==(425,3756)
assert len(analytics['stereo']['clips'])==60 and sum(c['gain']>0 for c in analytics['stereo']['clips'])==56
assert len(analytics['wallExtra'])==16
for w in analytics['wallExtra']:
    check_film(ROOT/'media/wall/clips'/f"{w['key']}.mp4")
    check_image(ROOT/'media/wall/clips'/f"{w['key']}.webp",(320,240))

assert len(list((ROOT/'media').rglob('*.mp4')))==82
print('Gallery verified for 48 scenes (144 reconstructions) + 16 wall extras + analyticsData. All 82 videos decoded.')
