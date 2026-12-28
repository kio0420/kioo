import json, sys
CAPS=["hold","assault","indirect","anti_armor","air_def","recon","engineer","sustain","command"]
# --- components (basis: game) ---
C={
 "g-bn-hq":   dict(name="營部連",p=60,inf=False,crew=0,lv=dict(hold=1,recon=1,sustain=2,command=5),cons=dict(fuel=1,ammo=0,maint=1),load=0,exp=0.3),
 "g-mech-coy":dict(name="機步連",p=120,inf=True,crew=30,lv=dict(hold=4,assault=5,anti_armor=2,air_def=1,recon=1,engineer=1,sustain=1,command=1),cons=dict(fuel=3,ammo=3,maint=3),load=1,exp=1.0),
 "g-lt-coy":  dict(name="輕步兵連",p=130,inf=True,crew=8,lv=dict(hold=5,assault=3,indirect=1,anti_armor=1,recon=1,engineer=1,sustain=1,command=1),cons=dict(fuel=1,ammo=3,maint=1),load=1,exp=1.0),
 "g-tank-coy":dict(name="戰車連",p=60,inf=False,crew=0,lv=dict(hold=2,assault=5,anti_armor=5,sustain=1,command=1),cons=dict(fuel=5,ammo=4,maint=5),load=2,exp=0.8),
 "g-fires-coy":dict(name="火力連",p=80,inf=False,crew=0,lv=dict(hold=1,indirect=5,recon=1,sustain=1,command=1),cons=dict(fuel=2,ammo=5,maint=2),load=2,exp=0.4),
 "g-at-plt":  dict(name="反裝甲排",p=30,inf=False,crew=0,lv=dict(hold=2,anti_armor=5,sustain=1,command=1),cons=dict(fuel=2,ammo=3,maint=2),load=1,exp=0.8),
 "g-ad-plt":  dict(name="防空反無人機排",p=30,inf=False,crew=0,lv=dict(hold=1,air_def=5,recon=2,sustain=2,command=1),cons=dict(fuel=2,ammo=3,maint=3),load=2,exp=0.5),
 "g-rec-plt": dict(name="偵察排",p=30,inf=False,crew=0,lv=dict(hold=1,recon=5,sustain=1,command=1),cons=dict(fuel=2,ammo=1,maint=2),load=1,exp=0.7),
 "g-eng-plt": dict(name="工兵排",p=30,inf=False,crew=0,lv=dict(hold=2,assault=2,engineer=5,sustain=1,command=1),cons=dict(fuel=2,ammo=2,maint=2),load=1,exp=0.7),
 "g-log-coy": dict(name="後勤連",p=80,inf=False,crew=0,lv=dict(hold=1,engineer=1,sustain=5,command=1),cons=dict(fuel=2,ammo=0,maint=1),load=1,exp=0.2,extra=dict(fuel=300,ammo=300,maint=150)),
}
FORMS={
 "甲":{"g-bn-hq":1,"g-mech-coy":2,"g-tank-coy":1,"g-fires-coy":1,"g-at-plt":1,"g-ad-plt":1,"g-rec-plt":1,"g-eng-plt":1,"g-log-coy":1},
 "乙":{"g-bn-hq":1,"g-mech-coy":2,"g-lt-coy":2,"g-log-coy":1},
}
P=json.load(open(sys.argv[1])) if len(sys.argv)>1 else {}
def g(k,d): return P.get(k,d)
# --- scenario: 城鎮固守 draft ---
PH=[(0,12),(12,24),(24,48),(48,72)]
def ph(t):
  for i,(a,b) in enumerate(PH):
    if a<=t<b: return i
