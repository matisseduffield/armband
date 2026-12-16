#!/usr/bin/env python3
"""The Fantasy Sidekick icon: a football shirt with a captain's armband, tilted a little.
Sidekick's own drawing. Run `python3 scripts/icon.py` to write every version of it:

  scripts/icon.svg          the icon (iPhone "Any", the websites)
  scripts/icon-dark.svg     iPhone Dark: the same shirt on no background
  scripts/icon-tinted.svg   iPhone Tinted: greys on black, the armband and collar brightest
  scripts/icon-mono.svg     one colour, the collar and the armband cut out
  app/src/main/res/drawable/ic_launcher_foreground.xml, ic_launcher_mono.xml, ic_notify.xml
  web/mark.js               the icon as a line of markup for the set-up screen

The iPhone pictures (ios/App/Assets.xcassets/AppIcon.appiconset/icon*.png) are the first
three files drawn at 1024 pixels; icon.png has no transparency.
"""
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def rounded(points):
    out = []
    n = len(points)
    for i, (x, y, r) in enumerate(points):
        if i == 0 or i == n - 1 or r == 0:
            out.append(('L' if i else 'M') + f'{x:.1f} {y:.1f}')
            continue
        px, py, _ = points[i - 1]
        nx, ny, _ = points[i + 1]

        def back(ax, ay):
            dx, dy = ax - x, ay - y
            d = math.hypot(dx, dy)
            k = min(r, d / 2) / d
            return x + dx * k, y + dy * k
        a = back(px, py)
        b = back(nx, ny)
        out.append(f'L{a[0]:.1f} {a[1]:.1f} Q{x:.1f} {y:.1f} {b[0]:.1f} {b[1]:.1f}')
    return ' '.join(out)


# An upright shirt in a 1024 box, mirrored about x = 512. The sleeves run out at 22 degrees.
AX, AY = 0.924, 0.382                 # along the right sleeve, outwards
CX, CY = 0.35, 0.937                  # along the left cuff, downwards
UNDER, CUFF, BAND, COLLAR_W = 132, 164, 54, 30
ARM = (686, 438)
P3 = (ARM[0] + UNDER * AX, ARM[1] + UNDER * AY)
P2 = (P3[0] + CUFF * CX, P3[1] - CUFF * CY)
HALF = [(600, 232, 0), (P2[0], P2[1], 30), (P3[0], P3[1], 30), (ARM[0], ARM[1], 16), (694, 794, 42)]
BODY = rounded(HALF + [(1024 - x, y, r) for x, y, r in reversed(HALF)]) + ' Q512 258 600 232 Z'
NECK = ((424, 232), (512, 322), (600, 232))          # the front of the collar, a quadratic
COLLAR = 'M%d %d Q%d %d %d %d' % (NECK[0] + NECK[1] + NECK[2])
INSIDE = 'M424 232 Q512 258 600 232 Q512 322 424 232 Z'
# The armband: across the left sleeve, square to it, a little past half-way in from the cuff.
_cm = (1024 - (P2[0] + P3[0]) / 2, (P2[1] + P3[1]) / 2)
_bc = (_cm[0] + UNDER * 0.56 * AX, _cm[1] - UNDER * 0.56 * AY)
B0 = (_bc[0] - CX * 110, _bc[1] - CY * 110)
B1 = (_bc[0] + CX * 110, _bc[1] + CY * 110)
BANDP = f'M{B0[0]:.1f} {B0[1]:.1f} L{B1[0]:.1f} {B1[1]:.1f}'

GREEN = ('#4ADE80', '#2DB964', '#16733D', '#F1F1F3')   # front, shaded side, inside the neck, armband and collar
GREY = ('#C4C4C4', '#979797', '#3A3A3A', '#FFFFFF')
BG = '#10211A'
TILT = -6


# ---- SVG -------------------------------------------------------------------------------

def place(scale=1.0):
    return f'rotate({TILT} 512 512) translate(512 512) scale({scale}) translate(-512 -512)'


def svg(inner, bg=None, defs='', clip='sh'):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><clipPath id="{clip}"><path d="{BODY}"/></clipPath>{defs}</defs>'
            + (f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else '') + inner + '</svg>\n')


def colour(front, side, inside, white, scale=1.0, clip='sh'):
    return (f'<g transform="{place(scale)}"><path d="{BODY}" fill="{front}"/><g clip-path="url(#{clip})"><rect x="512" y="150" width="460" height="760" fill="{side}"/>'
            f'<path d="{INSIDE}" fill="{inside}"/><path d="{BANDP}" stroke="{white}" stroke-width="{BAND}" fill="none"/><path d="{COLLAR}" stroke="{white}" stroke-width="{COLLAR_W}" fill="none"/></g></g>')


# ---- One colour: the body with two holes ------------------------------------------------
# A mask would do in SVG, but an Android vector has none, so the holes are real outlines,
# wound the other way from the rectangle around them.

def area(poly):
    return sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly))) / 2


def band_hole(width):
    nx, ny = -CY, CX            # square to the band
    h = width / 2
    return [(B0[0] + nx * h, B0[1] + ny * h), (B1[0] + nx * h, B1[1] + ny * h), (B1[0] - nx * h, B1[1] - ny * h), (B0[0] - nx * h, B0[1] - ny * h)]


