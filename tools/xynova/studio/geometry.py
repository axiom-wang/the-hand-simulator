"""Link-local presentation meshes and neutral props. All dimensions are artwork."""
import numpy as np
import trimesh as tm
from rig import BASIS, FINGERS

def tint(mesh, color, metal=0, rough=.48):
    mesh.visual = tm.visual.TextureVisuals(material=tm.visual.material.PBRMaterial(
        baseColorFactor=color, metallicFactor=metal, roughnessFactor=rough))
    return mesh

def ball(center, radii):
    obj=tm.creation.icosphere(subdivisions=3)
    obj.apply_scale(radii)
    obj.apply_translation(center)
    return obj

def box(center, size):
    obj=tm.creation.box(size)
    obj.apply_translation(center)
    return obj

def rod(a,b,r,sections=24):
    return tm.creation.cylinder(radius=r,segment=[a,b],sections=sections)

def rounded_hull(mesh, thickness):
    hull=mesh.convex_hull
    # Round supporting edges with a small spherical Minkowski dilation.
    cloud=(hull.vertices[:,None,:]+tm.creation.icosphere(subdivisions=1).vertices[None,:,:]*thickness).reshape(-1,3)
    return tm.convex.convex_hull(cloud)

def hardware(rig):
    flex=rig.model=="flex2"
    world=rig.fk(rig.config["presets"]["neutral"])
    pieces={}
    groups=["motor_electronics","joint_module","lead_screw","linear_actuator","motion_board"]
    directions=[[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[1,0,0]]
    def add(name,parent,mesh,kind,color,metal=0,rough=.48,**meta):
        pieces[name]=(tint(mesh,color,metal,rough),dict(parent=parent,kind=kind,**meta))
    shell=[49,50,52,255]; pad=[61,62,64,255]; silver=[185,186,185,255]; orange=[255,90,31,255]
    for parent,mesh in rig.visuals.items():
        short=parent.split("_")[0]
        digit=short[:2] in FINGERS and short[-1:].isdigit()
        palm=parent==rig.palm
        if flex and (digit or palm):
            # The visual thumb STL also contains an isolated 12-face speck well outside
            # the finger. Its official collision surface bounds the actual distal pad.
            surface=rig.collisions[parent] if short=="TH1" else mesh
            cover=rounded_hull(surface,.00048 if digit else .00075)
            add("skin_"+parent,parent,cover,"skin",shell,rough=.50)
        else:
            cover=mesh
        if (flex and (palm or digit and short[-1] in "123")) or (not flex and digit and short.endswith("1")):
            normal=world[parent][:3,:3].T @ np.array([1.,0,0])
            # Cut the active region out of the actual external surface.
            centers=cover.triangles_center
            selected=cover.face_normals@normal > (.60 if palm else .42)
            if digit and short.endswith("1"):
                selected &= centers[:,0]>np.quantile(cover.vertices[:,0],.37)
            if palm:
                selected &= centers[:,0]>.037
            if np.any(selected):
                patch=cover.submesh([np.flatnonzero(selected)],append=True)
                patch.vertices += patch.vertex_normals*.00016
                mode="visual-tactile" if not flex else ("3D" if palm or short.endswith("1") else "1D")
                add("touch_"+parent,parent,patch,"tactile",pad,rough=.64,modality=mode)
    if flex:
        # Wrist sleeve centred on the neutral wrist axis, with radial folds for articulation.
        z=np.array([-.016,-.013,-.010,-.007,-.004,0,.004,.008,.012,.017,.022,.027])
        profile=[.026,.027,.026,.027,.025,.024,.025,.024,.025,.026,.027,.028]
        cuff=tm.creation.revolve(np.c_[profile,z],sections=56)
        cuff.apply_scale([.85,1,1])
        m=np.eye(4);m[:3,3]=world["WR1_Link"][:3,3]
        cuff.apply_transform(np.linalg.inv(world["WR1_Link"])@m)
        add("skin_wrist_sleeve","WR1_Link",cuff,"skin",shell,rough=.65)
        for i,f in enumerate(FINGERS):
            x=.010*np.cos(i*2*np.pi/5);y=.015*np.sin(i*2*np.pi/5)
            def axial(z1,z2,r):return rod([x,y,z1],[x,y,z2],r)
            def internal(name,mesh,g,**extra):
                add("illustrative_"+name+"_"+f,rig.root,mesh,"internal",orange if g in (0,2) else silver,.52,.34,group=groups[g],**extra)
            internal("coreless_motor",axial(.036,.072,.0058),0)
            internal("gearhead",axial(.073,.081,.0062),1)
            internal("screw",axial(.082,.118,.0024),2)
            # Helical crest around the threaded shaft.
            t=np.linspace(0,16*np.pi,144)
            helix=np.c_[x+.0026*np.cos(t),y+.0026*np.sin(t),.082+.036*t/t[-1]]
            internal("thread",tm.util.concatenate([rod(a,b,.00056,6) for a,b in zip(helix,helix[1:])]),2)
            internal("linear_cylinder",axial(.119,.145,.0054),3)
            internal("pushrod",axial(.143,.160,.0023),3,finger=f,travel=[0,.0075,0])
            # A rest mesh is supplied for every span; the player reconnects its endpoints under FK.
            refs=[(rig.root,[x,y,.160]),(rig.root,[x,y,.180]),("WR2_Link",[.054,y,-.006])]
            for s in ("3","2","1"):
                refs.append((f+s+"_Link",[.007,.001,0]))
            for n,((a,pa),(b,pb)) in enumerate(zip(refs,refs[1:])):
                start=(world[a]@[*pa,1])[:3];end=(world[b]@[*pb,1])[:3]
                internal("tendon_"+str(n),rod(start,end,.00068,8),3,
                         endpoints=[dict(parent=l,xyz=(BASIS[:3,:3]@v).tolist()) for l,v in ((a,pa),(b,pb))],finger=f,drivenEnd=n==0)
        add("illustrative_motion_board",rig.root,box([-.015,0,.088],[.002,.025,.058]),"internal",silver,.38,group=groups[4])
        for i in range(4):
            add("illustrative_board_ic_"+str(i),rig.root,box([-.013,0,.068+.012*i],[.002,.009,.008]),"internal",shell,group=groups[4])
    else:
        for j in rig.joints:
            if j["type"]!="revolute":continue
            size=.0055 if j["name"].endswith(("1","2")) else .007
            mesh=rod([0,0,-.004],[0,0,.004],size)
            add("illustrative_motor_"+j["name"],j["child"],mesh,"internal",orange,.54,.36,group=j["name"])
    explode={g:dict(direction=d,distance=.060+i*.009,order=i+1) for i,(g,d) in enumerate(zip(groups,directions))} if flex else {
        j["name"]:dict(direction=[0,1 if i%2 else -1,0],distance=.026,order=int(j["name"][-1])) for i,j in enumerate(rig.joints) if "limit" in j}
    return pieces,explode

def prop_parts(name):
    # Prop origin is the centre of the handle/contact volume, in the authored palm frame.
    if name=="grasp_egg":
        egg=ball([0,0,0],[.025,.021,.020])
        egg.vertices[:,1:] *= (1-.13*egg.vertices[:,0:1]/.025)
        return [egg]
    if name=="reach_grasp_place":return [box([0,0,0],[.033,.040,.030])]
    if name=="fingertip_yield":
        return [rod([0,0,-.007],[0,0,.004],.006),rod([0,0,.004],[0,0,.009],.0033)]
    if name=="grasp_palm_up":return [rod([0,0,-.007],[0,0,.007],.045)]
    r=.012 if name=="grasp_power" else .008
    sections=128 if name=="lift_heavy" else 24
    bar=rod([0,-.075,0],[0,.075,0],r,sections)
    # Outboard discs keep the contact surface uninterrupted over all four fingers.
    if name=="grasp_hook":
        uprights=[rod([0,y,0],[-.063,y,-.012],.0045) for y in (-.064,.064)]
        case=box([-.092,0,-.012],[.060,.144,.037])
        return [bar,*uprights,case]
    plates=[rod([0,s*y,0],[0,s*(y+.010),0],rad,sections) for s in [-1,1] for y,rad in [( .060,.035),(.071,.030)]]
    return [bar,*plates]

def export_meshes(path, geometries):
    scene=tm.Scene()
    for name,mesh in geometries.items():
        mesh=mesh.copy()
        mesh.apply_transform(BASIS)
        scene.add_geometry(mesh,node_name=name,geom_name=name)
    def linearize(tree):
        # glTF factors are linear. The art palette above is encoded sRGB.
        for mat in tree["materials"]:
            rgb=mat["pbrMetallicRoughness"]["baseColorFactor"]
            rgb[:3]=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb[:3]]
        if "layers" in path.stem:
            tree["asset"]["copyright"]="Hangzhou Xynova Technology Co., Ltd. | Apache-2.0 | Studio derivative; see model NOTICE"
    path.write_bytes(scene.export(file_type="glb",include_normals=True,tree_postprocessor=linearize))
