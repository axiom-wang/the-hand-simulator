"""Rebuild only the cover-derived appearance. No poses or contact transforms are fitted here."""
import numpy as np
import trimesh as tm
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
from rig import BASIS, OUT, Rig
from appearance_glb import Asset
from geometry import prop_parts, export_meshes, tint

ROT=BASIS[:3,:3]
PITCH=.00125
LOW=np.array([-.050,-.055,.129])
SHAPE=(89,160,230)
CLOSE=4.6         # cleft closing radius, voxels
TAUBIN=40
PHALANX_FIT=.97
HULL_MARGIN=-.0004
DISTAL_END=.0055   # length of the rounded fingertip, m
GLOVE_FACES=(32000,40000,48000)
SOFT=2.1          # skin-weight falloff, voxels
CAP_RIGID=(.0070,.0100)  # distal-link local x where the knit becomes rigid
FINGERS=('TH','FF','MF','RF','LF')

def stitch_normal():
    # Periodic yarn centreline with two crossing legs and a returning head.
    size=256
    y,x=np.mgrid[:size,:size]/size
    t=np.linspace(0,2*np.pi,600,endpoint=False)
    cx=.5+.31*np.sin(t)-.145*np.sin(2*t)
    cy=.50+.62*np.cos(t)
    coords=np.stack([x,y],axis=-1)
    height=np.zeros(x.shape)
    for offset in (-1,0,1):
        points=np.c_[cx,cy+offset]
        dist,i=cKDTree(points).query(coords)
        profile=np.exp(-(dist/.105)**2)
        twist=.91+.09*np.cos(34*t[i]+dist*28)
        height=np.maximum(height,profile*twist*(.87+.13*np.cos(t[i])))
    gy=(np.roll(height,-1,0)-np.roll(height,1,0))*10
    gx=(np.roll(height,-1,1)-np.roll(height,1,1))*10
    n=np.stack([-gx,gy,np.ones_like(gx)],axis=2)
    n/=np.linalg.norm(n,axis=2,keepdims=True)
    normal=np.round((.5+.5*n)*255).astype('uint8')
    yarn=np.clip(.84+.155*height+.012*np.cos(2*np.pi*(x*7+y*11)),0,1)
    return normal,np.repeat(np.round(255*yarn).astype('uint8')[:,:,None],3,axis=2)

def loft(rings,segments=96):
    angle=np.arange(segments)*2*np.pi/segments
    rows=[]
    for z,xc,xr,yr,tilt in rings:
        rows.append(np.c_[xc+xr*np.cos(angle),yr*np.sin(angle),z+tilt*np.cos(angle)])
    vertices=np.vstack(rows)
    faces=[]
    for row in range(len(rows)-1):
        for i in range(segments):
            a=row*segments+i;b=row*segments+(i+1)%segments
            faces.extend([[a,b,b+segments],[a,b+segments,a+segments]])
    for i in range(1,segments-1):
        faces.extend([[0,i+1,i],[(len(rows)-1)*segments+j for j in (0,i,i+1)]])
    return tm.Trimesh(vertices,faces)

def clip_convex(shape,limit,margin):
    # Intersection of two convex solids, with the limit pushed out by margin:
    # the tube never reaches past the link's own envelope (and so past the
    # accepted prop contacts), it only drops the hull's facets and steps.
    from scipy.spatial import HalfspaceIntersection
    planes=[]
    for m,off in ((shape,0.),(limit,margin)):
        n=m.face_normals;d=-(n*m.triangles[:,0]).sum(1)-off
        planes.append(np.c_[n,d])
    inner=limit.vertices.mean(0)
    hs=HalfspaceIntersection(np.vstack(planes),inner)
    return tm.convex.convex_hull(hs.intersections)

