"""Author full independent-joint keys. Derive mimic in the existing controller."""
import numpy as np
from scipy.optimize import least_squares
from rig import FINGERS

def make_clips(rig):
    model = rig.model
    p = rig.prefix
    zero = rig.config["presets"]["neutral"]
    limits = {j["name"]: j["limit"] for j in rig.joints if "limit" in j}
    def pose(curls=(0,0,0,0,0), **changes):
        q = zero.copy()
        for finger, curl in zip(FINGERS, curls):
            for name in q:
                short = name.removeprefix(p)
                folds = ("531" if finger == "TH" else "421") if model == "prima1" else ("4321" if finger == "TH" else "32")
                if short.startswith(finger) and short[-1] in folds:
                    q[name] = round(curl * limits[name]["upper"], 6)
        q.update({p+k:v for k,v in changes.items()})
        return q
    def pinch(other):
        q = pose((.7,.55,other,other,other))
        names = [n for n in q if n.startswith(("TH","FF"))]
        def objective(x):
            w = rig.fk(q | dict(zip(names,x)))
            # Contact points on the distal pads, offset from the URDF tip frames.
            a = w["TH1_Link"] @ [.021,.005,0,1]
            b = w["FF1_Link"] @ [.022,.004,0,1]
            return ((a-b)[:3]*100).tolist()+list(.055*(x-[q[n] for n in names]))
        x = least_squares(objective,[q[n] for n in names],bounds=([limits[n]["lower"] for n in names],[limits[n]["upper"] for n in names])).x
        return q | {n:round(float(v),6) for n,v in zip(names,x)}
    fist = pose((.80,.88,.90,.93,.95))
    hook = pose((.40,.82,.84,.85,.86))
    for finger in FINGERS[1:]:
        hook[p+finger+("4" if model=="prima1" else "3")] = .43
    egg = pose((.79,.50,.54,.57,.62))
    power = pose((.81,.72,.74,.77,.79))
    palm = pose((.34,.17,.18,.20,.23), WR1=.80) if model=="flex2" else zero
    result = {}
    def clip(name, keys, **attrs):
        result[name] = dict(keys=[dict(t=t,q=q) for t,q in keys], **attrs)
    if model == "flex2":
        keys=[(0,fist)]
        for i,f in enumerate(reversed(FINGERS)):
            current = keys[-1][1] | {n:0 for n in zero if n.startswith(f)}
            keys.append((round(.5+i*.51,2),current))
        clip("open_sequence",keys+[(3,zero)])
        poses=[fist,pinch(.70),pinch(.14),pose((.8,.78,.56,.58,.64))]
        keys=[]
        for i,q in enumerate(poses):
            t=round(i*1.45,2)
            keys.extend([(t,q),(t+1,q)])
        clip("gestures",keys)
        for n,q in [("grasp_power",power),("grasp_hook",hook),("grasp_palm_up",palm),("grasp_egg",egg)]:
            clip(n,[(0,zero),(1.35,q),(2.5,q)], prop=n)
        clip("tendon_drive",[(0,zero),(1.6,power),(2.2,power),(3.8,zero)])
    if model == "prima1":
        clip("fast_fist",[(0,zero),(.1,fist)],previewRate=.1)
        clip("fingertip_yield",[(0,zero),(.45,zero),(.85,pose(FF4=-.13,FF2=-.15)),(1.15,pose(FF4=-.13,FF2=-.15)),(1.72,zero)],prop="fingertip_yield")
        clip("lift_heavy",[(0,zero),(1.2,hook),(2.6,hook)],prop="lift_heavy")
    if model != "synca":
        a=pose((.10,.06,.08,.10,.13))
        b=pose((.105,.071,.094,.109,.135))
        clip("idle_breath",[(0,a),(2.15,b),(4.3,a)],loop=True)
    else:
        def arm(q, angles):
            return q | {f"R_joint{i}":v for i,v in enumerate(angles,1)}
        pick=[-.60,-1.12,.15,.57,.2]
        high=[-.08,-.82,.12,.69,.13]
        place=[.55,-1.12,.15,.57,.20]
        def approach(angles):
            from scipy.spatial.transform import Rotation
            at=arm(zero,angles)
            palm=rig.fk(at)[rig.palm]
            target=palm[:3,3]+palm[:3,2]*.085
            names=[f"R_joint{i}" for i in range(1,6)]+["R_WR1","R_WR2"]
            def residual(x):
                m=rig.fk(at | dict(zip(names,x)))[rig.palm]
                rot=Rotation.from_matrix(palm[:3,:3].T@m[:3,:3]).as_rotvec()
                return [*((m[:3,3]-target)*10),*rot,*((x-[at[n] for n in names])*.025)]
            x=least_squares(residual,[at[n] for n in names],bounds=([limits[n]["lower"] for n in names],[limits[n]["upper"] for n in names])).x
            return at | dict(zip(names,x))
        keys=[(0,approach(pick)),(1.2,arm(zero,pick)),(1.9,arm(egg,pick)),(2.7,arm(egg,high)),(3.7,arm(egg,place)),(4.4,arm(zero,place)),(5.4,approach(place))]
        clip("reach_grasp_place",keys,prop="reach_grasp_place",attachAt=1.2,releaseAt=3.7)
        keys=[]
        for i in range(17):
            a=2*np.pi*i/16
            keys.append((i*.38,arm(zero,[.68*np.cos(a),-.75+.32*np.sin(a),.20*np.sin(a),1.12+.18*np.sin(a),.23*np.cos(a)])))
        clip("workspace_sweep",keys,loop=True,interpolation="periodicHermite")
    return result
