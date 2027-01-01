"""rlib.py - procedural rally car construction library (Blender 4.5, headless).

Authoring space ("car space"): x = car left (+x = glTF +X), f = forward
(+f = front = glTF +Z), z = up (= glTF +Y).  Blender world coordinates are
B(x,f,z) = (x, -f, z); the glTF exporter (Y-up) maps that to (x, z, f):
X right/left, Y up, Z forward.  Origin = ground centre between the axles.
"""
import bpy
import bmesh
import math
from mathutils import Vector, Matrix, Euler

# ----------------------------------------------------------------------------
# small helpers
# ----------------------------------------------------------------------------

def B(x, f, z):
    return Vector((x, -f, z))


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def smooth(t):
    t = clamp(t)
    return t * t * (3 - 2 * t)


def rot_car(d, rot):
    """Rotate a car-space direction/offset by Euler XYZ (deg) defined in
    Blender space around the car-space origin."""
    if rot is None:
        return Vector(d)
    b = Vector((d[0], -d[1], d[2]))
    b = Euler([math.radians(a) for a in rot], 'XYZ').to_matrix() @ b
    return Vector((b.x, -b.y, b.z))


def _centroid(ring):
    n = len(ring)
    return (sum(p[0] for p in ring) / n, sum(p[1] for p in ring) / n, sum(p[2] for p in ring) / n)


# ----------------------------------------------------------------------------
# materials
# ----------------------------------------------------------------------------

def make_mat(name, color, metallic=0.0, roughness=0.5, alpha=1.0,
             emission=None, emit_strength=0.0, backface_cull=True):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Alpha"].default_value = alpha
    if emission is not None:
        b.inputs["Emission Color"].default_value = (*emission, 1.0)
        b.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        m.blend_method = 'BLEND'
        m.surface_render_method = 'BLENDED'
        m.use_backface_culling = False
    else:
        m.blend_method = 'OPAQUE'
        m.surface_render_method = 'DITHERED'
        m.use_backface_culling = backface_cull
    return m


# ----------------------------------------------------------------------------
# Part: accumulates bmesh geometry and becomes one named object
# ----------------------------------------------------------------------------

class Part:
    def __init__(self, name, mats):
        self.name = name
        self.mats = list(mats)
        self.bm = bmesh.new()

    def mi(self, mat):
        return self.mats.index(mat)

    def finalize(self, smooth_angle=35.0, recalc=True, location=None):
        bm = self.bm
        if recalc:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        thr = math.radians(smooth_angle)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2:
                try:
                    ang = e.calc_face_angle(0.0)
                except Exception:
                    ang = 0.0
                e.smooth = ang < thr
            else:
                e.smooth = False
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        for m in self.mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        if location is not None:
            ob.location = B(*location)
        return ob


def add_raw(part, verts, faces, mat, smooth=True):
    mi = part.mi(mat)
    bm = part.bm
    vs = [bm.verts.new(B(*v)) for v in verts]
    out = []
    for idx in faces:
        try:
            f = bm.faces.new([vs[i] for i in idx])
        except ValueError:
            continue
        f.material_index = mi
        f.smooth = smooth
        out.append(f)
    return out


def loft(part, rings, mat, closed=True, cap_start=True, cap_end=True, loop=False, smooth=True):
    """Loft a list of rings (each ring = list of car-space points, same count)."""
    mi = part.mi(mat)
    bm = part.bm
    V = [[bm.verts.new(B(*p)) for p in ring] for ring in rings]
    n = len(rings[0])
    faces = []
    m = n if closed else n - 1
    pairs = [(i, i + 1) for i in range(len(V) - 1)]
    if loop:
        pairs.append((len(V) - 1, 0))
    for i, k in pairs:
        a, b = V[i], V[k]
        for j in range(m):
            j2 = (j + 1) % n
            try:
                f = bm.faces.new((a[j], a[j2], b[j2], b[j]))
            except ValueError:
                continue
            f.material_index = mi
            f.smooth = smooth
            faces.append(f)
    if closed and not loop:
        if cap_start:
            c = bm.verts.new(B(*_centroid(rings[0])))
            for j in range(n):
                j2 = (j + 1) % n
                try:
                    f = bm.faces.new((c, V[0][j2], V[0][j]))
                except ValueError:
                    pass
                else:
                    f.material_index = mi
                    f.smooth = smooth
                    faces.append(f)
        if cap_end:
            c = bm.verts.new(B(*_centroid(rings[-1])))
            for j in range(n):
                j2 = (j + 1) % n
                try:
                    f = bm.faces.new((c, V[-1][j], V[-1][j2]))
                except ValueError:
                    pass
                else:
                    f.material_index = mi
                    f.smooth = smooth
                    faces.append(f)
    return faces


def add_ellipsoid(part, center, radii, mat, segs=14, rings=7, xf=None, smooth=True):
    """Closed ellipsoid built from horizontal rings. `xf(x, f, z) -> (x, f, z)` maps
    local car-space points into the part's coordinate frame (used by the nodding dog)."""
    cx, cf, cz = center
    rx, rf, rz = radii
    n = max(4, rings)
    ring_list = []
    for i in range(n + 1):
        phi = -math.pi * 0.5 + math.pi * i / n
        rr = max(0.0005, math.cos(phi))
        z = cz + rz * math.sin(phi)
        ring = []
        for k in range(segs):
            a = 2 * math.pi * k / segs
            p = (cx + rx * rr * math.cos(a), cf + rf * rr * math.sin(a), z)
            ring.append(xf(*p) if xf else p)
        ring_list.append(ring)
    return loft(part, ring_list, mat, closed=True, cap_start=True, cap_end=True, smooth=smooth)


