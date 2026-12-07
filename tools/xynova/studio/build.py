"""Run with numpy, scipy, trimesh and python-fcl. Generate studio overlays and clips."""
from rig import OUT, Rig, write
from geometry import export_meshes, hardware, prop_parts, tint
from clips import make_clips

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for model in ("flex2","prima1","synca"):
        rig=Rig(model)
        data=dict(model=model,side="right",units="metres, radians, seconds",coordinateSystem="glTF Y-up",
                  interpolation="smoothstep",clips=make_clips(rig))
        if model!="synca":
            pieces,explode=hardware(rig)
            export_meshes(OUT/(model+"-layers.glb"),{n:m for n,(m,_) in pieces.items()})
            data.update(layers=model+"-layers.glb",nodes={n:v for n,(_,v) in pieces.items()},explode=explode)
        if model=="flex2":
            data["illustrativeSensors"]=[
                dict(parent="Wrist_Camera_Link",kind="camera",forward=[0,1,0],up=[0,0,-1]),
                dict(parent="Proximity_Sensor_Link",kind="ToF",forward=[0,1,0],up=[0,0,-1],grid=[8,8])]
        write(OUT/(model+".json"),data)
        for clip in data["clips"].values():
            if "prop" in clip:
                n=clip["prop"]
                color=[224,213,194,255] if n=="grasp_egg" else [184,150,118,255] if n=="reach_grasp_place" else [192,192,187,255]
                export_meshes(OUT/(n+".glb"),{n+"_"+str(i):tint(m,color,.03 if n in ("grasp_egg","reach_grasp_place") else .42,.45) for i,m in enumerate(prop_parts(n))})
