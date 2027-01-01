"""inspect_glb.py - parse exported GLB files (pure stdlib), verify the contract
and write public/models/cars.json.

Usage: python3 inspect_glb.py [--json-only] file1.glb [file2.glb ...]
"""
import json
import math
import os
import struct
import sys

REQUIRED_NODES = ["body", "glass", "trim", "interior", "steering_wheel", "lamp_front",
                  "lamp_rear", "wiper_0", "wiper_1", "nodding_dog_base", "nodding_dog_head",
                  "wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR"]
REQUIRED_MATS = ["paint_primary", "paint_secondary", "glass", "trim", "chrome", "rim",
                 "rubber", "lamp_front", "lamp_rear", "interior", "decal_white", "decal_dark",
                 "dog_fur", "dog_cream", "dog_dark", "dog_collar"]
# Cabin aperture in model space (x half-width, z front/rear): the exported hull must be open
# here (no upward-facing exterior paint across the cabin) so first-person view needs no runtime cut.
CABIN_APERTURE = {
    'aigle_r4': {'x_half': 0.70, 'f_front': 0.62, 'f_rear': -1.28},
    'nord_73': {'x_half': 0.675, 'f_front': 0.36, 'f_rear': -1.29},
    'vif_s2': {'x_half': 0.70, 'f_front': 0.58, 'f_rear': -1.28},
}
COMP_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TYPE_N = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
FMT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}


def load_glb(path):
    data = open(path, 'rb').read()
    magic, ver, length = struct.unpack('<4sII', data[:12])
    assert magic == b'glTF' and ver == 2, "bad GLB header"
    off = 12
    jlen, jtype = struct.unpack('<II', data[off:off + 8])
    js = json.loads(data[off + 8: off + 8 + jlen])
    off += 8 + jlen
    blen, btype = struct.unpack('<II', data[off:off + 8])
    binchunk = data[off + 8: off + 8 + blen]
    return js, binchunk, len(data)


def read_accessor(js, binchunk, idx):
    acc = js['accessors'][idx]
    bv = js['bufferViews'][acc['bufferView']]
    start = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    n = acc['count']
    ncomp = TYPE_N[acc['type']]
    fmt = FMT[acc['componentType']]
    size = COMP_SIZE[acc['componentType']]
    stride = bv.get('byteStride', ncomp * size)
    out = []
    for i in range(n):
        o = start + i * stride
        vals = struct.unpack_from('<' + fmt * ncomp, binchunk, o)
        out.append(vals if ncomp > 1 else vals[0])
    return out


def quat_rot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    # v' = q * v * q*
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty),
            vy + w * ty + (z * tx - x * tz),
            vz + w * tz + (x * ty - y * tx))


