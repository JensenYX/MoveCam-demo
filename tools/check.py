"""Audit the static export against the manuscript and decode every published clip."""
from pathlib import Path
import re
import json
import math
import subprocess
import imageio_ffmpeg
from PIL import Image, ImageChops, ImageFilter, ImageStat
from gallery_picks import GROUPS

ROOT = Path(__file__).resolve().parents[1]
PAPER = ROOT.parent/'MoveCam/ICMLpaper'

def read(path):
    return json.loads(path.read_text().split('=',1)[1].strip().removesuffix(';'))

def check_film(path,frames=96):
    result=subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-nostdin','-v','info','-threads','2','-i',str(path),
                           '-f','null','-'],capture_output=True,check=True,text=True)
    log=result.stderr
    assert 'Audio:' not in log and '24 fps' in log and re.findall(r'frame=\s*(\d+)\s',log)[-1]==str(frames),path

def check_image(path,size=None):
    with Image.open(path) as im:
        im.load()
        if size:assert im.size==size,(path,im.size,size)

def check_hero(orbit,ball):
    data=read(ROOT/'assets/heroData.js')
    folder=ROOT/'media/hero'
    _,_,w,h=data['aperture']
    assert data['frame']==9 and ball['video']['input'][ball['times'].index(9)]==48
    check_film(folder/'lift.mp4',49)
    for name in ('poster','freeze'):
        check_image(folder/f'{name}.webp',(2*w,2*h))
    check_image(folder/'material.webp',(1200,1200))
    # The same projection in the recording crop and the virtual 0° crop.
    def bounds(path):
        pts=[tuple(map(int,p.split(','))) for p in path[1:-1].split()]
        return [min(v) for v in zip(*pts)]+[max(v) for v in zip(*pts)]
    original=bounds(ball['outlines']['input'][ball['times'].index(9)])
    for i,(v,u) in enumerate(zip(bounds(orbit[0][0]),original)):
        a=i%2
        native=data['aperture'][a]+data['anchor'][a]+(v-(320,240)[a])*370/640
        assert abs(native-((234,198)[a]+u*600/640))<2
    assert len(data['poses'])==len(orbit)==181
    assert [orbit[i][2] for i in (0,90,180)]==[4.19,97.69,6.95]
    assert all(len(t)==3 and 0<=min(t)<=max(t)<len(data['points']) for t in data['faces'])
    for matrix,(_,_,px) in zip(data['poses'],orbit):
        x,y,z=(sum(m*c for m,c in zip(matrix[i:i+3],data['center'])) for i in (0,3,6))
        assert round(math.hypot(x,y)/(z+matrix[9]),2)==px
    # A sharp detail regression in the tracked face crop is a reason to
    # review the export. Also inspect the intervening frames visually.
    def detail(crop):
        diff=ImageChops.difference(crop,crop.filter(ImageFilter.GaussianBlur(2)))
        return ImageStat.Stat(diff).mean[0]
    track=[108,105,106,108,112,113,114,117,119]
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-i',str(folder/'lift.mp4'),
         '-vf',f'scale={w}:{h}','-pix_fmt','gray','-f','rawvideo','pipe:1']
    with subprocess.Popen(cmd,stdout=subprocess.PIPE) as proc:
        for n in range(49):
            f=Image.frombytes('L',(w,h),proc.stdout.read(w*h))
            j,s=divmod(n,6)
            cx=round(((6-s)*track[j]+s*track[min(j+1,8)])*1024/1440)
            face=f.crop((cx-34,229,cx+34,289))
            assert detail(face)<2,('review face diffusion',n)
            if 16<=n<=19:
                # The ball passes in front of the face. Its rim must stay sharp.
                assert detail(f.crop((430,276,466,306)))>3,('soft ball edge',n)
            if n in (0,48):
                with Image.open(folder/('freeze.webp' if n else 'poster.webp')) as still:
                    diff=ImageChops.difference(f,still.convert('L').resize((w,h)))
                    assert ImageStat.Stat(diff).mean[0]<5,n
    assert proc.returncode==0
    print('Cover: 49 frames, background diffusion, ball edge, frame-9 match cut and 181 calibrated projections verified.')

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
check_hero(orbit,scenes['ball'])
for side in ['input','cam3','cam1','cam0','cam2','moved']:
    scores=scenes['banana']['scores']
    assert (scores['a'][side]>scores['b'][side])==(side=='input')
assert scenes['banana']['times'][5]==48 and len(set(map(tuple,scenes['banana']['video'].values())))==1
assert scenes['depth']['times'][4]==38 and scenes['depth']['video']['cam2'][4]==48
assert scenes['depth']['video']['input']==scenes['depth']['video']['cam2']
assert scenes['near']['video']==scenes['far']['video']==scenes['hover']['video']
assert scenes['near']['times']==scenes['far']['times']==scenes['hover']['times']
assert scenes['coffee']['angles']=={'v5':37,'v1':55,'v6':80,'v3':130}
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
    if file.parent.name=='hero':continue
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
families={f['code']:f for f in analytics['families'] if f['code']!='all'}
assert set(families)==set(board['sets'])
for code,(name,fail,good) in {'LH':('Clutter',0,497),'DX2':('Hover',86,170)}.items():
    f=families[code]
    assert (f['name'],f['fail'],f['good'])==(name,fail,good)
points=analytics['stereo']['clips']
assert len(points)==60 and sum(c['v2']>c['c16'] for c in points)==56
assert sum(c['v2']>c['c8'] for c in points)==58
assert sum(bool(c['hl']) for c in points)==2
for key,angle in [('lifted',38),('supported',79)]:
    clip=scenes[key]
    assert list(clip['angles'].values())==[angle]
    assert clip['times'][4]==9 and clip['video']['input']==clip['video']['v1']
    point=next(c for c in points if ('midair' if key=='lifted' else 'supported') in (c['hl'] or ''))
    for allocation in ['C16','C8','V2']:
        assert round(clip['scores'][allocation]['moved'],4)==point[allocation.lower()]
print('Matched the two highlighted box examples to the 60-clip scatter at all three allocations.')
assert len(analytics['wallExtra'])==16
assert len(set(gallery['clips']) | {w['key'] for w in analytics['wallExtra']})==64
for w in analytics['wallExtra']:
    check_film(ROOT/'media/wall/clips'/f"{w['key']}.mp4")
    check_image(ROOT/'media/wall/clips'/f"{w['key']}.webp",(320,240))

assert len(list((ROOT/'media').rglob('*.mp4')))==83
print('Gallery verified for 48 scenes (144 reconstructions) + 16 wall extras + analyticsData. All 83 videos decoded.')
