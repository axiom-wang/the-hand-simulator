"""Fit, then independently replay contacts using enclosing convex hulls and FCL."""
import sys
import json
import fcl
import numpy as np
import trimesh as tm
from scipy.optimize import minimize
from rig import BASIS, OUT, Rig, write

def sample(clip,t):
    keys=clip["keys"]
    i=next((i for i,k in enumerate(keys[1:]) if k["t"]>=t),len(keys)-2)
    a,b=keys[i:i+2]
    u=np.clip((t-a["t"])/(b["t"]-a["t"]),0,1)
    w=u*u*(3-2*u)
    return {n:(1-w)*v+w*b["q"][n] for n,v in a["q"].items()}

def convex(mesh):
    hull=mesh.convex_hull
    faces=np.column_stack([np.full(len(hull.faces),3),hull.faces]).ravel()
    return fcl.Convex(np.ascontiguousarray(hull.vertices),len(hull.faces),faces)

def load_geometry(path):
    scene=tm.load_scene(path)
    meshes={}
    for name in scene.graph.nodes_geometry:
        mat,key=scene.graph[name]
        mesh=scene.geometry[key].copy()
        mesh.apply_transform(np.linalg.inv(BASIS)@mat)
        meshes[name]=mesh
    return meshes

def contact_geometry(rig,data):
    parts={l:[m] for l,m in rig.collisions.items()}
    for l,m in rig.visuals.items():
        # Keep isolated thumb STL specks separate from the finger's convex enclosure.
        if l==rig.prefix+"TH1_Link":
            parts.setdefault(l,[]).extend([p for p in m.split(only_watertight=False,repair=False) if p.area>1e-8])
        else:
            parts.setdefault(l,[]).append(m)
    if "layers" in data:
        for n,m in load_geometry(OUT/data["layers"]).items():
            meta=data["nodes"][n]
            if meta["kind"] in ("skin","tactile"):
                parts[meta["parent"]].append(m)
    return {l:convex(tm.util.concatenate(meshes)) for l,meshes in parts.items()}

def frames(rig,shapes,clip,parent,ts):
    pick=clip.get("attachAt",0);place=clip.get("releaseAt",clip["keys"][-1]["t"])
    result=[]
    for t in ts:
        w=rig.fk(sample(clip,t))
        anchor=w[parent] if pick<=t<=place else rig.fk(sample(clip,np.clip(t,pick,place)))[parent]
        inv=np.linalg.inv(anchor)
        objs={}
        for name,shape in shapes.items():
            m=inv@w[name]
            objs[name]=fcl.CollisionObject(shape,fcl.Transform(m[:3,:3],m[:3,3]))
        result.append(objs)
    return result

def distances(hands,props,offset):
    for o in props:
        o.setTranslation(offset)
    rows=[]
    cr=fcl.CollisionRequest(num_max_contacts=1,enable_contact=True)
    dr=fcl.DistanceRequest()
    for hand in hands:
        row={}
        for n,obj in hand.items():
            clearance=1e3
            for prop in props:
                distance=fcl.distance(obj,prop,dr,fcl.DistanceResult())
                if distance <= 0:
                    res=fcl.CollisionResult()
                    fcl.collide(obj,prop,cr,res)
                    distance=-max((c.penetration_depth for c in res.contacts),default=0)
                clearance=min(clearance,distance)
            row[n]=clearance
        rows.append(row)
    return rows