def inspect(path, verbose=True):
    js, binchunk, nbytes = load_glb(path)
    nodes = js.get('nodes', [])
    mats = [m.get('name', '') for m in js.get('materials', [])]
    mesh_names = [m.get('name', '') for m in js.get('meshes', [])]
    report = {'file': os.path.basename(path), 'bytes': nbytes, 'nodes': {}, 'triangles': 0,
              'materials': mats}

    # global bounds in glTF space (world)
    gmin = [1e9] * 3
    gmax = [-1e9] * 3
    total_tris = 0
    for node in nodes:
        if 'mesh' not in node:
            continue
        name = node.get('name', '')
        t = node.get('translation', [0, 0, 0])
        r = node.get('rotation', [0, 0, 0, 1])
        s = node.get('scale', [1, 1, 1])
        mesh = js['meshes'][node['mesh']]
        nmin = [1e9] * 3
        nmax = [-1e9] * 3
        lmin = [1e9] * 3
        lmax = [-1e9] * 3
        tris = 0
        for prim in mesh['primitives']:
            pa = js['accessors'][prim['attributes']['POSITION']]
            pmin, pmax = pa['min'], pa['max']
            for k in range(3):
                lmin[k] = min(lmin[k], pmin[k])
                lmax[k] = max(lmax[k], pmax[k])
            # exact bounds of this primitive after node transform
            if prim.get('mode', 4) == 4:
                if 'indices' in prim:
                    tris += js['accessors'][prim['indices']]['count'] // 3
                else:
                    tris += pa['count'] // 3
            pos = read_accessor(js, binchunk, prim['attributes']['POSITION'])
            for p in pos:
                q = quat_rot(r, p)
                w = (q[0] * s[0] + t[0], q[1] * s[1] + t[1], q[2] * s[2] + t[2])
                for k in range(3):
                    nmin[k] = min(nmin[k], w[k])
                    nmax[k] = max(nmax[k], w[k])
                    gmin[k] = min(gmin[k], w[k])
                    gmax[k] = max(gmax[k], w[k])
        report['nodes'][name] = {
            'translation': [round(v, 5) for v in t],
            'rotation': r, 'scale': s,
            'min': [round(v, 4) for v in nmin], 'max': [round(v, 4) for v in nmax],
            'lmin': [round(v, 5) for v in lmin], 'lmax': [round(v, 5) for v in lmax],
            'tris': tris,
        }
        total_tris += tris
    report['triangles'] = total_tris
    report['bbox'] = {'min': [round(v, 4) for v in gmin], 'max': [round(v, 4) for v in gmax],
                      'size': [round(gmax[k] - gmin[k], 4) for k in range(3)]}

    # contract checks
    problems = []
    nd = report['nodes']
    for rn in REQUIRED_NODES:
        if rn not in nd:
            problems.append("missing node " + rn)
    for rm in REQUIRED_MATS:
        if rm not in mats:
            problems.append("missing material " + rm)
    # hierarchy: all required nodes must be top-level scene nodes
    scene_nodes = js['scenes'][js.get('scene', 0)]['nodes']
    top_names = [nodes[i].get('name') for i in scene_nodes]
    for rn in REQUIRED_NODES:
        if rn in nd and rn not in top_names:
            problems.append("node not top-level: " + rn)
    # wheels: identity rotation, ground check, y center = radius
    wc = {}
    for w in ('wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'):
        if w in nd:
            n = nd[w]
            wc[w] = n['translation']
            if any(abs(a - b) > 1e-4 for a, b in zip(n['rotation'], [0, 0, 0, 1])):
                problems.append(w + " has rotation")
            if any(abs(a - 1.0) > 1e-4 for a in n['scale']):
                problems.append(w + " has scale")
            if abs(n['min'][1]) > 0.002:
                problems.append("%s bottom y=%.4f not at ground" % (w, n['min'][1]))
            if abs(n['lmin'][0] + n['lmax'][0]) > 0.002:
                problems.append(w + " x not centered on own origin: %s %s" % (n['lmin'], n['lmax']))
            if abs(n['lmin'][2] + n['lmax'][2]) > 0.002:
                problems.append(w + " z not centered on own origin: %s %s" % (n['lmin'], n['lmax']))
            rad = (n['lmax'][1] - n['lmin'][1]) * 0.5
            if abs(n['lmin'][1] + rad) > 0.002:
                problems.append(w + " mesh not centred vertically on own origin")
    if abs(gmin[1]) > 0.002:
        problems.append("global min y = %.4f (ground should be 0)" % gmin[1])
    # forward check: front wheels at +Z, front lamps at +Z, rear lamps at -Z
    if 'wheel_FL' in wc and 'wheel_RL' in wc:
        if not (wc['wheel_FL'][2] > 0 and wc['wheel_RL'][2] < 0):
            problems.append("front wheels not at +Z")
        if not (wc['wheel_FL'][0] > 0 and wc['wheel_FR'][0] < 0):
            problems.append("left/right wheel naming vs +X")
    if 'lamp_front' in nd and 'lamp_rear' in nd:
        if not (nd['lamp_front']['min'][2] > 0.5 * gmax[2] * 0.5):
            problems.append("lamp_front not at front (+Z)")
        if not (nd['lamp_rear']['max'][2] < 0):
            problems.append("lamp_rear not at rear (-Z)")
    for n in ('body', 'glass', 'trim', 'interior', 'lamp_front', 'lamp_rear'):
        if n in nd and any(abs(v) > 1e-6 for v in nd[n]['translation']):
            problems.append(n + " has non-zero translation (origin should be ground centre)")
    # wipers: pivoted nodes (identity rotation/scale) with mesh local to the pivot,
    # based at the lower front windscreen so the runtime can rotate them about the glass normal.
    for wn in ('wiper_0', 'wiper_1'):
        if wn in nd:
            n = nd[wn]
            if any(abs(a - b) > 1e-4 for a, b in zip(n['rotation'], [0, 0, 0, 1])):
                problems.append(wn + " has rotation")
            if any(abs(a - 1.0) > 1e-4 for a in n['scale']):
                problems.append(wn + " has scale")
            if not (n['translation'][1] > 0.75 and n['translation'][2] > 0.20):
                problems.append("%s pivot not on lower front windscreen: %s" % (wn, n['translation']))
            if max(abs(v) for v in n['lmin'] + n['lmax']) > 1.0:
                problems.append(wn + " mesh not pivot-local")
    # nodding dog: two pivot-local nodes on the passenger side of the dashboard;
    # the head pivot sits on the neck above the base pivot so the runtime can tilt it.
    for dn in ('nodding_dog_base', 'nodding_dog_head'):
        if dn in nd:
            n = nd[dn]
            if any(abs(a - b) > 1e-4 for a, b in zip(n['rotation'], [0, 0, 0, 1])):
                problems.append(dn + " has rotation")
            if any(abs(a - 1.0) > 1e-4 for a in n['scale']):
                problems.append(dn + " has scale")
            if max(abs(v) for v in n['lmin'] + n['lmax']) > 0.5:
                problems.append(dn + " mesh not pivot-local")
            t = n['translation']
            if dn == 'nodding_dog_base' and not (0.85 < t[1] < 0.99 and 0.15 < t[2] < 0.75 and -0.55 < t[0] < -0.10):
                problems.append("%s pivot not on the passenger-side dashboard: %s" % (dn, t))
    if 'nodding_dog_base' in nd and 'nodding_dog_head' in nd:
        tb = nd['nodding_dog_base']['translation']
        th = nd['nodding_dog_head']['translation']
        if not (0.07 < th[1] - tb[1] < 0.14):
            problems.append("nodding_dog_head pivot not above base: %s vs %s" % (th, tb))
        if abs(th[0] - tb[0]) > 0.02 or abs(th[2] - tb[2]) > 0.02:
            problems.append("nodding_dog_head pivot off the neck axis: %s vs %s" % (th, tb))
        dmax = max(nd[dn]['max'][1] for dn in ('nodding_dog_base', 'nodding_dog_head'))
        dmin = min(nd[dn]['min'][1] for dn in ('nodding_dog_base', 'nodding_dog_head'))
        if dmin < tb[1] - 0.01:
            problems.append("nodding dog sinks below its dashboard mount (%.4f vs %.4f)" % (dmin, tb[1]))
        if dmax > 1.16:
            problems.append("nodding dog top %.4f too tall for the cabin" % dmax)
    # steering wheel origin at its own centre: bounds centred around origin
    if 'steering_wheel' in nd:
        n = nd['steering_wheel']
        cx = [(n['lmin'][k] + n['lmax'][k]) * 0.5 for k in range(3)]
        if max(abs(c) for c in cx) > 0.03:
            problems.append("steering_wheel bounds centre off origin: %s" % cx)
    if 'glass' in mats:
        gm = next(m for m in js['materials'] if m.get('name') == 'glass')
        if gm.get('alphaMode') != 'BLEND':
            problems.append("glass material alphaMode != BLEND")
        if gm['pbrMetallicRoughness']['baseColorFactor'][3] >= 0.95:
            problems.append("glass not translucent")
    # cabin opening: exterior paint must not bridge the cabin at beltline height
    ap = CABIN_APERTURE.get(os.path.splitext(os.path.basename(path))[0])
    if ap and 'body' in nd:
        blocking = 0
        for node in nodes:
            if node.get('name') != 'body':
                continue
            t = node.get('translation', [0, 0, 0])
            r = node.get('rotation', [0, 0, 0, 1])
            sc = node.get('scale', [1, 1, 1])
            for prim in js['meshes'][node['mesh']]['primitives']:
                mname = mats[prim['material']] if 'material' in prim else ''
                if mname not in ('paint_primary', 'paint_secondary', 'paint_accent'):
                    continue
                if 'indices' not in prim:
                    continue
                pos = read_accessor(js, binchunk, prim['attributes']['POSITION'])
                idx = read_accessor(js, binchunk, prim['indices'])
                wpos = []
                for p in pos:
                    q = quat_rot(r, p)
                    wpos.append((q[0] * sc[0] + t[0], q[1] * sc[1] + t[1], q[2] * sc[2] + t[2]))
                for i in range(0, len(idx) - 2, 3):
                    a, b, c = wpos[idx[i]], wpos[idx[i + 1]], wpos[idx[i + 2]]
                    cx = (a[0] + b[0] + c[0]) / 3.0
                    cy = (a[1] + b[1] + c[1]) / 3.0
                    cz = (a[2] + b[2] + c[2]) / 3.0
                    if abs(cx) >= ap['x_half'] or cz <= ap['f_rear'] or cz >= ap['f_front'] or cy <= 0.84 or cy >= 1.0:
                        continue
                    e1 = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
                    e2 = (c[0] - a[0], c[1] - a[1], c[2] - a[2])
                    nx = e1[1] * e2[2] - e1[2] * e2[1]
                    ny = e1[2] * e2[0] - e1[0] * e2[2]
                    nz = e1[0] * e2[1] - e1[1] * e2[0]
                    nl = math.sqrt(nx * nx + ny * ny + nz * nz)
                    if nl > 1e-9 and ny / nl > 0.55:
                        blocking += 1
        if blocking:
            problems.append("cabin aperture blocked by %d upward-facing hull triangles" % blocking)
    report['problems'] = problems
    if verbose:
        print("=== %s (%d bytes) ===" % (os.path.basename(path), nbytes))
        print(" nodes:", [(n, nd[n]['tris']) for n in nd])
        print(" tris:", total_tris, " bbox min", report['bbox']['min'], "max", report['bbox']['max'],
              "size", report['bbox']['size'])
        print(" materials:", mats)
        for w in ('wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'):
            if w in nd:
                n = nd[w]
                r = (n['max'][1] - n['min'][1]) / 2
                print("  %s center=%s radius_y=%.4f width_x=%.4f tris=%d" % (
                    w, n['translation'], r, n['max'][0] - n['min'][0], n['tris']))
        print(" problems:", problems if problems else "NONE")
    return report


