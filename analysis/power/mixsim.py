import numpy as np
from scipy.optimize import minimize
from scipy.special import i0e
from scipy import stats
import os; rng = np.random.default_rng(int(os.environ.get("SEED","2026")))

def wrap(x): return (x + np.pi) % (2*np.pi) - np.pi
def vm_pdf(x, k): return np.exp(k*(np.cos(x)-1)) / (2*np.pi*i0e(k))

def fit_bays(err, nt_err):
    # err: (T,) response - target; nt_err: (T,3) response - nontarget
    def nll(p):
        k = np.exp(p[0]); w = np.exp(np.r_[p[1:], 0.0]); w /= w.sum()  # pT,pNT,pU
        L = w[0]*vm_pdf(err,k) + w[1]*vm_pdf(nt_err,k).mean(1) + w[2]/(2*np.pi)
        return -np.log(L+1e-300).sum()
    best=None
    for s in ([np.log(8),2.5,0.5],[np.log(3),1.5,1.0],[np.log(20),3.0,0.0]):
        r=minimize(nll,s,method='Nelder-Mead',options={'maxiter':2000,'xatol':1e-4,'fatol':1e-4})
        if best is None or r.fun<best.fun: best=r
    k=np.exp(best.x[0]); w=np.exp(np.r_[best.x[1:],0]); w/=w.sum()
    return k, w[1], w[2]

D = np.pi/180
def display(scheme, cond):
    a = rng.uniform(-np.pi,np.pi); h = np.zeros(4)
    if scheme=='parijat':
        if cond=='seg':
            h[[0,1]] = a + np.array([-15,15])*D; h[[2,3]] = a+np.pi + np.array([-15,15])*D
        else:
            h[:] = a + np.arange(4)*90*D
    else:
        sep_fixed = 60 if scheme=='fixed' else None
        fam=[]
        for c in (a, a+np.pi):
            if sep_fixed: fam.append(c+np.array([-1,1])*sep_fixed/2*D)
            else:
                while True:
                    x = c + rng.uniform(-45,45,2)*D
                    if abs(x[0]-x[1]) >= 25*D: break
                fam.append(x)
        if cond=='seg': h[[0,1]]=fam[0]; h[[2,3]]=fam[1]
        else: h[[0,2]]=fam[0]; h[[1,3]]=fam[1]
    if rng.random()<.5: h=h[::-1]          # direction
    h = np.roll(h, rng.integers(4))        # rotation over corners
    return wrap(h)

def subject_block(scheme, cond, n, k, pswap, pu, swap_bonus_samefam=0.0):
    errs=[]; nts=[]
    for _ in range(n):
        h=display(scheme,cond); t=rng.integers(4)
        others=[(t+1)%4,(t+3)%4,(t+2)%4]   # adj, adj, diag
        wsp=np.array([.4,.4,.2])           # spatial transposition gradient only
        u=rng.random()
        if u<pu: r=rng.uniform(-np.pi,np.pi)
        elif u<pu+pswap:
            j=rng.choice(others,p=wsp); r=h[j]+rng.vonmises(0,k)
        else: r=h[t]+rng.vonmises(0,k)
        errs.append(wrap(r-h[t])); nts.append(wrap(r-h[others]))
    return np.array(errs), np.array(nts)

def experiment(scheme, n_sub=40, n_trials=80, d_pswap=0.0):
    out=[]
    for s in range(n_sub):
        k=np.clip(rng.normal(10,2.5),4,20); ps=np.clip(rng.normal(.10,.05),0,.3); pu=np.clip(rng.normal(.05,.03),0,.2)
        row=[]
        for cond,dp in (('seg',0.0),('int',d_pswap)):
            e,nt=subject_block(scheme,cond,n_trials,k,ps+dp,pu)
            row.append(fit_bays(e,nt))
        out.append(np.array(row).ravel())  # kS,pntS,puS,kI,pntI,puI
    return np.array(out)

if __name__=='__main__':
    import sys, json
    mode=sys.argv[1]
    res={}
    if mode=='null':
        for scheme in ('parijat','protocol','fixed'):
            reps=int(sys.argv[2]); sig=0; dp=[]; dk=[]; mk=[]; mp=[]
            for r in range(reps):
                X=experiment(scheme)
                d=X[:,4]-X[:,1]; dp.append(d.mean()); dk.append((X[:,3]-X[:,0]).mean())
                mp.append((X[:,1].mean(),X[:,4].mean())); mk.append((np.median(X[:,0]),np.median(X[:,3])))
                if stats.ttest_rel(X[:,4],X[:,1]).pvalue<.05 and d.mean()>0: sig+=1
            res[scheme]=dict(mean_pNT_seg=float(np.mean([m[0] for m in mp])),mean_pNT_int=float(np.mean([m[1] for m in mp])),
                             med_k_seg=float(np.mean([m[0] for m in mk])),med_k_int=float(np.mean([m[1] for m in mk])),
                             false_pos_rate=sig/reps)
    elif mode=='power':
        for nt in (80,120):
            reps=int(sys.argv[2]); sig=0
            for r in range(reps):
                X=experiment('fixed',n_trials=nt,d_pswap=0.05)
                if stats.ttest_rel(X[:,4],X[:,1]).pvalue<.05: sig+=1
            res[f'trials{nt}']=sig/reps
    print(json.dumps(res,indent=1))