def add_box(part, center, size, mat, bevel=0.0, segs=2, rot=None, smooth=True):
    """Axis-aligned beveled box. center/size in car-space; rot = Euler deg (Blender space)."""
    mi = part.mi(mat)
    bm = part.bm
    sx, sf, sz = size
    before = set(bm.faces)
    ret = bmesh.ops.create_cube(bm, size=1.0)
    vs = list(ret['verts'])
    for v in vs:
        v.co.x *= sx
        v.co.y *= sf
        v.co.z *= sz
    if bevel > 0.0:
        edges = set()
        for v in vs:
            edges.update(v.link_edges)
        bmesh.ops.bevel(bm, geom=list(vs) + list(edges), offset=bevel, offset_type='OFFSET',
                        segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
    newf = [f for f in bm.faces if f not in before]
    allv = set()
    for f in newf:
        allv.update(f.verts)
    M = Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4() if rot else Matrix.Identity(4)
    mat4 = Matrix.Translation(B(*center)) @ M
    for v in allv:
        v.co = mat4 @ v.co
    for f in newf:
        f.material_index = mi
        f.smooth = smooth
    return newf


def _ring_offsets(radius, segs, axis, h, r2=None):
    """Two rings of local car-space offsets for a cylinder."""
    res = []
    for sign, r in ((-1.0, radius), (1.0, radius if r2 is None else r2)):
        pts = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            u, v = math.cos(a) * r, math.sin(a) * r
            if axis == 'x':
                pts.append((sign * h, u, v))
            elif axis == 'f':
                pts.append((u, sign * h, v))
            else:
                pts.append((u, v, sign * h))
        res.append(pts)
    return res


def add_cylinder(part, center, radius, depth, mat, axis='x', segs=24, r2=None, rot=None,
                 cap=True, smooth=True):
    h = depth * 0.5
    c = Vector(center)
    rings = []
    for offs in _ring_offsets(radius, segs, axis, h, r2):
        ring = []
        for d in offs:
            p = c + rot_car(Vector(d), rot)
            ring.append((p.x, p.y, p.z))
        rings.append(ring)
    return loft(part, rings, mat, closed=True, cap_start=cap, cap_end=cap, smooth=smooth)


def revolve_x(part, profile, mat, segs=48, outward=1, center=(0.0, 0.0, 0.0),
              closed_profile=True, smooth=True, closed_loop=True):
    """Surface of revolution about the local X axis.  profile = [(axial, radius), ...]."""
    cx, cf, cz = center
    rings = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rings.append([(cx + outward * ax, cf + r * ca, cz + r * sa) for (ax, r) in profile])
    return loft(part, rings, mat, closed=closed_profile, cap_start=False, cap_end=False,
                loop=closed_loop, smooth=smooth)


def revolve_f(part, profile, mat, center=(0.0, 0.0, 0.0), segs=24, closed_profile=True,
              smooth=True):
    """Surface of revolution about the car-space f axis (exhaust tips etc.).
    profile = [(axial offset along +f, radius), ...]."""
    cx, cf, cz = center
    rings = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rings.append([(cx + r * ca, cf + ax, cz + r * sa) for (ax, r) in profile])
    return loft(part, rings, mat, closed=closed_profile, cap_start=False, cap_end=False,
                loop=True, smooth=smooth)


def rounded_rect(w, h, n=16, power=0.5):
    """Superellipse-like rounded rectangle, centered, CCW, n points (closed)."""
    pts = []
    for k in range(n):
        a = 2 * math.pi * k / n + math.pi / n
        c, s = math.cos(a), math.sin(a)
        u = (w * 0.5) * math.copysign(abs(c) ** power, c)
        v = (h * 0.5) * math.copysign(abs(s) ** power, s)
        pts.append((u, v))
    return pts


def tube(part, path, radius, mat, sides=8, closed_path=False, cap=True, smooth=True):
    pts = [Vector(p) for p in path]
    n = len(pts)
    tangents = []
    for i in range(n):
        if closed_path:
            t = pts[(i + 1) % n] - pts[(i - 1) % n]
        elif i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized())
    t0 = tangents[0]
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    nrm = (ref - t0 * ref.dot(t0)).normalized()
    rings = []
    for i in range(n):
        t = tangents[i]
        if i > 0:
            nrm = nrm - t * nrm.dot(t)
            if nrm.length < 1e-7:
                nrm = t.cross(Vector((0, 0, 1)))
            nrm.normalize()
        b = t.cross(nrm).normalized()
        r_i = radius[i] if isinstance(radius, (list, tuple)) else radius
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            p = pts[i] + nrm * (math.cos(a) * r_i) + b * (math.sin(a) * r_i)
            ring.append((p.x, p.y, p.z))
        rings.append(ring)
    return loft(part, rings, mat, closed=True, cap_start=cap and not closed_path,
                cap_end=cap and not closed_path, loop=closed_path, smooth=smooth)


def sweep(part, centers, normals, profile, mat, closed_path=False, cap=True, smooth=True,
          up_hint=None):
    """Sweep a 2D profile (u = across, v = along `normals`) along centres.
    If normals is None, parallel transport is used (u ~ binormal, v ~ normal)."""
    pts = [Vector(p) for p in centers]
    n = len(pts)
    tangents = []
    for i in range(n):
        if closed_path:
            t = pts[(i + 1) % n] - pts[(i - 1) % n]
        elif i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized())
    rings = []
    nrm = None
    for i in range(n):
        t = tangents[i]
        if normals is not None:
            nv = Vector(normals[i])
            nv = nv - t * nv.dot(t)
            if nv.length < 1e-7:
                nv = t.cross(Vector((0, 0, 1)))
            nv.normalize()
            ac = t.cross(nv).normalized()
        else:
            if nrm is None:
                ref = Vector(up_hint) if up_hint is not None else (
                    Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0)))
                nrm = (ref - t * ref.dot(t)).normalized()
            else:
                nrm = (nrm - t * nrm.dot(t)).normalized()
            nv = nrm
            ac = t.cross(nv).normalized()
        ring = []
        for (u, v) in profile:
            p = pts[i] + ac * u + nv * v
            ring.append((p.x, p.y, p.z))
        rings.append(ring)
    return loft(part, rings, mat, closed=True, cap_start=cap and not closed_path,
                cap_end=cap and not closed_path, loop=closed_path, smooth=smooth)


def sweep_ribbon(part, centers, normals, width, out_t, in_t, mat, power=0.45, pts=12,
                 closed_path=False, cap=True, width_fn=None):
    """Sweep a rounded-rectangle ribbon (across = width, normal = thickness)."""
    profile = [(u, v) for (u, v) in rounded_rect(1.0, out_t + in_t, pts, power)]
    # shift v so the section spans [-in_t, +out_t]
    profile = [(u, v + (out_t - in_t) * 0.5) for (u, v) in profile]
    if width_fn is None:
        prof = [(u * width, v) for (u, v) in profile]
        return sweep(part, centers, normals, prof, mat, closed_path, cap)
    centers = [Vector(p) for p in centers]
    n = len(centers)
    tangents = []
    for i in range(n):
        if closed_path:
            t = centers[(i + 1) % n] - centers[(i - 1) % n]
        elif i == 0:
            t = centers[1] - centers[0]
        elif i == n - 1:
            t = centers[-1] - centers[-2]
        else:
            t = centers[i + 1] - centers[i - 1]
        tangents.append(t.normalized())
    rings = []
    for i in range(n):
        t = tangents[i]
        nv = Vector(normals[i])
        nv = (nv - t * nv.dot(t)).normalized()
        ac = t.cross(nv).normalized()
        w = width_fn(i / (n - 1)) if n > 1 else width
        ring = []
        for (u, v) in profile:
            p = centers[i] + ac * (u * w) + nv * v
            ring.append((p.x, p.y, p.z))
        rings.append(ring)
    return loft(part, rings, mat, closed=True, cap_start=cap and not closed_path,
                cap_end=cap and not closed_path, loop=closed_path)


