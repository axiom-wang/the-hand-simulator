"""Read the actual shipped accessor data. Evaluate the same link/inverse-bind palette as three.js."""
import json
import struct
import numpy as np
from appearance_glb import Asset
from rig import BASIS, OUT, Rig

class Cover:
    def __init__(self,model):
        self.flex=model!='prima1'
        family='flex2' if self.flex else 'prima1'
        raw=(OUT/(family+'-cover.glb')).read_bytes()
        length=struct.unpack_from('<I',raw,12)[0]
        self.doc=json.loads(raw[20:20+length])
        self.bin=raw[28+length:]
        self.pieces=[]
        self.prefix='R_' if model=='synca' else ''
        if self.flex:
            skin=self.doc['skins'][0]
            self.inverse=self.read(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
            self.names=[self.prefix+self.doc['nodes'][i]['extras']['link'] for i in skin['joints']]
        for n in self.doc['nodes']:
            if 'mesh' not in n:continue
            p=self.doc['meshes'][n['mesh']]['primitives'][0]
            self.pieces.append((n['name'],{k:self.read(i) for k,i in p['attributes'].items()},self.read(p['indices']).reshape(-1,3),p['material'],self.prefix+n['extras'].get('parentLink','')))

    def read(self,idx):
        a=self.doc['accessors'][idx];view=self.doc['bufferViews'][a['bufferView']]
        return np.frombuffer(self.bin,{5126:'<f4',5125:'<u4',5123:'<u2'}[a['componentType']],offset=view.get('byteOffset',0),count=a['count']*{'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]).reshape(a['count'],-1)

    def palette(self,w):
        return np.array([BASIS@w[n]@BASIS.T for n in self.names])@self.inverse if self.flex else None

    def pose(self,piece,w,palette,normal=False):
        _,a,_,_,parent=piece
        if 'JOINTS_0' in a:
            m=sum(palette[j]*v[:,None,None] for j,v in zip(a['JOINTS_0'].T,a['WEIGHTS_0'].T))
            points=np.einsum('ijk,ik->ij',m[:,:3,:3],a['POSITION'])+m[:,:3,3]
            if normal:n=np.einsum('ijk,ik->ij',m[:,:3,:3],a['NORMAL'])
        else:
            m=BASIS@w[parent]@BASIS.T
            points=a['POSITION']@m[:3,:3].T+m[:3,3]
            if normal:n=a['NORMAL']@m[:3,:3].T
        if normal:return points,n/np.linalg.norm(n,axis=1)[:,None]
        return points

    def still(self,rig,pose,path):
        import io
        from PIL import Image
        a=Asset()
        a.tree['materials']=self.doc['materials']
        if self.flex:
            for tex in self.doc['images']:
                v=self.doc['bufferViews'][tex['bufferView']]
                a.texture(np.asarray(Image.open(io.BytesIO(self.bin[v['byteOffset']:v['byteOffset']+v['byteLength']]))),tex['name'])
            a.tree['extensionsUsed']=self.doc['extensionsUsed']
        w=rig.fk(pose);pal=self.palette(w)
        for piece in self.pieces:
            name,attrs,faces,mat,_=piece
            v,n=self.pose(piece,w,pal,True)
            a.mesh(name,v,faces,n,mat,uv=attrs.get('TEXCOORD_0'))
        a.save(path)

if __name__=='__main__':
    import sys
    from pathlib import Path
    model=sys.argv[1];rig=Rig(model)
    shot=json.loads(Path(__file__).with_name('cover_shots.json').read_text())[model]
    Cover(model).still(rig,shot['stillPose'],Path(sys.argv[2]))