def phalanx(rig,name,hull):
    # A knit sleeve is a smooth tube over each phalanx: stacked ellipses along the
    # link's x axis that follow the taper of the link's own hull, closed by
    # rounded ends. The binding copy is cut flat at the hinges (see knit()).
    child=[j for j in rig.joints if j['parent']==name and 'axis' in j]
    pts=np.vstack([hull.vertices,tm.sample.sample_surface_even(hull,6000,seed=1)[0]])
    a=0.
    tip=pts[:,0].max()
    b=child[0]['origin']['xyz'][0] if child else tip
    # A distal tube stops short of the tip; its rounded end then reaches the tip.
    xs=np.linspace(a,b if child else tip-DISTAL_END,12)
    half=(b-a)/11*1.2
    rings=[]
    for x in xs:
        xq=np.clip(x,pts[:,0].min()+half,pts[:,0].max()-half)  # hull may start past the hinge
        sl=pts[np.abs(pts[:,0]-xq)<half]
        ymin,ymax=sl[:,1].min(),sl[:,1].max()
        zmin,zmax=sl[:,2].min(),sl[:,2].max()
        rings.append(((ymin+ymax)/2,(ymax-ymin)/2*PHALANX_FIT,(zmin+zmax)/2,(zmax-zmin)/2*PHALANX_FIT))
    rings=np.array(rings)
    # Gentle smoothing along the finger removes link-housing steps.
    rings[1:-1]=.25*rings[:-2]+.5*rings[1:-1]+.25*rings[2:]
    theta=np.linspace(0,2*np.pi,48,endpoint=False)
    cloud=[]
    for x,(yc,ry,zc,rz) in zip(xs,rings):
        cloud.append(np.c_[np.full(48,x),yc+ry*np.cos(theta),zc+rz*np.sin(theta)])
    # Rounded ends: proximal over the hinge, distal to the hull's tip.
    for (x,(yc,ry,zc,rz)),sign,reach in ((( xs[0],rings[0]),-1,min(rings[0][1],rings[0][3])),
                                       ((xs[-1],rings[-1]),1,min(rings[-1][1],rings[-1][3]))):
        if not child and sign>0:reach=tip-x
        for phi in np.linspace(0,np.pi/2,9)[1:]:
            k=np.cos(phi)
            cloud.append(np.c_[np.full(48,x+sign*reach*np.sin(phi)),yc+ry*k*np.cos(theta),zc+rz*k*np.sin(theta)])
    shape=clip_convex(tm.convex.convex_hull(np.vstack(cloud)),hull,HULL_MARGIN)
    flat=shape.vertices.copy()
    flat[:,0]=np.clip(flat[:,0],a,b if child else np.inf)
    bind=tm.convex.convex_hull(flat)
    return shape,bind

