import numpy as np, json, sys
from scipy.optimize import minimize
from scipy import stats
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import mixsim as M
rng = M.rng
def fit_roles(err, nt):
    # nt columns: adj, adj, diag. params: log k, logits for pT, pAdj(total), pDiag, pU
    def nll(p):
        k=np.exp(p[0]); w=np.exp(np.r_[p[1:],0.]); w/=w.sum()
        L=w[0]*M.vm_pdf(err,k)+w[1]*M.vm_pdf(nt[:,:2],k).mean(1)+w[2]*M.vm_pdf(nt[:,2],k)+w[3]/(2*np.pi)
        return -np.log(L+1e-300).sum()
    best=None
    for s in ([np.log(8),3,1,0.5],[np.log(4),2,0.5,1],[np.log(16),3.5,1.5,0]):
        r=minimize(nll,s,method='Nelder-Mead',options={'maxiter':4000,'xatol':1e-4,'fatol':1e-4})
        if best is None or r.fun<best.fun: best=r
    w=np.exp(np.r_[best.x[1:],0.]); w/=w.sum(); return w[1], w[2]   # pAdj, pDiag

def block(cond, n, k, ps, pu, route):
    e=[]; N=[]
    for _ in range(n):
        h=M.display('fixed',cond); t=rng.integers(4); o=[(t+1)%4,(t+3)%4,(t+2)%4]
        # routing extra: swaps to same-family item (diag in 'int', adjacent in 'seg') -- apply only in int (beta1>=1)
        u=rng.random()
        if u<pu: r=rng.uniform(-np.pi,np.pi)
        elif u<pu+ps: r=h[rng.choice(o,p=[.4,.4,.2])]+rng.vonmises(0,k)
        elif u<pu+ps+(route if cond=='int' else 0): r=h[o[2]]+rng.vonmises(0,k)
        else: r=h[t]+rng.vonmises(0,k)
        e.append(M.wrap(r-h[t])); N.append(M.wrap(r-h[o]))
    return np.array(e), np.array(N)

def exp(n_sub, n_tr, route_mu, route_sd):
    d=[]
    for s in range(n_sub):
        k=np.clip(rng.normal(10,2.5),4,20); ps=np.clip(rng.normal(.10,.05),0,.3); pu=np.clip(rng.normal(.05,.03),0,.2)
        rt=np.clip(rng.normal(route_mu,route_sd),0,.2)
        _,dS=fit_roles(*block('seg',n_tr,k,ps,pu,0)); _,dI=fit_roles(*block('int',n_tr,k,ps,pu,rt))
        d.append(dI-dS)
    d=np.array(d); return d.mean(), stats.ttest_1samp(d,0).pvalue
mode=sys.argv[1]; reps=int(sys.argv[2])
if mode=='null':
    R=[exp(40,96,0,0) for _ in range(reps)]
    print(json.dumps(dict(mean_diff=float(np.mean([r[0] for r in R])), fp_pos=float(np.mean([(r[1]<.05 and r[0]>0) for r in R])), fp_any=float(np.mean([r[1]<.05 for r in R])))))
else:
    n_sub=int(sys.argv[3]); n_tr=int(sys.argv[4]); mu=float(sys.argv[5])
    R=[exp(n_sub,n_tr,mu,.03) for _ in range(reps)]
    print(json.dumps(dict(n_sub=n_sub,n_tr=n_tr,mu=mu,power=float(np.mean([(r[1]<.05 and r[0]>0) for r in R])))))