def run(model,fit):
    rig=Rig(model)
    path=OUT/(model+".json");data=json.loads(path.read_text())
    shapes=contact_geometry(rig,data)
    results={}
    for name,clip in data["clips"].items():
        if "prop" not in clip:continue
        parent=rig.palm if name!="fingertip_yield" else "FF1_Link"
        geometry=load_geometry(OUT/(name+".glb"))
        props=[fcl.CollisionObject(convex(m)) for m in geometry.values()]
        target={"grasp_power":[118,3,-34],"grasp_hook":[141,2,-38],"grasp_egg":[117,24,-36],"grasp_palm_up":[95,6,-35],
                "reach_grasp_place":[125,15,-34],"lift_heavy":[39,4,122],"fingertip_yield":[20,12,0]}[name]
        duration=clip["keys"][-1]["t"]
        if fit:
            if name in ("grasp_palm_up","fingertip_yield"):
                subset=frames(rig,shapes,clip,parent,np.linspace(0,duration,13))
                def cost(mm):
                    rows=distances(subset,props,mm*.001)
                    gap=1000*min(min(row.values()) for row in rows)
                    return (gap-.35)**2+.0001*sum((mm-target)**2)
                res=minimize(cost,np.array(target,dtype=float),method="Nelder-Mead",options=dict(maxiter=150))
                offset=res.x*.001
            else:
                # Close each finger to the first intersection with a clearance envelope.
                # Keep the prop between palm and fingers throughout the approach.
                target={"grasp_power":[127,0,-29],"grasp_hook":[148,0,-39],"grasp_egg":[122,18,-34],
                        "reach_grasp_place":[132,14,-35],"lift_heavy":[40,0,132]}[name]
                offset=np.array(target)*.001
                index=2 if model=="synca" else 1
                closed=clip["keys"][index]["q"].copy()
                start=clip["keys"][index-1]["q"]
                for finger in ("TH","FF","MF","RF","LF"):
                    names=[n for n in closed if n.startswith(rig.prefix+finger)]
                    pieces={n:v for n,v in shapes.items() if n.startswith(rig.prefix+finger)}
                    def clearance(fraction):
                        pose=closed | {n:start[n]+fraction*(closed[n]-start[n]) for n in names}
                        w=rig.fk(pose)
                        inv=np.linalg.inv(w[parent])
                        hand={}
                        for n,shape in pieces.items():
                            m=inv@w[n]
                            hand[n]=fcl.CollisionObject(shape,fcl.Transform(m[:3,:3],m[:3,3]))
                        return min(distances([hand],props,offset)[0].values())
                    # Bracket first contact on the path, even when the endpoint clears again.
                    fraction=1.
                    for k in range(1,65):
                        if clearance(k/64)<.00038:
                            lo,hi=(k-1)/64,k/64
                            for _ in range(13):
                                mid=(lo+hi)/2
                                if clearance(mid)<.00038:hi=mid
                                else:lo=mid
                            fraction=lo
                            break
                    for n in names:
                        closed[n]=round(start[n]+fraction*(closed[n]-start[n]),7)
                for key in clip["keys"][index:5 if model=="synca" else None]:
                    key["q"].update({n:v for n,v in closed.items() if n.startswith(tuple(rig.prefix+f for f in ("TH","FF","MF","RF","LF")))})
            print(name,"placement",offset.tolist(),flush=True)
            clip["placement"]=dict(parent=parent,translation=np.round(BASIS[:3,:3]@offset,8).tolist(),rotation=[0,0,0,1])
            write(path,data)
        offset=np.linalg.inv(BASIS)[:3,:3]@clip["placement"]["translation"]
        ts=np.unique(np.r_[np.linspace(0,duration,int(np.ceil(duration*60))+1),[k["t"] for k in clip["keys"]]])
        rows=distances(frames(rig,shapes,clip,parent,ts),props,offset)
        d=min(min(row.values()) for row in rows)
        hold=1.9 if model=="synca" else duration
        row=rows[np.argmin(abs(ts-hold))]
        results[name]=dict(frames=len(ts),maxPenetrationMm=round(max(0,-1000*d),5),closestAtHoldMm=round(1000*min(row.values()),4),closestLink=min(row,key=row.get))
        # Measure clearance at the hold on the original triangle surfaces as well.
        # Hulls above bound penetration conservatively across the moving sequence.
        hold_world=rig.fk(sample(clip,hold))
        inv=np.linalg.inv(hold_world[parent])
        mesh_distances={}
        for link,mesh in rig.collisions.items():
            bvh=fcl.BVHModel()
            bvh.beginModel(len(mesh.faces),len(mesh.vertices))
            bvh.addSubModel(np.asarray(mesh.vertices),np.asarray(mesh.faces))
            bvh.endModel()
            m=inv@hold_world[link]
            obj=fcl.CollisionObject(bvh,fcl.Transform(m[:3,:3],m[:3,3]))
            mesh_distances[link]=min(fcl.distance(obj,prop,fcl.DistanceRequest(),fcl.DistanceResult()) for prop in props)
        near=min(mesh_distances,key=mesh_distances.get)
        results[name].update(closestURDFCollisionAtHoldMm=round(mesh_distances[near]*1000,4),closestURDFLink=near)
        print(name,results[name],flush=True)
    write(OUT/(model+"-contact.json"),results)
    assert all(r["maxPenetrationMm"]<=1 for r in results.values()),results

if __name__=="__main__":
    run(sys.argv[1],"--fit" in sys.argv)