def knit(rig, rest, names):
    mask=np.zeros(SHAPE,bool)
    fields={}
    groups={}
    def voxels(mesh):
        grid=mesh.voxelized(PITCH).fill()
        return np.rint((grid.points-LOW)/PITCH).astype(int)
    def include(name, mesh, bind=None):
        pts=voxels(mesh)
        group=name[:2] if name[:2] in ("TH","FF","MF","RF","LF") and name!="LF5_Link" else "palm"
        groups.setdefault(group,np.zeros_like(mask))[tuple(pts.T)]=True
        if bind is not None:pts=voxels(bind)
        start=pts.min(0)-9; finish=pts.max(0)+10
        inside=np.zeros(finish-start,bool)
        inside[tuple((pts-start).T)]=True
        fields[name]=(start,ndi.distance_transform_edt(~inside)-ndi.distance_transform_edt(inside))
    for name in names[2:]:
        mesh=(rig.collisions[name] if name=='TH1_Link' else rig.visuals[name]).convex_hull
        bind=None
        if name[:2] in FINGERS and name[2] in '123':
            mesh,bind=phalanx(rig,name,mesh)
            bind.apply_transform(rest[name])
        mesh.apply_transform(rest[name])
        include(name,mesh,bind)
    sleeve=loft([(.142,0,.025,.031,0),(.156,0,.027,.034,0),(.176,-.001,.035,.040,0),
                 (.190,-.002,.037,.041,0),(.202,-.004,.0355,.042,0),(.215,-.006,.032,.0415,0),
                 (.232,-.007,.027,.037,0)])
    include('cuff',sleeve)
    # Fill joint clefts with cloth, then fair the silhouette before triangulation.
    scalar=np.zeros(SHAPE,dtype='float32')
    for volume in groups.values():
        distance=ndi.distance_transform_edt(~volume)
        closed=ndi.distance_transform_edt(distance<CLOSE)>CLOSE-.15
        np.maximum(scalar,ndi.gaussian_filter(closed.astype('float32'),1.55),out=scalar)
    verts,faces,_,_=marching_cubes(ndi.gaussian_filter(scalar,.85),.594,spacing=(PITCH,)*3,allow_degenerate=False)
    mesh=tm.Trimesh(verts+LOW,faces)
    if mesh.volume<0:mesh.invert()
    mesh=max(mesh.split(only_watertight=False),key=lambda m:m.area)
    # Volume-preserving fairing removes the link-hull lumps a knit sleeve would bridge.
    tm.smoothing.filter_taubin(mesh,lamb=.5,nu=.53,iterations=TAUBIN)
    for count in GLOVE_FACES:
        candidate=mesh.simplify_quadric_decimation(face_count=count,aggression=1)
        if candidate.is_watertight:
            mesh=candidate
            break
    assert mesh.is_watertight
    def weights(v):
        pos=(v-LOW)/PITCH
        def dist(n):
            start,field=fields[n]
            return ndi.map_coordinates(field,(pos-start).T,order=1,cval=30)
        d=np.stack([dist(n) for n in names[2:]],axis=1)
        chain=np.array([n[:2] if n not in ('WR2_Link','LF5_Link') else 'WR' for n in names[2:]])
        finger=d[:,chain!='WR'].argmin(axis=1)
        selected=chain[chain!='WR'][finger]
        d=np.where((chain[None,:]==selected[:,None])|(chain[None,:]=='WR'),d,100.)
        # A soft falloff (in voxels) spreads each hinge over a few millimetres of
        # knit, so the inside of a bent knuckle folds instead of crumpling, and
        # the web between two fingers stays attached to the palm.
        strength=np.exp(-(d-d.min(axis=1)[:,None])/SOFT)
        weights=np.zeros((len(v),len(names)))
        weights[:,2:]=strength/strength.sum(axis=1)[:,None]
        # Beyond the cap line the knit is bound rigidly to the distal link, so the
        # moulded caps (same binding) keep a constant offset at every pose.
        for f in FINGERS:
            n=f+'1_Link';k=names.index(n)
            local=tm.transform_points(v,np.linalg.inv(rest[n]))
            near=(np.hypot(local[:,1],local[:,2])<.0165)&(selected==f)
            rigid=np.clip((local[:,0]-CAP_RIGID[0])/(CAP_RIGID[1]-CAP_RIGID[0]),0,1)*near
            weights*=(1-rigid)[:,None]
            weights[:,k]+=rigid
        # Both wrist axes pivot at the same point. Fix the inset hem to the
        # forearm, and graduate through the first hinge into the palm.
        z=v[:,2]
        def ease(a,b):
            u=np.clip((z-a)/(b-a),0,1)
            return u*u*(3-2*u)
        finger_weight=ease(.215,.233)
        weights*=finger_weight[:,None]
        weights[:,2]+=1-finger_weight
        w1=ease(.154,.220);w2=w1*ease(.163,.224)
        weights*=w2[:,None]
        weights[:,0]=1-w1
        weights[:,1]=w1-w2
        idx=np.argsort(-weights,axis=1)[:,:4]
        val=np.take_along_axis(weights,idx,axis=1)
        idx[val<1e-7]=0;val[val<1e-7]=0
        return idx,val/val.sum(1)[:,None]
    return mesh,weights

def longitudinal_uv(mesh):
    # Choose a local chart for each triangle, preserving the welded normal at chart boundaries.
    normals=mesh.vertex_normals
    axis=np.abs(mesh.face_normals).argmax(1)
    result=[]
    for i,axes in enumerate(((1,2),(0,2),(1,0))):
        f=mesh.faces[axis==i]
        used,idx=np.unique(f,return_inverse=True)
        v=mesh.vertices[used]
        uv=v[:,axes]/[.00070,.00090]
        result.append((v,idx.reshape(-1,3),normals[used],uv))
    return tuple(np.vstack([r[j]+(sum(len(group[0]) for group in result[:i]) if j==1 else 0) for i,r in enumerate(result)]) for j in range(4))

