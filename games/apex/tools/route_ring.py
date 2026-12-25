import sys,json,math,numpy as np
sys.path.insert(0,'C:/Users/Kenne/plajah/games/apex/tools')
import plan_tracks as T
from scipy.ndimage import gaussian_filter,gaussian_filter1d
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
r=T.TRACKS[2];P=np.array(json.load(open('C:/Users/Kenne/plajah/games/apex/tools/data/fjordgate_route.json'))['ring'],float)
def rep(P,tag):
    Q=T.closed([tuple(p) for p in P],24);y=T.profile(Q,.11,9);e=np.abs(T.gnd(Q)-y);ev=T.evaluate(Q,y,half=6)
    print(tag,'km',ev['km'],'lap',ev['lap'],'pass',ev['pass'],'slow',ev['slow'],'grade',ev['grade%'],'err p50 p90 max',*(round(float(v)) for v in np.percentile(e,[50,90,100])),'>20m:',round(float((e>20).mean()*100)),'%');return Q,y
Q,y=rep(P,'start')
C=16
for it in range(3):
    x0,z0=Q.min(0)-250;nx,nz=((Q.max(0)-Q.min(0)+500)/C).astype(int);zz,xx=np.mgrid[0:nz,0:nx];XY=np.c_[xx.ravel()*C+x0,zz.ravel()*C+z0]
    tr=cKDTree(Q);d,j=tr.query(XY);G=T.gnd(XY);G=gaussian_filter(G.reshape(nz,nx),.9).ravel()
    pen=1+(np.abs(G-y[j])/9)**2+(d/150)**4;ok=d<230
    I=np.arange(nx*nz).reshape(nz,nx);R,CC,W=[],[],[]
    for dx,dz in [(a,b) for a in range(-3,4) for b in range(-3,4) if (a or b) and math.gcd(a,b)==1]:
        a=I[max(0,-dz):nz-max(0,dz),max(0,-dx):nx-max(0,dx)].ravel();b=I[max(0,dz):nz-max(0,-dz),max(0,dx):nx-max(0,-dx)].ravel();m=ok[a]&ok[b]
        a,b=a[m],b[m];L=C*math.hypot(dx,dz);R.append(a);CC.append(b);W.append(L*(pen[a]+pen[b])/2)
    M=coo_matrix((np.concatenate(W),(np.concatenate(R),np.concatenate(CC))),shape=(nx*nz,)*2).tocsr()
    # anchors every ~700 m, each at the cheapest cell near the line, shifted every pass
    n=len(Q);k=max(8,n//170);an=[]
    for q in range(k):
        c=Q[int((q+.37*it)*n/k)%n];near=np.where(np.hypot(*(XY-c).T)<60)[0];an.append(near[pen[near].argmin()])
    PIN=[(-2480,-10480),(-3500,-10250),(-4230,-10700),(-5180,-10720),(-5330,-10920),(-5210,-11150),(-4300,-11480),(-3700,-11620),(-3150,-11570),(-2350,-11985),(-1450,-11690),(-1590,-11200)]
    pt=[int(np.hypot(*(Q-np.array(p)).T).argmin()) for p in PIN];al=[(int((q+.37*it)*n/k)%n,an[q]) for q in range(k)]
    al=[(i,c) for i,c in al if min(min(abs(i-j),n-abs(i-j)) for j in pt)>75]+[(i,int(np.hypot(*(XY-np.array(p)).T).argmin())) for i,p in zip(pt,PIN)]
    al.sort();an=[c for _,c in al];k=len(an)
    D,pr=dijkstra(M,indices=an,return_predecessors=True);path=[]
    for q in range(k):
        b=an[(q+1)%k];p=[b]
        while p[-1]!=an[q]:p.append(pr[q][p[-1]])
        path+=p[::-1][:-1]
    N,_=T.resample(XY[path],8);N=gaussian_filter1d(N,5.5,axis=0,mode='wrap');P=N[::7]
    a=int(np.hypot(*(P-np.array([-2480,-10480])).T).argmin());P=np.roll(P,-a,0)
    if (P[2]-P[0])[0]>0:P=P[::-1]
    Q,y=rep(P,'pass %d'%it)
    json.dump([[round(float(v)) for v in p] for p in P],open(f'ring{it}.json','w'))
import terr
terr.draw('s_mtnw',-5900,-12700,-900,-9700,.28,lines=[(Q,(0,0,230))],step=20,big=100)