def catmull(points, sub=4, closed=False):
    """Catmull-Rom smoothing of a polyline (list of car-space tuples/Vectors)."""
    P = [Vector(p) for p in points]
    n = len(P)
    out = []
    segs = n if closed else n - 1
    for i in range(segs):
        p0 = P[(i - 1) % n] if (closed or i > 0) else P[0]
        p1 = P[i]
        p2 = P[(i + 1) % n]
        p3 = P[(i + 2) % n] if (closed or i + 2 < n) else P[n - 1]
        for s in range(sub):
            t = s / sub
            t2, t3 = t * t, t * t * t
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                       (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append((q.x, q.y, q.z))
    if not closed:
        out.append(tuple(P[-1]))
    return out


def build_cockpit_wiper(part, can, pts, width, out_t, in_t, mat, sub=4, lift=0.004):
    """Build a windscreen wiper ribbon into `part` in pivot-local coordinates.

    `pts` is the parked (f, k) canopy path; the LAST point becomes the pivot
    (node origin), so meshes stay around the origin and the runtime rotates the
    part around the local windscreen normal. Returns the pivot in car space
    (Blender x, f, z; export maps it to GLB x, y, z).
    """
    cs, ns = [], []
    for p in catmull([(f, k, 0.0) for (f, k) in pts], sub=sub):
        i = can.station_f(p[0])
        cs.append(can.p(i, p[1]) + can.n(i, p[1]) * lift)
        ns.append(can.n(i, p[1]))
    pivot = cs[-1]
    sweep_ribbon(part, [c - pivot for c in cs], ns, width, out_t, in_t, mat)
    return (pivot.x, pivot.y, pivot.z)


def make_dog_materials():
    """Classic tan plush nodding-dog materials (shared names across all cars)."""
    fur = make_mat("dog_fur", (0.58, 0.30, 0.11), 0.0, 0.94)
    cream = make_mat("dog_cream", (0.86, 0.74, 0.52), 0.0, 0.92)
    dark = make_mat("dog_dark", (0.075, 0.042, 0.026), 0.0, 0.62)
    collar = make_mat("dog_collar", (0.46, 0.018, 0.014), 0.0, 0.58)
    return fur, cream, dark, collar


def build_nodding_dog(base, head, fur, cream, dark, collar, metal, base_mat,
                      pivot, yaw_deg=143.0, scale=0.72):
    """Build a classic tan plush dashboard dog into two pivoted nodes.

    `base` holds the magnet pad, sitting body, paws, collar, tail and neck spring
    (mesh local to `pivot` on the dashboard). `head` holds the spring-mounted head,
    snout, floppy ears and tongue with its origin at the neck pivot so the runtime
    can nod/tilt it. Both nodes face `yaw_deg` in car space (0 = +f, 90 = +x).
    Returns (base_pivot, head_pivot) in car space.
    """
    cos_y, sin_y = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))
    neck_z = 0.150

    def dw(x, f, z):
        x *= scale; f *= scale; z *= scale
        return (x * cos_y + f * sin_y, -x * sin_y + f * cos_y, z)

    def ell(part, center, radii, mat, segs=14, rings=7, xf=dw):
        return add_ellipsoid(part, center, radii, mat, segs=segs, rings=rings, xf=xf)

    def coil(part, z0, z1, radius, turns, wire, mat, xf=dw, sides=6):
        pts = []
        n = max(8, int(turns * 14))
        for i in range(n + 1):
            t = i / n
            a = 2 * math.pi * turns * t
            pts.append(xf(radius * math.cos(a), radius * math.sin(a), z0 + (z1 - z0) * t))
        tube(part, pts, wire * scale, mat, sides=sides)

    def torus(part, center, major, minor, mat, xf=dw, segs=20, sides=8):
        cx, cf, cz = center
        rings = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            ring = []
            for k in range(sides):
                b = 2 * math.pi * k / sides
                r = major + minor * math.cos(b)
                ring.append(xf(cx + r * ca, cf + r * sa, cz + minor * math.sin(b)))
            rings.append(ring)
        loft(part, rings, mat, closed=True, cap_start=False, cap_end=False, loop=True)

    # ---- base node: pad, magnet, seated plush body, legs, tail, collar, spring
    ell(base, (0.0, 0.0, 0.005), (0.043, 0.043, 0.005), base_mat, segs=18, rings=4)
    ell(base, (0.0, 0.0, 0.014), (0.034, 0.034, 0.007), metal, segs=18, rings=4)
    ell(base, (0.0, -0.004, 0.077), (0.050, 0.054, 0.062), fur, segs=18, rings=9)
    ell(base, (0.0, 0.030, 0.070), (0.032, 0.033, 0.044), cream, segs=16, rings=8)
    for sx in (-1.0, 1.0):
        ell(base, (sx * 0.036, -0.024, 0.047), (0.024, 0.032, 0.032), fur, segs=14, rings=7)
        ell(base, (sx * 0.024, 0.040, 0.044), (0.014, 0.015, 0.036), fur, segs=12, rings=6)
        ell(base, (sx * 0.024, 0.048, 0.022), (0.017, 0.023, 0.013), cream, segs=12, rings=6)
    tube(base, [dw(0.0, -0.048, 0.050), dw(0.0, -0.066, 0.062), dw(0.0, -0.074, 0.082),
                dw(0.0, -0.070, 0.100)],
         [0.011 * scale, 0.009 * scale, 0.007 * scale, 0.004 * scale], fur, sides=8)
    torus(base, (0.0, 0.0, 0.130), 0.036, 0.0065, collar)
    ell(base, (0.0, 0.039, 0.123), (0.009, 0.005, 0.009), metal, segs=10, rings=5)
    coil(base, 0.132, 0.154, 0.014, 2.3, 0.0026, metal)

    # ---- head node: mesh local to the neck pivot (origin at 0, 0, neck_z)
    def dh(x, f, z):
        return dw(x, f, z)

    ell(head, (0.0, 0.010, 0.042), (0.052, 0.054, 0.048), fur, segs=18, rings=9, xf=dh)
    ell(head, (0.0, 0.056, 0.032), (0.028, 0.034, 0.024), cream, segs=16, rings=8, xf=dh)
    ell(head, (0.0, 0.089, 0.038), (0.011, 0.009, 0.009), dark, segs=10, rings=5, xf=dh)
    ell(head, (0.0, 0.087, 0.018), (0.010, 0.013, 0.005), collar, segs=10, rings=5, xf=dh)
    for sx in (-1.0, 1.0):
        ell(head, (sx * 0.022, 0.056, 0.061), (0.0075, 0.005, 0.008), dark, segs=10, rings=5, xf=dh)
        ell(head, (sx * 0.053, 0.004, 0.031), (0.013, 0.027, 0.046), dark, segs=14, rings=7, xf=dh)

    return pivot, (pivot[0], pivot[1], pivot[2] + neck_z * scale)


def prism_z(part, poly_xf, z0, z1, mat, smooth=True):
    """Extrude a closed (x,f) polygon along z."""
    r0 = [(x, f, z0) for (x, f) in poly_xf]
    r1 = [(x, f, z1) for (x, f) in poly_xf]
    return loft(part, [r0, r1], mat, closed=True, cap_start=True, cap_end=True, smooth=smooth)


def mirror_half(half):
    """half: list of (x,f) points from centre-front to centre-rear with x>=0.
    Returns a closed polygon mirrored on x."""
    pts = list(half)
    inner = list(reversed(half))
    for (x, f) in inner:
        if abs(x) > 1e-9:
            pts.append((-x, f))
    return pts


def side_disc(part, hull, side, f_c, z_c, radius, mat, proud=0.005, thick=0.004, segs=28,
              segs_r=(0.55, 1.0), embed=0.02):
    """Conforming round decal/disc on the hull flank (closed solid)."""
    mi = part.mi(mat)
    bm = part.bm
    # local polar grid in (f,z)
    angs = [2 * math.pi * k / segs for k in range(segs)]
    rings_xz = []
    for rr in (0.0,) + tuple(segs_r):
        if rr == 0.0:
            rings_xz.append([(f_c, z_c)])
        else:
            rings_xz.append([(f_c + radius * rr * math.cos(a), z_c + radius * rr * math.sin(a))
                             for a in angs])

    def x_at(f, z, extra):
        return side * (hull.side_x(f, z) + extra)

    v_outer = []
    for ring in rings_xz:
        v_outer.append([bm.verts.new(B(x_at(f, z, proud + thick), f, z)) for (f, z) in ring])
    # front face
    c0 = v_outer[0][0]
    for k in range(segs):
        k2 = (k + 1) % segs
        f = bm.faces.new((c0, v_outer[1][k], v_outer[1][k2]))
        f.material_index = mi
    for ri in range(1, len(v_outer) - 1):
        a, b = v_outer[ri], v_outer[ri + 1]
        for k in range(segs):
            k2 = (k + 1) % segs
            f = bm.faces.new((a[k], b[k], b[k2], a[k2]))
            f.material_index = mi
    # side wall from outer back to inner (at -embed)
    last = rings_xz[-1]
    v_in = [bm.verts.new(B(x_at(f, z, proud - embed), f, z)) for (f, z) in last]
    a, b = v_outer[-1], v_in
    for k in range(segs):
        k2 = (k + 1) % segs
        f = bm.faces.new((a[k], b[k], b[k2], a[k2]))
        f.material_index = mi
    ci = bm.verts.new(B(x_at(f_c, z_c, proud - embed), f_c, z_c))
    for k in range(segs):
        k2 = (k + 1) % segs
        f = bm.faces.new((ci, b[k2], b[k]))
        f.material_index = mi