def collar_hole(width, steps=28):
    (x0, y0), (x1, y1), (x2, y2) = NECK
    over, under = [], []
    for i in range(-2, steps + 3):          # runs a little past both ends, so the gap reaches the shoulders
        t = i / steps
        x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * x1 + t * t * x2
        y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * y1 + t * t * y2
        dx = 2 * (1 - t) * (x1 - x0) + 2 * t * (x2 - x1)
        dy = 2 * (1 - t) * (y1 - y0) + 2 * t * (y2 - y1)
        d = math.hypot(dx, dy)
        over.append((x - dy / d * width / 2, y + dx / d * width / 2))
        under.append((x + dy / d * width / 2, y - dx / d * width / 2))
    return over + under[::-1]


def holes_clip(band=BAND - 8, collar=COLLAR_W - 4):
    """Everything except the armband and the collar, as one outline."""
    out = 'M-400 -400 L1424 -400 L1424 1424 L-400 1424 Z'       # clockwise on screen
    for poly in (band_hole(band), collar_hole(collar)):
        if area(poly) > 0:                                       # also clockwise: turn it round
            poly = poly[::-1]
        out += ' M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in poly) + ' Z'
    return out


def mono_svg(fill='#FFFFFF', bg=None, scale=1.0):
    defs = f'<clipPath id="gaps"><path d="{holes_clip()}"/></clipPath>'
    return svg(f'<g transform="{place(scale)}"><g clip-path="url(#gaps)"><path d="{BODY}" fill="{fill}"/></g></g>', bg=bg, defs=defs)


# ---- Android vectors --------------------------------------------------------------------

def vector(size, view, comment, inner):
    return (f'<?xml version="1.0" encoding="utf-8"?>\n<!-- {comment}\n     Written by scripts/icon.py. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            f'    android:width="{size}dp"\n    android:height="{size}dp"\n    android:viewportWidth="{view}"\n    android:viewportHeight="{view}">\n{inner}</vector>\n')


def groups(view, across, inner):
    """The 1024 drawing, `across` units wide in the middle of a `view` box, tilted."""
    k = across / 1024
    t = view / 2 - 512 * k
    return (f'    <group android:pivotX="{view / 2:g}" android:pivotY="{view / 2:g}" android:rotation="{TILT}">\n'
            f'        <group android:scaleX="{k:.6f}" android:scaleY="{k:.6f}" android:translateX="{t:.4f}" android:translateY="{t:.4f}">\n{inner}        </group>\n    </group>\n')


def android_colour(view=108, across=72 * 0.95):
    front, side, inside, white = GREEN
    p = '            '
    inner = (f'{p}<path android:fillColor="{front}" android:pathData="{BODY}" />\n'
             f'{p}<group>\n{p}    <clip-path android:pathData="{BODY}" />\n'
             f'{p}    <path android:fillColor="{side}" android:pathData="M512 150 L972 150 L972 910 L512 910 Z" />\n'
             f'{p}    <path android:fillColor="{inside}" android:pathData="{INSIDE}" />\n'
             f'{p}    <path android:strokeColor="{white}" android:strokeWidth="{BAND}" android:pathData="{BANDP}" />\n'
             f'{p}    <path android:strokeColor="{white}" android:strokeWidth="{COLLAR_W}" android:pathData="{COLLAR}" />\n'
             f'{p}</group>\n')
    return groups(view, across, inner)


def android_mono(view, across, band=BAND - 8, collar=COLLAR_W - 4):
    p = '            '
    inner = (f'{p}<clip-path android:pathData="{holes_clip(band, collar)}" />\n'
             f'{p}<path android:fillColor="#FFFFFF" android:pathData="{BODY}" />\n')
    return groups(view, across, inner)


def write(path, text):
    with open(os.path.join(ROOT, path), 'w', encoding='utf-8') as f:
        f.write(text)


if __name__ == '__main__':
    head = "<!-- The app icon: a football shirt with a captain's armband, tilted a little. Sidekick's own drawing.\n     Written by scripts/icon.py, which also writes the Android and iPhone versions. -->\n"
    write('scripts/icon.svg', head + svg(colour(*GREEN), bg=BG))
    write('scripts/icon-dark.svg', head + svg(colour(*GREEN)))
    write('scripts/icon-tinted.svg', head + svg(colour(*GREY), bg='#000000'))
    write('scripts/icon-mono.svg', head + mono_svg())
    res = 'app/src/main/res/drawable/'
    write(res + 'ic_launcher_foreground.xml', vector(108, 108, "The icon: a football shirt with a captain's armband, tilted a little. Sidekick's own drawing.", android_colour()))
    write(res + 'ic_launcher_mono.xml', vector(108, 108, "The icon in one colour, for Android's themed icons: the shirt, with the collar and the armband cut out.", android_mono(108, 72 * 0.95)))
    # At 24 dp the gaps need to be wider to survive.
    write(res + 'ic_notify.xml', vector(24, 24, "The reminder's small icon: the shirt in one colour.", android_mono(24, 25, band=BAND + 14, collar=COLLAR_W + 22)))
    mark = svg(colour(*GREEN, clip='mk'), bg=BG, clip='mk').strip().replace('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"', '<svg class="mark" aria-hidden="true"')
    write('web/mark.js', "// The app icon as markup, for the set-up screen. Written by scripts/icon.py.\nwindow.MARK = '" + mark + "';\n")
