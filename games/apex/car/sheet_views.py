"""Extract registered engineering views from a light-background vehicle sheet."""
import cv2 as cv
import numpy as np
from pathlib import Path
import json,os,sys,hashlib

root=Path(__file__).parent
config=json.loads(Path(sys.argv[1]).read_text())
path=Path(sys.argv[2])/config['source']
data=path.read_bytes()
digest=hashlib.sha256(data+Path(sys.argv[1]).read_bytes()+Path(__file__).read_bytes()).hexdigest()
folder=Path(sys.argv[1]).parent
dest=folder/'views'
dest.mkdir(exist_ok=True)
manifest=folder/'intake.json'
if manifest.exists() and 'sheetKey' not in json.loads(manifest.read_text()):
    raise ValueError('Use a separate folder for sheet intake to preserve turntable data')
if manifest.exists() and json.loads(manifest.read_text()).get('sheetKey')==digest and all((dest/f'cut{i}.png').is_file() and (dest/f'{entry[0]}_fsheet.png').is_file() for i,entry in config['views'].items()):
    print('Current sheet cutouts cached')
    sys.exit()
img=cv.imdecode(np.frombuffer(data,np.uint8),cv.IMREAD_COLOR)
scale=img.shape[1]/config['width']
u2net_sess=None
if config.get('u2net'):
    os.environ.setdefault('U2NET_HOME',r'D:\Plajah Models\u2net')
    import onnxruntime as ort
    u2net_sess=ort.InferenceSession(str(Path(os.environ['U2NET_HOME'])/'u2net.onnx'),providers=['CPUExecutionProvider'])
min_area=float(config.get('minArea',0.24))
tiles=[]
for i,(tag,*rect) in config['views'].items():
    x,y,r,b=[round(v*scale) for v in rect]
    rgb=img[y:b,x:r].copy()
    if u2net_sess is not None:
        # Pad crop slightly so u2net does not clip wing tips or tyres near edges.
        pad=max(16,min(rgb.shape[:2])//12)
        bg=np.median(np.vstack([rgb[0,:],rgb[-1,:],rgb[:,0],rgb[:,-1]]),axis=0).astype(np.uint8).tolist()
        padded=cv.copyMakeBorder(rgb,pad,pad,pad,pad,cv.BORDER_CONSTANT,value=bg)
        inp=cv.resize(padded,(320,320),interpolation=cv.INTER_AREA)[:,:,::-1].astype(np.float32)
        inp=(inp/max(inp.max(),1)-[.485,.456,.406])/[.229,.224,.225]
        pred=u2net_sess.run([u2net_sess.get_outputs()[0].name],{u2net_sess.get_inputs()[0].name:inp.transpose(2,0,1)[None].astype(np.float32)})[0][0,0]
        pred=cv.normalize(pred,None,0,255,cv.NORM_MINMAX)
        alpha_full=cv.resize(pred,(padded.shape[1],padded.shape[0]))[pad:-pad,pad:-pad]
        mask=np.uint8(alpha_full>float(config.get('alphaThresh',110)))*255
        # Recover dark tyres and slim open-wheel wings that u2net can drop on light blueprint paper.
        bg_dist=np.linalg.norm(rgb.astype(np.float32)-np.array(bg,np.float32),axis=2)
        solid=np.uint8(bg_dist>float(config.get('bgDist',46)))*255
        k5=cv.getStructuringElement(cv.MORPH_ELLIPSE,(5,5))
        solid=cv.morphologyEx(solid,cv.MORPH_OPEN,k5)
        mask=cv.bitwise_or(mask,solid)
        kernel=cv.getStructuringElement(cv.MORPH_ELLIPSE,(3,3))
        mask=cv.morphologyEx(mask,cv.MORPH_CLOSE,kernel,iterations=2)
    else:
        # Remove thin drafting rules before selecting the connected silhouette.
        mask=np.uint8(rgb.min(axis=2)<int(config.get('threshold',166)))*255
        kernel=cv.getStructuringElement(cv.MORPH_ELLIPSE,(5,5))
        mask=cv.morphologyEx(mask,cv.MORPH_OPEN,kernel)
        mask=cv.morphologyEx(mask,cv.MORPH_CLOSE,kernel,iterations=2)
    contours,_=cv.findContours(mask,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
    contour=max(contours,key=cv.contourArea)
    max_a=cv.contourArea(contour)
    if max_a<mask.size*min_area:raise ValueError(tag+' incomplete')
    keep=[c for c in contours if cv.contourArea(c)>=max_a*0.015] if u2net_sess is not None else [contour]
    if u2net_sess is not None:
        # Drop small disconnected labels/divider bars that touch the crop edge.
        H_m,W_m=mask.shape[:2]
        def touches(c):
            x0,y0,cw,ch=cv.boundingRect(c)
            return x0<=1 or y0<=1 or x0+cw>=W_m-1 or y0+ch>=H_m-1
        keep=[c for c in keep if c is contour or not touches(c)]
    mask[:]=0
    cv.drawContours(mask,keep,-1,255,-1)
    bx,by,bw,bh=cv.boundingRect(mask)
    if min(bx,by,mask.shape[1]-bx-bw,mask.shape[0]-by-bh)<2:
        raise ValueError(f'{tag} touches crop boundary (margins L={bx} T={by} R={mask.shape[1]-bx-bw} B={mask.shape[0]-by-bh}). Expand this view before reconstruction.')
    rgba=cv.cvtColor(rgb,cv.COLOR_BGR2BGRA)
    rgba[:,:,3]=mask
    rgba[mask==0,:3]=255
    if tag=='top' and config.get('topRotate'):
        rot=int(config['topRotate'])
        code={90:cv.ROTATE_90_CLOCKWISE,-90:cv.ROTATE_90_COUNTERCLOCKWISE,270:cv.ROTATE_90_COUNTERCLOCKWISE,180:cv.ROTATE_180}[rot]
        rgba=cv.rotate(rgba,code)
        mask=rgba[:,:,3]
    out=dest/f'cut{i}.png'
    if not cv.imwrite(str(out),rgba):raise IOError(out)
    (dest/f'{tag}_fsheet.png').write_bytes(out.read_bytes())
    tiles.append(cv.resize(rgba[:,:,:3],(460,round(460*mask.shape[0]/mask.shape[1]))))
cv.imwrite(str(folder/'review.png'),np.vstack(tiles))
manifest.write_text(json.dumps(dict(sheetKey=digest,cutouts=True,source=path.name,views=config['views'],status='reference only, geometry review pending'),indent=2))
