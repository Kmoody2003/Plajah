"""Extract reviewed frame numbers without overwriting the registered sheet views."""
import json,os,sys
from pathlib import Path
import cv2 as cv
import numpy as np

folder,video=map(Path,sys.argv[1:3])
out=folder/'views'/'turntable'
out.mkdir(parents=True,exist_ok=True)
cache=Path(__file__).resolve().parents[3]/'.cache'/'tela-car'
(cache/'numba').mkdir(parents=True,exist_ok=True)
os.environ['NUMBA_CACHE_DIR']=str(cache/'numba')
os.environ.setdefault('U2NET_HOME',r'D:\Plajah Models\u2net')
import onnxruntime as ort
session=ort.InferenceSession(str(Path(os.environ['U2NET_HOME'])/'u2net.onnx'),providers=['CPUExecutionProvider'])
v=cv.VideoCapture(str(video))
config={} if sys.argv[3:] else json.loads((folder/'turntable.json').read_text())
if config and config['video'] not in video.name:
    raise ValueError('Frame registration belongs to a different clip')
frames=config.get('frames') or {tag:int(i) for tag,i in (a.split('=') for a in sys.argv[3:])}
for tag,i in frames.items():
    if tag not in ('left','right','back','front') or not 0<=i<v.get(7):
        raise ValueError((tag,i))
    v.set(cv.CAP_PROP_POS_FRAMES,i)
    ok,frame=v.read()
    if not ok:raise ValueError(i)
    image=cv.resize(frame,(320,320),interpolation=cv.INTER_AREA)[:,:,::-1].astype(np.float32)
    image=(image/max(image.max(),1)-[.485,.456,.406])/[.229,.224,.225]
    pred=session.run([session.get_outputs()[0].name],{session.get_inputs()[0].name:image.transpose(2,0,1)[None].astype(np.float32)})[0][0,0]
    alpha=cv.normalize(pred,None,0,255,cv.NORM_MINMAX)
    cut=cv.cvtColor(frame,cv.COLOR_BGR2BGRA)
    cut[:,:,3]=cv.resize(alpha,frame.shape[1::-1]).astype(np.uint8)
    cv.imwrite(str(out/f'{tag}.png'),cut)
    if config and tag in config.get('floor480',{}):
        # Reviewed contact points exclude the turntable and its reflection.
        pts=np.array(config['floor480'][tag]+[[480,270],[0,270]])
        cv.fillPoly(cut,[np.rint(pts*np.array([cut.shape[1]/480,cut.shape[0]/270])).astype('int32')],(0,0,0,0))
        cv.imwrite(str(out.parent/f"cut{config['indices'][tag]}.png"),cut)
    print(tag,i,flush=True)
if config and config.get('mirror'):
    for dst_tag,src_tag in config['mirror'].items():
        src_cut=cv.imread(str(out.parent/f"cut{config['indices'][src_tag]}.png"),cv.IMREAD_UNCHANGED)
        if src_cut is None:
            raise ValueError(f'Missing source cutout for mirror {dst_tag}<-{src_tag}')
        flipped=cv.flip(src_cut,1)
        cv.imwrite(str(out/f'{dst_tag}.png'),flipped)
        cv.imwrite(str(out.parent/f"cut{config['indices'][dst_tag]}.png"),flipped)
        print(dst_tag,'mirrored from',src_tag,flush=True)
v.release()
(out/'source.json').write_text(json.dumps({'video':video.name,'frames':frames,'mirror':config.get('mirror',{})},indent=2))