SC=dict(
 minlv=dict(hold=2,assault=2,indirect=2,anti_armor=2,air_def=2,recon=2,engineer=1,sustain=2,command=3),
 dem=dict(hold=[6,9,13,11],assault=[0,1,3,2],indirect=[1,3,4,3],anti_armor=[1,3,5,3],air_def=[0.5,1,1.5,1.5],
          recon=[2,2,1.5,1.5],engineer=[3,2,1,1],sustain=[3,3,3.5,3.5],command=[1,1.2,1.5,1.5]),
 inf_req=[200,240,300,280],
 attr=[0.0005,0.001,0.003,0.002],
 protect=dict(hold=0.4,anti_armor=0.2,indirect=0.15,air_def=0.15,recon=0.1),
 cscale=dict(fuel=0.4,ammo=1.0,maint=0.5),
 resup=lambda t: dict(fuel=4,ammo=8,maint=3) if t<36 else dict(fuel=0,ammo=0,maint=0),
)
K_LOAD=g("k_load",0.1); K_PAIR=g("k_pair",0.03); E_MIN=g("emin",0.3)
THETA=g("theta",0.75); TAU=g("tau",12); FMIN=g("fmin",0.4); SFLOOR=0.2; MULT=g("mult",2.0); CARRY=24
def run(form):
  units=[]
  for cid,n in form.items():
    for k in range(n):
      c=C[cid]; units.append(dict(cid=cid,c=c,p=float(c["p"]),f=0.0,L=1.0))
  types=len([k for k in form if k!="g-bn-hq"])
  pool={x:0.0 for x in ["fuel","ammo","maint"]}
  for u in units:
    for x in pool:
      pool[x]+=u["c"]["cons"][x]*u["c"]["p"]/100*CARRY
      pool[x]+=u["c"].get("extra",{}).get(x,0)*u["c"]["p"]/100
  rows=[]; lostT=0; prev_sh={c:0 for c in CAPS}
  SP=g("spill",{})
  for t in range(72):
    i=ph(t)
    # supply coefficient from pool vs projected need (prev L)
    need={x:sum(u["c"]["cons"][x]*u["p"]/100*(0.3+0.7*u["L"])*SC["cscale"][x] for u in units) for x in pool}
    ratio={x:(1.0 if need[x]<=0 else min(1,pool[x]/need[x])) for x in pool}
    for u in units:
      used=[x for x in pool if u["c"]["cons"][x]>0]
      u["S"]=SFLOOR+(1-SFLOOR)*min([ratio[x] for x in used] or [1])
      u["F"]=1-(1-FMIN)*u["f"]
    dism=sum(max(0,u["p"]-u["c"]["crew"]) for u in units if u["c"]["inf"])
    req=SC["inf_req"][i]; icoef=1 if req==0 else min(1,dism/req)
    raw={}
    for cap in CAPS:
      m=SC["minlv"][cap]; s=0
      for u in units:
        lv=u["c"]["lv"].get(cap,0)
        if lv>=max(1,m): s+=lv*u["p"]/100*u["F"]*u["S"]
      raw[cap]=s
    cmd_dem=SC["dem"]["command"][i]+K_LOAD*sum(u["c"]["load"] for u in units)+K_PAIR*types*(types-1)/2
    E=max(E_MIN,min(1,raw["command"]/cmd_dem)) if cmd_dem>0 else 1
    sup={}; sh={}; dem={}
    for cap in CAPS:
      d=cmd_dem if cap=="command" else SC["dem"][cap][i]
      if cap in SP: d*=1+sum(w*prev_sh[c2] for c2,w in SP[cap].items())
      s=raw[cap]*(icoef if cap in("hold","assault") else 1)*(1 if cap=="command" else E)
      sup[cap]=s; dem[cap]=d; sh[cap]=0 if d<=0 else max(0,1-s/d)
    # loads
    util={cap:(1 if sup[cap]<=0 else min(1,dem[cap]/sup[cap])) for cap in CAPS}
    for u in units:
      m=[util[cap] for cap in CAPS if u["c"]["lv"].get(cap,0)>=max(1,SC["minlv"][cap]) and dem[cap]>0]
      L=max(m or [0.2])
      if u["c"]["inf"] and dism>0: L=max(L,min(1,req/dism))
      u["L"]=L
    # attrition
    M=1+MULT*sum(w*sh[c] for c,w in SC["protect"].items())
    for u in units:
      a=0.3+0.7*u["L"]; loss=u["p"]*SC["attr"][i]*M*u["c"]["exp"]*a
      u["p"]=max(0,u["p"]-loss); lostT+=loss
    # fatigue
    for u in units:
      u["f"]=min(1,max(0,u["f"]+(u["L"]-THETA)/TAU))
    # pools
    for x in pool:
      cons=sum(u["c"]["cons"][x]*u["p"]/100*(0.3+0.7*u["L"])*SC["cscale"][x] for u in units)
      pool[x]=max(0,pool[x]-cons)+SC["resup"](t)[x]*(1-sh["sustain"])
    prev_sh=dict(sh)
    rows.append(dict(t=t,dism=dism,icoef=icoef,E=E,M=M,sup=sup,sh=sh,dem=dem,pool=dict(pool),lost=lostT,
      Finf=min(u["F"] for u in units if u["c"]["inf"]),Fhq=[u["F"] for u in units if u["cid"]=="g-bn-hq"][0],
      Smin=min(u["S"] for u in units)))
  return rows
def domino(rows,th=0.3,k=3):
  for t in range(len(rows)-k+1):
    hit=[c for c in CAPS if all(rows[t+j]["sh"][c]>=th for j in range(k))]
    if hit: return t,sorted(hit,key=lambda c:-rows[t]["sh"][c])
  return None
NAMES=dict(hold="固守",assault="突擊",indirect="間火",anti_armor="反裝",air_def="防空",recon="偵察",engineer="工兵",sustain="持續",command="指揮")
for k,f in FORMS.items():
  r=run(f)
  print("==",k,"total",sum(C[c]["p"]*n for c,n in f.items()),"domino",domino(r))
  for t in [0,11,23,35,47,59,71]:
    x=r[t]
    print(f"h{t+1:>2} dism{x['dism']:5.0f} inf{x['icoef']:.2f} E{x['E']:.2f} M{x['M']:.2f} Finf{x['Finf']:.2f} Fhq{x['Fhq']:.2f} Smin{x['Smin']:.2f} lost{x['lost']:4.0f} pool "+" ".join(f"{v:.0f}" for v in x['pool'].values()))
    print("    "+" ".join(f"{NAMES[c]}{x['sup'][c]:.1f}/{x['dem'][c]:.1f}({x['sh'][c]:.2f})" for c in CAPS))