def surface_patch(mesh,center,radii,side,power=3.2,rise=.00065,tilt=0):
    # Ray-project a rounded outline and six shoulder rings onto the surface.
    rows=9;sectors=64
    p=[center]
    for r in np.linspace(1/rows,1,rows):
        a=np.arange(sectors)*2*np.pi/sectors
        c,s=np.cos(a),np.sin(a)
        y=center[0]+r*radii[0]*np.sign(c)*abs(c)**(2/power)
        z=center[1]+r*radii[1]*np.sign(s)*abs(s)**(2/power)+tilt*(y-center[0])
        p.extend(zip(y,z))
    p=np.asarray(p)
    rays=np.tile([-side,0.,0.],(len(p),1))
    origins=np.c_[np.full(len(p),side*.20),p]
    hits,idx,_=mesh.ray.intersects_location(origins,rays,multiple_hits=False)
    if len(idx)!=len(p):raise ValueError(('patch exceeds surface',center,len(idx),len(p)))
    v=hits[np.argsort(idx)]
    edge=np.r_[0,np.repeat(np.linspace(1/rows,1,rows),sectors)]
    v[:,0]+=side*(.00011+rise*(1-edge**9))
    f=[]
    for i in range(sectors):
        j=(i+1)%sectors
        f.append([0,i+1,j+1])
        for row in range(rows-1):
            a=1+row*sectors
            f.extend([[a+i,a+sectors+i,a+sectors+j],[a+i,a+sectors+j,a+j]])
    patch=tm.Trimesh(v,f,process=False)
    if side<0:patch.invert()
    return patch