def side_strip(part, hull, side, f0, f1, z_c, height, thick, mat, lift=0.001, embed=0.006,
               n=10, z_fn=None):
    """Conforming strip along the hull flank; z_c or z_fn(f) is the centre height."""
    rings = []
    for i in range(n + 1):
        f = lerp(f0, f1, i / n)
        zc = z_c if z_fn is None else z_fn(f)
        za, zb = zc - height * 0.5, zc + height * 0.5
        xa, xb = hull.side_x(f, za), hull.side_x(f, zb)
        ring = [
            (side * (xa + lift + thick), f, za),
            (side * (xb + lift + thick), f, zb),
            (side * (xb - embed), f, zb),
            (side * (xa - embed), f, za),
        ]
        rings.append(ring)
    return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)


def chrome_bumper(part, path_xf, z_c, mat, height=0.080, thick=0.044, n=14, power=0.55,
                  z_fn=None, scale_fn=None):
    """Wrapped bumper bar. Path ordered so that outward = (t_f, -t_x):
    front bumper: left(+x) -> right(-x); rear bumper: right(-x) -> left(+x)."""
    pts = [Vector((x, f, z_c if z_fn is None else z_fn(i / (len(path_xf) - 1))))
           for i, (x, f) in enumerate(path_xf)]
    n = len(pts)
    normals = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        t.normalize()
        normals.append(Vector((t.y, -t.x, 0.0)))
    base = rounded_rect(height, thick, n=12, power=power)
    # per-ring profile scaling (taper the ends)
    centers = [(p.x, p.y, p.z) for p in pts]
    rings = []
    for i in range(n):
        sc = 1.0 if scale_fn is None else scale_fn(i / (n - 1))
        ring = []
        for (u, v) in base:
            pr = pts[i] + Vector((0, 0, u * sc)) + normals[i] * (v * sc)
            ring.append((pr.x, pr.y, pr.z))
        rings.append(ring)
    return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)


# ----------------------------------------------------------------------------
# panels (rounded-rect slabs extruded along f)
# ----------------------------------------------------------------------------

def panel_f(part, poly_xz, f0, f1, mat, smooth=True):
    """Extrude a closed (x,z) polygon (car-space, CCW when looking from +f?) along f."""
    r0 = [(x, f0, z) for (x, z) in poly_xz]
    r1 = [(x, f1, z) for (x, z) in poly_xz]
    return loft(part, [r0, r1], mat, closed=True, cap_start=True, cap_end=True, smooth=smooth)


def rect_poly_xz(x0, x1, z0, z1, r=0.02, n=20):
    """Rounded rectangle outline in the XZ plane, CCW (x right, z up)."""
    pts = rounded_rect(x1 - x0, z1 - z0, n=n, power=0.5 if r > 0 else 1.0)
    cx, cz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
    # rounded_rect is CCW in (u,v); map u->x, v->z
    return [(cx + u, cz + v) for (u, v) in pts]


# ----------------------------------------------------------------------------
# Hull: lofted lower body with evaluation helpers
# ----------------------------------------------------------------------------

def make_hull_right_half(st):
    """Right-half profile (+x) from bottom centre (index 0) to top centre (index 10)."""
    f = st['f']
    zb, zs, zt = st['zb'], st['zs'], st['zt']
    wb, wm, ws = st['wb'], st['wm'], st['ws']
    zm = st.get('zm', lerp(zb, zs, 0.58))
    wl = st.get('wl', lerp(wb, wm, 0.74))
    zl = st.get('zl', lerp(zb + 0.055, zm, 0.55))
    wh = st.get('wh', lerp(wm, ws, 0.56))
    zh = st.get('zh', lerp(zm, zs - 0.015, 0.56))
    crown = zt - zs
    p = [
        (0.0, zb),
        (wb * 0.55, zb),
        (wb, zb + 0.038),
        (wl, zl),
        (wm, zm),
        (wh, zh),
        (ws, zs - 0.022),
        (ws * 0.962, zs + 0.006),
        (ws * 0.80, zs + crown * 0.42),
        (ws * 0.48, zs + crown * 0.84),
        (0.0, zt),
    ]
    return p


def make_hull_ring(st):
    rh = make_hull_right_half(st)
    ring = rh + [(-x, z) for (x, z) in reversed(rh[1:-1])]
    return [(x, st['f'], z) for (x, z) in ring]


class Hull:
    def __init__(self, stations):
        self.st = sorted(stations, key=lambda s: s['f'])
        self.fs = [s['f'] for s in self.st]
        self.rings3 = [make_hull_ring(s) for s in self.st]
        self.rings2 = [[(p[0], p[2]) for p in ring] for ring in self.rings3]
        self.n = len(self.rings2[0])

    def ring_at(self, f):
        fs = self.fs
        if f <= fs[0]:
            return self.rings2[0]
        if f >= fs[-1]:
            return self.rings2[-1]
        for i in range(len(fs) - 1):
            if fs[i] <= f <= fs[i + 1]:
                t = (f - fs[i]) / (fs[i + 1] - fs[i])
                return [(lerp(a[0], b[0], t), lerp(a[1], b[1], t))
                        for a, b in zip(self.rings2[i], self.rings2[i + 1])]
        return self.rings2[-1]

    def top(self, f, x):
        """z of the top surface at (f, x)."""
        r = self.ring_at(f)
        x = abs(x)
        top = [r[7], r[8], r[9], r[10]]  # x decreasing to 0, z increasing
        if x >= top[0][0]:
            return top[0][1] - (x - top[0][0]) * 0.6
        for a, b in zip(top[:-1], top[1:]):
            if b[0] <= x <= a[0]:
                t = (a[0] - x) / max(1e-9, (a[0] - b[0]))
                return lerp(a[1], b[1], t)
        return top[-1][1]

    def side_x(self, f, z):
        """x (>0) of the right/left hull flank at (f, z)."""
        r = self.ring_at(f)
        side = [r[1], r[2], r[3], r[4], r[5], r[6], r[7]]
        if z <= side[0][1]:
            return side[0][0]
        for a, b in zip(side[:-1], side[1:]):
            if a[1] <= z <= b[1]:
                t = (z - a[1]) / max(1e-9, (b[1] - a[1]))
                return lerp(a[0], b[0], smooth(t) if False else t)
        # above shoulder: use top surface edge
        return side[-1][0]

    def bottom_z(self, f):
        r = self.ring_at(f)
        return r[0][1]

    def make_loft(self, part, mat):
        rings = [[(p[0], p[1], p[2]) for p in ring] for ring in self.rings3]
        return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)


