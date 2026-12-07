"""Check the shipped appearance over the accepted clips, without refitting a grasp."""
import json
from functools import lru_cache
import numpy as np
import trimesh as tm
import fcl
from rig import BASIS, OUT, ROOT, Rig, write
from contact import sample, convex, load_geometry
from cover_pose import Cover

def times(clip):
    end=clip['keys'][-1]['t']
    return np.unique(np.r_[np.arange(int(np.ceil(end*60)))/60,end,[k['t'] for k in clip['keys']]])

def pose_at(clip,t):
    pose=sample(clip,t)
    if clip.get('interpolation')!='periodicHermite':return pose
    keys=clip['keys'];last=len(keys)-1
    i=next((i for i in range(1,len(keys)) if t<=keys[i]['t']),last)
    a,b=keys[i-1:i+1]
    u=np.clip((t-a['t'])/(b['t']-a['t']),0,1)
    for n in pose:
        pose[n]+=.5*u*(1-u)*((1-u)*(b['q'][n]-keys[(i-2)%last]['q'][n])-u*(keys[(i+1)%last]['q'][n]-a['q'][n]))
    return pose

def wrist_report():
    rig=Rig('flex2');cover=Cover('flex2');piece=cover.pieces[0]
    _,attrs,faces,_,_=piece
    rest=attrs['POSITION']
    shell=tm.Trimesh(rest,faces)
    assert shell.is_watertight and shell.is_winding_consistent
    # Use a horizontal ray. All triangles that might cross a wrist probe
    # are included, even when the distal end flexes back towards the wrist.
    joint=rig.visuals['WR1_Link'].convex_hull.vertices
    neutral=rig.config['presets']['neutral']
    hem=np.flatnonzero(rest[:,1]<.153)
    assert np.all(attrs['WEIGHTS_0'][hem,0]==1) and np.all(attrs['JOINTS_0'][hem,0]==0)
    forearm=next(p for p in cover.pieces if p[0]=='forearm_casing')
    housing=tm.Trimesh(forearm[1]['POSITION'],forearm[2])
    assert housing.contains(rest[hem]).all()
    distal=rig.visuals['WR2_Link'].vertices
    distal=distal[distal[:,0]<.021]
    distal=tm.convex.convex_hull(distal).vertices
    @lru_cache(64)
    def check(values):
        w=rig.fk(dict(zip(neutral,values)))
        v=cover.pose(piece,w,cover.palette(w))
        probe=np.vstack((tm.transform_points(joint,BASIS@w['WR1_Link']),tm.transform_points(distal,BASIS@w['WR2_Link'])))
        # One ray through each vertex of the internal wrist's convex enclosure.
        mesh=tm.Trimesh(v,faces,process=False)
        hits,rays,_=mesh.ray.intersects_location(probe,np.tile([1,.001,.0007],(len(probe),1)),multiple_hits=True)
        counts=np.bincount(rays,minlength=len(probe))
        return int((counts%2==0).sum())
    results={}
    for model,clipname in [('flex2','gestures'),('synca','workspace_sweep')]:
        prefix='R_' if model=='synca' else ''
        clip=json.loads((OUT/(model+'.json')).read_text())['clips'][clipname]
        sequence=times(clip)
        bad=sum(check(tuple(q[prefix+n] for n in neutral)) for q in (pose_at(clip,t) for t in sequence))
        results[clipname]=dict(frames=len(sequence),exposedProbeSamples=bad)
    bad=sum(check(tuple((neutral|dict(WR1=a,WR2=b)).values())) for a in np.linspace(-1.22,.87,25) for b in np.linspace(-.7,.7,21))
    results.update(jointLimitGrid=dict(poses=525,exposedProbeSamples=bad),internalHullVertices=len(joint),palmWristSupportVertices=len(distal),
                   weldedWatertight=True,hemVerticesInsideHousing=len(hem))
    return results

def visible_contacts(model):
    rig=Rig(model);cover=Cover(model)
    data=json.loads((OUT/(model+'.json')).read_text());result={}
    for name,c in data['clips'].items():
        if 'prop' not in c:continue
        props=[]
        for geo in load_geometry(OUT/(name+'.glb')).values():
            geo.apply_transform(BASIS)
            props.append((geo.bounds,fcl.CollisionObject(convex(geo))))
        ts=times(c);hit_frames=0;example=None
        for t in ts:
            w=rig.fk(pose_at(c,t));pal=cover.palette(w)
            at=np.clip(t,c.get('attachAt',0),c.get('releaseAt',ts[-1]))
            anchor=w if at==t else rig.fk(pose_at(c,at))
            to_prop=np.linalg.inv(BASIS@anchor[c['placement']['parent']]@BASIS.T)
            assert c['placement']['rotation']==[0,0,0,1]
            to_prop[:3,3]-=c['placement']['translation']
            collisions=[]
            for piece in cover.pieces:
                v=tm.transform_points(cover.pose(piece,w,pal),to_prop)
                box=np.array([v.min(0),v.max(0)])
                for bounds,obj in props:
                    if np.any(box[1]<bounds[0]) or np.any(box[0]>bounds[1]):continue
                    tri=v[piece[2]]
                    relevant=np.all((tri.max(1)>=bounds[0])&(tri.min(1)<=bounds[1]),axis=1)
                    f=piece[2][relevant]
                    if not len(f):continue
                    used,idx=np.unique(f,return_inverse=True)
                    bvh=fcl.BVHModel();bvh.beginModel(len(f),len(used))
                    bvh.addSubModel(v[used],idx.reshape(-1,3));bvh.endModel()
                    if fcl.collide(obj,fcl.CollisionObject(bvh),fcl.CollisionRequest(),fcl.CollisionResult()):
                        collisions.append(piece[0])
            if collisions:
                hit_frames+=1
                if example is None:example=[round(float(t),4),collisions]
        result[name]=dict(frames=len(ts),intersectingFrames=hit_frames,firstIntersection=example)
        print(model,name,result[name],flush=True)
    return result

if __name__=='__main__':
    import sys
    mode=sys.argv[1]
    result=wrist_report() if mode=='wrist' else visible_contacts(mode)
    print(result)
    if mode=='wrist':assert all(r['exposedProbeSamples']==0 for r in result.values() if isinstance(r,dict))
    else:assert all(r['intersectingFrames']==0 for r in result.values())
    write(ROOT/'docs/xynova'/('cover-'+mode+'-validation.json'),result)