def flex():
    rig=Rig('flex2');rest=rig.fk(rig.config['presets']['neutral'])
    names=['base_link','WR1_Link','WR2_Link']+[n for n in rig.visuals if n[:2] in ('TH','FF','MF','RF','LF')]
    cloth,weights=knit(rig,rest,names)
    a=Asset()
    fabric=a.material('Ivory | fine knit','DFDEDB',0,.83)
    normal,yarn=stitch_normal()
    a.texture(normal,"Stockinette stitch normal")
    a.texture(yarn,"Stockinette yarn and stitch valleys")
    mat=a.tree['materials'][fabric]
    mat['pbrMetallicRoughness']['baseColorTexture']=dict(index=1)
    mat['normalTexture']=dict(index=0,scale=.52)
    mat['extensions']={'KHR_materials_sheen':dict(sheenColorFactor=[.16,.15,.145],sheenRoughnessFactor=.64)}
    a.tree['extensionsUsed']=['KHR_materials_sheen']
    hard=a.material('Porcelain | moulded pads','DEDDD9',.18,.34)
    casing=a.material('Pearl | forearm casing','B1B2B4',.55,.31)
    wrist=a.material('Wrist window','92979A',.27,.30)
    bones=[]
    for n in names:
        bones.append(a.node('bind_'+n,translation=(ROT@rest[n][:3,3]).tolist(),extras=dict(link=n)))
    skeleton=a.node('glove_bind_pose',children=bones)
    a.tree['scenes'][0]['nodes'].append(skeleton)
    inverse=[np.linalg.inv(BASIS@rest[n]@np.linalg.inv(BASIS)) for n in names]
    # Bone orientations match the corresponding joint link, also at bind time.
    from scipy.spatial.transform import Rotation
    for n,b in zip(names,bones):
        a.tree['nodes'][b]['rotation']=Rotation.from_matrix(ROT@rest[n][:3,:3]@ROT.T).as_quat().tolist()
    a.tree['skins']=[dict(joints=bones,skeleton=skeleton,inverseBindMatrices=a.attr(np.transpose(inverse,(0,2,1)),'<f4','MAT4'))]
    def add(name,mesh,mat,uv=False,bound=True,parent=None):
        if uv:v,f,n,tex=longitudinal_uv(mesh)
        else:v,f,n,tex=mesh.vertices,mesh.faces,mesh.vertex_normals,None
        a.mesh(name,v@ROT.T,f,n@ROT.T,mat,uv=tex,skin=weights(v) if bound else None,extras={'parentLink':parent} if parent else {})
    add('knit_glove',cloth,fabric,True)
    add('dorsal_shield',surface_patch(cloth,(-.001,.262),(.031,.040),-1,tilt=.18),hard)
    for i,(center,radii) in enumerate([((-.013,.251),(.010,.022)),((-.030,.255),(.0058,.023)),((.013,.287),(.009,.008))]):
        add('palm_pad_'+str(i),surface_patch(cloth,center,radii,1,rise=.00022),hard)
    # Distal caps follow the actual finger surfaces, across both dorsal and side faces.
    for f in ['TH','FF','MF','RF','LF']:
        n=f+'1_Link'; inv=np.linalg.inv(rest[n])
        local=tm.transform_points(cloth.triangles_center,inv)
        # Cut a smooth circumferential boundary through the triangles.
        owner=np.array([names[j][:2] for j in weights(cloth.triangles_center)[0][:,0]])
        near=(np.hypot(local[:,1],local[:,2])<.020)&(local[:,0]>.006)&(local[:,0]<.040)&(owner==f)
        face=cloth.submesh([np.flatnonzero(near)],append=True)
        axis=rest[n][:3,0]
        plane=rest[n][:3,3]+axis*.0112
        points,tri,_=tm.intersections.slice_faces_plane(face.vertices,face.faces,axis,plane)
        face=tm.Trimesh(points,tri)
        closest=tm.proximity.ProximityQuery(cloth).vertex(face.vertices)[1]
        smooth=cloth.vertex_normals[closest]
        # Average the knit envelope over the size of the moulded cap.
        tree=cKDTree(face.vertices)
        normal=np.array([smooth[js].mean(0) for js in tree.query_ball_point(face.vertices,.0035)])
        normal/=np.linalg.norm(normal,axis=1)[:,None]
        v,n,tri=cap_shell(face.vertices,face.faces,normal)
        a.mesh('cap_'+f,v@ROT.T,tri,n@ROT.T,hard,skin=weights(v))
    shell=loft([(.0002,0,.038,.039,0),(.0013,0,.040,.041,0),(.006,0,.0405,.041,0),
                (.068,.001,.039,.041,0),(.118,.002,.037,.040,0),(.148,.001,.033,.038,.004),
                (.173,0,.032,.038,.009),(.174,0,.0315,.0375,.009)])
    add('forearm_casing',shell,casing,bound=False,parent='base_link')
    add('wrist_window',surface_patch(shell,(-.004,.162),(.014,.012),1,rise=.00035),wrist,bound=False,parent='base_link')
    a.save(OUT/'flex2-cover.glb')

def cap_shell(v,f,normal,out=.00027,back=.0004):
    # Close the moulded cap into a thin solid: outer skin, inner skin and a rim,
    # so its edge reads as a seam instead of an open sheet at any finger angle.
    count=len(v)
    edges=np.sort(np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1)
    uniq,num=np.unique(edges,axis=0,return_counts=True)
    border=set(map(tuple,uniq[num==1]))
    ordered=[e for t in f for e in ((t[0],t[1]),(t[1],t[2]),(t[2],t[0])) if tuple(sorted(e)) in border]
    outer=v+normal*out;inner=v-normal*back
    pos=[outer,inner];nor=[normal,-normal];tri=[f,f[:,::-1]+count]
    base=2*count
    rim_v=[];rim_n=[];rim_f=[]
    for k,(i,j) in enumerate(ordered):
        side=np.cross(normal[i]+normal[j],v[j]-v[i]);side/=np.linalg.norm(side)
        q=base+4*k
        rim_v+= [outer[i],outer[j],inner[j],inner[i]];rim_n+=[side]*4
        rim_f+= [[q,q+3,q+2],[q,q+2,q+1]]
    pos.append(np.array(rim_v));nor.append(np.array(rim_n));tri.append(np.array(rim_f))
    return np.vstack(pos),np.vstack(nor),np.vstack(tri)