def top_slab(part, surf_fn, f0, f1, x0, x1, mat, lift=0.004, thick=0.006, embed=0.006,
             nf=6, nx=3):
    """Closed slab conforming to a z = surf_fn(f, x) surface (e.g. hood stripes)."""
    rings = []
    for i in range(nf + 1):
        f = lerp(f0, f1, i / nf)
        xs = [lerp(x0, x1, k / nx) for k in range(nx + 1)]
        outer = [(x, f, surf_fn(f, x) + lift + thick) for x in xs]
        inner = [(x, f, surf_fn(f, x) + lift - embed) for x in reversed(xs)]
        rings.append(outer + inner)
    return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)


# ----------------------------------------------------------------------------
# Canopy: glass greenhouse shell with evaluation helpers
# ----------------------------------------------------------------------------

CANOPY_N = 14


class Canopy:
    """stations: list of dicts (f, zb, wb, zr, wr, crown) ordered front -> rear."""

    def __init__(self, stations):
        self.st = sorted(stations, key=lambda s: -s['f'])  # front -> rear
        self.grid = [self._ring(s) for s in self.st]

    def _ring(self, s):
        f = s['f']
        zb, wb, zr, wr = s['zb'], s['wb'], s['zr'], s['wr']
        c = s.get('crown', 0.02)
        bulge = s.get('bulge', 0.012)
        g = lambda x, z: Vector((x, f, z))
        q = []
        q.append(g(0.0, zr + c))                              # 0 top center
        q.append(g(0.50 * wr, zr + c * 0.84))                # 1
        q.append(g(0.87 * wr, zr + c * 0.44))                # 2
        q.append(g(wr, zr))                                  # 3 rail R
        q.append(g(lerp(wr, wb, 0.50) + bulge, lerp(zr, zb, 0.50)))  # 4 mid R
        q.append(g(wb, zb))                                  # 5 belt R
        q.append(g(wb * 0.86, zb - 0.03))                    # 6 bottom R
        q.append(g(0.0, zb - 0.038))                         # 7 bottom C
        q.append(g(-wb * 0.86, zb - 0.03))                   # 8 bottom L
        q.append(g(-wb, zb))                                 # 9 belt L
        q.append(g(-(lerp(wr, wb, 0.50) + bulge), lerp(zr, zb, 0.50)))  # 10 mid L
        q.append(g(-wr, zr))                                 # 11 rail L
        q.append(g(-0.87 * wr, zr + c * 0.44))               # 12
        q.append(g(-0.50 * wr, zr + c * 0.84))               # 13
        return q

    @property
    def f_front(self):
        return self.st[0]['f']

    @property
    def f_rear(self):
        return self.st[-1]['f']

    def station_f(self, f):
        """fractional station index for f (front->rear, clamped)."""
        fs = [s['f'] for s in self.st]
        if f >= fs[0]:
            return 0.0
        for i in range(len(fs) - 1):
            if fs[i] >= f >= fs[i + 1]:
                return i + (fs[i] - f) / (fs[i] - fs[i + 1])
        return float(len(fs) - 1)

    def _lerp_grid(self, i, k):
        n = len(self.grid)
        i = clamp(i, 0.0, n - 1.0)
        i0 = int(math.floor(i))
        i1 = min(n - 1, i0 + 1)
        t = i - i0
        k = k % CANOPY_N
        k0 = int(math.floor(k)) % CANOPY_N
        k1 = (k0 + 1) % CANOPY_N
        u = k - math.floor(k)
        a = self.grid[i0][k0].lerp(self.grid[i0][k1], u)
        b = self.grid[i1][k0].lerp(self.grid[i1][k1], u)
        return a.lerp(b, t)

    def p(self, i, k):
        """bilinear point for fractional station index i and ring index k."""
        return self._lerp_grid(i, k)

    def n(self, i, k):
        """outward normal for fractional station index i and ring index k."""
        e = 0.03
        di = self._lerp_grid(i + e, k) - self._lerp_grid(i - e, k)
        dk = self._lerp_grid(i, k + e) - self._lerp_grid(i, k - e)
        nv = di.cross(dk)
        if nv.length < 1e-9:
            return Vector((0, 0, 1))
        nv.normalize()
        p = self._lerp_grid(i, k)
        f_mid = 0.5 * (self.f_front + self.f_rear)
        ref = p - Vector((0.0, f_mid, 0.82))
        if nv.dot(ref) < 0:
            nv = -nv
        return nv

    def pf(self, f, k):
        return self._lerp_grid(self.station_f(f), k)

    def top(self, f, x):
        """z on the canopy top (between centre points q0..q3, right half)."""
        i = self.station_f(f)
        x = abs(x)
        pts = [self.p(i, k) for k in (0, 1, 2, 3)]  # x increasing
        if x <= pts[0].x:
            return pts[0].z - 0.0
        for a, b in zip(pts[:-1], pts[1:]):
            if a.x <= x <= b.x:
                t = (x - a.x) / max(1e-9, (b.x - a.x))
                return lerp(a.z, b.z, t)
        return pts[-1].z - (x - pts[-1].x) * 1.4

    def make_shell(self, part, mat):
        rings = [[(p.x, p.y, p.z) for p in ring] for ring in self.grid]
        return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)

    def roof_overlay(self, part, mat, f_front, f_rear, out=0.011, inn=0.020, nst=12,
                     k_rail=2.75, cross=6, taper=0.16):
        """Painted roof panel: thin shell patch spanning ring indices [kL..k0..kR],
        thinning out towards its front/rear ends (hidden under header ribbons)."""
        i0 = self.station_f(f_front)
        i1 = self.station_f(f_rear)
        ks_r = [lerp(k_rail, 0.0, j / cross) for j in range(cross + 1)]  # k_rail -> 0
        # arc from left rail through top centre to right rail (spatial order)
        arc = [CANOPY_N - k for k in reversed(ks_r[1:])] + ks_r
        rings = []
        for s in range(nst + 1):
            t = s / nst
            i = lerp(i0, i1, t)
            te = smooth(clamp(min(t, 1.0 - t) / taper))
            o_t = lerp(0.004, out, te)
            i_t = lerp(0.005, inn, te)
            outer, inner = [], []
            for k in arc:
                p = self.p(i, k)
                nv = self.n(i, k)
                o = p + nv * o_t
                n_ = p - nv * i_t
                outer.append((o.x, o.y, o.z))
                inner.append((n_.x, n_.y, n_.z))
            rings.append(outer + list(reversed(inner)))
        return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)

    def headliner(self, part, mat, f_front, f_rear, k_rail=2.6, top_off=0.022, drop=0.036,
                  nst=14, cross=6, taper=0.14):
        """Closed headliner slab just inside the roof skin (visible from the cabin)."""
        i0 = self.station_f(f_front)
        i1 = self.station_f(f_rear)
        ks_r = [lerp(k_rail, 0.0, j / cross) for j in range(cross + 1)]
        arc = [CANOPY_N - k for k in reversed(ks_r[1:])] + ks_r
        rings = []
        for s in range(nst + 1):
            t = s / nst
            i = lerp(i0, i1, t)
            te = smooth(clamp(min(t, 1.0 - t) / taper))
            hi_t = lerp(0.007, top_off, te)
            lo_t = lerp(0.015, drop, te)
            top, bottom = [], []
            for k in arc:
                p = self.p(i, k)
                nv = self.n(i, k)
                o = p - nv * hi_t
                b = p - nv * lo_t
                top.append((o.x, o.y, o.z))
                bottom.append((b.x, b.y, b.z))
            rings.append(top + list(reversed(bottom)))
        return loft(part, rings, mat, closed=True, cap_start=True, cap_end=True)

    def transverse(self, part, mat, f, width, out_t, in_t, k_from=3.0, k_to=None, n=16,
                   width_fn=None):
        """Ribbon across the canopy roof at station f (headers / bows).

        Ring indices run down the right flank, across the floor and up the left flank,
        so crossing the roof from the right rail (k_from) to the left rail means going
        through 0 to -k_from, not linearly to CANOPY_N - k_from (which wraps underneath).
        """
        if k_to is None:
            k_to = -k_from
        i = self.station_f(f)
        samples = [(i, lerp(k_from, k_to, t / n)) for t in range(n + 1)]
        return self.edge_ribbon(part, mat, samples, width, out_t, in_t, width_fn=width_fn)

    def edge_ribbon(self, part, mat, samples, width, out_t, in_t, closed_path=False,
                    extra_out=0.0, width_fn=None):
        """Ribbon lying on the canopy along samples [(i, k), ...]."""
        cs, ns = [], []
        for (i, k) in samples:
            cs.append(self.p(i, k) + self.n(i, k) * extra_out)
            ns.append(self.n(i, k))
        return sweep_ribbon(part, cs, ns, width, out_t, in_t, mat, closed_path=closed_path,
                            width_fn=width_fn)


