"""Build Aigle R4 - modern AWD turbo rally hatchback (fictional).

Run:  blender -b --factory-startup --python-exit-code 1 --python build_aigle_r4.py
Outputs: assets_src/blender/aigle_r4.blend, public/models/aigle_r4.glb,
         shots/models/aigle_r4_front.png, shots/models/aigle_r4_rear.png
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
NAME = "aigle_r4"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT_BLEND = os.path.join(HERE, NAME + ".blend")
OUT_GLB = os.path.join(ROOT, "public", "models", NAME + ".glb")
OUT_SHOTS = os.path.join(ROOT, "shots", "models")
DO_RENDER = os.environ.get("RENDER", "1") != "0"

# ----------------------------------------------------------------------------
# dimensions (metres)
# ----------------------------------------------------------------------------
L = 4.08
WB = 2.52
TRACK = 1.60
R = 0.335
TW = 0.25
AXF, AXR = WB / 2, -WB / 2
WX = TRACK / 2                 # wheel centre |x|
R_ARCH = R + 0.064             # wheel arch cut radius
FLARE_X = 0.930                # outer flare (=> car width 1.86)


def srgb(hexstr):
    hexstr = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(hexstr[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


# ----------------------------------------------------------------------------
# materials
# ----------------------------------------------------------------------------
reset_scene()
sc = bpy.context.scene

paint = make_mat("paint_primary", srgb("1b4fa3"), 0.50, 0.26)
paint2 = make_mat("paint_secondary", srgb("eef0ee"), 0.25, 0.30)
accent = make_mat("paint_accent", srgb("d4211d"), 0.20, 0.32)
glass_m = make_mat("glass", (0.018, 0.032, 0.048), 0.0, 0.06, alpha=0.42)
trim = make_mat("trim", (0.020, 0.020, 0.023), 0.0, 0.62)
chrome = make_mat("chrome", (0.80, 0.82, 0.85), 1.0, 0.10)
rim_m = make_mat("rim", (0.84, 0.84, 0.81), 0.25, 0.30)
rubber = make_mat("rubber", (0.016, 0.016, 0.018), 0.0, 0.90)
lamp_f = make_mat("lamp_front", (0.86, 0.90, 0.95), 0.0, 0.08,
                  emission=(0.82, 0.90, 1.0), emit_strength=1.8)
lamp_r = make_mat("lamp_rear", (0.24, 0.007, 0.009), 0.0, 0.16,
                  emission=(0.95, 0.03, 0.015), emit_strength=0.10)
interior_m = make_mat("interior", (0.045, 0.047, 0.052), 0.0, 0.78)
decal_w = make_mat("decal_white", (0.88, 0.88, 0.86), 0.0, 0.45)
decal_d = make_mat("decal_dark", (0.015, 0.015, 0.018), 0.0, 0.50)

BODY_MATS = [paint, paint2, accent, trim, chrome, decal_w, decal_d, interior_m]
TRIM_MATS = [trim, chrome, accent, paint2, paint, lamp_f, lamp_r, decal_w, decal_d]
INT_MATS = [interior_m, trim, chrome, paint2, accent, decal_d, decal_w]
LAMPF_MATS = [lamp_f, trim, decal_w, chrome, decal_d]
LAMPR_MATS = [lamp_r, trim, decal_w, decal_d]
WHEEL_MATS = [rubber, rim_m, chrome, trim, accent]
PLATE_MATS = [decal_w, decal_d, trim]

# ---- nodding dog materials + part list ----
dog_fur, dog_cream, dog_dark, dog_collar = make_dog_materials()
DOG_MATS = [dog_fur, dog_cream, dog_dark, dog_collar, chrome, trim]

# ----------------------------------------------------------------------------
# hull definition
# ----------------------------------------------------------------------------
STATIONS = [
    dict(f=2.005, zb=0.255, zs=0.680, zt=0.735, wb=0.50, wm=0.635, ws=0.575, zm=0.50),
    dict(f=1.965, zb=0.215, zs=0.700, zt=0.755, wb=0.63, wm=0.770, ws=0.700, zm=0.52),
    dict(f=1.900, zb=0.190, zs=0.715, zt=0.775, wb=0.71, wm=0.832, ws=0.770, zm=0.54),
    dict(f=1.780, zb=0.175, zs=0.745, zt=0.810, wb=0.745, wm=0.855, ws=0.800, zm=0.55),
    dict(f=1.600, zb=0.170, zs=0.785, zt=0.845, wb=0.765, wm=0.860, ws=0.815, zm=0.56),
    dict(f=1.260, zb=0.170, zs=0.840, zt=0.880, wb=0.775, wm=0.862, ws=0.825, zm=0.57),
    dict(f=1.050, zb=0.170, zs=0.875, zt=0.905, wb=0.780, wm=0.862, ws=0.825, zm=0.57),
    dict(f=0.860, zb=0.170, zs=0.900, zt=0.925, wb=0.780, wm=0.862, ws=0.825, zm=0.57),
    dict(f=0.500, zb=0.170, zs=0.905, zt=0.930, wb=0.780, wm=0.862, ws=0.825, zm=0.57),
    dict(f=0.000, zb=0.170, zs=0.905, zt=0.930, wb=0.780, wm=0.862, ws=0.825, zm=0.57),
    dict(f=-0.500, zb=0.170, zs=0.905, zt=0.930, wb=0.780, wm=0.862, ws=0.825, zm=0.57),
    dict(f=-0.900, zb=0.170, zs=0.915, zt=0.945, wb=0.780, wm=0.862, ws=0.825, zm=0.57),
    dict(f=-1.260, zb=0.175, zs=0.935, zt=0.965, wb=0.770, wm=0.862, ws=0.830, zm=0.57),
    dict(f=-1.520, zb=0.180, zs=0.945, zt=0.975, wb=0.760, wm=0.855, ws=0.825, zm=0.58),
    dict(f=-1.750, zb=0.190, zs=0.950, zt=0.975, wb=0.730, wm=0.840, ws=0.810, zm=0.58),
    dict(f=-1.920, zb=0.210, zs=0.920, zt=0.945, wb=0.690, wm=0.800, ws=0.770, zm=0.56),
    dict(f=-1.985, zb=0.250, zs=0.840, zt=0.870, wb=0.620, wm=0.730, ws=0.690, zm=0.52),
    dict(f=-2.005, zb=0.320, zs=0.740, zt=0.780, wb=0.520, wm=0.620, ws=0.570, zm=0.50),
]
hull = Hull(STATIONS)
F_NOSE = STATIONS[0]['f']
F_TAIL = STATIONS[-1]['f']

CANOPY_ST = [
    dict(f=0.930, zb=0.900, wb=0.775, zr=0.902, wr=0.772, crown=0.000),
    dict(f=0.860, zb=0.905, wb=0.783, zr=1.030, wr=0.725, crown=0.006),
    dict(f=0.740, zb=0.908, wb=0.790, zr=1.165, wr=0.675, crown=0.010),
    dict(f=0.580, zb=0.910, wb=0.795, zr=1.282, wr=0.640, crown=0.013),
    dict(f=0.400, zb=0.912, wb=0.798, zr=1.347, wr=0.622, crown=0.015),
    dict(f=0.200, zb=0.913, wb=0.798, zr=1.369, wr=0.616, crown=0.016),
    dict(f=-0.050, zb=0.913, wb=0.798, zr=1.378, wr=0.626, crown=0.016),
    dict(f=-0.400, zb=0.913, wb=0.798, zr=1.383, wr=0.640, crown=0.015),
    dict(f=-0.750, zb=0.913, wb=0.798, zr=1.376, wr=0.645, crown=0.015),
    dict(f=-1.020, zb=0.913, wb=0.798, zr=1.356, wr=0.636, crown=0.014),
    dict(f=-1.250, zb=0.913, wb=0.796, zr=1.258, wr=0.634, crown=0.010),
    dict(f=-1.500, zb=0.915, wb=0.790, zr=1.100, wr=0.670, crown=0.008),
    dict(f=-1.720, zb=0.920, wb=0.780, zr=0.988, wr=0.738, crown=0.004),
    dict(f=-1.870, zb=0.930, wb=0.760, zr=0.948, wr=0.750, crown=0.000),
]
can = Canopy(CANOPY_ST)


def kl(k):
    """mirror ring index (right -> left) for the canopy."""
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

# --- lower hull with boolean wheel arch cuts
hullp = Part("_hull_tmp", BODY_MATS)
hull.make_loft(hullp, paint)
hull_ob = hullp.finalize()
hull_ob.name = "_hull_tmp"

cutters = []
for (sx, cf) in ((1, AXF), (-1, AXF), (1, AXR), (-1, AXR)):
    cp = Part("_cut", [trim])
    add_cylinder(cp, (sx * 0.86, cf, R), R_ARCH, 0.92, trim, axis='x', segs=56)
    co = cp.finalize()
    cutters.append(co)
# Open the hull deck over the cabin; the new inner walls take the interior material.
cutters.append(cabin_cutter(BODY_MATS, interior_m, 0.725, 0.64, -1.31, 0.365, 1.10))
boolean_cut(hull_ob, cutters)
body.bm.from_mesh(hull_ob.data)
hme = hull_ob.data
bpy.data.objects.remove(hull_ob)
bpy.data.meshes.remove(hme)


def flare(part, cf, side):
    """Wide-body fender flare over the wheel arch cut."""
    n = 22
    th0, th1 = math.radians(-21.0), math.radians(201.0)
    prof = [
        ('in', 0.050, -0.006),
        ('out', 0.40, 0.014),
        ('out', 0.84, 0.034),
        ('out', 1.00, 0.054),
        ('out', 0.93, 0.078),
        ('out', 0.50, 0.094),
        ('in', 0.012, 0.064),
    ]
    rings = []
    for i in range(n + 1):
        t = i / n
        th = lerp(th0, th1, t)
        rr = R_ARCH
        fpt = cf + rr * math.cos(th)
        zpt = R + rr * math.sin(th)
        xh = hull.side_x(fpt, zpt)
        te = clamp(min(t, 1.0 - t) / 0.09)
        k = 0.55 + 0.45 * smooth(te)
        ring = []
        for (mode, val, rad) in prof:
            r = rr + rad * k
            if mode == 'in':
                x = xh - val
            else:
                x = lerp(xh - 0.02, FLARE_X, val * k)
            ring.append((side * x, cf + r * math.cos(th), R + r * math.sin(th)))
        rings.append(ring)
    loft(part, rings, paint, closed=True, cap_start=True, cap_end=True)


for cf in (AXF, AXR):
    for side in (1, -1):
        flare(body, cf, side)

# --- canopy glass shell
glass = Part("glass", [glass_m])
can.make_shell(glass, glass_m)

# --- painted roof panel over glass + rails and headers forming the roof frame
can.roof_overlay(body, paint2, f_front=0.27, f_rear=-1.075, out=0.011, inn=0.020, nst=14,
                 k_rail=2.75, cross=6, taper=0.16)
rail_pts = [(0.255, 3.03), (0.05, 3.02), (-0.35, 3.02), (-0.75, 3.02), (-1.05, 3.02), (-1.085, 3.03)]
for mirror in (False, True):
    smr = catmull([(f, k, 0.0) for (f, k) in rail_pts], sub=4)
    smp = [(can.station_f(p[0]), kl(p[1]) if mirror else p[1]) for p in smr]
    can.edge_ribbon(body, paint2, smp, 0.072, 0.017, 0.030,
                    width_fn=lambda t: lerp(0.062, 0.078, abs(t - 0.5) * 2))
can.transverse(body, paint2, 0.245, 0.072, 0.017, 0.030)
can.transverse(body, paint, -1.080, 0.085, 0.024, 0.032)

# --- pillars
# A pillars (painted)
ap = [(0.925, 4.92), (0.885, 4.35), (0.79, 3.85), (0.66, 3.50), (0.50, 3.22), (0.33, 3.06), (0.20, 2.94)]
# C pillars (painted, wide hatch pillars)
cp_ = [(-1.05, 2.94), (-1.24, 3.30), (-1.42, 3.72), (-1.62, 4.20), (-1.78, 4.66), (-1.868, 4.95)]
for mirror in (False, True):
    can.edge_ribbon(body, paint, edge_path(ap, 4, mirror), 0.062, 0.021, 0.036,
                    width_fn=lambda t: lerp(0.072, 0.052, smooth(t)))
    can.edge_ribbon(body, paint, edge_path(cp_, 4, mirror), 0.090, 0.021, 0.036,
                    width_fn=lambda t: lerp(0.068, 0.100, smooth(t)))
# ----------------------------------------------------------------------------
# TRIM part
# ----------------------------------------------------------------------------
trim_p = Part("trim", TRIM_MATS)
# B pillar (black trim) + belt window seal
bp = [(-0.42, 4.90), (-0.42, 4.25), (-0.42, 3.55), (-0.42, 3.04)]
seal = [(-1.845, 4.89), (-1.50, 4.86), (-1.0, 4.85), (-0.42, 4.85), (0.15, 4.85), (0.60, 4.85), (0.885, 4.83)]
for mirror in (False, True):
    can.edge_ribbon(trim_p, trim, edge_path(bp, 3, mirror), 0.078, 0.018, 0.035)
    can.edge_ribbon(trim_p, trim, edge_path(seal, 5, mirror), 0.030, 0.012, 0.035)

# --- mud flaps (behind all four wheels)
for cf in (AXF, AXR):
    for side in (1, -1):
        ff = cf - R_ARCH - 0.040
        add_box(trim_p, (side * 0.812, ff, 0.268), (0.236, 0.014, 0.335), trim, bevel=0.012, segs=2,
                rot=(6.0, 0.0, 0.0))
        # white accent patch + red pinstripe on the rear-facing surface
        add_box(trim_p, (side * 0.812, ff - 0.014, 0.205), (0.150, 0.006, 0.070), decal_w,
                bevel=0.0, smooth=False)
        add_box(trim_p, (side * 0.812, ff - 0.018, 0.155), (0.170, 0.004, 0.018), accent,
                bevel=0.0, smooth=False)

# --- front splitter + red lip
splitter_half = [(0.0, 2.034), (0.56, 2.031), (0.70, 2.016), (0.795, 1.978), (0.835, 1.905),
                 (0.832, 1.815), (0.0, 1.815)]
prism_z(trim_p, mirror_half(splitter_half), 0.155, 0.196, trim)
# red leading-edge lip (front-most point of the car: f = +2.040)
lip_half = [(0.0, 2.040), (0.55, 2.037), (0.68, 2.021), (0.74, 1.998), (0.72, 1.984),
            (0.655, 2.004), (0.53, 2.020), (0.0, 2.023)]
prism_z(trim_p, mirror_half(lip_half), 0.149, 0.199, accent)

# --- side skirts + red pinstripe
for side in (1, -1):
    add_box(trim_p, (side * 0.848, 0.0, 0.186), (0.095, 1.70, 0.066), trim, bevel=0.016, segs=2)
    add_box(trim_p, (side * 0.898, 0.0, 0.164), (0.008, 1.58, 0.015), accent, bevel=0.003, segs=1)

# --- mirrors
for side in (1, -1):
    add_box(trim_p, (side * 0.852, 0.612, 0.918), (0.085, 0.036, 0.022), trim, bevel=0.006, segs=1,
            rot=(0, 0, 0))
    add_box(body, (side * 0.889, 0.588, 0.965), (0.076, 0.100, 0.070), paint2, bevel=0.022, segs=3)
    add_box(trim_p, (side * 0.889, 0.5355, 0.965), (0.056, 0.006, 0.048), decal_d, bevel=0.002, segs=1)

# --- door handles
for side in (1, -1):
    xs = hull.side_x(-0.36, 0.822)
    add_box(trim_p, (side * (xs + 0.004), -0.36, 0.822), (0.028, 0.125, 0.032), trim, bevel=0.009, segs=2)

# --- front grille, headlight bezels, lower intake (trim panels)
poly_grille = rect_poly_xz(-0.30, 0.30, 0.588, 0.668, n=28)
panel_f(trim_p, poly_grille, 1.990, 2.021, trim)
for (z0, z1) in ((0.608, 0.621), (0.636, 0.649)):
    panel_f(body, rect_poly_xz(-0.275, 0.275, z0, z1, n=16), 2.018, 2.027, paint)
# badge
add_box(trim_p, (0.0, 2.028, 0.628), (0.040, 0.014, 0.040), decal_w, bevel=0.004, segs=1, rot=(0, 45, 0))
add_box(trim_p, (0.0, 2.034, 0.628), (0.020, 0.010, 0.020), accent, bevel=0.002, segs=1, rot=(0, 45, 0))

poly_intake = rect_poly_xz(-0.445, 0.445, 0.300, 0.520, n=30)
panel_f(trim_p, poly_intake, 1.970, 2.024, trim)
for (z0, z1) in ((0.372, 0.386), (0.432, 0.446), (0.488, 0.500)):
    panel_f(body, rect_poly_xz(-0.42, 0.42, z0, z1, n=16), 2.022, 2.030, paint)
for side in (1, -1):
    x0, x1 = (0.468, 0.548) if side > 0 else (-0.548, -0.468)
    panel_f(trim_p, rect_poly_xz(x0, x1, 0.330, 0.470, n=20), 1.985, 2.014, trim)

# --- rear diffuser, fins, exhaust
diff_half = [(0.0, -2.034), (0.56, -2.031), (0.70, -2.016), (0.795, -1.978), (0.835, -1.905),
             (0.832, -1.815), (0.0, -1.815)]
prism_z(trim_p, mirror_half(diff_half), 0.155, 0.200, trim)
dlip_half = [(0.0, -2.040), (0.55, -2.037), (0.68, -2.021), (0.74, -1.998), (0.72, -1.984),
             (0.655, -2.004), (0.53, -2.020), (0.0, -2.023)]
prism_z(trim_p, mirror_half(dlip_half), 0.149, 0.199, accent)
for fx in (-0.30, 0.0, 0.30):
    add_box(trim_p, (fx, -1.955, 0.170), (0.020, 0.150, 0.075), trim, bevel=0.004, segs=1)
# exhaust: twin centre tips, hollow (rear-most f = -2.040)
for ex in (-0.082, 0.082):
    revolve_f(trim_p, [(0.075, 0.041), (-0.055, 0.041), (-0.055, 0.034), (0.010, 0.034),
                       (0.010, 0.004), (0.075, 0.004)], chrome, center=(ex, -1.985, 0.232), segs=22)
add_box(trim_p, (0.0, -1.86, 0.228), (0.44, 0.14, 0.105), trim, bevel=0.025, segs=2)

# --- rear wing: supports, blade, endplates
for side in (1, -1):
    add_box(trim_p, (side * 0.40, -1.775, 1.105), (0.026, 0.105, 0.370), trim, bevel=0.007, segs=2,
            rot=(-7.0, 0.0, 0.0))
# secondary wing support foot on the hatch
for side in (1, -1):
    add_box(trim_p, (side * 0.40, -1.742, 0.938), (0.060, 0.170, 0.040), trim, bevel=0.010, segs=2,
            rot=(-14.0, 0.0, 0.0))
# wing blade
F_LE, F_TE = -1.655, -1.965
Z_LE, Z_TE = 1.292, 1.330
S_UP = [0.0, 0.08, 0.22, 0.42, 0.65, 0.85, 1.0]
T_UP = [0.003, 0.024, 0.034, 0.033, 0.026, 0.017, 0.004]
S_LO = [0.85, 0.65, 0.42, 0.22, 0.08]
T_LO = [0.008, 0.013, 0.016, 0.015, 0.012]
wing_prof = [(s, T_UP[i]) for i, s in enumerate(S_UP)] + [(s, -T_LO[i]) for i, s in enumerate(S_LO)]


def wing_ring(x, scale=1.0, chord_shift=0.0):
    ring = []
    for (s, off) in wing_prof:
        f = lerp(F_LE + chord_shift, F_TE - chord_shift, s)
        z = lerp(Z_LE, Z_TE, s) + off * scale
        ring.append((x, f, z))
    return ring


wing_x = [(-0.848, 0.82, 0.012), (-0.80, 0.95, 0.004), (-0.45, 1.0, 0.0), (0.0, 1.0, 0.0),
          (0.45, 1.0, 0.0), (0.80, 0.95, 0.004), (0.848, 0.82, 0.012)]
loft(body, [wing_ring(x, sc, cs) for (x, sc, cs) in wing_x], paint2, closed=True,
     cap_start=True, cap_end=True)
# endplates (red)
ep_outline = [(-1.996, 1.242), (-1.996, 1.362), (-1.975, 1.388), (-1.66, 1.376), (-1.616, 1.352),
              (-1.616, 1.262), (-1.652, 1.228), (-1.94, 1.224)]
for side in (1, -1):
    x0, x1 = side * 0.842, side * 0.862
    loft(body, [[(x0, f, z) for (f, z) in ep_outline], [(x1, f, z) for (f, z) in ep_outline]],
         accent, closed=True, cap_start=True, cap_end=True)

# --- roof fin antenna (reaches 1.42)
add_box(trim_p, (0.0, -0.86, 1.392), (0.032, 0.105, 0.030), accent, bevel=0.010, segs=2,
        rot=(-18.0, 0.0, 0.0))

# --- fuel filler cap (left rear quarter)
side_disc(trim_p, hull, 1, -1.60, 0.800, 0.052, chrome, proud=0.004, thick=0.004, segs=24)
side_disc(trim_p, hull, 1, -1.60, 0.800, 0.022, trim, proud=0.008, thick=0.003, segs=16)

# --- wipers on windscreen (separate pivoted nodes so the runtime can sweep them)
wiper_0 = Part("wiper_0", [trim])
wiper_0_pivot = build_cockpit_wiper(
    wiper_0, can, [(0.902, 0.35), (0.892, 1.15), (0.878, 1.95), (0.862, 2.75)], 0.018, 0.010, 0.006, trim)
wiper_1 = Part("wiper_1", [trim])
wiper_1_pivot = build_cockpit_wiper(
    wiper_1, can, [(0.902, 13.65), (0.892, 12.85), (0.880, 12.05)], 0.016, 0.010, 0.006, trim)

# --- nodding dog on the passenger side of the dashboard (pivoted head node)
dog_base = Part("nodding_dog_base", DOG_MATS)
dog_head = Part("nodding_dog_head", DOG_MATS)
dog_base_pivot, dog_head_pivot = build_nodding_dog(
    dog_base, dog_head, dog_fur, dog_cream, dog_dark, dog_collar, chrome, trim,
    (-0.20, 0.64, 0.950), yaw_deg=149.0)

# ----------------------------------------------------------------------------
# LAMP parts
# ----------------------------------------------------------------------------
lamp_front_p = Part("lamp_front", LAMPF_MATS)
# right (+x) headlight polygon and its bezel
lens_r = [(0.345, 0.612), (0.492, 0.602), (0.552, 0.624), (0.552, 0.674), (0.456, 0.684), (0.345, 0.662)]
cx_l = sum(p[0] for p in lens_r) / len(lens_r)
cz_l = sum(p[1] for p in lens_r) / len(lens_r)
bez_r = [(cx_l + (x - cx_l) * 1.10, cz_l + (z - cz_l) * 1.14) for (x, z) in lens_r]
for side in (1, -1):
    lens = [(side * x, z) for (x, z) in lens_r]
    bez = [(side * x, z) for (x, z) in bez_r]
    if side < 0:
        lens = list(reversed(lens))
        bez = list(reversed(bez))
    panel_f(trim_p, bez, 1.992, 2.012, trim, smooth=False)
    panel_f(lamp_front_p, lens, 2.004, 2.021, lamp_f, smooth=False)
# slim DRL accent inside lens (bright white strip)
for side in (1, -1):
    x0, x1 = side * 0.365, side * 0.505
    panel_f(lamp_front_p, rect_poly_xz(min(x0, x1), max(x0, x1), 0.615, 0.626, n=12), 2.020, 2.025,
            decal_w, smooth=False)
# small round fog lamps in the outer bumper intakes
for side in (1, -1):
    add_cylinder(lamp_front_p, (side * 0.508, 2.014, 0.400), 0.030, 0.014, lamp_f, axis='f', segs=16)

lamp_rear_p = Part("lamp_rear", LAMPR_MATS)
tail_r = [(0.245, 0.618), (0.545, 0.624), (0.552, 0.702), (0.455, 0.708), (0.245, 0.690)]
cx_t = sum(p[0] for p in tail_r) / len(tail_r)
cz_t = sum(p[1] for p in tail_r) / len(tail_r)
bez_t = [(cx_t + (x - cx_t) * 1.08, cz_t + (z - cz_t) * 1.13) for (x, z) in tail_r]
for side in (1, -1):
    lens = [(side * x, z) for (x, z) in tail_r]
    bez = [(side * x, z) for (x, z) in bez_t]
    if side < 0:
        lens = list(reversed(lens))
        bez = list(reversed(bez))
    panel_f(trim_p, bez, -2.012, -1.994, trim, smooth=False)
    panel_f(lamp_rear_p, lens, -2.022, -2.004, lamp_r, smooth=False)
# centre trim strip + red light bar
panel_f(trim_p, rect_poly_xz(-0.235, 0.235, 0.640, 0.690, n=16), -2.012, -1.998, trim)
panel_f(lamp_rear_p, rect_poly_xz(-0.20, 0.20, 0.654, 0.676, n=12), -2.017, -2.006, lamp_r, smooth=False)
# rear reflector strips low on the bumper corners
for side in (1, -1):
    x0, x1 = sorted((side * 0.50, side * 0.62))
    panel_f(lamp_rear_p, rect_poly_xz(x0, x1, 0.345, 0.372, n=12), -2.010, -1.996, lamp_r, smooth=False)

# ----------------------------------------------------------------------------
# decals on BODY: stripes, roundels, numbers
# ----------------------------------------------------------------------------
# hood twin stripes (white) + red pinstripes
for side in (1, -1):
    xa, xb = sorted((side * 0.055, side * 0.195))
    top_slab(body, hull.top, 2.003, 0.872, xa, xb, paint2, lift=0.002, thick=0.005, nf=12, nx=3)
    xa, xb = sorted((side * 0.210, side * 0.238))
    top_slab(body, hull.top, 2.003, 0.872, xa, xb, accent, lift=0.002, thick=0.005, nf=12, nx=2)
# roof red pinstripes (white roof)
for side in (1, -1):
    xa, xb = sorted((side * 0.310, side * 0.345))
    top_slab(body, lambda f, x: can.top(f, x) + 0.012, 0.235, -1.05, xa, xb, accent,
             lift=0.001, thick=0.004, nf=8, nx=2)

# door roundels + numbers
for side, facing in ((1, 'left'), (-1, 'right')):
    side_disc(body, hull, side, -0.03, 0.640, 0.168, decal_w, proud=0.004, thick=0.004, segs=32)
    add_text(body, "24", (0, -0.03, 0.638), 0.205, decal_d, facing=facing, depth=0.004,
             surf_x_fn=hull.side_x, lift=0.004 + 0.004 + 0.0015)

# hood vents (trim bases + painted slats)
for side in (1, -1):
    xa, xb = sorted((side * 0.175, side * 0.345))
    top_slab(trim_p, hull.top, 1.60, 1.35, xa, xb, trim, lift=0.002, thick=0.008, nf=5, nx=3)
    for fv in (1.555, 1.485, 1.415):
        top_slab(body, hull.top, fv + 0.016, fv - 0.016, xa + 0.008, xb - 0.008, paint,
                 lift=0.010, thick=0.008, nf=2, nx=2)

# ----------------------------------------------------------------------------
# PLATES
# ----------------------------------------------------------------------------
plate_front = Part("plate_front", PLATE_MATS)
add_box(plate_front, (0.0, 2.029, 0.330), (0.375, 0.010, 0.105), trim, bevel=0.004, segs=1)
add_box(plate_front, (0.0, 2.034, 0.330), (0.355, 0.008, 0.088), decal_w, bevel=0.002, segs=1)
add_text(plate_front, "AGL 24", (0.0, 2.038, 0.330), 0.060, decal_d, facing='front', depth=0.004)

plate_rear = Part("plate_rear", PLATE_MATS)
add_box(plate_rear, (0.0, -2.010, 0.500), (0.375, 0.010, 0.110), trim, bevel=0.004, segs=1)
add_box(plate_rear, (0.0, -2.015, 0.500), (0.355, 0.008, 0.092), decal_w, bevel=0.002, segs=1)
add_text(plate_rear, "AGL 24", (0.0, -2.019, 0.500), 0.062, decal_d, facing='rear', depth=0.004)

# ----------------------------------------------------------------------------
# INTERIOR
# ----------------------------------------------------------------------------
inter = Part("interior", INT_MATS)
# headliner + A/C pillar trims (true cabin-side surfaces under the canopy)
can.headliner(inter, interior_m, f_front=0.23, f_rear=-1.035, k_rail=2.55,
              top_off=0.023, drop=0.037)
for mirror in (False, True):
    can.edge_ribbon(inter, interior_m, edge_path(ap, 4, mirror), 0.058, 0.006, 0.036,
                    width_fn=lambda t: lerp(0.066, 0.048, smooth(t)))
    can.edge_ribbon(inter, interior_m, edge_path(cp_, 4, mirror), 0.076, 0.006, 0.036,
                    width_fn=lambda t: lerp(0.060, 0.086, smooth(t)))
# cabin floor + firewall + rear deck
add_box(inter, (0.0, -0.28, 0.355), (1.46, 1.95, 0.05), interior_m, bevel=0.0)
add_box(inter, (0.0, -1.20, 0.64), (1.44, 0.07, 0.56), interior_m, bevel=0.0)
# dashboard
add_box(inter, (0.0, 0.665, 0.845), (1.46, 0.30, 0.17), interior_m, bevel=0.035, segs=3)
add_box(inter, (0.0, 0.700, 0.930), (1.42, 0.24, 0.040), trim, bevel=0.014, segs=2)
add_box(inter, (0.36, 0.600, 0.930), (0.27, 0.17, 0.075), interior_m, bevel=0.030, segs=3)
add_box(inter, (0.36, 0.520, 0.850), (0.235, 0.020, 0.085), decal_d, bevel=0.006, segs=1)
for gx in (0.315, 0.415):
    add_cylinder(inter, (gx, 0.512, 0.852), 0.033, 0.012, chrome, axis='f', segs=16)
    add_cylinder(inter, (gx, 0.507, 0.852), 0.026, 0.008, decal_w, axis='f', segs=16)
# centre console, gear lever, handbrake
add_box(inter, (0.0, 0.470, 0.480), (0.17, 0.52, 0.23), interior_m, bevel=0.025, segs=2)
tube(inter, [(0.0, 0.37, 0.58), (0.0, 0.355, 0.66), (0.0, 0.34, 0.72)], 0.012, trim, sides=8)
add_box(inter, (0.0, 0.338, 0.738), (0.042, 0.042, 0.050), chrome, bevel=0.016, segs=2)
tube(inter, [(0.04, 0.22, 0.565), (0.04, 0.13, 0.60), (0.04, 0.04, 0.645)], 0.012, trim, sides=8)


def bucket_seat(part, x, f):
    add_box(part, (x, f, 0.505), (0.44, 0.50, 0.11), interior_m, bevel=0.035, segs=3)
    for sb in (1, -1):
        add_box(part, (x + sb * 0.205, f, 0.545), (0.070, 0.46, 0.13), interior_m, bevel=0.028, segs=2)
        add_box(part, (x + sb * 0.215, f - 0.375, 0.815), (0.080, 0.155, 0.56), interior_m,
                bevel=0.030, segs=2, rot=(-15.0, 0.0, 0.0))
    add_box(part, (x, f - 0.375, 0.815), (0.44, 0.115, 0.62), interior_m, bevel=0.035, segs=3,
            rot=(-15.0, 0.0, 0.0))
    add_box(part, (x, f - 0.505, 1.175), (0.24, 0.10, 0.155), interior_m, bevel=0.035, segs=3,
            rot=(-10.0, 0.0, 0.0))
    add_box(part, (x, f - 0.455, 1.170), (0.115, 0.010, 0.030), accent, bevel=0.004, segs=1,
            rot=(-10.0, 0.0, 0.0))


bucket_seat(inter, 0.36, -0.10)
bucket_seat(inter, -0.36, -0.10)
# rear bench
add_box(inter, (0.0, -1.08, 0.525), (1.18, 0.44, 0.14), interior_m, bevel=0.035, segs=2)
add_box(inter, (0.0, -1.255, 0.80), (1.18, 0.11, 0.46), interior_m, bevel=0.035, segs=2,
        rot=(-13.0, 0.0, 0.0))
# door cards + armrests
for side in (1, -1):
    add_box(inter, (side * 0.752, -0.15, 0.605), (0.035, 1.22, 0.56), interior_m, bevel=0.014, segs=2)
    add_box(inter, (side * 0.730, -0.12, 0.800), (0.050, 0.56, 0.050), trim, bevel=0.018, segs=2)

# roll cage (white tubes)
CAGE_R = 0.021
cage_tubes = [
    # main hoop
    [(0.66, -0.82, 0.36), (0.70, -0.82, 0.86), (0.61, -0.82, 1.24), (0.34, -0.82, 1.325),
     (0.0, -0.82, 1.345), (-0.34, -0.82, 1.325), (-0.61, -0.82, 1.24), (-0.70, -0.82, 0.86),
     (-0.66, -0.82, 0.36)],
    # diagonal in main hoop
    [(0.56, -0.82, 1.225), (-0.66, -0.82, 0.44)],
    # rear stays
    [(0.60, -0.82, 1.24), (0.56, -1.42, 0.93)], [(-0.60, -0.82, 1.24), (-0.56, -1.42, 0.93)],
    [(0.56, -1.42, 0.93), (-0.56, -1.42, 0.93)],
    # A-pillar down bars
    [(0.60, -0.82, 1.245), (0.615, -0.30, 1.285), (0.645, 0.18, 1.20), (0.675, 0.55, 1.00),
     (0.69, 0.66, 0.86)],
    [(-0.60, -0.82, 1.245), (-0.615, -0.30, 1.285), (-0.645, 0.18, 1.20), (-0.675, 0.55, 1.00),
     (-0.69, 0.66, 0.86)],
    # door bars
    [(0.70, -0.80, 0.80), (0.715, -0.20, 0.85), (0.71, 0.40, 0.80)],
    [(-0.70, -0.80, 0.80), (-0.715, -0.20, 0.85), (-0.71, 0.40, 0.80)],
    # harness bar
    [(0.70, -0.82, 1.06), (-0.70, -0.82, 1.06)],
]
for pts in cage_tubes:
    tube(inter, catmull(pts, sub=4), CAGE_R, paint2, sides=8)
# steering column
add_cylinder(inter, (0.36, 0.375, 0.868), 0.036, 0.26, trim, axis='f', segs=12,
             rot=(-22.0, 0.0, 0.0))

# ----------------------------------------------------------------------------
# STEERING WHEEL (origin at its centre)
# ----------------------------------------------------------------------------
SW_C = (0.36, 0.235, 0.900)
sw = Part("steering_wheel", [trim, chrome, accent, decal_w])
sw_rot = -22.0


def sw_to_world(local):
    """steering-wheel local coords (x lateral, f along column, z up) -> object-local
    car-space coords (object origin is placed at SW_C by Part.finalize)."""
    d = rot_car(Vector(local), (sw_rot, 0.0, 0.0))
    return (d.x, d.y, d.z)


def sw_oriented_box(part, center_local, u, v, w, size, mat):
    """box with local axes u,v,w (unit) and size along them; corners given in wheel-local."""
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


# rim torus in wheel-local frame (x lateral, f along column, z up), tilted back 22 deg
R_SW, r_tube = 0.172, 0.0165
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
# spokes (3): right, left, down
for ang_deg, ln in ((0.0, 0.135), (180.0, 0.135), (270.0, 0.142)):
    an = math.radians(ang_deg)
    u = Vector((math.cos(an), 0.0, math.sin(an)))      # radial (spoke length)
    v = Vector((0.0, 1.0, 0.0))                        # along column (thickness)
    w = Vector((-math.sin(an), 0.0, math.cos(an)))     # across (width)
    cen = u * (0.052 + ln * 0.5) + Vector((0.0, -0.006, 0.0))
    sw_oriented_box(sw, cen, u, v, w, (ln, 0.020, 0.036), chrome)
# hub + horn button
add_cylinder(sw, sw_to_world((0.0, -0.010, 0.0)), 0.050, 0.048, trim, axis='f', segs=20,
             rot=(sw_rot, 0.0, 0.0))
add_cylinder(sw, sw_to_world((0.0, -0.036, 0.0)), 0.036, 0.014, accent, axis='f', segs=20,
             rot=(sw_rot, 0.0, 0.0))
add_cylinder(sw, sw_to_world((0.0, -0.044, 0.0)), 0.017, 0.006, decal_w, axis='f', segs=16,
             rot=(sw_rot, 0.0, 0.0))

# ----------------------------------------------------------------------------
# finalize objects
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
# wheels
# ----------------------------------------------------------------------------
WHEEL_DEF = dict(R=R, rim_r=0.238, width=TW, spokes=5, spoke_style='rally', mats={
    'rubber': rubber, 'rim': rim_m, 'chrome': chrome, 'trim': trim, 'accent': accent},
    segs=48, hub_r=0.064, spoke_cx=0.050, spoke_cw=0.100, spoke_t=0.040, disc_r=0.170,
    caliper_angle=150.0, lip_w=0.024, tread_grooves=4, cap_r=0.029, barrel_depth=0.21)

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

# ----------------------------------------------------------------------------
# save + export
# ----------------------------------------------------------------------------
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
export_glb(OUT_GLB, [objs[k] for k in ORDER])
print("EXPORTED", OUT_GLB, os.path.getsize(OUT_GLB), "bytes; build time %.1fs" % (time.time() - T0))

# ----------------------------------------------------------------------------
# preview renders
# ----------------------------------------------------------------------------
if DO_RENDER:
    bbox = ((-FLARE_X - 0.005, -L / 2, 0.0), (FLARE_X + 0.005, L / 2, 1.425))
    build_stage()
    render_views(NAME, [("front", (0.80, 0.72, 0.30)), ("rear", (-0.78, -0.72, 0.30))],
                 OUT_SHOTS, bbox=bbox, samples=96, target=(0.0, 0.0, 0.63), lens=55)
print("DONE %.1fs" % (time.time() - T0))
