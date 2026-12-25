import sys,io,contextlib,runpy
sys.argv=["sim.py",sys.argv[1]]
with contextlib.redirect_stdout(io.StringIO()): m=runpy.run_path("sim.py")
CAPS=m["CAPS"]; N=m["NAMES"]; T=[0,11,23,35,47,59,71]
for k,f in m["FORMS"].items():
  r=m["run"](f)
  print(f"\n#### {k}營：狀態\n")
  print("| 小時 | 可下車步兵 | 步兵係數 | 指揮效率 E | 步兵疲勞 F | 營部疲勞 F | 補給 S 最低 | 累計損失 | 彈藥存量 |\n|---|---|---|---|---|---|---|---|---|")
  for t in T:
    x=r[t]; print(f"| {t+1} | {x['dism']:.0f} | {x['icoef']:.2f} | {x['E']:.2f} | {x['Finf']:.2f} | {x['Fhq']:.2f} | {x['Smin']:.2f} | {x['lost']:.0f} | {x['pool']['ammo']:.0f} |")
  print(f"\n#### {k}營：供給 / 需求（短缺度）\n")
  print("| 小時 | "+" | ".join(N[c] for c in CAPS)+" |\n|"+"---|"*10)
  for t in T:
    x=r[t]; print(f"| {t+1} | "+" | ".join(f"{x['sup'][c]:.1f}/{x['dem'][c]:.1f} ({x['sh'][c]:.0%})" for c in CAPS)+" |")