# ----------------------------------------------------------------------------
# text → mesh
# ----------------------------------------------------------------------------

_TEXT_CACHE = {}


def text_data(text, size=1.0, depth=0.006, spacing=1.0):
    """Return (verts, faces) of extruded text in local (u right, v up, w out) coords,
    centered in u and v.  Cached raw geometry."""
    key = (text, spacing)
    if key not in _TEXT_CACHE:
        cu = bpy.data.curves.new("_txt", 'FONT')
        cu.body = text
        cu.size = 1.0
        cu.extrude = 0.004
        cu.align_x = 'CENTER'
        cu.align_y = 'CENTER'
        cu.space_character = spacing
        ob = bpy.data.objects.new("_txt", cu)
        bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        verts = [(v.co.x, v.co.y, v.co.z) for v in me.vertices]   # u (width), v (height), w (thickness)
        # center v
        if verts:
            vmin = min(v[1] for v in verts)
            vmax = max(v[1] for v in verts)
            vc = (vmin + vmax) * 0.5
            wmin = min(v[2] for v in verts)
            wmax = max(v[2] for v in verts)
            wc = (wmin + wmax) * 0.5
            ws = max(1e-6, (wmax - wmin) * 0.5)
            verts = [(u, v - vc, (w - wc) / ws) for (u, v, w) in verts]  # w normalized -1..1
        faces = [tuple(p.vertices) for p in me.polygons]
        bpy.data.objects.remove(ob)
        bpy.data.curves.remove(cu)
        bpy.data.meshes.remove(me)
        _TEXT_CACHE[key] = (verts, faces)
    raw_v, raw_f = _TEXT_CACHE[key]
    verts = [(u * size, v * size, w * depth * 0.5) for (u, v, w) in raw_v]
    return verts, raw_f


def add_text(part, text, pos, size, mat, facing='front', depth=0.005, spacing=1.0,
             surf_x_fn=None, lift=0.0, x_sign=1, u_dir=1):
    """Place extruded text.
    facing: 'front' (+f), 'rear' (-f), 'left' (+x), 'right' (-x).
    For side text, pass surf_x_fn(f,z) (abs hull x) and lift; x_sign = +1 left / -1 right.
    For front/rear text pos = (x_c, f_face, z_c).
    """
    verts, faces = text_data(text, size, depth, spacing)
    out = []
    if facing in ('front', 'rear'):
        xc, ff, zc = pos
        s = 1.0 if facing == 'front' else -1.0
        sx = s  # front viewer: +x is viewer's right; rear viewer: -x is viewer's right
        for (u, v, w) in verts:
            out.append((xc + sx * u, ff + s * (w + lift), zc + v))
    else:
        xc, fc, zc = pos  # xc unused (surface fn), fc, zc
        side = 1.0 if facing == 'left' else -1.0
        sx = -1.0 if facing == 'left' else 1.0
        for (u, v, w) in verts:
            f = fc + sx * u
            z = zc + v
            xs = surf_x_fn(f, z) if surf_x_fn else 0.0
            out.append((side * (xs + lift + w), f, z))
    return add_raw(part, out, faces, mat)


# ----------------------------------------------------------------------------
# boolean cut (for wheel wells)
# ----------------------------------------------------------------------------