def corner_normals(mesh,angle=30):
    # Smooth connected triangle fans only across shallow dihedrals. Weight by corner
    # angle so sliver triangles do not dominate the specular highlight.
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    f=mesh.faces
    pair=mesh.face_adjacency[mesh.face_adjacency_angles<np.deg2rad(angle)]
    edges=mesh.face_adjacency_edges[mesh.face_adjacency_angles<np.deg2rad(angle)]
    indices=[]
    for k in range(2):
        l=pair[:,0]*3+(f[pair[:,0]]==edges[:,k,None]).argmax(1)
        r=pair[:,1]*3+(f[pair[:,1]]==edges[:,k,None]).argmax(1)
        indices.append((l,r))
    rows,cols=np.concatenate(indices,axis=1)
    graph=coo_matrix((np.ones(len(rows)),(rows,cols)),shape=(f.size,f.size))
    count,ids=connected_components(graph,directed=False)
    normals=np.zeros((count,3))
    np.add.at(normals,ids,(mesh.face_normals[:,None,:]*mesh.face_angles[:,:,None]).reshape(-1,3))
    normals/=np.maximum(1e-16,np.linalg.norm(normals,axis=1,keepdims=True))
    _,first=np.unique(ids,return_index=True)
    return mesh.vertices[f.ravel()[first]],ids.reshape(-1,3),normals

def prima():
    rig=Rig('prima1')
    a=Asset()
    body=a.material('Graphite | satin anodized','504F50',.85,.38)
    bearing=a.material('Graphite | joint recess','38383A',.77,.36)
    strip=a.material('Polished dorsal pinstripe','B4B4B5',.91,.18)
    badge=a.material('Dorsal decal slot | empty','504F50',.85,.38)
    a.tree['materials'][badge]['extras']={'decalSlot':'logo','assignedTexture':None}
    for name,mesh in rig.visuals.items():
        mesh=mesh.copy()
        mesh.update_faces(mesh.nondegenerate_faces()&mesh.unique_faces());mesh.remove_unreferenced_vertices()
        v,f,n=corner_normals(mesh)
        if name=='base_link':
            center=np.array([.006,.069]);radii=np.array([.005,.008])
            centers=v[f].mean(axis=1)
            decal=(centers[:,0]<-.013)&(np.sum(((centers[:,1:3]-center)/radii)**2,axis=1)<1)
            used,idx=np.unique(f[decal],return_inverse=True)
            uv=(v[used,1:3]-center)/(2*radii)+.5
            a.mesh('dorsal_decal_slot',v[used]@ROT.T,idx.reshape(-1,3),n[used]@ROT.T,badge,uv=uv,extras={'parentLink':name})
            used,idx=np.unique(f[~decal],return_inverse=True)
            v,n,f=v[used],n[used],idx.reshape(-1,3)
        a.mesh('satin_'+name,v@ROT.T,f,n@ROT.T,bearing if name[:3] in ('TH3','TH5','FF4','MF4','RF4','LF4') else body,extras={'parentLink':name})
    palm=rig.visuals['base_link']
    for name,center,radii,mat,tilt in [('dorsal_gloss_strip',(.0265,.040),(.0011,.013),strip,.20)]:
        mesh=surface_patch(palm,center,radii,-1,tilt=tilt,rise=.00042)
        uv=(mesh.vertices[:,1:3]-center)/(2*np.array(radii))+.5
        a.mesh(name,mesh.vertices@ROT.T,mesh.faces,mesh.vertex_normals@ROT.T,mat,uv=uv,extras={'parentLink':'base_link'})
    a.save(OUT/'prima1-cover.glb')

if __name__=='__main__':
    flex()
    prima()
    name='lift_heavy'
    export_meshes(OUT/(name+'.glb'),{name+'_'+str(i):tint(m,[192,192,187,255],.42,.45) for i,m in enumerate(prop_parts(name))})
