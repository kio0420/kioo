import sys, json, runpy, io, contextlib
sys.argv=["sim.py",sys.argv[1]]
with contextlib.redirect_stdout(io.StringIO()):
  m=runpy.run_path("sim.py")
CAPS=m["CAPS"]; N=m["NAMES"]
for k,f in m["FORMS"].items():
  r=m["run"](f)
  score=sum(sum(x["sh"][c] for c in CAPS)/9 for x in r)/72
  d=m["domino"](r); x=r[d[0]]
  print(f"## {k} score={score:.3f} domino h{d[0]+1} {d[1]} icoef={x['icoef']:.2f} E={x['E']:.2f} Finf={x['Finf']:.2f} dism={x['dism']:.0f}")
  print("| 小時 | 可下車步兵 | 步兵係數 | 指揮效率 | 步兵疲勞 | 累計損失 | 彈藥存量 | "+" | ".join(N[c] for c in CAPS)+" |")
  print("|"+"---|"*(7+9))
  for t in [0,11,23,35,47,59,71]:
    x=r[t]
    print(f"| {t+1} | {x['dism']:.0f} | {x['icoef']:.2f} | {x['E']:.2f} | {x['Finf']:.2f} | {x['lost']:.0f} | {x['pool']['ammo']:.0f} | "+" | ".join(f"{x['sup'][c]:.1f}/{x['dem'][c]:.1f} ({x['sh'][c]:.0%})" for c in CAPS)+" |")
  # first hour each cap crosses 0.3
  fh={c:next((x['t']+1 for x in r if x['sh'][c]>=0.3),None) for c in CAPS}
  print("first>=30%:",{N[c]:v for c,v in fh.items()})
