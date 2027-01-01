"""Build Nord 73 - classic 1970s RWD rally coupe (fictional).

Run:  blender -b --factory-startup --python-exit-code 1 --python build_nord_73.py
Outputs: assets_src/blender/nord_73.blend, public/models/nord_73.glb,
         shots/models/nord_73_front.png, shots/models/nord_73_rear.png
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
NAME = "nord_73"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT_BLEND = os.path.join(HERE, NAME + ".blend")
OUT_GLB = os.path.join(ROOT, "public", "models", NAME + ".glb")
OUT_SHOTS = os.path.join(ROOT, "shots", "models")
DO_RENDER = os.environ.get("RENDER", "1") != "0"

# ----------------------------------------------------------------------------
# dimensions (metres)
# ----------------------------------------------------------------------------
L = 4.20
WB = 2.48
TRACK = 1.52
R = 0.320
TW = 0.21
AXF, AXR = WB / 2, -WB / 2
WX = TRACK / 2
R_ARCH = R + 0.058
FLARE_X = 0.880


def srgb(hexstr):
    hexstr = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(hexstr[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


reset_scene()

paint = make_mat("paint_primary", srgb("efe6d2"), 0.12, 0.34)
paint2 = make_mat("paint_secondary", srgb("1c5b3a"), 0.25, 0.34)
accent = make_mat("paint_accent", srgb("c9281f"), 0.20, 0.34)
glass_m = make_mat("glass", (0.020, 0.030, 0.040), 0.0, 0.06, alpha=0.40)
trim = make_mat("trim", (0.020, 0.020, 0.022), 0.0, 0.62)
chrome = make_mat("chrome", (0.86, 0.87, 0.89), 1.0, 0.08)
rim_m = make_mat("rim", (0.60, 0.60, 0.585), 0.78, 0.30)
rubber = make_mat("rubber", (0.016, 0.016, 0.018), 0.0, 0.90)
lamp_f = make_mat("lamp_front", (0.93, 0.90, 0.78), 0.0, 0.08,
                  emission=(1.0, 0.92, 0.74), emit_strength=1.5)
lamp_r = make_mat("lamp_rear", (0.24, 0.007, 0.009), 0.0, 0.16,
                  emission=(0.95, 0.03, 0.015), emit_strength=0.10)
interior_m = make_mat("interior", (0.060, 0.045, 0.036), 0.0, 0.80)
decal_w = make_mat("decal_white", (0.90, 0.89, 0.85), 0.0, 0.45)
decal_d = make_mat("decal_dark", (0.015, 0.015, 0.018), 0.0, 0.50)

BODY_MATS = [paint, paint2, accent, trim, chrome, decal_w, decal_d, interior_m]
TRIM_MATS = [trim, chrome, accent, paint2, paint, lamp_f, lamp_r, decal_w, decal_d]
INT_MATS = [interior_m, trim, chrome, paint2, accent, decal_d, decal_w]
LAMPF_MATS = [lamp_f, trim, decal_w, chrome, decal_d]
LAMPR_MATS = [lamp_r, trim, decal_w, decal_d, chrome]
WHEEL_MATS = [rubber, rim_m, chrome, trim, accent]
PLATE_MATS = [decal_w, decal_d, trim]

# ---- nodding dog materials + part list ----
dog_fur, dog_cream, dog_dark, dog_collar = make_dog_materials()
DOG_MATS = [dog_fur, dog_cream, dog_dark, dog_collar, chrome, trim]

# ----------------------------------------------------------------------------
# hull (boxy 70s coupe: long hood, short deck)
# ----------------------------------------------------------------------------
STATIONS = [
    dict(f=2.045, zb=0.300, zs=0.745, zt=0.778, wb=0.55, wm=0.660, ws=0.600, zm=0.52),
    dict(f=2.020, zb=0.262, zs=0.752, zt=0.788, wb=0.64, wm=0.745, ws=0.680, zm=0.52),
    dict(f=1.940, zb=0.228, zs=0.768, zt=0.804, wb=0.70, wm=0.795, ws=0.735, zm=0.52),
    dict(f=1.780, zb=0.206, zs=0.788, zt=0.824, wb=0.735, wm=0.812, ws=0.755, zm=0.52),
    dict(f=1.550, zb=0.196, zs=0.805, zt=0.842, wb=0.750, wm=0.818, ws=0.765, zm=0.52),
    dict(f=1.240, zb=0.192, zs=0.820, zt=0.856, wb=0.755, wm=0.820, ws=0.775, zm=0.52),
    dict(f=0.900, zb=0.190, zs=0.836, zt=0.870, wb=0.760, wm=0.820, ws=0.778, zm=0.52),
    dict(f=0.550, zb=0.190, zs=0.848, zt=0.880, wb=0.760, wm=0.820, ws=0.778, zm=0.52),
    dict(f=0.420, zb=0.190, zs=0.855, zt=0.884, wb=0.760, wm=0.820, ws=0.778, zm=0.52),
    dict(f=0.000, zb=0.190, zs=0.856, zt=0.884, wb=0.760, wm=0.820, ws=0.778, zm=0.52),
    dict(f=-0.500, zb=0.190, zs=0.856, zt=0.884, wb=0.760, wm=0.820, ws=0.778, zm=0.52),
    dict(f=-1.000, zb=0.190, zs=0.862, zt=0.888, wb=0.760, wm=0.820, ws=0.778, zm=0.52),
    dict(f=-1.240, zb=0.196, zs=0.870, zt=0.894, wb=0.755, wm=0.818, ws=0.775, zm=0.52),
    dict(f=-1.450, zb=0.202, zs=0.877, zt=0.900, wb=0.745, wm=0.812, ws=0.770, zm=0.52),
    dict(f=-1.720, zb=0.212, zs=0.880, zt=0.902, wb=0.725, wm=0.800, ws=0.755, zm=0.52),
    dict(f=-1.940, zb=0.236, zs=0.862, zt=0.888, wb=0.680, wm=0.755, ws=0.710, zm=0.52),
    dict(f=-2.020, zb=0.272, zs=0.820, zt=0.850, wb=0.610, wm=0.700, ws=0.665, zm=0.52),
    dict(f=-2.045, zb=0.330, zs=0.740, zt=0.780, wb=0.520, wm=0.615, ws=0.570, zm=0.52),
]
hull = Hull(STATIONS)

CANOPY_ST = [
    dict(f=0.470, zb=0.874, wb=0.740, zr=0.876, wr=0.735, crown=0.000),
    dict(f=0.400, zb=0.876, wb=0.746, zr=1.002, wr=0.695, crown=0.006),
    dict(f=0.280, zb=0.878, wb=0.750, zr=1.138, wr=0.655, crown=0.010),
    dict(f=0.120, zb=0.880, wb=0.752, zr=1.243, wr=0.625, crown=0.013),
    dict(f=-0.030, zb=0.880, wb=0.752, zr=1.284, wr=0.615, crown=0.015),
    dict(f=-0.300, zb=0.880, wb=0.752, zr=1.296, wr=0.620, crown=0.016),
    dict(f=-0.600, zb=0.880, wb=0.752, zr=1.290, wr=0.620, crown=0.015),
    dict(f=-0.830, zb=0.880, wb=0.752, zr=1.268, wr=0.610, crown=0.013),
    dict(f=-1.020, zb=0.880, wb=0.750, zr=1.178, wr=0.628, crown=0.010),
    dict(f=-1.220, zb=0.880, wb=0.745, zr=1.055, wr=0.665, crown=0.007),
    dict(f=-1.400, zb=0.878, wb=0.735, zr=0.928, wr=0.720, crown=0.003),
    dict(f=-1.470, zb=0.872, wb=0.720, zr=0.880, wr=0.710, crown=0.000),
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
    add_cylinder(cp, (sx * 0.82, cf, R), R_ARCH, 0.92, trim, axis='x', segs=56)
    cutters.append(cp.finalize())
# Open the hull deck over the cabin; the new inner walls take the interior material.
cutters.append(cabin_cutter(BODY_MATS, interior_m, 0.700, 0.38, -1.32, 0.375, 1.10))
boolean_cut(hull_ob, cutters)
body.bm.from_mesh(hull_ob.data)
hme = hull_ob.data
bpy.data.objects.remove(hull_ob)
bpy.data.meshes.remove(hme)


def flare(part, cf, side):
    n = 22
    th0, th1 = math.radians(-20.0), math.radians(200.0)
    prof = [
        ('in', 0.045, -0.006),
        ('out', 0.46, 0.010),
        ('out', 0.86, 0.026),
        ('out', 1.00, 0.043),
        ('out', 0.92, 0.062),
        ('out', 0.50, 0.074),
        ('in', 0.012, 0.050),
    ]
    rings = []
    for i in range(n + 1):
        t = i / n
        th = lerp(th0, th1, t)
        fpt = cf + R_ARCH * math.cos(th)
        zpt = R + R_ARCH * math.sin(th)
        xh = hull.side_x(fpt, zpt)
        te = clamp(min(t, 1.0 - t) / 0.10)
        k = 0.55 + 0.45 * smooth(te)
        ring = []
        for (mode, val, rad) in prof:
            r = R_ARCH + rad * k
            x = (xh - val) if mode == 'in' else lerp(xh - 0.02, FLARE_X, val * k)
            ring.append((side * x, cf + r * math.cos(th), R + r * math.sin(th)))
        rings.append(ring)
    loft(part, rings, paint, closed=True, cap_start=True, cap_end=True)


for cf in (AXF, AXR):
    for side in (1, -1):
        flare(body, cf, side)

# glass greenhouse
glass = Part("glass", [glass_m])
can.make_shell(glass, glass_m)

# roof panel + rails + headers (cream)
can.roof_overlay(body, paint, f_front=0.005, f_rear=-0.855, out=0.011, inn=0.020, nst=12,
                 k_rail=2.75, cross=6, taper=0.16)
rail_pts = [(-0.01, 3.03), (-0.25, 3.02), (-0.55, 3.02), (-0.82, 3.02), (-0.85, 3.03)]
for mirror in (False, True):
    smr = catmull([(f, k, 0.0) for (f, k) in rail_pts], sub=4)
    smp = [(can.station_f(p[0]), kl(p[1]) if mirror else p[1]) for p in smr]
    can.edge_ribbon(body, paint, smp, 0.060, 0.015, 0.028)
can.transverse(body, paint, 0.000, 0.060, 0.015, 0.028)
can.transverse(body, paint, -0.845, 0.062, 0.015, 0.028)

# pillars
ap = [(0.455, 4.90), (0.432, 4.45), (0.355, 3.95), (0.25, 3.58), (0.14, 3.24), (0.015, 2.95)]
cp_ = [(-0.835, 2.94), (-0.975, 3.25), (-1.115, 3.70), (-1.27, 4.20), (-1.40, 4.65), (-1.462, 4.92)]
for mirror in (False, True):
    can.edge_ribbon(body, paint, edge_path(ap, 4, mirror), 0.050, 0.017, 0.030,
                    width_fn=lambda t: lerp(0.056, 0.046, smooth(t)))
    can.edge_ribbon(body, paint, edge_path(cp_, 4, mirror), 0.075, 0.018, 0.030,
                    width_fn=lambda t: lerp(0.054, 0.092, smooth(t)))

trim_p = Part("trim", TRIM_MATS)
bp = [(-0.60, 4.88), (-0.60, 4.2), (-0.60, 3.5), (-0.60, 3.03)]
seal = [(-1.445, 4.88), (-1.20, 4.86), (-0.80, 4.85), (-0.40, 4.85), (0.0, 4.85), (0.40, 4.85), (0.455, 4.82)]
for mirror in (False, True):
    can.edge_ribbon(trim_p, trim, edge_path(bp, 3, mirror), 0.044, 0.013, 0.028)
    can.edge_ribbon(trim_p, trim, edge_path(seal, 5, mirror), 0.022, 0.008, 0.028)

# --- ducktail spoiler: wedge growing out of the trunk lip
duck_prof = [(-1.900, 0.876), (-2.028, 0.818), (-2.056, 0.928), (-2.060, 0.952),
             (-2.028, 0.960), (-1.900, 0.902)]


def duck_ring(x, sc):
    ring = []
    for (f, z) in duck_prof:
        f2 = -1.93 + (f + 1.93) * (0.72 + 0.28 * sc)
        z2 = 0.885 + (z - 0.885) * sc
        ring.append((x, f2, z2))
    return ring


duck_x = [(-0.675, 0.50), (-0.645, 0.86), (-0.38, 1.0), (0.0, 1.0), (0.38, 1.0), (0.645, 0.86), (0.675, 0.50)]
loft(body, [duck_ring(x, sc) for (x, sc) in duck_x], paint, closed=True, cap_start=True, cap_end=True)

# ----------------------------------------------------------------------------
# TRIM part: chrome bumpers, grille, lamps bezels, flaps, exhaust, mirrors
# ----------------------------------------------------------------------------
# mud flaps
for cf in (AXF, AXR):
    for side in (1, -1):
        ff = cf - R_ARCH - 0.036
        add_box(trim_p, (side * 0.765, ff, 0.252), (0.212, 0.012, 0.300), trim, bevel=0.010, segs=2,
                rot=(6.0, 0.0, 0.0))
        add_box(trim_p, (side * 0.765, ff - 0.013, 0.185), (0.130, 0.006, 0.060), decal_w,
                bevel=0.0, smooth=False)
        add_box(trim_p, (side * 0.765, ff - 0.017, 0.140), (0.150, 0.004, 0.016), paint2,
                bevel=0.0, smooth=False)

# chrome front bumper (front-most f = +2.100)
bump_f = [(0.845, 1.885), (0.82, 1.965), (0.72, 2.035), (0.50, 2.070), (0.22, 2.078),
          (-0.22, 2.078), (-0.50, 2.070), (-0.72, 2.035), (-0.82, 1.965), (-0.845, 1.885)]
chrome_bumper(trim_p, bump_f, 0.540, chrome, height=0.092, thick=0.044, n=16,
              scale_fn=lambda t: lerp(0.72, 1.0, smooth(min(t, 1 - t) / 0.16)))
# chrome rear bumper (rear-most f = -2.100)
bump_r = [(-0.845, -1.885), (-0.82, -1.965), (-0.72, -2.035), (-0.50, -2.070), (-0.22, -2.078),
          (0.22, -2.078), (0.50, -2.070), (0.72, -2.035), (0.82, -1.965), (0.845, -1.885)]
chrome_bumper(trim_p, bump_r, 0.545, chrome, height=0.092, thick=0.044, n=16,
              scale_fn=lambda t: lerp(0.72, 1.0, smooth(min(t, 1 - t) / 0.16)))
# overriders (bumper guards)
for side in (1, -1):
    add_box(trim_p, (side * 0.30, 2.058, 0.558), (0.052, 0.062, 0.170), chrome, bevel=0.017, segs=2)
    add_box(trim_p, (side * 0.30, -2.058, 0.562), (0.052, 0.062, 0.170), chrome, bevel=0.017, segs=2)

# grille: black recess + chrome frame + chrome slats + badge
panel_f(trim_p, rect_poly_xz(-0.262, 0.262, 0.604, 0.742, n=4), 2.036, 2.056, trim, smooth=False)
panel_f(trim_p, rect_poly_xz(-0.274, 0.274, 0.744, 0.758, n=12), 2.046, 2.070, chrome)
panel_f(trim_p, rect_poly_xz(-0.274, 0.274, 0.588, 0.602, n=12), 2.046, 2.070, chrome)
for side in (1, -1):
    xa, xb = sorted((side * 0.258, side * 0.274))
    panel_f(trim_p, rect_poly_xz(xa, xb, 0.588, 0.758, n=12), 2.046, 2.070, chrome)
for zz in (0.636, 0.676, 0.714):
    panel_f(trim_p, rect_poly_xz(-0.250, 0.250, zz - 0.006, zz + 0.006, n=12), 2.054, 2.066, chrome)
# badge
add_box(trim_p, (0.0, 2.068, 0.676), (0.062, 0.020, 0.082), decal_w, bevel=0.008, segs=2)
add_box(trim_p, (0.0, 2.079, 0.696), (0.050, 0.008, 0.020), accent, bevel=0.003, segs=1)
add_box(trim_p, (0.0, 2.079, 0.656), (0.050, 0.008, 0.020), paint2, bevel=0.003, segs=1)

# lower intake panel + chrome slats, front air dam
panel_f(trim_p, rect_poly_xz(-0.40, 0.40, 0.335, 0.470, n=4), 2.030, 2.052, trim, smooth=False)
for zz in (0.380, 0.424):
    panel_f(trim_p, rect_poly_xz(-0.37, 0.37, zz - 0.006, zz + 0.006, n=12), 2.050, 2.062, chrome)
dam_half = [(0.0, 2.060), (0.46, 2.054), (0.62, 2.026), (0.70, 1.965), (0.71, 1.90), (0.71, 1.85),
            (0.0, 1.85)]
prism_z(trim_p, mirror_half(dam_half), 0.185, 0.338, trim)

# headlight bezels (chrome) + dark inner rings
for side in (1, -1):
    hx, hz = side * 0.452, 0.688
    add_cylinder(trim_p, (hx, 2.050, hz), 0.099, 0.044, chrome, axis='f', segs=32)
    add_cylinder(trim_p, (hx, 2.058, hz), 0.087, 0.040, trim, axis='f', segs=32)

# tail lamp bezels
for side in (1, -1):
    for lx in (0.375, 0.492):
        add_cylinder(trim_p, (side * lx, -2.050, 0.648), 0.060, 0.038, chrome, axis='f', segs=24)
        add_cylinder(trim_p, (side * lx, -2.054, 0.648), 0.053, 0.040, trim, axis='f', segs=24)
# rear panel black insert behind plate
panel_f(trim_p, rect_poly_xz(-0.27, 0.27, 0.598, 0.694, n=4), -2.058, -2.036, trim, smooth=False)

# side details: chrome spear + rocker strips, round mirrors, handles, fuel cap
for side in (1, -1):
    side_strip(trim_p, hull, side, -0.845, 0.845, 0.505, 0.026, 0.005, chrome, n=12)
    side_strip(trim_p, hull, side, -0.845, 0.845, 0.248, 0.030, 0.005, chrome, n=12)
    # door handle
    xs = hull.side_x(-0.50, 0.792)
    add_box(trim_p, (side * (xs + 0.008), -0.50, 0.792), (0.024, 0.110, 0.028), chrome, bevel=0.008, segs=2)
    # round chrome mirror on stalk
    add_cylinder(trim_p, (side * 0.826, 0.462, 0.938), 0.046, 0.036, chrome, axis='f', segs=24)
    add_cylinder(trim_p, (side * 0.826, 0.442, 0.938), 0.038, 0.006, decal_d, axis='f', segs=20)
    tube(trim_p, [(side * 0.790, 0.455, 0.865), (side * 0.800, 0.458, 0.895), (side * 0.824, 0.462, 0.925)],
         0.011, chrome, sides=8)
# fuel filler cap (left rear quarter)
side_disc(trim_p, hull, 1, -1.615, 0.800, 0.044, chrome, proud=0.004, thick=0.004, segs=24)
side_disc(trim_p, hull, 1, -1.615, 0.800, 0.018, trim, proud=0.008, thick=0.003, segs=16)

# wipers (separate pivoted nodes so the runtime can sweep them)
wiper_0 = Part("wiper_0", [trim])
wiper_0_pivot = build_cockpit_wiper(
    wiper_0, can, [(0.448, 0.35), (0.438, 1.15), (0.427, 1.95), (0.415, 2.75)], 0.014, 0.008, 0.006, trim)
wiper_1 = Part("wiper_1", [trim])
wiper_1_pivot = build_cockpit_wiper(
    wiper_1, can, [(0.448, 13.65), (0.438, 12.85), (0.427, 12.05)], 0.014, 0.008, 0.006, trim)

# --- nodding dog on the passenger side of the dashboard (pivoted head node)
dog_base = Part("nodding_dog_base", DOG_MATS)
dog_head = Part("nodding_dog_head", DOG_MATS)
dog_base_pivot, dog_head_pivot = build_nodding_dog(
    dog_base, dog_head, dog_fur, dog_cream, dog_dark, dog_collar, chrome, trim,
    (-0.20, 0.265, 0.902), yaw_deg=144.0)

# exhaust: single chrome pipe rear-left (x > 0), hollow tip (rear-most f = -2.100)
rev = revolve_f(trim_p, [(0.10, 0.036), (-0.055, 0.036), (-0.055, 0.029), (0.015, 0.029),
                         (0.015, 0.004), (0.10, 0.004)], chrome, center=(0.46, -2.045, 0.272), segs=22)
add_box(trim_p, (0.15, -1.86, 0.250), (0.66, 0.28, 0.110), trim, bevel=0.025, segs=2)

# hood pins + antenna base
for side in (1, -1):
    px, pf = side * 0.50, 1.90
    add_cylinder(trim_p, (px, pf, hull.top(pf, px) + 0.006), 0.020, 0.014, chrome, axis='z', segs=12)
    add_cylinder(trim_p, (px, pf, hull.top(pf, px) + 0.016), 0.008, 0.014, chrome, axis='z', segs=8)
# whip antenna on front-left fender (reaches height 1.342)
add_cylinder(trim_p, (0.60, 1.62, hull.top(1.62, 0.60) + 0.012), 0.018, 0.040, chrome, axis='z', segs=12)
tube(trim_p, [(0.60, 1.62, hull.top(1.62, 0.60) + 0.02), (0.604, 1.585, 1.10), (0.608, 1.555, 1.342)],
     [0.009, 0.006, 0.0035], trim, sides=6)

# ----------------------------------------------------------------------------
# LAMPS
# ----------------------------------------------------------------------------
lamp_front_p = Part("lamp_front", LAMPF_MATS)
for side in (1, -1):
    add_cylinder(lamp_front_p, (side * 0.452, 2.072, 0.688), 0.082, 0.026, lamp_f, axis='f', segs=32,
                 r2=0.056)
# small indicator lamps under the bumper corners
for side in (1, -1):
    add_cylinder(lamp_front_p, (side * 0.565, 2.048, 0.470), 0.030, 0.024, lamp_f, axis='f', segs=16)

lamp_rear_p = Part("lamp_rear", LAMPR_MATS)
for side in (1, -1):
    for lx in (0.375, 0.492):
        add_cylinder(lamp_rear_p, (side * lx, -2.078, 0.648), 0.050, 0.026, lamp_r, axis='f', segs=24,
                     r2=0.040)

# ----------------------------------------------------------------------------
# PLATES + decals
# ----------------------------------------------------------------------------
plate_front = Part("plate_front", PLATE_MATS)
add_box(plate_front, (0.0, 2.062, 0.250), (0.350, 0.010, 0.098), trim, bevel=0.004, segs=1)
add_box(plate_front, (0.0, 2.067, 0.250), (0.332, 0.008, 0.082), decal_w, bevel=0.002, segs=1)
add_text(plate_front, "NRD 73", (0.0, 2.071, 0.250), 0.056, decal_d, facing='front', depth=0.004)

plate_rear = Part("plate_rear", PLATE_MATS)
add_box(plate_rear, (0.0, -2.051, 0.648), (0.360, 0.010, 0.104), trim, bevel=0.004, segs=1)
add_box(plate_rear, (0.0, -2.057, 0.648), (0.342, 0.008, 0.086), decal_w, bevel=0.002, segs=1)
add_text(plate_rear, "NRD 73", (0.0, -2.061, 0.648), 0.058, decal_d, facing='rear', depth=0.004)

# trunk badge text
add_text(trim_p, "NORD 73", (0.0, -2.047, 0.742), 0.048, decal_d, facing='rear', depth=0.004)

# hood power bulge (cream) and racing stripes: green + red pinstripe
top_slab(body, hull.top, 1.955, 0.62, -0.36, 0.36, paint, lift=0.001, thick=0.009, nf=12, nx=6)
for side in (1, -1):
    xa, xb = sorted((side * 0.050, side * 0.185))
    top_slab(body, hull.top, 2.035, 0.475, xa, xb, paint2, lift=0.0115, thick=0.0035, nf=12, nx=3)
    xa, xb = sorted((side * 0.196, side * 0.216))
    top_slab(body, hull.top, 2.035, 0.475, xa, xb, accent, lift=0.0115, thick=0.0035, nf=12, nx=2)
    # roof stripes (on roof overlay)
    xa, xb = sorted((side * 0.050, side * 0.185))
    top_slab(body, lambda f, x: can.top(f, x) + 0.011, 0.00, -0.85, xa, xb, paint2,
             lift=0.0008, thick=0.003, nf=8, nx=3)
    xa, xb = sorted((side * 0.196, side * 0.216))
    top_slab(body, lambda f, x: can.top(f, x) + 0.011, 0.00, -0.85, xa, xb, accent,
             lift=0.0008, thick=0.003, nf=8, nx=2)
    # trunk stripes
    xa, xb = sorted((side * 0.050, side * 0.185))
    top_slab(body, hull.top, -1.45, -1.905, xa, xb, paint2, lift=0.002, thick=0.004, nf=6, nx=3)
    xa, xb = sorted((side * 0.196, side * 0.216))
    top_slab(body, hull.top, -1.45, -1.905, xa, xb, accent, lift=0.002, thick=0.004, nf=6, nx=2)

# door roundels + racing number
for side, facing in ((1, 'left'), (-1, 'right')):
    side_disc(body, hull, side, -0.06, 0.705, 0.150, decal_w, proud=0.004, thick=0.004, segs=32)
    add_text(body, "73", (0, -0.06, 0.702), 0.190, decal_d, facing=facing, depth=0.004,
             surf_x_fn=hull.side_x, lift=0.004 + 0.004 + 0.0015)

# ----------------------------------------------------------------------------
# INTERIOR
# ----------------------------------------------------------------------------
inter = Part("interior", INT_MATS)
# headliner + A/C pillar trims (true cabin-side surfaces under the canopy)
can.headliner(inter, interior_m, f_front=-0.02, f_rear=-0.825, k_rail=2.55,
              top_off=0.023, drop=0.035)
for mirror in (False, True):
    can.edge_ribbon(inter, interior_m, edge_path(ap, 4, mirror), 0.052, 0.006, 0.034,
                    width_fn=lambda t: lerp(0.060, 0.046, smooth(t)))
    can.edge_ribbon(inter, interior_m, edge_path(cp_, 4, mirror), 0.070, 0.006, 0.036,
                    width_fn=lambda t: lerp(0.056, 0.082, smooth(t)))
add_box(inter, (0.0, -0.42, 0.375), (1.42, 1.95, 0.05), interior_m, bevel=0.0)
add_box(inter, (0.0, -1.25, 0.64), (1.40, 0.07, 0.56), interior_m, bevel=0.0)
# dashboard (behind the windscreen base at f=0.47)
add_box(inter, (0.0, 0.285, 0.805), (1.40, 0.28, 0.150), interior_m, bevel=0.032, segs=3)
add_box(inter, (0.0, 0.315, 0.884), (1.36, 0.22, 0.036), trim, bevel=0.014, segs=2)
add_box(inter, (0.36, 0.235, 0.892), (0.260, 0.16, 0.066), interior_m, bevel=0.028, segs=3)
add_box(inter, (0.36, 0.158, 0.818), (0.225, 0.020, 0.082), decal_d, bevel=0.006, segs=1)
for gx in (0.314, 0.408):
    add_cylinder(inter, (gx, 0.150, 0.820), 0.032, 0.012, chrome, axis='f', segs=16)
    add_cylinder(inter, (gx, 0.145, 0.820), 0.025, 0.008, decal_w, axis='f', segs=16)
# centre console + shifter
add_box(inter, (0.0, 0.10, 0.50), (0.16, 0.50, 0.23), interior_m, bevel=0.025, segs=2)
tube(inter, [(0.0, 0.02, 0.60), (0.0, 0.005, 0.68), (0.0, -0.008, 0.74)], 0.011, chrome, sides=8)
add_box(inter, (0.0, -0.010, 0.758), (0.044, 0.044, 0.046), trim, bevel=0.016, segs=2)
tube(inter, [(0.04, -0.14, 0.585), (0.04, -0.23, 0.62), (0.04, -0.32, 0.665)], 0.011, chrome, sides=8)


def bucket_seat(part, x, f):
    add_box(part, (x, f, 0.520), (0.44, 0.50, 0.11), interior_m, bevel=0.035, segs=3)
    for sb in (1, -1):
        add_box(part, (x + sb * 0.205, f, 0.560), (0.070, 0.46, 0.13), interior_m, bevel=0.028, segs=2)
        add_box(part, (x + sb * 0.215, f - 0.375, 0.825), (0.080, 0.155, 0.56), interior_m,
                bevel=0.030, segs=2, rot=(-15.0, 0.0, 0.0))
    add_box(part, (x, f - 0.375, 0.825), (0.44, 0.115, 0.62), interior_m, bevel=0.035, segs=3,
            rot=(-15.0, 0.0, 0.0))
    add_box(part, (x, f - 0.505, 1.165), (0.24, 0.10, 0.150), interior_m, bevel=0.035, segs=3,
            rot=(-10.0, 0.0, 0.0))


bucket_seat(inter, 0.36, -0.28)
bucket_seat(inter, -0.36, -0.28)
# rear bench (2+2 coupe)
add_box(inter, (0.0, -1.075, 0.535), (1.10, 0.40, 0.14), interior_m, bevel=0.035, segs=2)
add_box(inter, (0.0, -1.245, 0.80), (1.10, 0.11, 0.44), interior_m, bevel=0.035, segs=2,
        rot=(-14.0, 0.0, 0.0))
# door cards + armrests
for side in (1, -1):
    add_box(inter, (side * 0.725, -0.15, 0.615), (0.035, 1.15, 0.54), interior_m, bevel=0.014, segs=2)
    add_box(inter, (side * 0.703, -0.14, 0.805), (0.048, 0.52, 0.048), trim, bevel=0.017, segs=2)

# roll cage (racing green, matching secondary paint)
CAGE_R = 0.020
cage_tubes = [
    [(0.63, -0.82, 0.38), (0.665, -0.82, 0.86), (0.575, -0.82, 1.15), (0.33, -0.82, 1.22),
     (0.0, -0.82, 1.238), (-0.33, -0.82, 1.22), (-0.575, -0.82, 1.15), (-0.665, -0.82, 0.86),
     (-0.63, -0.82, 0.38)],
    [(0.53, -0.82, 1.14), (-0.63, -0.82, 0.45)],
    [(-0.57, -0.82, 1.15), (-0.54, -1.37, 0.93)], [(0.57, -0.82, 1.15), (0.54, -1.37, 0.93)],
    [(-0.54, -1.37, 0.93), (0.54, -1.37, 0.93)],
    [(0.57, -0.82, 1.15), (0.59, -0.35, 1.195), (0.62, -0.05, 1.14), (0.645, 0.17, 0.985),
     (0.655, 0.25, 0.86)],
    [(-0.57, -0.82, 1.15), (-0.59, -0.35, 1.195), (-0.62, -0.05, 1.14), (-0.645, 0.17, 0.985),
     (-0.655, 0.25, 0.86)],
    [(0.662, -0.81, 0.80), (0.675, -0.25, 0.84), (0.675, 0.22, 0.79)],
    [(-0.662, -0.81, 0.80), (-0.675, -0.25, 0.84), (-0.675, 0.22, 0.79)],
    [(0.665, -0.82, 1.02), (-0.665, -0.82, 1.02)],
]
for pts in cage_tubes:
    tube(inter, catmull(pts, sub=4), CAGE_R, paint2, sides=8)
add_cylinder(inter, (0.36, 0.165, 0.852), 0.035, 0.25, trim, axis='f', segs=12, rot=(-24.0, 0.0, 0.0))

# ----------------------------------------------------------------------------
# STEERING WHEEL (origin at centre)
# ----------------------------------------------------------------------------
SW_C = (0.36, 0.020, 0.885)
sw = Part("steering_wheel", [trim, chrome, accent, decal_w])
sw_rot = -24.0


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


R_SW, r_tube = 0.175, 0.0135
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
for ang_deg, ln in ((0.0, 0.145), (180.0, 0.145), (270.0, 0.148)):
    an = math.radians(ang_deg)
    u = Vector((math.cos(an), 0.0, math.sin(an)))
    v = Vector((0.0, 1.0, 0.0))
    w = Vector((-math.sin(an), 0.0, math.cos(an)))
    cen = u * (0.045 + ln * 0.5) + Vector((0.0, -0.004, 0.0))
    sw_oriented_box(sw, cen, u, v, w, (ln, 0.014, 0.030), chrome)
add_cylinder(sw, sw_to_world((0.0, -0.008, 0.0)), 0.042, 0.040, chrome, axis='f', segs=20,
             rot=(sw_rot, 0.0, 0.0))
add_cylinder(sw, sw_to_world((0.0, -0.030, 0.0)), 0.030, 0.014, trim, axis='f', segs=20,
             rot=(sw_rot, 0.0, 0.0))
add_cylinder(sw, sw_to_world((0.0, -0.038, 0.0)), 0.014, 0.006, decal_w, axis='f', segs=16,
             rot=(sw_rot, 0.0, 0.0))

# ----------------------------------------------------------------------------
# finalize
# ----------------------------------------------------------------------------
objs = {}
objs['body'] = body.finalize(smooth_angle=34.0)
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
# wheels: minilite-style 8-spoke
# ----------------------------------------------------------------------------
WHEEL_DEF = dict(R=R, rim_r=0.185, width=TW, spokes=8, spoke_style='minilite', mats={
    'rubber': rubber, 'rim': rim_m, 'chrome': chrome, 'trim': trim, 'accent': accent},
    segs=48, hub_r=0.060, spoke_cx=0.034, spoke_cw=0.064, spoke_t=0.034, disc_r=0.138,
    caliper_angle=150.0, lip_w=0.030, tread_grooves=3, cap_r=0.026, barrel_depth=0.17,
    spoke_offset_deg=11.25)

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
    bbox = ((-FLARE_X - 0.005, -L / 2, 0.0), (FLARE_X + 0.005, L / 2, 1.345))
    build_stage()
    render_views(NAME, [("front", (0.80, 0.72, 0.30)), ("rear", (-0.78, -0.72, 0.30))],
                 OUT_SHOTS, bbox=bbox, samples=96, target=(0.0, 0.0, 0.60), lens=55)
print("DONE %.1fs" % (time.time() - T0))
