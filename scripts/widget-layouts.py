#!/usr/bin/env python3
"""Writes the Android home screen widgets' layouts (app/src/main/res/layout/widget_*.xml).

They are made here, not by hand, because the league rows repeat and must stay
alike: change the look in one place and run `python3 scripts/widget-layouts.py`.
A widget is drawn by the launcher, which allows only a few kinds of view
(LinearLayout, FrameLayout, TextView, Chronometer), so that is all these use.
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "app/src/main/res/layout"
ROWS = 4
NS = 'xmlns:android="http://schemas.android.com/apk/res/android"'


def text(id_, size, color, extra="", weight="sans-serif-medium", sample=""):
    return (f'<TextView android:id="@+id/{id_}" android:layout_width="wrap_content" android:layout_height="wrap_content" '
            f'android:textSize="{size}sp" android:textColor="@color/{color}" android:fontFamily="{weight}" '
            f'android:includeFontPadding="false" android:maxLines="1" android:text="{sample}" {extra}/>')


# The app's shirt, small and in its green, before a widget's heading.
MARK = '<ImageView android:layout_width="14dp" android:layout_height="14dp" android:layout_marginEnd="6dp" android:src="@drawable/ic_notify" android:tint="@color/widget_live" android:importantForAccessibility="no" />'


def heading(id_, sample, extra=""):
    return f'''<LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical" {extra}>
            {MARK}
            {text(id_, 13, "widget_muted", sample=sample, extra='android:layout_width="0dp" android:layout_weight="1" ').replace('android:layout_width="wrap_content" ', "", 1)}
        </LinearLayout>'''


def countdown(pad_end="0dp"):
    """The deadline: which gameweek, the time left, when it is, and a bar for how much of the week has gone."""
    return f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical" android:paddingEnd="{pad_end}">
        {heading("cdTitle", "Gameweek 16")}
        <FrameLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1" />
        {text("cdCount", 36, "widget_ink", weight="sans-serif-black", sample="3d 11h", extra='android:letterSpacing="-0.03" ')}
        <Chronometer android:id="@+id/cdClock" android:layout_width="wrap_content" android:layout_height="wrap_content" android:textSize="32sp" android:textColor="@color/widget_ink" android:fontFamily="sans-serif-black" android:includeFontPadding="false" android:letterSpacing="-0.03" android:countDown="true" android:visibility="gone" />
        {text("cdWhen", 13, "widget_muted", sample="Sat 11:00 am", extra='android:layout_marginTop="4dp" ')}
        <ProgressBar android:id="@+id/cdBar" style="?android:attr/progressBarStyleHorizontal" android:layout_width="match_parent" android:layout_height="4dp" android:layout_marginTop="10dp" android:max="1000" android:progress="520" android:progressDrawable="@drawable/widget_progress" />
    </LinearLayout>'''


def deadline():
    """The 2 by 1 deadline: the gameweek and when on the left, the time left large on the right."""
    return f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical" android:gravity="center_vertical">
        {heading("cdTitle", "GW16")}
        {text("cdWhen", 12, "widget_muted", sample="Sat 11 am", extra='android:layout_marginTop="5dp" ')}
    </LinearLayout>
    <LinearLayout android:layout_width="wrap_content" android:layout_height="match_parent" android:orientation="vertical" android:gravity="center_vertical|end">
        {text("cdCount", 27, "widget_ink", weight="sans-serif-black", sample="3d 11h", extra='android:letterSpacing="-0.03" ')}
        <Chronometer android:id="@+id/cdClock" android:layout_width="wrap_content" android:layout_height="wrap_content" android:textSize="22sp" android:textColor="@color/widget_ink" android:fontFamily="sans-serif-black" android:includeFontPadding="false" android:letterSpacing="-0.03" android:countDown="true" android:visibility="gone" />
    </LinearLayout>'''


SAMPLE = [("Tom", "1,012", "71"), ("Lachie", "1,001", "65"), ("You", "987", "59"), ("Sam", "975", "53")]


def table(with_gw, weight="1"):
    """Four managers around you: place, name, total, and on the wide widget this gameweek's points."""
    rows = []
    for i in range(ROWS):
        name, total, pts = SAMPLE[i]
        gw = text(f"gw{i}", 13, "widget_live", sample=pts, extra='android:layout_width="34dp" android:gravity="end" ').replace('android:layout_width="wrap_content" ', "", 1) if with_gw else ""
        rows.append(f'''<LinearLayout android:id="@+id/row{i}" android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1" android:gravity="center_vertical" android:orientation="horizontal" android:paddingStart="6dp" android:paddingEnd="6dp"{' android:background="@drawable/widget_row_me"' if name == "You" else ""}>
            {text(f"rank{i}", 13, "widget_muted", sample=str(i + 1), extra='android:layout_width="18dp" ').replace('android:layout_width="wrap_content" ', "", 1)}
            {text(f"name{i}", 14, "widget_ink", sample=name, extra='android:layout_width="0dp" android:layout_weight="1" android:ellipsize="end" ').replace('android:layout_width="wrap_content" ', "", 1)}
            {text(f"total{i}", 14, "widget_ink", sample=total, weight="sans-serif-black")}
            {gw}
        </LinearLayout>''')
    return f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="{weight}" android:orientation="vertical">
        <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:paddingStart="6dp" android:paddingEnd="6dp" android:paddingBottom="4dp">
            {MARK}
            {text("tbTitle", 13, "widget_muted", sample="GW15", extra='android:layout_width="0dp" android:layout_weight="1" ').replace('android:layout_width="wrap_content" ', "", 1)}
            {text("tbState", 13, "widget_live", sample="● Live")}
        </LinearLayout>
        {"".join(rows)}
        {text("tbEmpty", 13, "widget_muted", sample="Open Sidekick to set up", extra='android:visibility="gone" android:paddingStart="6dp" ')}
    </LinearLayout>'''


def widget(name, about, body, pad="16dp"):
    xml = f'''<?xml version="1.0" encoding="utf-8"?>
<!-- {about} Made by scripts/widget-layouts.py. -->
<LinearLayout {NS}
    android:id="@android:id/background"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@drawable/widget_bg"
    android:baselineAligned="false"
    android:orientation="horizontal"
    android:padding="{pad}">
    {body}
</LinearLayout>
'''
    (OUT / f"widget_{name}.xml").write_text(xml)


OUT.mkdir(parents=True, exist_ok=True)
widget("countdown", "The small deadline widget: the time left until the next deadline.", countdown())
widget("deadline", "The 2 by 1 deadline widget: the gameweek, when, and the time left.", deadline(), pad="14dp")
widget("table", "The small league widget: four managers around you.", table(False), pad="12dp")
divider = '<FrameLayout android:layout_width="1dp" android:layout_height="match_parent" android:layout_marginEnd="8dp" android:background="@color/widget_line" />'
widget("wide", "The wide widget: the deadline on the left, the league on the right.", countdown("10dp").replace('android:layout_weight="1" android:orientation="vertical"', 'android:layout_weight="0.8" android:orientation="vertical"', 1) + divider + table(True, "1.25"), pad="14dp")
print("wrote", ", ".join(sorted(p.name for p in OUT.glob("widget_*.xml"))))
