"""Builds assets/sounds.json from CC0 field recordings. Needs numpy and ffmpeg.

Usage: python3 tools/build-sounds.py <folder>
The folder holds 44.1 kHz mono WAVs named by Freesound id:
  851632 QUAD ride (monosfera), 510231 Yamaha Tenere 250 (Singular_Estudio),
  148868 CRM 250 two-stroke onboard (martian), 869327 Harley RoadKing (valeriocn),
  829454 Millerntor stadium crowd (itmightgetloud)

Each engine loop is rebuilt from single combustion cycles cut out of the recording and laid
back down at the target rev rate around a circular buffer, so it has real timbre and no seam.
"""
import json,subprocess,base64,sys,os
import numpy as np,wave
SRC=sys.argv[1]
SR=44100;D=8;sr=SR/D
def load(k):
    w=wave.open(os.path.join(SRC,k+'.wav'));return np.frombuffer(w.readframes(w.getnframes()),'<i2').astype(np.float32)/32768
def track(x,lo=9,hi=130,win=.32,hop=.02,oct=.02,jump=1.6):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/SR)
    X=X*(f>25)*(1/(1+(f/1800)**8));y=np.fft.irfft(X,len(x))[::D].astype(np.float32)
    n=int(win*sr);h=hop*sr;N=int((len(y)-n)/h);nf=4*n
    lags=np.geomspace(sr/hi,sr/lo,260);C=np.zeros((N,len(lags)));E=np.zeros(N)
    for i in range(N):
        s=y[int(i*h):int(i*h)+n];s=s-s.mean();E[i]=np.sqrt((s**2).mean())
        F=np.fft.rfft(s*np.hanning(n),nf);r=np.fft.irfft(abs(F)**2)[:nf//2];w=np.fft.irfft(abs(np.fft.rfft(np.hanning(n),nf))**2)[:nf//2]
        r=r/(r[0]+1e-12)/np.maximum(w/w[0],.05);C[i]=np.interp(lags,np.arange(len(r)),r)-oct*np.log2(lags/lags[0])
    # viterbi
    L=np.log2(lags);T=jump*abs(L[:,None]-L[None,:])*6;S=C[0].copy();B=np.zeros((N,len(lags)),int)
    for i in range(1,N):
        M=S[None,:]-T;b=M.argmax(1);B[i]=b;S=M[np.arange(len(lags)),b]+C[i]
    p=np.zeros(N,int);p[-1]=S.argmax()
    for i in range(N-1,0,-1):p[i-1]=B[i][p[i]]
    return sr/lags[p],C[np.arange(N),p]+oct*np.log2(lags[p]/lags[0]),E,hop,win
rng=np.random.default_rng(4)
def bp(x,lo,hi):
    X=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/SR);return np.fft.irfft(X/(1+(lo/np.maximum(f,1))**6)/(1+(f/hi)**6),len(x))
def grains(k,a,b):
    x=load(k);pad=int(.4*SR);s0=int(a*SR);s=x[max(0,s0-pad):int(b*SR)+pad].astype(float);s=bp(s,42,13000)
    f,c,_,h,w=track(s,lo=8,hi=125);t=np.arange(len(f))*h+w/2
    env=np.convolve(abs(s),np.ones(90)/90,'same');P=SR/np.interp(pad/SR,t,f);i=pad+int(np.argmax(env[pad:pad+int(P)]));G=[];tpl=None
    while i<len(s)-pad:
        P=SR/np.interp(i/SR,t,f);R=int(P*.12);A=int(P*.7);B=int(P*1.3)
        if tpl is not None:
            best=max(range(-R,R+1,3),key=lambda d:float(np.dot(s[i+d-200:i+d+500],tpl)));i+=best
        q=s[i-200:i+500];q=q/(np.linalg.norm(q)+1e-9);tpl=q if tpl is None else .7*tpl+.3*q
        g=s[i-A:i+B]*np.hanning(A+B);G.append((g,A,P));i+=int(P)
    print(k,a,b,'grains',len(G),'P Hz %.0f-%.0f'%(SR/max(g[2] for g in G),SR/min(g[2] for g in G)),'conf %.2f'%c.mean());return G
def eq(y,L,tone,cut):
    F=np.maximum(np.fft.rfftfreq(L,1/SR),1);Y=np.fft.rfft(y)/(1+(F/cut)**4)/np.sqrt(1+((95 if tone>1 else 105)/F)**4);sh=lambda Z,a,b:(abs(Z[(F>=a)&(F<b)])**2).sum()/(abs(Z)**2).sum()
    lo,hi=0,1.4
    for _ in range(12):
        m=(lo+hi)/2;Z=Y*np.clip(F/220,.6,6)**m;lo,hi=(m,hi) if sh(Z,600,2500)<.32 and sh(Z,150,600)>.36 else (lo,m)
    Z=Y*np.clip(F/220,.6,6)**lo;t=.11 if cut>5000 else .05;h=sh(Z,2500,2e4)
    if h>t:Z=Z*np.where(F>2500,np.sqrt(t/h),1)*np.where((F>1800)&(F<=2500),.8,1)
    if sh(Z,0,150)>.3:Z=Z*np.where(F<150,np.sqrt(.3/sh(Z,0,150)),1)
    return np.fft.irfft(Z,L)