CAR_META = {
    'aigle_r4': {
        'name': 'Aigle R4',
        'class': 'modern AWD turbo rally hatchback',
        'primaryColor': '#1b4fa3',
        'secondaryColor': '#eef0ee',
        'accentColor': '#d4211d',
        'racingNumber': '24',
        'rimStyle': '5-spoke white',
    },
    'nord_73': {
        'name': 'Nord 73',
        'class': 'classic 1970s RWD rally coupe',
        'primaryColor': '#efe6d2',
        'secondaryColor': '#1c5b3a',
        'accentColor': '#c9281f',
        'racingNumber': '73',
        'rimStyle': 'minilite-style 8-spoke silver',
    },
    'vif_s2': {
        'name': 'Vif S2',
        'class': 'compact 1990s-style FWD rally hot hatch',
        'primaryColor': '#d8341f',
        'secondaryColor': '#f0f0ee',
        'accentColor': '#3a3d42',
        'racingNumber': '12',
        'rimStyle': 'white 12-spoke',
    },
}
R4 = 4


def r4(x):
    return round(float(x) + 0.0, R4)


def build_car_entry(report, glb_path):
    key = os.path.splitext(os.path.basename(glb_path))[0]
    nd = report['nodes']
    wc = {w: nd[w]['translation'] for w in ('wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR')}
    centers = {
        'FL': [r4(v) for v in wc['wheel_FL']],
        'FR': [r4(v) for v in wc['wheel_FR']],
        'RL': [r4(v) for v in wc['wheel_RL']],
        'RR': [r4(v) for v in wc['wheel_RR']],
    }
    radii = [(nd[w]['lmax'][1] - nd[w]['lmin'][1]) * 0.5 for w in wc]
    widths = [nd[w]['lmax'][0] - nd[w]['lmin'][0] for w in wc]
    wheelbase = (wc['wheel_FL'][2] + wc['wheel_FR'][2]) * 0.5 - (wc['wheel_RL'][2] + wc['wheel_RR'][2]) * 0.5
    track_f = wc['wheel_FL'][0] - wc['wheel_FR'][0]
    track_r = wc['wheel_RL'][0] - wc['wheel_RR'][0]
    bb = report['bbox']
    meta = CAR_META.get(key, {})
    sw = nd.get('steering_wheel', {})
    sw_world = sw.get('translation', [0, 0, 0])
    entry = {
        'name': meta.get('name', key),
        'class': meta.get('class', ''),
        'file': os.path.basename(glb_path),
        'bytes': report['bytes'],
        'triangles': report['triangles'],
        'bbox': {
            'min': [r4(v) for v in bb['min']],
            'max': [r4(v) for v in bb['max']],
            'size': [r4(v) for v in bb['size']],
        },
        'dimensions': {
            'length': r4(bb['size'][2]),
            'width': r4(bb['size'][0]),
            'height': r4(bb['size'][1]),
        },
        'wheelbase': r4(wheelbase),
        'track': r4((track_f + track_r) * 0.5),
        'trackFront': r4(track_f),
        'trackRear': r4(track_r),
        'wheelRadius': r4(sum(radii) / len(radii)),
        'wheelWidth': r4(sum(widths) / len(widths)),
        'wheelCenters': centers,
        'wheelTriangles': {w: nd[w]['tris'] for w in wc},
        'steeringWheelCenter': [r4(v) for v in sw_world],
        'noddingDog': ({
            'basePivot': [r4(v) for v in nd['nodding_dog_base']['translation']],
            'headPivot': [r4(v) for v in nd['nodding_dog_head']['translation']],
            'bbox': {
                'min': [r4(min(nd[dn]['min'][k] for dn in ('nodding_dog_base', 'nodding_dog_head'))) for k in range(3)],
                'max': [r4(max(nd[dn]['max'][k] for dn in ('nodding_dog_base', 'nodding_dog_head'))) for k in range(3)],
            },
        } if 'nodding_dog_base' in nd and 'nodding_dog_head' in nd else {}),
        'nodes': list(nd.keys()),
        'nodeTriangles': {k: nd[k]['tris'] for k in nd},
        'materials': report['materials'],
        'colors': {k: meta[k] for k in ('primaryColor', 'secondaryColor', 'accentColor') if k in meta},
        'rimStyle': meta.get('rimStyle', ''),
        'racingNumber': meta.get('racingNumber', ''),
        'checks': {'passed': not report['problems'], 'problems': report['problems']},
    }
    return key, entry


