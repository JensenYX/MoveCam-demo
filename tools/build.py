"""Export the paper's frozen results, without model calls or writes to the source projects."""
import os
import sys
import json
import zipfile
import subprocess
from pathlib import Path
from statistics import median
from functools import lru_cache

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path[:0] = [str(ROOT.parent / "MoveCam/ICMLpaper"), str(ROOT.parent / "video2codeholleywoodbench")]
os.environ.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="2")
import numpy as np
import cv2
import imageio_ffmpeg
import paperdata as d
import imaging as im
import brand_icons
from comparisons import lifted, evaluated
from backlot import paths

MEDIA = ROOT / 'media'
ASSETS = ROOT / 'assets'
DEX = 'RX_DEX_s02_20200813153544_c6'
CASES = dict(ball=d.BALL, banana=d.HO, clutter='LH_0047', hover='LB_DX2_b04_l100_shOff',
             near='LB_DX2_b04_l025_shOn', far='LB_DX2_b04_l050_shOn',
             depth=DEX, coffee=d.ARC, lifted=d.BOXES[0], supported=d.BOXES[1])
# The web images have a 4:3 gate. Use a fixed window over time in native pixels.
GATES = {
    'ball': {'input': (234, 198, 600), 'k2': (164, 220, 600)},
    'banana': {'input': (248, 187, 388), 'cam0': (204, 168, 384), 'cam1': (70, 108, 332),
               'cam2': (104, 164, 420), 'cam3': (124, 160, 424)},
    'depth': {'input': (55, 74, 536), 'cam2': (160, 0, 480)},
    'coffee': {'input': (134, 266, 470)},
    'lifted': {'input': (145, 34, 628), 'v1': (78, 65, 608)},
    'supported': {'input': (41, 245, 560), 'v1': (164, 262, 560)},
    'clutter': {'input': (51, 89, 528)},
    **{key:{'input': (72, 180, 412)} for key in ['near','far','hover']},
}
im.RES = 1
W,H = 640,480

def save_json(name, obj):
    dest = ASSETS / (name+'.js')
    dest.write_text('window.'+name+'='+json.dumps(obj, ensure_ascii=False, separators=(',',':'),allow_nan=False)+';\n')

def board():
    stats = d.report()
    ff = d.report("ff3d")
    models = []
    for model in stats['order']:
        name = d.SHORT[model]
        byset = {}
        for key, r in stats['leaderboard'][model].items():
            byset[key] = {k: r[k] for k in ['seen','novel','gap','n','novel60','f5diag']}
            # Table 2 thresholds each scene average once, including replicated runs.
            vals=[x['novel'] for (m,s),x in d.rows().items() if m==model and (key=='all' or d.scene_set(s)==key)]
            assert len(vals)==r['n'] and abs(np.mean(vals)-r['novel'])<1e-7
            byset[key]['pass60']=sum(v>=.60 for v in vals)/len(vals)
        errors = [x["centre_rms_m"] for (m,s),x in d.rows().items() if model==m and x["centre_rms_m"] is not None]
        models.append(dict(name=name, brand=brand_icons.provider_for(name), results=byset, cm=round(median(errors)*100,1)))
    assert len(models)==15 and len(d.split()['main'])==690
    vision=[]
    for key,name in [*d.FF.items(), (d.LEAD, d.SHORT[d.LEAD])]:
        r = (ff['models'] if key==d.LEAD else ff['anchors'])[key]
        assert r['n']==630
        vision.append([name.replace(r'$\pi^3$', 'π³'),r['seen'],r['novel'],r['f5diag']])
    sets = {k:[d.SETS[k],sum(d.scene_set(s)==k for s in d.split()['main'])] for k in d.SETS}
    save_json('boardData', dict(models=models,sets=sets,vision=vision))
    (ASSETS/'brands').mkdir(exist_ok=True)
    for key,(_,layers) in brand_icons.BRANDS.items():
        parts = []
        for color,kind,desc in layers:
            if kind=='circle':
                x,y,r = desc.split(',')
                parts.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#{color}"/>')
            else:
                parts.append(f'<path fill-rule="{kind}" fill="#{color}" d="{desc}"/>')
        (ASSETS/'brands'/(key+'.svg')).write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'+''.join(parts)+'</svg>')

