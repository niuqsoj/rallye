"""Build Vif S2 - compact 1990s-style FWD rally hot hatch (fictional).

Run:  blender -b --factory-startup --python-exit-code 1 --python build_vif_s2.py
Outputs: assets_src/blender/vif_s2.blend, public/models/vif_s2.glb,
         shots/models/vif_s2_front.png, shots/models/vif_s2_rear.png
"""
import os
import sys
import math
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from rlib import *

T0 = time.time()
NAME = "vif_s2"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT_BLEND = os.path.join(HERE, NAME + ".blend")
OUT_GLB = os.path.join(ROOT, "public", "models", NAME + ".glb")
OUT_SHOTS = os.path.join(ROOT, "shots", "models")
DO_RENDER = os.environ.get("RENDER", "1") != "0"

# ----------------------------------------------------------------------------
# dimensions (metres)
# ----------------------------------------------------------------------------
L = 3.98
WB = 2.50
TRACK = 1.54
R = 0.315
TW = 0.215
AXF, AXR = WB / 2, -WB / 2
WX = TRACK / 2
R_ARCH = R + 0.060
FLARE_X = 0.890


def srgb(hexstr):
    hexstr = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(hexstr[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


reset_scene()

paint = make_mat("paint_primary", srgb("d8341f"), 0.40, 0.28)
paint2 = make_mat("paint_secondary", srgb("f0f0ee"), 0.25, 0.30)
accent = make_mat("paint_accent", srgb("3a3d42"), 0.35, 0.36)
glass_m = make_mat("glass", (0.018, 0.030, 0.045), 0.0, 0.06, alpha=0.42)
trim = make_mat("trim", (0.020, 0.020, 0.023), 0.0, 0.62)
chrome = make_mat("chrome", (0.80, 0.82, 0.85), 1.0, 0.10)
rim_m = make_mat("rim", (0.87, 0.87, 0.84), 0.25, 0.30)
rubber = make_mat("rubber", (0.016, 0.016, 0.018), 0.0, 0.90)
lamp_f = make_mat("lamp_front", (0.88, 0.91, 0.94), 0.0, 0.08,
                  emission=(0.86, 0.92, 1.0), emit_strength=1.6)
lamp_r = make_mat("lamp_rear", (0.24, 0.007, 0.009), 0.0, 0.16,
                  emission=(0.95, 0.03, 0.015), emit_strength=0.10)
interior_m = make_mat("interior", (0.045, 0.047, 0.052), 0.0, 0.78)
decal_w = make_mat("decal_white", (0.90, 0.90, 0.88), 0.0, 0.45)
decal_d = make_mat("decal_dark", (0.015, 0.015, 0.018), 0.0, 0.50)

BODY_MATS = [paint, paint2, accent, trim, chrome, decal_w, decal_d, interior_m]
TRIM_MATS = [trim, chrome, accent, paint2, paint, lamp_f, lamp_r, decal_w, decal_d]
INT_MATS = [interior_m, trim, chrome, paint2, accent, decal_d, decal_w]
LAMPF_MATS = [lamp_f, trim, decal_w, chrome, decal_d]
LAMPR_MATS = [lamp_r, trim, decal_w, decal_d, chrome]
WHEEL_MATS = [rubber, rim_m, chrome, trim, accent, paint2]
PLATE_MATS = [decal_w, decal_d, trim]

# ---- nodding dog materials + part list ----
dog_fur, dog_cream, dog_dark, dog_collar = make_dog_materials()
DOG_MATS = [dog_fur, dog_cream, dog_dark, dog_collar, chrome, trim]

# ----------------------------------------------------------------------------
# hull (boxy 90s 3-door hatch)
# ----------------------------------------------------------------------------
STATIONS = [
    dict(f=1.950, zb=0.255, zs=0.640, zt=0.700, wb=0.54, wm=0.680, ws=0.615, zm=0.48),
    dict(f=1.915, zb=0.215, zs=0.660, zt=0.722, wb=0.66, wm=0.785, ws=0.715, zm=0.50),
    dict(f=1.850, zb=0.190, zs=0.680, zt=0.742, wb=0.73, wm=0.815, ws=0.755, zm=0.52),
    dict(f=1.720, zb=0.178, zs=0.705, zt=0.768, wb=0.76, wm=0.822, ws=0.775, zm=0.53),
    dict(f=1.500, zb=0.172, zs=0.735, zt=0.800, wb=0.775, wm=0.825, ws=0.785, zm=0.54),
    dict(f=1.250, zb=0.170, zs=0.765, zt=0.830, wb=0.785, wm=0.828, ws=0.790, zm=0.54),
    dict(f=1.000, zb=0.170, zs=0.800, zt=0.862, wb=0.790, wm=0.828, ws=0.790, zm=0.54),
    dict(f=0.800, zb=0.170, zs=0.825, zt=0.880, wb=0.790, wm=0.828, ws=0.790, zm=0.54),
    dict(f=0.450, zb=0.170, zs=0.838, zt=0.888, wb=0.790, wm=0.828, ws=0.790, zm=0.54),
    dict(f=0.000, zb=0.170, zs=0.840, zt=0.890, wb=0.790, wm=0.828, ws=0.790, zm=0.54),
    dict(f=-0.500, zb=0.170, zs=0.842, zt=0.892, wb=0.790, wm=0.828, ws=0.790, zm=0.54),
    dict(f=-0.950, zb=0.172, zs=0.850, zt=0.898, wb=0.788, wm=0.828, ws=0.790, zm=0.54),
    dict(f=-1.250, zb=0.176, zs=0.862, zt=0.908, wb=0.780, wm=0.826, ws=0.790, zm=0.54),
    dict(f=-1.500, zb=0.182, zs=0.872, zt=0.915, wb=0.770, wm=0.820, ws=0.785, zm=0.54),
    dict(f=-1.740, zb=0.192, zs=0.878, zt=0.918, wb=0.750, wm=0.808, ws=0.770, zm=0.54),
    dict(f=-1.890, zb=0.212, zs=0.868, zt=0.905, wb=0.700, wm=0.770, ws=0.730, zm=0.54),
    dict(f=-1.935, zb=0.245, zs=0.835, zt=0.872, wb=0.630, wm=0.710, ws=0.665, zm=0.52),
    dict(f=-1.950, zb=0.300, zs=0.760, zt=0.800, wb=0.540, wm=0.625, ws=0.580, zm=0.50),
]
hull = Hull(STATIONS)

CANOPY_ST = [
    dict(f=0.865, zb=0.872, wb=0.750, zr=0.874, wr=0.745, crown=0.000),
    dict(f=0.800, zb=0.874, wb=0.755, zr=0.996, wr=0.705, crown=0.006),
    dict(f=0.680, zb=0.876, wb=0.760, zr=1.154, wr=0.665, crown=0.010),
    dict(f=0.520, zb=0.878, wb=0.762, zr=1.259, wr=0.635, crown=0.013),
    dict(f=0.360, zb=0.878, wb=0.762, zr=1.312, wr=0.625, crown=0.015),
    dict(f=0.100, zb=0.878, wb=0.762, zr=1.330, wr=0.635, crown=0.016),
    dict(f=-0.300, zb=0.878, wb=0.762, zr=1.334, wr=0.645, crown=0.015),
    dict(f=-0.700, zb=0.878, wb=0.762, zr=1.324, wr=0.645, crown=0.014),
    dict(f=-1.020, zb=0.878, wb=0.762, zr=1.304, wr=0.635, crown=0.013),
    dict(f=-1.220, zb=0.878, wb=0.758, zr=1.219, wr=0.640, crown=0.010),
    dict(f=-1.480, zb=0.878, wb=0.752, zr=1.079, wr=0.665, crown=0.008),
    dict(f=-1.720, zb=0.880, wb=0.742, zr=0.975, wr=0.715, crown=0.005),
    dict(f=-1.860, zb=0.885, wb=0.720, zr=0.915, wr=0.710, crown=0.000),
]
can = Canopy(CANOPY_ST)


def kl(k):
    return (CANOPY_N - k) % CANOPY_N


def edge_path(pts_fk, sub=5, mirror=False):
    sm = catmull([(f, k, 0.0) for (f, k) in pts_fk], sub=sub)
    out = []
    for p in sm:
        k = kl(p[1]) if mirror else p[1]
        out.append((can.station_f(p[0]), k))
    return out


# ----------------------------------------------------------------------------
# BODY
# ----------------------------------------------------------------------------
body = Part("body", BODY_MATS)

hullp = Part("_hull_tmp", BODY_MATS)
hull.make_loft(hullp, paint)
hull_ob = hullp.finalize()
hull_ob.name = "_hull_tmp"
cutters = []
for (sx, cf) in ((1, AXF), (-1, AXF), (1, AXR), (-1, AXR)):
    cp = Part("_cut", [trim])
    add_cylinder(cp, (sx * 0.83, cf, R), R_ARCH, 0.92, trim, axis='x', segs=56)
    cutters.append(cp.finalize())
# Open the hull deck over the cabin; the new inner walls take the interior material.
cutters.append(cabin_cutter(BODY_MATS, interior_m, 0.725, 0.60, -1.31, 0.365, 1.10))
boolean_cut(hull_ob, cutters)
body.bm.from_mesh(hull_ob.data)
hme = hull_ob.data
bpy.data.objects.remove(hull_ob)
bpy.data.meshes.remove(hme)


def boxy_flare(part, cf, side):
    """Boxy wide arch: rectangular-section band following the wheel arch."""
    n = 22
    th0, th1 = math.radians(-18.0), math.radians(198.0)
    r_c = R_ARCH + 0.037
    cs, ns = [], []
    for i in range(n + 1):
        th = lerp(th0, th1, i / n)
        cs.append((side * (FLARE_X - 0.064), cf + r_c * math.cos(th), R + r_c * math.sin(th)))
        ns.append((side * 1.0, 0.0, 0.0))
    prof = [(u * 0.082, v) for (u, v) in rounded_rect(1.0, 0.064 + 0.100, n=12, power=0.22)]
    prof = [(u, v + (0.064 - 0.100) * 0.5) for (u, v) in prof]
    sweep(part, cs, ns, prof, paint)


for cf in (AXF, AXR):
    for side in (1, -1):
        boxy_flare(body, cf, side)

# glass greenhouse
glass = Part("glass", [glass_m])
can.make_shell(glass, glass_m)

# roof panel + rails + headers
can.roof_overlay(body, paint, f_front=0.405, f_rear=-1.055, out=0.011, inn=0.020, nst=14,
                 k_rail=2.75, cross=6, taper=0.15)
rail_pts = [(0.395, 3.03), (0.15, 3.02), (-0.25, 3.02), (-0.65, 3.02), (-1.0, 3.02), (-1.05, 3.03)]
for mirror in (False, True):
    smr = catmull([(f, k, 0.0) for (f, k) in rail_pts], sub=4)
    smp = [(can.station_f(p[0]), kl(p[1]) if mirror else p[1]) for p in smr]
    can.edge_ribbon(body, paint, smp, 0.070, 0.016, 0.030,
                    width_fn=lambda t: lerp(0.060, 0.076, abs(t - 0.5) * 2))
can.transverse(body, paint, 0.390, 0.070, 0.016, 0.030)
can.transverse(body, paint, -1.050, 0.080, 0.022, 0.032)

# pillars
ap = [(0.860, 4.92), (0.825, 4.35), (0.74, 3.88), (0.62, 3.52), (0.50, 3.20), (0.40, 2.95)]
cp_ = [(-1.03, 2.94), (-1.16, 3.22), (-1.33, 3.62), (-1.52, 4.08), (-1.70, 4.55), (-1.855, 4.95)]
for mirror in (False, True):
    can.edge_ribbon(body, paint, edge_path(ap, 4, mirror), 0.060, 0.020, 0.036,
                    width_fn=lambda t: lerp(0.070, 0.052, smooth(t)))
    can.edge_ribbon(body, paint, edge_path(cp_, 4, mirror), 0.088, 0.021, 0.036,
                    width_fn=lambda t: lerp(0.070, 0.098, smooth(t)))

trim_p = Part("trim", TRIM_MATS)
bp = [(-0.50, 4.90), (-0.50, 4.25), (-0.50, 3.55), (-0.50, 3.04)]
seal = [(-1.84, 4.89), (-1.50, 4.86), (-1.0, 4.85), (-0.50, 4.85), (0.05, 4.85), (0.50, 4.85), (0.82, 4.83)]
for mirror in (False, True):
    can.edge_ribbon(trim_p, trim, edge_path(bp, 3, mirror), 0.070, 0.016, 0.032)
    can.edge_ribbon(trim_p, trim, edge_path(seal, 5, mirror), 0.028, 0.011, 0.032)

# --- rear roof spoiler (white): kick-up rally lip rising towards the trailing edge
roof_pts = [(-0.965, 1.288), (-0.985, 1.322), (-1.050, 1.345), (-1.150, 1.362),
            (-1.262, 1.374), (-1.268, 1.356), (-1.160, 1.342), (-1.040, 1.316),
            (-0.985, 1.278)]


def rsp_ring(x, sc):
    ring = []
    for (f, z) in roof_pts:
        f2 = -1.06 + (f + 1.06) * (0.66 + 0.34 * sc)
        z2 = 1.322 + (z - 1.322) * sc
        ring.append((x, f2, z2))
    return ring


rsp_x = [(-0.610, 0.30), (-0.590, 0.80), (-0.35, 1.0), (0.0, 1.0), (0.35, 1.0), (0.590, 0.80), (0.610, 0.30)]
loft(body, [rsp_ring(x, sc) for (x, sc) in rsp_x], accent, closed=True, cap_start=True, cap_end=True)
# thin white trailing-edge accent strip on the spoiler lip
top0 = [(-1.262, 1.370), (-1.249, 1.380), (-1.221, 1.378), (-1.238, 1.366)]
for side in (1, -1):
    rings = []
    for s in (0.0, 0.35, 0.7, 1.0):
        xx = lerp(0.0, side * 0.52, s)
        sc = lerp(1.0, 0.86, s)
        rings.append([(xx, -1.06 + (f + 1.06) * (0.66 + 0.34 * sc), 1.322 + (z - 1.322) * sc)
                      for (f, z) in top0])
    loft(body, rings, paint2, closed=True, cap_start=True, cap_end=True)

# --- roof scoop (anthracite body, black mouth) at the roof front centre
scoop_fs = [0.415, 0.350, 0.275, 0.200, 0.125]
scoop_rings = []
for i, f in enumerate(scoop_fs):
    t = i / (len(scoop_fs) - 1)
    zbase = can.top(f, 0.0) + 0.011 - 0.008
    htop = lerp(0.060, 0.018, t ** 0.8)
    zt = zbase + htop
    wb_, wt_ = 0.100, 0.072
    ring = [(-wb_, f, zbase - 0.006), (-wb_, f, zbase + 0.014), (-wt_, f, zt),
            (-wt_ * 0.55, f, zt + 0.004), (wt_ * 0.55, f, zt + 0.004), (wt_, f, zt),
            (wb_, f, zbase + 0.014), (wb_, f, zbase - 0.006)]
    scoop_rings.append(ring)
loft(body, scoop_rings, accent, closed=True, cap_start=True, cap_end=True)
# black intake mouth + slot on the scoop front face
zf0 = can.top(0.415, 0.0) + 0.011
poly_mouth = rect_poly_xz(-0.070, 0.070, zf0 + 0.004, zf0 + 0.048, n=16)
panel_f(trim_p, poly_mouth, 0.408, 0.423, trim)

# ----------------------------------------------------------------------------
# TRIM: mud flaps, splitter, skirts, mirrors, handles, grilles, exhaust...
# ----------------------------------------------------------------------------
for cf in (AXF, AXR):
    for side in (1, -1):
        ff = cf - R_ARCH - 0.036
        add_box(trim_p, (side * 0.778, ff, 0.262), (0.208, 0.013, 0.318), trim, bevel=0.012, segs=2,
                rot=(6.0, 0.0, 0.0))
        add_box(trim_p, (side * 0.778, ff - 0.013, 0.195), (0.135, 0.006, 0.062), decal_w,
                bevel=0.0, smooth=False)
        add_box(body, (side * 0.778, ff - 0.017, 0.148), (0.150, 0.004, 0.016), paint,
                bevel=0.0, smooth=False)

# front lower splitter (anthracite) and side skirts
split_half = [(0.0, 1.990), (0.48, 1.987), (0.62, 1.972), (0.735, 1.930), (0.782, 1.870),
              (0.782, 1.80), (0.0, 1.80)]
prism_z(trim_p, mirror_half(split_half), 0.150, 0.206, accent)
for side in (1, -1):
    add_box(trim_p, (side * 0.838, 0.0, 0.187), (0.084, 1.70, 0.066), accent, bevel=0.014, segs=2)
    add_box(trim_p, (side * 0.882, 0.0, 0.200), (0.006, 1.46, 0.015), decal_w, bevel=0.002, segs=1)

# mirrors (white caps)
for side in (1, -1):
    add_box(trim_p, (side * 0.812, 0.640, 0.905), (0.065, 0.034, 0.020), trim, bevel=0.006, segs=1)
    add_box(body, (side * 0.838, 0.625, 0.945), (0.072, 0.092, 0.062), paint2, bevel=0.020, segs=3)
    add_box(trim_p, (side * 0.838, 0.5785, 0.945), (0.052, 0.006, 0.042), decal_d, bevel=0.002, segs=1)

# door handles
for side in (1, -1):
    xs = hull.side_x(-0.36, 0.800)
    add_box(trim_p, (side * (xs + 0.006), -0.36, 0.800), (0.026, 0.118, 0.030), trim, bevel=0.008, segs=2)

# front rub strip, grille slot, badge
panel_f(trim_p, rect_poly_xz(-0.600, 0.600, 0.445, 0.485, n=20), 1.942, 1.964, trim)
panel_f(trim_p, rect_poly_xz(-0.195, 0.195, 0.578, 0.634, n=16), 1.940, 1.962, trim)
panel_f(body, rect_poly_xz(-0.175, 0.175, 0.601, 0.611, n=12), 1.960, 1.968, paint)
add_box(trim_p, (0.0, 1.968, 0.606), (0.038, 0.014, 0.038), decal_w, bevel=0.004, segs=1, rot=(0, 45, 0))
add_box(trim_p, (0.0, 1.975, 0.606), (0.019, 0.010, 0.019), accent, bevel=0.002, segs=1, rot=(0, 45, 0))

# lower intake + slats + fog lamp bezels
panel_f(trim_p, rect_poly_xz(-0.455, 0.455, 0.315, 0.435, n=30), 1.920, 1.968, trim)
for (z0, z1) in ((0.350, 0.362), (0.392, 0.404)):
    panel_f(trim_p, rect_poly_xz(-0.428, 0.428, z0, z1, n=14), 1.966, 1.973, accent)
for side in (1, -1):
    add_cylinder(trim_p, (side * 0.535, 1.966, 0.374), 0.045, 0.022, trim, axis='f', segs=20)

# headlight bezels
lens_r = [(0.215, 0.585), (0.500, 0.590), (0.548, 0.612), (0.548, 0.655), (0.215, 0.650)]
cx_l = sum(p[0] for p in lens_r) / len(lens_r)
cz_l = sum(p[1] for p in lens_r) / len(lens_r)
bez_r = [(cx_l + (x - cx_l) * 1.09, cz_l + (z - cz_l) * 1.14) for (x, z) in lens_r]
for side in (1, -1):
    bez = [(side * x, z) for (x, z) in bez_r]
    if side < 0:
        bez = list(reversed(bez))
    panel_f(trim_p, bez, 1.940, 1.960, trim, smooth=False)

# rear diffuser + rub strip
diff_half = [(0.0, -1.990), (0.48, -1.987), (0.62, -1.972), (0.735, -1.930), (0.782, -1.870),
             (0.782, -1.80), (0.0, -1.80)]
prism_z(trim_p, mirror_half(diff_half), 0.150, 0.206, accent)
panel_f(trim_p, rect_poly_xz(-0.575, 0.575, 0.425, 0.468, n=20), -1.964, -1.942, trim)
for fx in (-0.26, 0.26):
    add_box(trim_p, (fx, -1.900, 0.165), (0.020, 0.130, 0.070), trim, bevel=0.004, segs=1)
# exhaust (single, right side, hollow; rear-most f = -1.990)
revolve_f(trim_p, [(0.075, 0.036), (-0.055, 0.036), (-0.055, 0.029), (0.012, 0.029),
                   (0.012, 0.004), (0.075, 0.004)], chrome, center=(-0.44, -1.935, 0.235), segs=22)
add_box(trim_p, (-0.14, -1.84, 0.226), (0.58, 0.14, 0.100), trim, bevel=0.022, segs=2)

# tail lamp bezels + centre garnish
tail_r = [(0.235, 0.622), (0.555, 0.622), (0.555, 0.704), (0.500, 0.714), (0.235, 0.700)]
ind_r = [(0.235, 0.585), (0.555, 0.585), (0.555, 0.612), (0.235, 0.612)]
cx_t = sum(p[0] for p in tail_r) / len(tail_r)
cz_t = (0.585 + 0.714) * 0.5
full_r = tail_r + [(0.235, 0.612), (0.235, 0.585)]
bez_t = [(cx_t + (x - cx_t) * 1.07, cz_t + (z - cz_t) * 1.10) for (x, z) in full_r]
for side in (1, -1):
    bez = [(side * x, z) for (x, z) in bez_t]
    if side < 0:
        bez = list(reversed(bez))
    panel_f(trim_p, bez, -1.960, -1.940, trim, smooth=False)
panel_f(trim_p, rect_poly_xz(-0.226, 0.226, 0.618, 0.708, n=14), -1.960, -1.944, trim)
add_text(trim_p, "VIF", (0.0, -1.9605, 0.663), 0.062, decal_w, facing='rear', depth=0.004)

# fuel cap (right-hand rear quarter, anthracite)
side_disc(trim_p, hull, -1, -1.60, 0.800, 0.044, accent, proud=0.004, thick=0.004, segs=24)

# wipers (separate pivoted nodes so the runtime can sweep them)
wiper_0 = Part("wiper_0", [trim])
wiper_0_pivot = build_cockpit_wiper(
    wiper_0, can, [(0.835, 0.35), (0.822, 1.15), (0.808, 1.95), (0.794, 2.75)], 0.018, 0.010, 0.006, trim)
wiper_1 = Part("wiper_1", [trim])
wiper_1_pivot = build_cockpit_wiper(
    wiper_1, can, [(0.835, 13.65), (0.822, 12.85), (0.810, 12.05)], 0.016, 0.010, 0.006, trim)

# --- nodding dog on the passenger side of the dashboard (pivoted head node)
dog_base = Part("nodding_dog_base", DOG_MATS)
dog_head = Part("nodding_dog_head", DOG_MATS)
dog_base_pivot, dog_head_pivot = build_nodding_dog(
    dog_base, dog_head, dog_fur, dog_cream, dog_dark, dog_collar, chrome, trim,
    (-0.20, 0.565, 0.941), yaw_deg=148.0)

# ----------------------------------------------------------------------------
# LAMPS
# ----------------------------------------------------------------------------
lamp_front_p = Part("lamp_front", LAMPF_MATS)
for side in (1, -1):
    lens = [(side * x, z) for (x, z) in lens_r]
    if side < 0:
        lens = list(reversed(lens))
    panel_f(lamp_front_p, lens, 1.954, 1.972, lamp_f, smooth=False)
    # DRL strip
    x0, x1 = sorted((side * 0.245, side * 0.505))
    panel_f(lamp_front_p, rect_poly_xz(x0, x1, 0.598, 0.609, n=12), 1.971, 1.976, decal_w, smooth=False)
    # fog lamps
    add_cylinder(lamp_front_p, (side * 0.535, 1.970, 0.374), 0.033, 0.016, lamp_f, axis='f', segs=18)

lamp_rear_p = Part("lamp_rear", LAMPR_MATS)
for side in (1, -1):
    tl = [(side * x, z) for (x, z) in tail_r]
    ind = [(side * x, z) for (x, z) in ind_r]
    if side < 0:
        tl = list(reversed(tl))
        ind = list(reversed(ind))
    panel_f(lamp_rear_p, tl, -1.974, -1.954, lamp_r, smooth=False)
    # white reverse/indicator strip lives on the trim node so it stays white (decal)
    # instead of being classified as a rear-lamp lens
    panel_f(trim_p, ind, -1.970, -1.954, decal_w, smooth=False)
# rear fog/reflectors on bumper corners
for side in (1, -1):
    x0, x1 = sorted((side * 0.50, side * 0.60))
    panel_f(lamp_rear_p, rect_poly_xz(x0, x1, 0.355, 0.382, n=12), -1.962, -1.946, lamp_r, smooth=False)

# ----------------------------------------------------------------------------
# PLATES + decals
# ----------------------------------------------------------------------------
plate_front = Part("plate_front", PLATE_MATS)
add_box(plate_front, (0.0, 1.954, 0.252), (0.360, 0.010, 0.102), trim, bevel=0.004, segs=1)
add_box(plate_front, (0.0, 1.960, 0.252), (0.342, 0.008, 0.086), decal_w, bevel=0.002, segs=1)
add_text(plate_front, "VIF 12", (0.0, 1.964, 0.252), 0.058, decal_d, facing='front', depth=0.004)

plate_rear = Part("plate_rear", PLATE_MATS)
add_box(plate_rear, (0.0, -1.953, 0.525), (0.360, 0.010, 0.106), trim, bevel=0.004, segs=1)
add_box(plate_rear, (0.0, -1.959, 0.525), (0.342, 0.008, 0.088), decal_w, bevel=0.002, segs=1)
add_text(plate_rear, "VIF 12", (0.0, -1.963, 0.525), 0.058, decal_d, facing='rear', depth=0.004)

# twin white stripes: hood, roof (inboard of the scoop)
for side in (1, -1):
    xa, xb = sorted((side * 0.135, side * 0.255))
    top_slab(body, hull.top, 1.948, 0.875, xa, xb, paint2, lift=0.002, thick=0.004, nf=10, nx=3)
    top_slab(body, lambda f, x: can.top(f, x) + 0.011, 0.388, -1.045, xa, xb, paint2,
             lift=0.0008, thick=0.003, nf=10, nx=3)
# hood vents (black slots with body-colour slat)
for side in (1, -1):
    xa, xb = sorted((side * 0.288, side * 0.415))
    top_slab(trim_p, hull.top, 1.735, 1.615, xa, xb, trim, lift=0.002, thick=0.007, nf=4, nx=3)
    top_slab(body, hull.top, 1.695, 1.655, xa + 0.008, xb - 0.008, paint, lift=0.009, thick=0.007, nf=2, nx=2)

# door roundels + racing number
for side, facing in ((1, 'left'), (-1, 'right')):
    side_disc(body, hull, side, -0.05, 0.638, 0.155, decal_w, proud=0.004, thick=0.004, segs=32)
    add_text(body, "12", (0, -0.05, 0.636), 0.190, decal_d, facing=facing, depth=0.004,
             surf_x_fn=hull.side_x, lift=0.004 + 0.004 + 0.0015)

# ----------------------------------------------------------------------------
# INTERIOR
# ----------------------------------------------------------------------------
inter = Part("interior", INT_MATS)
# headliner + A/C pillar trims (true cabin-side surfaces under the canopy)
can.headliner(inter, interior_m, f_front=0.365, f_rear=-1.02, k_rail=2.55,
              top_off=0.023, drop=0.037)
for mirror in (False, True):
    can.edge_ribbon(inter, interior_m, edge_path(ap, 4, mirror), 0.056, 0.006, 0.036,
                    width_fn=lambda t: lerp(0.066, 0.050, smooth(t)))
    can.edge_ribbon(inter, interior_m, edge_path(cp_, 4, mirror), 0.074, 0.006, 0.036,
                    width_fn=lambda t: lerp(0.060, 0.084, smooth(t)))
add_box(inter, (0.0, -0.28, 0.350), (1.46, 1.95, 0.05), interior_m, bevel=0.0)
add_box(inter, (0.0, -1.20, 0.64), (1.44, 0.07, 0.56), interior_m, bevel=0.0)
# dashboard (behind windscreen base f=0.865)
add_box(inter, (0.0, 0.600, 0.840), (1.46, 0.30, 0.165), interior_m, bevel=0.034, segs=3)
add_box(inter, (0.0, 0.625, 0.922), (1.42, 0.24, 0.038), trim, bevel=0.014, segs=2)
add_box(inter, (0.36, 0.535, 0.925), (0.265, 0.17, 0.070), interior_m, bevel=0.028, segs=3)
add_box(inter, (0.36, 0.452, 0.845), (0.230, 0.020, 0.084), decal_d, bevel=0.006, segs=1)
for gx in (0.314, 0.406):
    add_cylinder(inter, (gx, 0.444, 0.847), 0.032, 0.012, chrome, axis='f', segs=16)
    add_cylinder(inter, (gx, 0.439, 0.847), 0.025, 0.008, decal_w, axis='f', segs=16)
add_box(inter, (0.0, 0.40, 0.48), (0.17, 0.52, 0.23), interior_m, bevel=0.025, segs=2)
tube(inter, [(0.0, 0.30, 0.58), (0.0, 0.285, 0.66), (0.0, 0.272, 0.72)], 0.012, trim, sides=8)
add_box(inter, (0.0, 0.270, 0.738), (0.042, 0.042, 0.050), chrome, bevel=0.016, segs=2)
tube(inter, [(0.04, 0.16, 0.565), (0.04, 0.07, 0.60), (0.04, -0.02, 0.645)], 0.012, trim, sides=8)


def bucket_seat(part, x, f):
    add_box(part, (x, f, 0.510), (0.44, 0.50, 0.11), interior_m, bevel=0.035, segs=3)
    for sb in (1, -1):
        add_box(part, (x + sb * 0.205, f, 0.550), (0.070, 0.46, 0.13), interior_m, bevel=0.028, segs=2)
        add_box(part, (x + sb * 0.215, f - 0.375, 0.820), (0.080, 0.155, 0.56), interior_m,
                bevel=0.030, segs=2, rot=(-15.0, 0.0, 0.0))
    add_box(part, (x, f - 0.375, 0.820), (0.44, 0.115, 0.62), interior_m, bevel=0.035, segs=3,
            rot=(-15.0, 0.0, 0.0))
    add_box(part, (x, f - 0.505, 1.175), (0.24, 0.10, 0.155), interior_m, bevel=0.035, segs=3,
            rot=(-10.0, 0.0, 0.0))
    add_box(part, (x, f - 0.455, 1.170), (0.115, 0.010, 0.030), accent, bevel=0.004, segs=1,
            rot=(-10.0, 0.0, 0.0))


bucket_seat(inter, 0.36, -0.12)
bucket_seat(inter, -0.36, -0.12)
add_box(inter, (0.0, -1.08, 0.525), (1.18, 0.42, 0.14), interior_m, bevel=0.035, segs=2)
add_box(inter, (0.0, -1.25, 0.80), (1.18, 0.11, 0.46), interior_m, bevel=0.035, segs=2,
        rot=(-13.0, 0.0, 0.0))
for side in (1, -1):
    add_box(inter, (side * 0.752, -0.15, 0.605), (0.035, 1.22, 0.56), interior_m, bevel=0.014, segs=2)
    add_box(inter, (side * 0.730, -0.12, 0.800), (0.050, 0.56, 0.050), trim, bevel=0.018, segs=2)

# roll cage (white)
CAGE_R = 0.021
cage_tubes = [
    [(0.66, -0.82, 0.36), (0.70, -0.82, 0.86), (0.61, -0.82, 1.23), (0.34, -0.82, 1.305),
     (0.0, -0.82, 1.322), (-0.34, -0.82, 1.305), (-0.61, -0.82, 1.23), (-0.70, -0.82, 0.86),
     (-0.66, -0.82, 0.36)],
    [(0.56, -0.82, 1.21), (-0.66, -0.82, 0.44)],
    [(0.60, -0.82, 1.22), (0.56, -1.42, 0.93)], [(-0.60, -0.82, 1.22), (-0.56, -1.42, 0.93)],
    [(0.56, -1.42, 0.93), (-0.56, -1.42, 0.93)],
    [(0.60, -0.82, 1.225), (0.615, -0.30, 1.27), (0.645, 0.10, 1.20), (0.67, 0.42, 1.03),
     (0.685, 0.56, 0.87)],
    [(-0.60, -0.82, 1.225), (-0.615, -0.30, 1.27), (-0.645, 0.10, 1.20), (-0.67, 0.42, 1.03),
     (-0.685, 0.56, 0.87)],
    [(0.70, -0.80, 0.80), (0.715, -0.20, 0.85), (0.71, 0.36, 0.80)],
    [(-0.70, -0.80, 0.80), (-0.715, -0.20, 0.85), (-0.71, 0.36, 0.80)],
    [(0.70, -0.82, 1.05), (-0.70, -0.82, 1.05)],
]
for pts in cage_tubes:
    tube(inter, catmull(pts, sub=4), CAGE_R, paint2, sides=8)
add_cylinder(inter, (0.36, 0.345, 0.862), 0.036, 0.26, trim, axis='f', segs=12, rot=(-21.0, 0.0, 0.0))

# ----------------------------------------------------------------------------
# STEERING WHEEL (origin at centre)
# ----------------------------------------------------------------------------
SW_C = (0.36, 0.205, 0.892)
sw = Part("steering_wheel", [trim, chrome, accent, decal_w])
sw_rot = -21.0


def sw_to_world(local):
    d = rot_car(Vector(local), (sw_rot, 0.0, 0.0))
    return (d.x, d.y, d.z)


def sw_oriented_box(part, center_local, u, v, w, size, mat):
    c = Vector(center_local)
    U, V, W = Vector(u), Vector(v), Vector(w)
    sx, sy, sz = size
    corners = []
    for (a, b, d) in ((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
                      (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)):
        p = c + U * (a * sx * 0.5) + V * (b * sy * 0.5) + W * (d * sz * 0.5)
        corners.append(sw_to_world(p))
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    add_raw(part, corners, faces, mat)


R_SW, r_tube = 0.170, 0.0170
rings = []
for i in range(32):
    a = 2 * math.pi * i / 32
    ca, sa = math.cos(a), math.sin(a)
    ring = []
    for k in range(8):
        b = 2 * math.pi * k / 8
        rad = R_SW + r_tube * math.cos(b)
        ring.append(sw_to_world((rad * ca, r_tube * math.sin(b), rad * sa)))
    rings.append(ring)
loft(sw, rings, trim, closed=True, cap_start=False, cap_end=False, loop=True)
for ang_deg, ln in ((0.0, 0.135), (180.0, 0.135), (270.0, 0.140)):
    an = math.radians(ang_deg)
    u = Vector((math.cos(an), 0.0, math.sin(an)))
    v = Vector((0.0, 1.0, 0.0))
    w = Vector((-math.sin(an), 0.0, math.cos(an)))
    cen = u * (0.050 + ln * 0.5) + Vector((0.0, -0.006, 0.0))
    sw_oriented_box(sw, cen, u, v, w, (ln, 0.020, 0.034), accent)
add_cylinder(sw, sw_to_world((0.0, -0.010, 0.0)), 0.050, 0.046, trim, axis='f', segs=20,
             rot=(sw_rot, 0.0, 0.0))
add_cylinder(sw, sw_to_world((0.0, -0.036, 0.0)), 0.035, 0.014, chrome, axis='f', segs=20,
             rot=(sw_rot, 0.0, 0.0))
add_cylinder(sw, sw_to_world((0.0, -0.044, 0.0)), 0.018, 0.006, accent, axis='f', segs=16,
             rot=(sw_rot, 0.0, 0.0))

# ----------------------------------------------------------------------------
# finalize
# ----------------------------------------------------------------------------
objs = {}
objs['body'] = body.finalize(smooth_angle=36.0)
objs['glass'] = glass.finalize(smooth_angle=50.0)
objs['trim'] = trim_p.finalize(smooth_angle=36.0)
objs['interior'] = inter.finalize(smooth_angle=40.0)
objs['steering_wheel'] = sw.finalize(smooth_angle=40.0, location=SW_C)
objs['lamp_front'] = lamp_front_p.finalize(smooth_angle=36.0)
objs['lamp_rear'] = lamp_rear_p.finalize(smooth_angle=36.0)
objs['plate_front'] = plate_front.finalize(smooth_angle=30.0)
objs['plate_rear'] = plate_rear.finalize(smooth_angle=30.0)
objs['wiper_0'] = wiper_0.finalize(smooth_angle=36.0, location=wiper_0_pivot)
objs['wiper_1'] = wiper_1.finalize(smooth_angle=36.0, location=wiper_1_pivot)
objs['nodding_dog_base'] = dog_base.finalize(smooth_angle=50.0, location=dog_base_pivot)
objs['nodding_dog_head'] = dog_head.finalize(smooth_angle=50.0, location=dog_head_pivot)

# ----------------------------------------------------------------------------
# wheels: white 12-spoke
# ----------------------------------------------------------------------------
WHEEL_DEF = dict(R=R, rim_r=0.200, width=TW, spokes=12, spoke_style='multi', mats={
    'rubber': rubber, 'rim': rim_m, 'chrome': chrome, 'trim': trim, 'accent': paint2},
    segs=48, hub_r=0.060, spoke_cx=0.040, spoke_cw=0.050, spoke_t=0.030, disc_r=0.150,
    caliper_angle=150.0, lip_w=0.024, tread_grooves=4, cap_r=0.027, barrel_depth=0.19)

wheel_locs = {
    'wheel_FL': (WX, AXF, R), 'wheel_FR': (-WX, AXF, R),
    'wheel_RL': (WX, AXR, R), 'wheel_RR': (-WX, AXR, R),
}
for wname, (wx, wf, wz) in wheel_locs.items():
    wp = Part(wname, WHEEL_MATS)
    kw = dict(WHEEL_DEF)
    kw['outward'] = 1 if wx > 0 else -1
    make_wheel(wp, **kw)
    objs[wname] = wp.finalize(smooth_angle=38.0, location=(wx, wf, wz))

ORDER = ['body', 'glass', 'trim', 'interior', 'steering_wheel', 'lamp_front', 'lamp_rear',
         'plate_front', 'plate_rear', 'wiper_0', 'wiper_1', 'nodding_dog_base', 'nodding_dog_head', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']
total, per = scene_stats()
print("TRIS total:", total)
for k in ORDER:
    print("  %-15s %6d" % (k, per.get(k, 0)))

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
export_glb(OUT_GLB, [objs[k] for k in ORDER])
print("EXPORTED", OUT_GLB, os.path.getsize(OUT_GLB), "bytes; build time %.1fs" % (time.time() - T0))

if DO_RENDER:
    bbox = ((-FLARE_X - 0.005, -L / 2, 0.0), (FLARE_X + 0.005, L / 2, 1.385))
    build_stage()
    render_views(NAME, [("front", (0.80, 0.72, 0.30)), ("rear", (-0.78, -0.72, 0.30))],
                 OUT_SHOTS, bbox=bbox, samples=96, target=(0.0, 0.0, 0.60), lens=55)
print("DONE %.1fs" % (time.time() - T0))