def write_cars_json(reports, out_path):
    cars = {}
    for glb_path, rep in reports:
        k, e = build_car_entry(rep, glb_path)
        cars[k] = e
    doc = {
        'generatedBy': 'assets_src/blender/inspect_glb.py (measured from the exported GLBs)',
        'convention': {
            'units': 'metres',
            'up': '+Y',
            'front': '+Z',
            'left': '+X (wheel_FL / wheel_RL have positive X, wheel_FR / wheel_RR negative X)',
            'origin': 'ground-plane centre midway between the axles (y=0 at bottom of tyres, x=0 centreline, z=0 between axles)',
            'wheelSpinAxis': 'X (each wheel node has identity rotation and its origin at the wheel centre)',
        },
        'cars': cars,
    }
    with open(out_path, 'w') as fh:
        json.dump(doc, fh, indent=2)
        fh.write('\n')
    print("WROTE", out_path, "(%d cars)" % len(cars))


if __name__ == '__main__':
    argv = sys.argv[1:]
    json_out = None
    if '--cars-json' in argv:
        i = argv.index('--cars-json')
        json_out = argv[i + 1]
        del argv[i:i + 2]
    args = [a for a in argv if not a.startswith('--')]
    reps = []
    for p in args:
        reps.append((p, inspect(p)))
    if json_out:
        write_cars_json(reps, json_out)
