"""Small glTF writer for link-local surfaces and the independently bound glove."""
import io
import json
import struct
import numpy as np
from PIL import Image

def linear(hex_color):
    c = np.array(list(bytes.fromhex(hex_color))) / 255
    return np.where(c < .04045, c / 12.92, ((c+.055)/1.055)**2.4).tolist()

class Asset:
    def __init__(self):
        self.blob = bytearray()
        self.tree = dict(asset=dict(version="2.0", copyright="Hangzhou Xynova Technology Co., Ltd. | Apache-2.0 | Studio derivative; see model NOTICE"),
                         scenes=[dict(nodes=[])], scene=0, nodes=[], meshes=[], accessors=[], bufferViews=[], materials=[])

    def view(self, data, target=None):
        start=len(self.blob)
        self.blob.extend(data)
        self.blob.extend(bytes(-len(self.blob)%4))
        views=self.tree["bufferViews"]
        views.append(dict(buffer=0,byteOffset=start,byteLength=len(data)))
        if target: views[-1]["target"]=target
        return len(views)-1

    def attr(self, array, dtype, kind, target=None, bounds=False):
        a=np.asarray(array,dtype=dtype)
        accessors=self.tree["accessors"]
        fields=dict(bufferView=self.view(a.tobytes(),target),componentType={"<f4":5126,"<u4":5125,"<u2":5123}[dtype],count=len(a),type=kind)
        if bounds:fields.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        accessors.append(fields)
        return len(accessors)-1

    def material(self, name, color, metal, rough):
        mats=self.tree["materials"]
        mats.append(dict(name=name,pbrMetallicRoughness=dict(baseColorFactor=linear(color)+[1],metallicFactor=metal,roughnessFactor=rough)))
        return len(mats)-1

    def texture(self, rgb, name):
        buf=io.BytesIO()
        Image.fromarray(rgb).save(buf,format="PNG")
        images=self.tree.setdefault("images",[])
        images.append(dict(name=name,mimeType="image/png",bufferView=self.view(buf.getvalue())))
        self.tree.setdefault("textures",[]).append(dict(source=len(images)-1))

    def node(self, name, **fields):
        i=len(self.tree["nodes"])
        self.tree["nodes"].append(dict(name=name,**fields))
        return i

    def mesh(self, name, pos, faces, normals, mat, uv=None, skin=None, extras=None):
        attrs=dict(POSITION=self.attr(pos,"<f4","VEC3",34962,True),NORMAL=self.attr(normals,"<f4","VEC3",34962))
        if uv is not None:attrs["TEXCOORD_0"]=self.attr(uv,"<f4","VEC2",34962)
        if uv is not None and "normalTexture" in self.tree["materials"][mat]:
            p=np.asarray(pos)[faces]; coords=uv[faces]
            e1,e2=p[:,1]-p[:,0],p[:,2]-p[:,0]
            u,v=coords[:,1]-coords[:,0],coords[:,2]-coords[:,0]
            det=u[:,0]*v[:,1]-u[:,1]*v[:,0]
            scale=np.sign(det)/np.maximum(abs(det),1e-14)
            tu=(e1*v[:,1,None]-e2*u[:,1,None])*scale[:,None]
            tv=(e2*u[:,0,None]-e1*v[:,0,None])*scale[:,None]
            tangent=np.zeros_like(pos);bitangent=np.zeros_like(pos)
            for i in range(3):
                np.add.at(tangent,faces[:,i],tu)
                np.add.at(bitangent,faces[:,i],tv)
            tangent-=normals*np.sum(tangent*normals,axis=1)[:,None]
            tangent/=np.linalg.norm(tangent,axis=1)[:,None]
            orientation=np.where(np.sum(np.cross(normals,tangent)*bitangent,axis=1)<0,-1,1)
            attrs["TANGENT"]=self.attr(np.c_[tangent,orientation],"<f4","VEC4",34962)
        if skin is not None:
            attrs["JOINTS_0"]=self.attr(skin[0],"<u2","VEC4",34962)
            attrs["WEIGHTS_0"]=self.attr(skin[1],"<f4","VEC4",34962)
        indices=self.attr(np.asarray(faces).ravel(),"<u4" if len(pos)>65535 else "<u2","SCALAR",34963)
        idx=len(self.tree["meshes"])
        self.tree["meshes"].append(dict(name=name,primitives=[dict(attributes=attrs,indices=indices,material=mat)]))
        node=self.node(name,mesh=idx,**({"skin":0} if skin is not None else {}),extras=extras or {})
        self.tree["scenes"][0]["nodes"].append(node)

    def save(self,path):
        self.tree["buffers"]=[dict(byteLength=len(self.blob))]
        js=json.dumps(self.tree,separators=(",",":")).encode()
        js+=b" "*(-len(js)%4)
        path.write_bytes(struct.pack("<4sII",b"glTF",2,28+len(js)+len(self.blob))+
                         struct.pack("<I4s",len(js),b"JSON")+js+struct.pack("<I4s",len(self.blob),b"BIN\0")+self.blob)
