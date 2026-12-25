"""Render the video gallery from the main split and the same frozen runs as the board."""
import json
from pathlib import Path
import subprocess

from build import ASSETS, MEDIA, d, im, cv2, np, paths, imageio_ffmpeg, banana_archive, save_json
from gallery_picks import GROUPS

MODELS = [d.LEAD, d.SOL, d.OPUS]
PICKS = {key:(scene, view, label, gate) for group in GROUPS.values() for key,scene,view,label,gate in group}
OUT = MEDIA/'gallery'
WIDTH, HEIGHT = 512, 384
cv2.setNumThreads(1)

def timing(c):
    source=d.scene_set(c.scene)
    ids = c.camera['input_frames'] if source in ('RX_DEX','R2') else list(range(1,c.camera['frame_end']+1))
    # A static scan has a single measured mesh, reprojected along the recorded camera path.
    poses = c.camera['input_frames'] if len(c.times)==1 else c.times
    marks = [round(96*ids.index(t)/len(ids)) for t in poses]
    return ids,poses,marks

def path_of(mask):
    contours,_=cv2.findContours(mask.astype('uint8'),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    return ''.join('M'+' '.join(f'{round(x*640/WIDTH)},{round(y*480/HEIGHT)}'
                   for x,y in cv2.approxPolyDP(curve,1.1,True)[:,0])+'Z'
                   for curve in contours if cv2.contourArea(curve)>12)

def silhouette(c,view,t):
    path=c.root/'input_masks'/f'{t:04d}.png' if view=='input' else c.root/'heldout'/f'{view}_{t:04d}_mask.png'
    m=cv2.imread(str(path),cv2.IMREAD_GRAYSCALE)
    assert m is not None and m.max()>127,path
    return m

def gate_for(c,v,times,gate,runs):
    cam=c.view(v,times[0])
    if v=='input':
        x,y,w=gate
        return np.array([x,y]), w/WIDTH
    # One camera window for all models and frames. Include the full reference trajectory.
    points=[]
    if d.scene_set(c.scene) in d.MASK:
        for t in times:
            m=silhouette(c,v,t)
            y,x=np.where(m>127)
            k=cam.k
            points.extend(np.array([[x.min(),y.min()],[x.max(),y.max()]])*[k['W']/m.shape[1],k['H']/m.shape[0]])
    else:
        for t in times:
            points.extend(cam.project(im.xyz(c.gt(t))))
    for run in runs:
        for t in times:
            coords=cam.project(im.xyz(run.frame(t)))
            if len(coords):points.extend([coords.min(0),coords.max(0)])
    pts=np.asarray(points)
    mid=(pts.max(0)+pts.min(0))*.5
    scale=max(np.ptp(pts,axis=0)/[WIDTH,HEIGHT])*1.24
    # Render beyond the sensor edge when a reconstruction drifts outside its crop.
    return mid-np.array([WIDTH,HEIGHT])*scale/2,scale

def export_image(path,rgb,quality=83):
    assert cv2.imwrite(str(path),rgb[:,:,::-1],[cv2.IMWRITE_WEBP_QUALITY,quality])

def renders(key):
    scene,side,title,gate=PICKS[key]
    c=im.Clip(scene)
    group=d.scene_set(scene)
    root=OUT/key
    root.mkdir(exist_ok=True,parents=True)
    ids,poses,marks=timing(c)
    meta=dict(source=d.SETS[group],times=poses,marks=marks,angle=round(c.held[side]['delta_deg']),
              count=len(c.held),measured=len(c.times),outlines={},scores=[],outside={})
    runs=[]
    for model in MODELS:
        p=d.prediction(scene,model)
        pred=im.mesh(p/'frozen.npz')
        assert all(t in pred.frames for t in c.times)
        scores=d.load(p/'score.json')
        metric,scope=('FgIoU','all') if group in d.MASK else ('Geo','vis')
        s=[scores['seen'][metric],scores['novel'][metric],scores['per_view'][side][scope][metric]]
        assert np.allclose(s[:2],[d.rows()[model,scene][m] for m in ('seen','novel')],atol=.000001), (key,model)
        meta['scores'].append(s)
        runs.append(pred)
    for v,tag in [('input','input'),(side,'test')]:
        times=poses if v=='input' else c.times
        origin,step=gate_for(c,v,times,gate,runs)
        windows=[im.Window(c.view(v,t),WIDTH,HEIGHT,origin,step) for t in times]
        masks=[]
        for win,t in zip(windows,times):
            if group in d.MASK: mask=win.crop(silhouette(c,v,t),nearest=True)>127
            else: mask=win.mask(c.gt(t))
            masks.append(path_of(mask))
        assert all(masks),(key,v)
        meta['outlines'][tag]=masks
        for model,run in enumerate(runs):
            frames=[]
            for i,(win,t) in enumerate(zip(windows,times)):
                frame=run.frame(c.times[0] if len(c.times)==1 else t)
                b=win.buffer(frame)
                if not np.any(b.ids>=2):
                    meta['outside'].setdefault(f'{tag}-{model}',[]).append(i)
                frames.append(im.shade(b,'396CA6',grid=group=='LH' or group.startswith('DX')))
            sheet=np.vstack([np.hstack(frames[i:i+4]) for i in range(0,len(frames),4)])
            export_image(root/f'{tag}-{model}.webp',sheet)
    print('rendered',key,meta['angle'],meta['outside'],flush=True)
    return meta

def anonymous(rgb,key,time):
    from gallery_picks import HEADS
    if key not in HEADS:return rgb
    x,y=(np.interp(time,np.arange(len(a)),a) for a in np.array(HEADS[key]).T)
    radius=14 if key in ('tennis','juggle','bat','stack') else 17
    if key=='table':
        # The display crop is wider than the preview to include all four legs.
        x,y=(x*657+51*192)/756,(y*657+14*192)/756
    cx,cy,r=(round(v*WIDTH/192) for v in [x,y,radius])
    x0,y0=max(cx-r-4,0),max(cy-r-4,0)
    patch=rgb[y0:cy+r+4,x0:cx+r+4]
    h,w=patch.shape[:2]
    yy,xx=np.ogrid[y0:y0+h,x0:x0+w]
    weight=np.clip((r-np.hypot(xx-cx,yy-cy))/(.32*r),0,1)[...,None]
    blur=cv2.resize(cv2.resize(patch,(3,3),interpolation=cv2.INTER_AREA),(w,h),interpolation=cv2.INTER_CUBIC)
    patch[:]=weight*blur+(1-weight)*patch
    return rgb

def behave_frames(c,spec,*,native=False):
    # The release keeps the original colour frame numbers for the sparse input.
    # Read intervening samples from the same camera without synthesising motion.
    import tarfile, tempfile, shutil, zipfile
    base=paths.V2_EXTERNAL_DIR/'behave'
    k=spec['input_kinect']
    frames=spec['frames']['mirror_index']
    with zipfile.ZipFile(base/'calibs.zip') as z:
        intr=json.loads(z.read(f'calibs/intrinsics/{k}/calibration.json'))['color']
    size=(int(intr['width']),int(intr['height']))
    K=np.array([[intr['fx'],0,intr['cx']],[0,intr['fy'],intr['cy']],[0,0,1]],float)
    dist=np.array([intr[x] for x in ('k1','k2','p1','p2','k3','k4','k5','k6')],float)
    new,_=cv2.getOptimalNewCameraMatrix(K,dist,size,0,size)
    maps=cv2.initUndistortRectifyMap(K,dist,None,new,size,cv2.CV_32FC1)
    samples=np.rint(np.interp(np.arange(96)/6,range(16),frames)).astype(int)
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/'input.mp4'
        with tarfile.open(base/'video/date01_color.tar','r:') as src,f.open('wb') as dst:
            shutil.copyfileobj(src.extractfile(spec['sequence']+f'.{k}.color.mp4'),dst)
        cap=cv2.VideoCapture(str(f))
        cap.set(cv2.CAP_PROP_POS_FRAMES,int(samples[0]))
        pos=samples[0]-1
        try:
            for i,t in enumerate(samples):
                while pos<t:
                    assert cap.grab()
                    pos+=1
                ok,rgb=cap.retrieve()
                assert ok
                full=cv2.remap(rgb,*maps,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)[:,:,::-1]
                img=cv2.resize(full,(1024,768),interpolation=cv2.INTER_AREA)
                if i%6==0:
                    original=c.picture(c.view('input',1),i//6+1)
                    diff=np.abs(img.astype('int16')-original).mean()
                    assert diff<6,(c.scene,t,diff)
                yield i/6,full if native else img
        finally:cap.release()

def footage(c):
    group=d.scene_set(c.scene)
    spec=d.load(c.root/'spec.json')
    if group=='RX_BHV':
        yield from behave_frames(c,spec)
        return
    ids=timing(c)[0]
    camera=c.view('input',1)
    for i,t in enumerate(ids):
        if group=='RX_HO3':
            seq=spec['input_sequence']
            idx=spec['frames']['start']+t-1
            jpg=banana_archive().read(f'train/{seq}/rgb/{idx:04d}.jpg')
            rgb=cv2.imdecode(np.frombuffer(jpg,'uint8'),cv2.IMREAD_COLOR)[:,:,::-1]
            if t in c.times:assert np.allclose(rgb,c.picture(camera,t),atol=2)
        else:rgb=c.picture(camera,t)
        yield i*16/len(ids),rgb

def film(key):
    scene,_,_,(x,y,w)=PICKS[key]
    c=im.Clip(scene)
    win=im.Window(c.view('input',1),WIDTH,HEIGHT,np.array([x,y]),w/WIDTH)
    root=OUT/key
    root.mkdir(parents=True,exist_ok=True)
    n=96 if d.scene_set(scene)=='RX_BHV' else len(timing(c)[0])
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-f','rawvideo','-pix_fmt','rgb24',
         '-s',f'{WIDTH}x{HEIGHT}','-framerate',str(n/4),'-i','pipe:0','-an','-map_metadata','-1',
         '-vf','fps=24','-c:v','libx264','-threads','2','-preset','fast','-crf','19',
         '-pix_fmt','yuv420p','-g','12','-movflags','+faststart',str(root/'input.mp4')]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
        for i,(time,rgb) in enumerate(footage(c)):
            frame=anonymous(win.crop(rgb),key,time)
            if not i:export_image(root/'cover.webp',frame)
            if i==n//2:export_image(root/'thumb.webp',cv2.resize(frame,(248,186),interpolation=cv2.INTER_AREA),78)
            proc.stdin.write(frame.tobytes())
    assert i+1==n and proc.returncode==0
    print('encoded',key,n,flush=True)

def update_index(results):
    file=ASSETS/'galleryData.js'
    data=json.loads(file.read_text().split('=',1)[1].strip().removesuffix(';')) if file.exists() else {'clips':{}}
    data['clips'].update(results)
    data['clips']={key:data['clips'][key] for key in PICKS if key in data['clips']}
    for key,clip in data['clips'].items():
        clip['name']=PICKS[key][2]
        clip['held']=d.scene_set(PICKS[key][0])=='R2'
    data['groups']={title:[row[0] for row in entries] for title,entries in GROUPS.items()}
    data['models']=[d.SHORT[m] for m in MODELS]
    save_json('galleryData',data)

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--only',choices=['videos','renders'])
    parser.add_argument('keys',nargs='*')
    args=parser.parse_args()
    assert len({v[0] for v in PICKS.values()})==len(PICKS)
    for key in args.keys or list(PICKS):
        assert PICKS[key][0] in d.split()['main']
        if args.only!='renders':film(key)
        if args.only!='videos':update_index({key:renders(key)})