def sheet(path,frames,cols=4):
    assert len(frames)%cols==0
    tiles=np.vstack([np.hstack(frames[i:i+cols]) for i in range(0,len(frames),cols)])
    assert cv2.imwrite(str(path)+'.webp',cv2.cvtColor(tiles,cv2.COLOR_RGB2BGR),[cv2.IMWRITE_WEBP_QUALITY,92])

def win(view,gate):
    x,y,w=gate
    return im.Window(view,W,H,np.array([x,y]),w/W)

def contour(mask):
    curves,_=cv2.findContours(mask.astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    return ''.join('M'+' '.join(f'{x},{y}' for x,y in cv2.approxPolyDP(c,.85,True)[:,0])+'Z'
                   for c in curves if cv2.contourArea(c)>6)

def orbit_view(orig, target, angle):
    co,si=np.cos(np.deg2rad(angle)),np.sin(np.deg2rad(angle))
    rot=np.array([[co,-si,0],[si,co,0],[0,0,1]])
    mat=orig.m.copy()
    mat[:3,:3]=rot@orig.m[:3,:3]
    mat[:3,3]=target+rot@(orig.m[:3,3]-target)
    return im.View('orbit',mat,orig.k,angle)

def orbit():
    clip=im.Clip(d.BALL)
    t=9
    gt=clip.gt(t)
    a=im.center(gt)
    orig=clip.view('input',t)
    curves=d.load(d.DATA/'case-orbit.json')['curves']
    preds=[clip.pred(m,t) for m in [d.ASTRA,d.MAX]]
    data=[]
    frames=[]
    folder=MEDIA/'orbit'
    folder.mkdir(parents=True,exist_ok=True)
    for angle in range(181):
        view=orbit_view(orig,a,angle)
        center=view.project(a)[0]
        gate=win(view,(*list(center-[185,138.75]),370))
        px=[np.linalg.norm(center-view.project(im.center(f))[0]) for f in preds]
        assert all(abs(curves[m][angle]-p)<1e-4 for m,p in zip([d.ASTRA,d.MAX],px))
        data.append([contour(gate.mask(gt)),*[round(p,2) for p in px]])
        prev=folder/f'{angle//16}.webp'
        if os.getenv("RESUME_ORBIT") and prev.exists() and prev.stat().st_size>0:
            continue
        frames.append(np.hstack([cv2.resize(gate.render(f,color='396CA6'),(400,300),interpolation=cv2.INTER_AREA) for f in preds]))
        if len(frames)==16 or angle==180:
            print('orbit',angle,flush=True)
            sheet(folder/str(angle//16),frames+[frames[-1]]*((-len(frames))%4))
            frames=[]
    save_json('orbitData',data)

def ball_material(folder):
    """A single high-resolution, view-lit material for the spherical prediction.

    The browser clips this to the actual projected mesh at each angle; the
    material never defines the silhouette, screen position, or distance.
    """
    y,x=np.mgrid[-599.5:600,-599.5:600].astype('float32')/600
    z=np.sqrt(np.maximum(0,1-x*x-y*y))
    key=np.clip(-.52*x-.78*y+.35*z,0,1)
    softbox=np.clip(-.38*x-.55*y+.74*z,0,1)**9
    edge=(1-z)**3
    shade=np.array([6,16,34])+key[...,None]**1.3*[54,106,169]
    shade+=softbox[...,None]*[99,94,72]+edge[...,None]*[49,79,108]
    shade+=(np.clip(.84*x+.52*y,0,1)**4*z)[...,None]*[26,52,98]
    # Fine matte grain also prevents visible banding at the terminator.
    shade+=np.random.default_rng(9).normal(0,4,x.shape)[...,None]
    assert cv2.imwrite(str(folder/'material.webp'),np.clip(shade,0,255).astype('uint8')[:,:,::-1],
                       [cv2.IMWRITE_WEBP_QUALITY,92])

def hero_focus(rgb):
    """Diffuse the background only on the native-resolution opening shot."""
    assert rgb.shape==(1536,2048,3)
    def smoothstep(lo,hi,value):
        t=np.clip((value-lo)/(hi-lo),0,1)
        return t*t*(3-2*t)

    # Fixed focus transition in sensor rows, at twice the calibrated resolution.
    far,near=2*296,2*408
    src=rgb[:near].astype('float32')
    small=cv2.resize(src,(rgb.shape[1]//4,near//4),interpolation=cv2.INTER_AREA)
    soft=cv2.bilateralFilter(cv2.GaussianBlur(small,(0,0),1.3),0,145,4.4)
    soft=cv2.resize(soft,(src.shape[1],near))
    mid=cv2.GaussianBlur(src,(0,0),3.2)
    depth=(near-np.arange(near,dtype='float32')[:,None,None])/(near-far)
    out=mid+(src-mid)*(1-smoothstep(0,.48,depth))+(soft-mid)*smoothstep(.12,1,depth)

    # Keep the red ball sharp when it crosses the face, using only its colour.
    r,g,b=cv2.split(src)
    ball=((r-g>30)&(b-g>4)).astype('uint8')
    ball=cv2.morphologyEx(ball,cv2.MORPH_OPEN,np.ones((9,9),'uint8'))
    coverage=cv2.GaussianBlur(ball.astype('float32'),(0,0),6)
    out+=(src-out)*smoothstep(.12,.42,coverage)[...,None]
    result=rgb.copy()
    result[:near]=np.clip(np.rint(out),0,255).astype('uint8')
    return result

def hero():
    """Only the first two seconds of camera 1 and the frozen frame-9 model."""
    from gallery import behave_frames
    clip=im.Clip(d.BALL)
    spec=d.load(clip.root/'spec.json')
    folder=MEDIA/'hero'
    folder.mkdir(parents=True,exist_ok=True)
    frame=9
    assert spec['frames']['mirror_index'][frame-1]==859
    # The calibrated (1024 x 768) image has two native samples per pixel.
    # Keep this aperture fixed to allow an exact match cut in any viewport.
    x,y,w,h=0,24,864,720
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24',
         '-s',f'{2*w}x{2*h}','-framerate','24','-i','pipe:0','-an','-map_metadata','-1',
         '-c:v','libx264','-threads','3','-preset','medium','-crf','17','-pix_fmt','yuv420p',
         '-g','12','-movflags','+faststart',str(folder/'lift.mp4')]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
        for time,rgb in behave_frames(clip,spec,native=True):
            clean=hero_focus(rgb)
            plate=clean[2*y:2*(y+h),2*x:2*(x+w)]
            if time==0 or time==frame-1:
                name='poster' if time==0 else 'freeze'
                assert cv2.imwrite(str(folder/(name+'.webp')),plate[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,92])
            proc.stdin.write(plate.tobytes())
            if time==frame-1:break
    assert proc.returncode==0 and time==frame-1
    ball_material(folder)

    # Export the prediction once, not 181 full-screen bitmaps. Each matrix
    # projects points relative to the reference centre to native pixel offsets.
    orig=clip.view('input',frame)
    target=im.center(clip.gt(frame))
    center=orig.project(target)[0]
    pred=clip.pred(d.MAX,frame)
    vertices,triangles,ids=pred
    indices,faces=np.unique(triangles[ids>=2].ravel(),return_inverse=True)
    points=vertices[indices]-target
    model_center=im.center(pred)-target
    assert np.allclose(np.linalg.norm(points-model_center,axis=1),.32,atol=2e-6)
    curves=d.load(d.DATA/'case-orbit.json')['curves'][d.MAX]
    k=orig.k
    lens=np.array([[k['fx'],0,center[0]-k['cx']],[0,-k['fy'],center[1]-k['cy']],[0,0,-1]])
    poses=[]
    for angle in range(181):
        view=orbit_view(orig,target,angle)
        depth=(view.m[:3,3]-target)@view.m[:3,2]
        matrix=lens@view.m[:3,:3].T
        projected=matrix@model_center
        distance=np.linalg.norm(projected[:2]/(projected[2]+depth))
        assert abs(distance-curves[angle])<1e-4
        poses.append([*matrix.ravel().round(7),round(depth,8)])
    save_json('heroData',dict(frame=frame,aperture=[x,y,w,h],anchor=(center-[x,y]).round(6).tolist(),
                              eye=(orig.m[:3,3]-target).round(7).tolist(),center=model_center.round(7).tolist(),
                              points=points.round(7).tolist(),faces=faces.reshape(-1,3).tolist(),poses=poses))
    print('Opening shot: 49 frames, registered at',center,'·',len(poses),'verified views')


def redact(rgb,key,view,index):
    """Masks specific to the released sequence and frame order. Applied before cropping."""
    rgb = rgb.copy()
    def blur(x,y,w,h):
        area=rgb[y:y+h,x:x+w]
        blurred=cv2.resize(cv2.resize(area,(max(1,w//32),max(1,h//32)),interpolation=cv2.INTER_AREA),
                           (w,h),interpolation=cv2.INTER_CUBIC)
        rows,cols=np.ogrid[:h,:w]
        dist=np.minimum(np.minimum(cols,w-1-cols),np.minimum(rows,h-1-rows))
        weight=np.clip(dist/12,0,1)
        r,g,b=area.astype(float).transpose(2,0,1)
        if key=='banana' and view=='cam3':
            # The yellow fruit passes in front of the display.
            fruit=((r-b>56)&(r>105)&(r>g)&(g>b*1.25)).astype('uint8')
            fruit=cv2.morphologyEx(fruit,cv2.MORPH_CLOSE,np.ones((9,9),'uint8'))
            weight*=1-cv2.GaussianBlur(fruit.astype(float),(5,5),1)
        if key=='ball':
            weight*=1-np.clip((r-g-30)/18,0,1)*np.clip((b-g-4)/8,0,1)
        weight=weight[:,:,None]
        area[:]=area*(1-weight)+blurred*weight
    if key=='ball':
        xs=([108,105,106,108,112,113,114,117,119,123,125,132,140,144,145,140]
            if view=='input' else [115,109,90,84,97,105,109,113])
        blur(round(xs[index]*1024/240)-57,228,114,128)
    if key=='lifted':
        if view=='v1': blur(285,0,194,201)
        else: blur(480,0,260,103)
    if key=='supported':
        if view=='input': blur(230,0,310,302)
        else: blur(297,0,248,309)
    if key=='coffee': blur(205,0,323,320)
    if key=='banana':
        if view=='cam2': blur(0,0,640,207)
        if view=='cam3': blur(0,0,534,326)
        if view=='input': blur(500,0,140,228)
    return rgb

@lru_cache(None)
def banana_archive():
    return zipfile.ZipFile(paths.V2_EXTERNAL_DIR/'ho3d/HO3D_v3.zip')

def film(key,clip,v,folder):
    cam=clip.view(v,1)
    window=win(cam,GATES[key][v])
    ids=clip.camera['input_frames'] if v=='input' else clip.times
    if key in ['hover','clutter','near','far']:
        ids=range(1,97)
    if key=='banana':
        ids=range(1,73)
        src='BB14' if v=='input' else clip.held[v]['source']
    dst=folder/v
    # Uniform four-second loops. Preserve all sampled instants without inventing motion.
    command=[imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24',
             '-s',f'{W}x{H}','-framerate',str(len(ids)/4),'-i','pipe:0','-an','-map_metadata','-1',
             '-vf','fps=24','-c:v','libx264','-threads','3','-preset','medium','-crf','17',
             '-pix_fmt','yuv420p','-g','12','-movflags','+faststart',str(dst)+'.mp4']
    with subprocess.Popen(command,stdin=subprocess.PIPE) as proc:
        for i,t in enumerate(ids):
            if key=='banana':
                jpg=banana_archive().read(f'train/{src}/rgb/{484+t:04d}.jpg')
                rgb=cv2.imdecode(np.frombuffer(jpg,np.uint8),cv2.IMREAD_COLOR)[:,:,::-1]
                if t in clip.times:
                    assert np.allclose(rgb,clip.picture(cam,t),atol=2)
            else:
                rgb=clip.picture(cam,t)
            frame=window.crop(redact(rgb,key,v,i))
            if i==0:
                assert cv2.imwrite(str(dst)+'-cover.webp',frame[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,89])
            proc.stdin.write(frame.tobytes())
    if proc.returncode:
        raise RuntimeError(command)
    return [round(list(ids).index(t)*96/len(ids)) for t in clip.times]

def models(key,clip):
    if key=='coffee': return {}
    if key in ('lifted','supported'):
        return {k: d.frozen(d.variant(clip.scene,d.SOL,k)) for k in d.PROMPTS}
    if key=='depth':
        return {'astra':d.prediction(DEX,d.LEAD)/'frozen.npz',
                'vggt':lifted(DEX,'ff_vggt'), 'oracle':lifted(DEX,'ff_vggt_os')}
    if key=='banana':
        return {'a':d.prediction(d.HO,d.SOL)/'frozen.npz','b':d.prediction(d.HO,d.OPUS)/'frozen.npz'}
    if key=='ball':
        result={}
        for idx,m in enumerate(d.report()['order']):
            # Display the first run of replicated models, with that run's own clip score.
            rs=[r for r in d.index()[m,clip.scene] if r['round'] and r['blank']=='False']
            r=min(rs,key=lambda r: (r['exp'],r['round']))
            result[str(idx)]=d.RUNS/r['exp']/m/r['condition']/clip.scene/r['round']/'frozen.npz'
        return result
    return {'sol':d.prediction(clip.scene,d.SOL)/'frozen.npz'}

def colored_surface(clip, window, t):
    gt=evaluated(clip.scene)
    buf=window.buffer(clip.gt(t))
    pos=buf.ids>=2
    ids=buf.ids[pos]
    seen=gt.surface_seen(t,buf.tri[pos],buf.bary[pos],ids,window.view.m[:3,3])
    seen &= gt.moment_seen[gt._row[ids],gt.eval_frames.index(t)]
    neutral=im.shade(buf,'8592A5')
    tone=np.clip(neutral[pos].mean(1)/160,.48,1.20)
    paint=neutral.copy()
    paint[pos]=np.clip(tone[:,None]*np.where(seen[:,None],[49,106,178],[233,158,54]),0,255)
    return neutral,paint

def track(path,t):
    return path[t] if isinstance(path,dict) else im.mesh(path).frame(t)

def example(key):
    clip=im.Clip(CASES[key])
    folder=MEDIA/key
    folder.mkdir(parents=True,exist_ok=True)
    meta={'video':{},'times':clip.times,'angles':{},'outlines':{},'scores':{}}
    for v in GATES[key]:
        meta['video'][v]=film(key,clip,v,folder)
    print(key,'video done',flush=True)
    if os.getenv('FILMS_ONLY'): return
    paths=models(key,clip)
    cams={'ball':['input','k2'],'depth':['input','cam2'],'coffee':['v5','v1','v6','v3'],
          'banana':['input','cam3','cam1','cam0','cam2'],'lifted':['v4'],'supported':['v7']}.get(key,['input','az090'])
    for name,path in paths.items():
        rd=path.parent if type(path)!=dict else d.RUNS/'baselines_v2'/('ff_vggt_os' if name=='oracle' else 'ff_vggt')/'P0'/DEX/'r00'
        if key in ('lifted','supported'):
            rd=d.variant(clip.scene,d.SOL,name)
        score=d.load(rd/'score.json')
        meta['scores'][name]={'input':score['seen']['Geo'],'moved':score['novel']['Geo'],
            **{v:score['per_view'][v]['vis']['Geo'] for v in cams if v!='input'}}
    for v in cams:
        cam=clip.view(v,clip.times[0])
        meta['angles'][v]=round(cam.angle)
        if v in GATES[key]:
            window=win(cam,GATES[key][v])
        else:
            fs=[clip.gt(t) for t in clip.times]+[track(path,t) for path in paths.values() for t in clip.times]
            window=cam.window(W,H,fs,pad=.12)
        # The input camera in Clutter travels during the clip. The crop remains fixed.
        windows={t: im.Window(clip.view(v,t),W,H,window.origin,window.per_pt) for t in clip.times}
        masks=[windows[t].mask(clip.gt(t)) for t in clip.times]
        meta['outlines'][v]=[contour(mask) for mask in masks]
        if key=='coffee':
            neutral,paint=zip(*(colored_surface(clip,window,t) for t in clip.times))
            sheet(folder/(v+'-reference'),neutral)
            sheet(folder/(v+'-visible'),paint)
            continue
        if key in ('lifted','supported'):
            sheet(folder/(v+'-reference'),[window.render(clip.gt(t),color='738398') for t in clip.times])
        for name,path in paths.items():
            if key=='ball':
                missing=[i for i,t in enumerate(clip.times) if not windows[t].mask(track(path,t)).any()]
                if missing:
                    meta.setdefault('outside',{}).setdefault(v,{})[name]=missing
            frames=[windows[t].render(track(path,t),color='396CA6',grid=key in ['clutter','hover','near','far']) for t in clip.times]
            sheet(folder/(v+'-'+name),frames)
        print(key,v,'done',flush=True)
    (folder/'data.js').write_text('window.clips.'+key+'='+json.dumps(meta,separators=(',',':'))+';\n')

if __name__=='__main__':
    for item in sys.argv[1:] or ['board',*CASES,'orbit','hero']:
        if item=='board': board()
        elif item=='orbit': orbit()
        elif item=='hero': hero()
        else: example(item)