def boolean_cut(obj, cutters):
    """Apply boolean DIFFERENCE with cutter objects (modifiers applied, cutters deleted)."""
    view = bpy.context.view_layer
    for c in cutters:
        mod = obj.modifiers.new("cut", 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.solver = 'EXACT'
        mod.object = c
        try:
            mod.material_mode = 'TRANSFER'
        except Exception:
            pass
    for o in bpy.context.selected_objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    names = [m.name for m in obj.modifiers if m.type == 'BOOLEAN']
    for nm in names:
        bpy.ops.object.modifier_apply(modifier=nm)
    # delete cutters
    for c in cutters:
        me = c.data
        bpy.data.objects.remove(c)
        bpy.data.meshes.remove(me)


def make_cutter(name, part, location):
    ob = part.finalize(location=location)
    ob.name = name
    return ob


def cabin_cutter(mats, interior_mat, x_half, f_front, f_rear, z_bottom, z_top, bevel=0.028):
    """Boolean cutter opening the hull deck over the cabin.

    `mats` must be the hull's material list and include `interior_mat`; the boolean
    TRANSFER mode then assigns the freshly exposed inner walls to the interior material.
    """
    p = Part("_cabin_cut", mats)
    add_box(p, (0.0, 0.5 * (f_front + f_rear), 0.5 * (z_bottom + z_top)),
            (2.0 * x_half, f_front - f_rear, z_top - z_bottom),
            interior_mat, bevel=bevel, segs=2)
    return p.finalize(smooth_angle=35.0)


# ----------------------------------------------------------------------------
# wheels
# ----------------------------------------------------------------------------

def tire_profile(R, rim_r, width, grooves=4, groove_depth=None):
    """Closed (axial, radial) profile of a tire, outward = +axial."""
    hw = width * 0.52  # half width at sidewall bulge
    gd = groove_depth if groove_depth is not None else min(0.010, 0.03 * R)
    pts = []
    # outer sidewall (axial +) from bead to shoulder
    pts += [
        (0.66 * hw, rim_r - 0.006),
        (0.90 * hw, rim_r + 0.012),
        (1.00 * hw, rim_r + 0.050),
        (0.95 * hw, R - 0.060),
        (0.82 * hw, R - 0.020),
    ]
    tread_hw = 0.72 * hw
    # tread from +tread_hw to -tread_hw with circumferential grooves
    if grooves > 0:
        gw = 0.045 * hw  # half-width of groove
        centers = []
        for g in range(grooves):
            t = (g + 0.5) / grooves
            ax = lerp(tread_hw, -tread_hw, t)
            centers.append(ax)
        # start at tread edge
        cur = tread_hw
        pts.append((cur, R))
        for c in centers:
            pts.append((c + gw, R))
            pts.append((c + gw * 0.7, R - gd))
            pts.append((c - gw * 0.7, R - gd))
            pts.append((c - gw, R))
        pts.append((-tread_hw, R))
    else:
        pts.append((tread_hw, R))
        pts.append((-tread_hw, R))
    # inner sidewall (axial -) from shoulder to bead
    pts += [
        (-0.82 * hw, R - 0.020),
        (-0.95 * hw, R - 0.060),
        (-1.00 * hw, rim_r + 0.050),
        (-0.90 * hw, rim_r + 0.012),
        (-0.66 * hw, rim_r - 0.006),
    ]
    return pts


def make_wheel(part, R, rim_r, width, spokes, spoke_style='rally', mats=None,
               segs=48, outward=1, hub_r=0.062, spoke_cx=0.048, spoke_cw=None,
               disc_r=None, caliper_angle=140.0, lip_w=0.024, tread_grooves=4,
               spoke_t=None, cap_r=0.028, barrel_depth=0.20, disc_mat=None,
               caliper_mat=None, spoke_offset_deg=None):
    """Build a complete wheel at local origin (origin = wheel centre, axis = X,
    outward = +1 for left wheels, -1 for right wheels).
    mats: dict with keys 'rubber','rim','chrome','trim','accent'."""
    rubber, rim, chrome, trim = mats['rubber'], mats['rim'], mats['chrome'], mats['trim']
    accent = mats.get('accent')
    hw = width * 0.52
    x_lip = 0.78 * hw + 0.012          # outer rim lip plane (axial, positive side)
    x_back = x_lip - barrel_depth
    ri = rim_r - 0.022                 # barrel inner radius
    ro = rim_r + 0.004

    # --- tire
    tp = tire_profile(R, rim_r, width, grooves=tread_grooves)
    # reverse profile order for consistent orientation (recalc fixes anyway)
    revolve_x(part, tp, rubber, segs=segs, outward=outward, closed_profile=True,
              closed_loop=True)

    # --- rim barrel + lip (closed section revolved)
    lip_round = 0.007
    barrel = [
        (x_lip - 0.004, ro),
        (x_lip + 0.006, ro - lip_round),
        (x_lip + 0.006, ri + lip_w * 0.55),
        (x_lip - 0.002, ri),
        (x_back, ri),
        (x_back, ro - 0.02),
    ]
    revolve_x(part, barrel, rim, segs=segs, outward=outward, closed_profile=True,
              closed_loop=True)

    # --- spokes
    n = spokes
    off = math.radians(spoke_offset_deg if spoke_offset_deg is not None else 90.0 / n)
    if spoke_cw is None:
        spoke_cw = math.pi * (ri + hub_r * 0.5) / n * 0.62
    if spoke_t is None:
        spoke_t = 0.034
    x_hub_face = x_lip - spoke_cx
    r0 = hub_r * 0.72
    r1 = ri + 0.012
    nsec = 5
    for k in range(n):
        th = off + 2 * math.pi * k / n
        # direction in (f,z) plane: U = (sin th, cos th)
        U = (math.sin(th), math.cos(th))
        T = (math.cos(th), -math.sin(th))
        rings = []
        for s in range(nsec):
            t = s / (nsec - 1)
            r = lerp(r0, r1, t)
            # axial centre of spoke: concave (hub deeper than rim)
            ax = lerp(x_hub_face, x_lip - 0.014, smooth(t) ** 0.85)
            # width taper
            if spoke_style == 'rally':      # 5 broad spokes widening at rim
                w = lerp(spoke_cw * 0.58, spoke_cw * 1.12, t ** 0.9)
                th_k = lerp(spoke_t * 1.15, spoke_t * 0.86, t)
            elif spoke_style == 'minilite':  # chunky straight spokes
                w = lerp(spoke_cw * 0.95, spoke_cw * 0.86, t)
                th_k = lerp(spoke_t * 1.05, spoke_t * 0.90, t)
            else:                            # 'multi' thin spokes
                w = lerp(spoke_cw * 1.05, spoke_cw * 0.82, t)
                th_k = lerp(spoke_t * 1.10, spoke_t * 0.92, t)
            prof = rounded_rect(w, th_k, n=10, power=0.42)
            ring = []
            for (u, v) in prof:
                f = r * U[0] + u * T[0]
                z = r * U[1] + u * T[1]
                ring.append((ax + v, f, z))
            rings.append(ring)
        loft(part, rings, rim, closed=True, cap_start=True, cap_end=True)

    # --- hub + centre cap + lug nuts
    hub_prof = [
        (x_hub_face - 0.05, hub_r * 0.90),
        (x_hub_face - 0.006, hub_r),
        (x_hub_face + 0.012, hub_r - 0.010),
        (x_hub_face + 0.016, cap_r + 0.012),
        (x_hub_face + 0.006, cap_r),
        (x_hub_face - 0.03, cap_r),
    ]
    revolve_x(part, hub_prof, rim, segs=max(24, segs // 2), outward=outward,
              closed_profile=True, closed_loop=True)
    # centre cap (chrome): closed revolved nut shape
    cap_prof = [
        (x_hub_face + 0.002, cap_r + 0.008),
        (x_hub_face + 0.024, cap_r * 0.72),
        (x_hub_face + 0.020, cap_r * 0.30),
        (x_hub_face + 0.014, 0.0015),
        (x_hub_face + 0.002, 0.0015),
    ]
    revolve_x(part, cap_prof, chrome, segs=24, outward=outward, closed_profile=True,
              closed_loop=True)
    # lug nuts
    lug_r = 0.0105
    for k in range(n):
        th = off + 2 * math.pi * (k + 0.5) / n
        lr = lerp(cap_r + 0.008, hub_r - 0.008, 0.5)
        lf, lz = lr * math.sin(th), lr * math.cos(th)
        add_cylinder(part, (outward * (x_hub_face + 0.014), lf, lz), lug_r, 0.020, chrome,
                     axis='x', segs=6, rot=None)

    # --- brake disc + caliper
    dr = disc_r if disc_r is not None else rim_r * 0.72
    x_disc = x_hub_face - 0.030
    disc_prof = [
        (x_disc - 0.011, cap_r + 0.012),
        (x_disc - 0.011, dr),
        (x_disc + 0.011, dr),
        (x_disc + 0.011, cap_r + 0.012),
    ]
    revolve_x(part, disc_prof, disc_mat or trim, segs=36, outward=outward,
              closed_profile=True, closed_loop=True)
    # caliper (clamped on rear/top of the disc)
    cal_mat = caliper_mat or accent or trim
    if cal_mat is not None:
        caliper_box(part, outward, x_disc, dr, caliper_angle, cal_mat)


def caliper_box(part, outward, x_disc, dr, angle_deg, mat, size_t=0.10, size_r=0.075,
                size_x=0.062, bevel=0.016):
    """Caliper as a box placed at radius (dr - size_r*0.5) at angle angle_deg (0 = up,
    +90 = front), rotated so its long (r) axis is radial."""
    rad = dr - size_r * 0.42
    ang = math.radians(angle_deg)
    cf, cz = rad * math.sin(ang), rad * math.cos(ang)
    # box local: x = axial (size_x), f = tangential (size_t), z = radial (size_r)
    add_box(part, (outward * x_disc, cf, cz), (size_x, size_t, size_r), mat, bevel=bevel,
            segs=2, rot=(angle_deg, 0.0, 0.0))


# ----------------------------------------------------------------------------
# scene / export helpers
# ----------------------------------------------------------------------------

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0
    return sc


def export_glb(path, objects):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=False,
        export_tangents=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=False,
        export_image_format='NONE',
    )


def scene_stats():
    tris = 0
    per = {}
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            t = sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)
            per[o.name] = t
            tris += t
    return tris, per


