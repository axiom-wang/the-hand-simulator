"""Embed portable glTF pose clips using the released limits and the authored pose targets."""
import json
import math
import struct
from pathlib import Path


def add_clips(path):
    raw = path.read_bytes()
    json_size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20+json_size])
    data = bytearray(raw[28+json_size:][:doc["buffers"][0]["byteLength"]])
    config = json.loads(path.with_suffix(".json").read_text())
    nodes = {node["name"]: i for i, node in enumerate(doc["nodes"])}
    assert not doc.get("animations")

    def accessor(values, kind):
        data.extend(bytes(-len(data) % 4))
        start = len(data)
        for row in values:
            data.extend(struct.pack("<" + "f" * len(row), *row))
        view = len(doc["bufferViews"])
        doc["bufferViews"].append(dict(buffer=0, byteOffset=start, byteLength=len(data)-start))
        a = dict(bufferView=view, componentType=5126, count=len(values), type=kind)
        if kind == "SCALAR":
            a.update(min=[values[0][0]], max=[values[-1][0]])
        doc["accessors"].append(a)
        return len(doc["accessors"])-1

    doc["animations"] = []
    for name in ("curl", "point"):
        pose = dict(config["presets"][name])
        moving = [j for j in config["joints"] if j["type"] == "revolute"]
        for j in moving:
            if "mimic" in j:
                m = j["mimic"]
                pose[j["name"]] = pose[m["joint"]] * m["multiplier"] + m["offset"]
        duration = max(1, max(abs(pose[j["name"]])/j["limit"]["velocity"] for j in moving))
        times = accessor([[0], [duration], [duration+0.5], [2*duration+0.5]], "SCALAR")
        samplers, channels = [], []
        for j in moving:
            index = nodes[j["child"]]
            # Motion nodes have identity rest transforms; their parent holds the URDF frame.
            assert doc["nodes"][index].get("rotation",[0,0,0,1]) == [0,0,0,1]
            half = pose[j["name"]]/2
            target = [c*math.sin(half) for c in j["gltfAxis"]] + [math.cos(half)]
            rest = [0,0,0,1]
            output = accessor([rest,target,target,rest], "VEC4")
            channels.append(dict(sampler=len(samplers),target=dict(node=index,path="rotation")))
            samplers.append(dict(input=times,output=output,interpolation="LINEAR"))
        doc["animations"].append(dict(name=name, samplers=samplers,channels=channels))
    doc["buffers"][0]["byteLength"] = len(data)
    encoded = json.dumps(doc, separators=(",",":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    data.extend(bytes(-len(data) % 4))
    path.write_bytes(struct.pack("<4s4I", b"glTF", 2, 28+len(encoded)+len(data), len(encoded), 0x4e4f534a)
                     + encoded + struct.pack("<I4s", len(data), b"BIN\0") + data)


if __name__ == "__main__":
    import sys
    for filename in sys.argv[1:]:
        add_clips(Path(filename))