def loop(G,f,tone,cut):
    K=max(14,int(round(1.25*f)));L=int(round(K*SR/f));y=np.zeros(L);j=int(rng.integers(len(G)));d=1
    rms=np.median([np.sqrt((g[0]**2).mean()) for g in G])
    for k in range(K):
        g,A,P=G[j];j+=d
        if j<0 or j>=len(G):d=-d;j+=2*d;j=min(max(j,0),len(G)-1)
        s=tone*max(.8,(f*P/SR))**.28;n=int(len(g)/s);h=np.interp(np.arange(n)*s,np.arange(len(g)),g)*(rms/(np.sqrt((g**2).mean())+1e-9))**.7
        at=int(round((k+rng.normal(0,.006))*L/K-A/s));np.add.at(y,(at+np.arange(n))%L,h)
    y=eq(y,L,tone,cut);y/=np.sqrt((y**2).mean());y=np.tanh(y*.3)/1.0;return y*.24/np.sqrt((y**2).mean())
BANDS=[.16,.3,.48,.7,.96]
src={'quad':dict(on=[('851632',.3,2.1),('851632',7.1,11.4),('851632',17.5,20.2)],off=[('851632',7.1,11.4)]),
 'thumper':dict(on=[('510231',22,24.6),('510231',25.8,27.8),('510231',32,33.7)],off=[('510231',22,24.6)]),
 'two':dict(on=[('148868',24.8,26.1),('148868',5.1,6.9),('148868',7.5,8.1)],off=[('148868',24.8,26.1)]),
 'twin':dict(on=[('869327',9.8,12),('869327',24.4,26.1),('869327',29,30.4)],off=[('869327',9.8,12)])}
eng={'vandal':('quad',1500,10200,1.12,120),'kestrel':('two',1700,11000,1.05,60),'marauder':('thumper',1250,8200,.92,120),'bulwark':('twin',1100,7600,1,120)}
cache={};out=[];meta=[];pos=0;M=int(.12*SR)
def put(name,y,**kw):
    global pos
    y2=np.concatenate([y[-M:],y,y[:M]]) if y.ndim==1 else np.concatenate([y[-M:],y,y[:M]]);out.append(y2);meta.append(dict(n=name,at=round((pos+M//2)/SR,5),len=round(len(y)/SR,6),**kw));pos+=len(y2)
for id,(s,idle,red,tone,div) in eng.items():
    for bi,b in enumerate(BANDS):
        rpm=max(idle,b*red)
        for load_,key in ((1,'on'),(0,'off')):
            L=src[s][key];q=L[min(len(L)-1,[0,1,1,2,2][bi])] if (s,bi)!=('quad',0) else ('510231',22,24.6)
            if q not in cache:cache[q]=grains(*q)
            y=loop(cache[q],rpm/div,tone,8500 if load_ else 3600);put(id,y,rpm=round(rpm),load=load_)
            f,c,_,_,_=track(np.tile(y,2)[:int(1.5*SR)],lo=8,hi=200);S=abs(np.fft.rfft(y))**2;F=np.fft.rfftfreq(len(y),1/SR);e=[S[(F>=a)&(F<z)].sum()/S.sum() for a,z in((0,150),(150,600),(600,2500),(2500,20000))]
            print(id,round(rpm),load_,'want %.0f got %.0f/%.2f'%(rpm/div,np.median(f),c.mean()),'peak %.2f'%abs(y).max(),'bands',' '.join('%2d'%(100*v) for v in e))
# crowd: loop with an equal-power crossfade, and a cheer swell
def seg(k,a,b):return load(k)[int(a*SR):int(b*SR)].astype(float)
x=load('829454').astype(float);x=bp(x,120,9000);e=np.sqrt(np.convolve(x**2,np.ones(SR)/SR,'same'))[::SR//2];print('crowd env',' '.join('%d'%(v*1000) for v in e))

def lp(a,b,xf):
    q=x[int(a*SR):int((b+xf)*SR)].copy();n=int((b-a)*SR);k=int(xf*SR);w=np.sqrt(np.linspace(0,1,k));q[:k]=q[:k]*w+q[n:n+k]*w[::-1];return q[:n]
def nm(y,r):y=y/np.sqrt((y**2).mean())*r;return np.tanh(y*1.1)/1.1
put('crowd',nm(lp(17.6,28.4,1.5),.17))
c=x[int(54.6*SR):int(62*SR)].copy();n=len(c);c*=np.minimum(1,np.arange(n)/(SR*.5))*np.minimum(1,(n-np.arange(n))/(SR*3.2));put('cheer',nm(c,.2))
z=np.concatenate(out);print('sec',len(z)/SR)
w=wave.open(SRC+'/all.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((np.clip(z,-.98,.98)*32767).astype('<i2').tobytes());w.close()
subprocess.run(['ffmpeg','-v','error','-y','-i',SRC+'/all.wav','-ac','1','-ar','32000','-c:a','libmp3lame','-b:a','80k','-write_xing','0',SRC+'/all.mp3'],check=True)
json.dump(dict(loops=meta,mp3=base64.b64encode(open(SRC+'/all.mp3','rb').read()).decode()),open(os.path.join(os.path.dirname(__file__),'../public/assets/sounds.json'),'w'),separators=(',',':'))