# ----------------------------------------------------------------------------
# preview stage + render
# ----------------------------------------------------------------------------

def setup_cycles(samples=96):
    sc = bpy.context.scene
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.refresh_devices()
    for dev in prefs.devices:
        dev.use = (dev.type == "CUDA")
    has_cuda = any(d.type == "CUDA" and d.use for d in prefs.devices)
    sc.cycles.device = "GPU" if has_cuda else "CPU"
    print("CYCLES_DEVICE:", "CUDA" if has_cuda else "CPU")
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 4
    sc.cycles.transparent_max_bounces = 8
    sc.render.resolution_x = 960
    sc.render.resolution_y = 600
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.film_transparent = False
    # Khronos PBR Neutral keeps base colours (e.g. signal red, deep tail-lamp red)
    # faithful to the glTF values, unlike AgX which desaturates strong reds to salmon.
    try:
        sc.view_settings.view_transform = 'Khronos PBR Neutral'
        sc.view_settings.look = 'None'
    except Exception:
        sc.view_settings.view_transform = 'AgX'
        try:
            sc.view_settings.look = 'AgX - Medium High Contrast'
        except Exception:
            pass
    sc.view_settings.exposure = -0.8
    return has_cuda


def _add_stage_mesh(name, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    return ob


def build_stage(collection_name="PreviewStage"):
    """Neutral grey cyclorama studio: floor disc + cylindrical wall + lights + world."""
    coll = bpy.data.collections.new(collection_name)
    bpy.context.scene.collection.children.link(coll)
    stage_mat = make_mat("stage_grey", (0.40, 0.41, 0.43), 0.0, 0.82, backface_cull=False)
    floor_mat = make_mat("stage_floor", (0.34, 0.35, 0.37), 0.0, 0.62, backface_cull=False)
    Rr = 22.0
    Hh = 18.0
    # floor disc
    seg = 64
    fv = [(0, 0, 0)],  # placeholder
    fv = [(0.0, 0.0, -0.002)]
    for i in range(seg):
        a = 2 * math.pi * i / seg
        fv.append((Rr * math.cos(a), Rr * math.sin(a), -0.002))
    ff = [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)]
    fo = _add_stage_mesh("stage_floor", fv, ff, floor_mat)
    # wall cylinder (curved cove)
    wv, wf = [], []
    prof = [(Rr, -0.002)]
    for k in range(1, 10):
        t = k / 10.0
        ang = t * math.pi * 0.5
        prof.append((Rr - 4.0 + 4.0 * math.cos(ang), 4.0 * math.sin(ang) - 0.002))
    prof.append((Rr - 4.0, Hh))
    for i in range(seg):
        a = 2 * math.pi * i / seg
        ca, sa = math.cos(a), math.sin(a)
        for (r, z) in prof:
            wv.append((r * ca, r * sa, z))
    np_ = len(prof)
    for i in range(seg):
        i2 = (i + 1) % seg
        for k in range(np_ - 1):
            wf.append((i * np_ + k, i2 * np_ + k, i2 * np_ + k + 1, i * np_ + k + 1))
    wo = _add_stage_mesh("stage_wall", wv, wf, stage_mat)
    for o in (fo, wo):
        for c in list(o.users_collection):
            c.objects.unlink(o)
        coll.objects.link(o)

    # world
    w = bpy.data.worlds.new("stage_world")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.5, 0.52, 0.56, 1.0)
    bg.inputs["Strength"].default_value = 0.55
    bpy.context.scene.world = w

    # lights
    def area(name, loc, target, energy, size, color=(1, 0.97, 0.93)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        coll.objects.link(lo)
        lo.location = B(*loc)
        d = B(*target) - B(*loc)
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        return lo

    area("key_light", (4.5, 5.0, 6.5), (0, 0.2, 0.5), 1500, 5.0, (1.0, 0.96, 0.90))
    area("fill_light", (-6.0, 2.0, 4.0), (0, 0.0, 0.5), 700, 6.0, (0.88, 0.93, 1.0))
    area("rim_light", (-2.0, -6.5, 5.0), (0, -0.3, 0.6), 900, 4.0, (1.0, 0.97, 0.94))
    area("top_light", (0.0, 0.0, 8.0), (0, 0.0, 0.0), 900, 9.0, (1.0, 1.0, 1.0))
    return coll


def render_views(name, views, out_dir, bbox, samples=96, target=(0.0, 0.0, 0.62),
                 lens=52.0, res=(960, 600)):
    """views: list of (suffix, (dx, df, dz)) camera direction from target (car space).
    Renders PNGs named f"{name}_{suffix}.png" into out_dir."""
    import os
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene
    setup_cycles(samples)
    sc.render.resolution_x, sc.render.resolution_y = res
    cam_data = bpy.data.cameras.new("preview_cam")
    cam_data.lens = lens
    cam_data.sensor_width = 36.0
    cam = bpy.data.objects.new("preview_cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    tgt = bpy.data.objects.new("preview_target", None)
    sc.collection.objects.link(tgt)
    tgt.location = B(*target)
    con = cam.constraints.new('TRACK_TO')
    con.target = tgt
    con.track_axis = 'TRACK_NEGATIVE_Z'
    con.up_axis = 'UP_Y'
    bmin, bmax = bbox
    corners = [(x, y, z) for x in (bmin[0], bmax[0]) for y in (bmin[1], bmax[1])
               for z in (bmin[2], bmax[2])]
    # car-space corners: bbox given in car space (x, f, z)
    for suffix, d in views:
        dv = Vector(d).normalized()
        dist = 8.0
        for _ in range(14):
            cam.location = B(target[0] + dv.x * dist, target[1] + dv.y * dist, target[2] + dv.z * dist)
            bpy.context.view_layer.update()
            xs, ys = [], []
            for (x, f, z) in corners:
                co = world_to_camera_view(sc, cam, B(x, f, z))
                xs.append(co.x)
                ys.append(co.y)
            wx = max(xs) - min(xs)
            wy = max(ys) - min(ys)
            need = max(wx / 0.86, wy / 0.80)
            cx, cy = (max(xs) + min(xs)) * 0.5, (max(ys) + min(ys)) * 0.5
            shift = Vector((cx - 0.5, cy - 0.5, 0))
            if abs(need - 1.0) < 0.012 and shift.length < 0.008:
                break
            dist *= need
            # shift target slightly to recentre
            right = cam.matrix_world.to_3x3() @ Vector((1, 0, 0))
            up = cam.matrix_world.to_3x3() @ Vector((0, 1, 0))
            tgt.location += right * (cx - 0.5) * dist * 0.55 + up * (cy - 0.5) * dist * 0.55
            bpy.context.view_layer.update()
        xs, ys = [], []
        for (x, f, z) in corners:
            co = world_to_camera_view(sc, cam, B(x, f, z))
            xs.append(co.x)
            ys.append(co.y)
        print("FRAMING %s_%s x[%.3f..%.3f] y[%.3f..%.3f] dist=%.2f" % (
            name, suffix, min(xs), max(xs), min(ys), max(ys), dist))
        sc.render.filepath = os.path.join(out_dir, "%s_%s.png" % (name, suffix))
        bpy.ops.render.render(write_still=True)
