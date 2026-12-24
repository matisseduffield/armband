#!/usr/bin/env python3
"""Writes the Android home screen widgets' layouts (app/src/main/res/layout/widget_*.xml).

They are made here, not by hand, because the league rows repeat and must stay
alike: change the look in one place and run `python3 scripts/widget-layouts.py`.
A widget is drawn by the launcher, which allows only a few kinds of view
(LinearLayout, FrameLayout, TextView, Chronometer), so that is all these use.
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "app/src/main/res/layout"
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


def fill(weight="1"):
    return f'<FrameLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="{weight}" />'


def wide(t):
    """A text that takes the rest of its row."""
    return t.replace('android:layout_width="wrap_content" ', 'android:layout_width="0dp" android:layout_weight="1" ', 1)


def fits(least, most, unit="dp"):
    """A text that shrinks to its box rather than lose its end."""
    return f'android:autoSizeTextType="uniform" android:autoSizeMinTextSize="{least}{unit}" android:autoSizeMaxTextSize="{most}{unit}" android:autoSizeStepGranularity="0.5{unit}" android:gravity="center_vertical" '


def deadline():
    """The 2 by 1 deadline: which gameweek and when, the time left large, and a bar for how much of the week has gone."""
    return f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical">
        {heading("cdTitle", "GW16 · Sat 9:30 pm").replace('android:layout_height="wrap_content" android:textSize', 'android:layout_height="16dp" ' + fits(9, 13, "sp") + 'android:textSize')}
        {fill()}
        {text("cdCount", 30, "widget_ink", weight="sans-serif-black", sample="3d 2h", extra='android:letterSpacing="-0.03" ')}
        <Chronometer android:id="@+id/cdClock" android:layout_width="wrap_content" android:layout_height="wrap_content" android:textSize="27sp" android:textColor="@color/widget_ink" android:fontFamily="sans-serif-black" android:includeFontPadding="false" android:letterSpacing="-0.03" android:countDown="true" android:visibility="gone" />
        {fill()}
        <ProgressBar android:id="@+id/cdBar" style="?android:attr/progressBarStyleHorizontal" android:layout_width="match_parent" android:layout_height="5dp" android:max="1000" android:progress="580" android:progressDrawable="@drawable/widget_progress" />
    </LinearLayout>'''


def slim():
    """The deadline as tall as the app icons beside it: the gameweek in a ring for how much of the week has gone,
    the time left, and when. Its sizes are in dp, because the card's height is the icons' and doesn't grow with the text."""
    line = 'android:layout_width="match_parent" android:includeFontPadding="false" android:maxLines="1" '
    left = line + 'android:layout_height="27dp" android:textColor="@color/widget_ink" android:fontFamily="sans-serif-black" android:letterSpacing="-0.03" ' + fits(12, 22)
    return f'''<FrameLayout android:id="@+id/cdRing" android:layout_width="40dp" android:layout_height="40dp" android:layout_marginEnd="10dp">
            <ProgressBar android:id="@+id/cdBar" style="?android:attr/progressBarStyleHorizontal" android:layout_width="match_parent" android:layout_height="match_parent" android:max="1000" android:progress="580" android:progressDrawable="@drawable/widget_ring" />
            <TextView android:id="@+id/cdGw" android:layout_width="match_parent" android:layout_height="match_parent" android:gravity="center" android:textSize="15dp" android:textColor="@color/widget_ink" android:fontFamily="sans-serif-black" android:includeFontPadding="false" android:maxLines="1" android:text="16" />
        </FrameLayout>
        <LinearLayout android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:orientation="vertical">
            <TextView android:id="@+id/cdCount" {left}android:text="3d 2h" />
            <Chronometer android:id="@+id/cdClock" {left}android:countDown="true" android:visibility="gone" />
            <TextView android:id="@+id/cdTitle" {line}android:layout_height="16dp" android:textColor="@color/widget_muted" android:fontFamily="sans-serif-medium" {fits(9, 12)}android:text="Sat 9:30 pm" />
        </LinearLayout>'''


def week():
    """My week, 2 by 2: this gameweek's points large, and your place in the group with how it moved."""
    return f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical">
        <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical">
            {MARK}
            {wide(text("wkTitle", 13, "widget_muted", sample="GW15"))}
            {text("wkState", 13, "widget_live", sample="● Live")}
        </LinearLayout>
        {fill()}
        {text("wkPoints", 56, "widget_ink", weight="sans-serif-black", sample="66", extra='android:letterSpacing="-0.04" ')}
        {text("wkUnit", 13, "widget_muted", sample="points", extra='android:layout_marginTop="2dp" ')}
        {fill()}
        <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical">
            {text("wkPlace", 22, "widget_ink", weight="sans-serif-black", sample="2nd")}
            {wide(text("wkOf", 13, "widget_muted", sample="of 8", extra='android:layout_marginStart="6dp" '))}
            {text("wkMove", 12, "widget_live", weight="sans-serif-black", sample="▲ 1", extra='android:background="@drawable/widget_pill_up" android:paddingStart="8dp" android:paddingEnd="8dp" android:paddingTop="3dp" android:paddingBottom="3dp" ')}
        </LinearLayout>
    </LinearLayout>'''


RACE = [("Ben", "951"), ("Alex", "944"), ("Priya", "930"), ("Tom", "918"), ("Sam", "905")]


def race():
    """Group race, 2 by 2: the first five of your group (or the five around you), each with their colour."""
    rows = []
    for i, (name, total) in enumerate(RACE):
        rows.append(f'''<LinearLayout android:id="@+id/row{i}" android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1" android:gravity="center_vertical" android:orientation="horizontal">
            {text(f"rank{i}", 13, "widget_muted", sample=str(i + 1), extra='android:layout_width="16dp" ').replace('android:layout_width="wrap_content" ', "", 1)}
            {text(f"dot{i}", 10, "widget_live", sample="●", extra='android:layout_marginEnd="7dp" ')}
            {wide(text(f"name{i}", 15, "widget_ink", weight="sans-serif-medium", sample=name, extra='android:ellipsize="end" '))}
            {text(f"total{i}", 15, "widget_ink", weight="sans-serif-black", sample=total)}
        </LinearLayout>''')
    return f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical">
        <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical" android:paddingBottom="4dp">
            {MARK}
            {wide(text("rcTitle", 13, "widget_muted", sample="Sunday League", extra='android:ellipsize="end" '))}
        </LinearLayout>
        {"".join(rows)}
        {text("rcEmpty", 13, "widget_muted", sample="Open Sidekick to set up", extra='android:visibility="gone" ')}
    </LinearLayout>'''


def duel():
    """Head to head, 4 by 1: you against the rival nearest you, the gap between, and a bar of your share."""
    side = lambda who, name, pts, end: f'''<LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical" android:gravity="center_vertical{'|end' if end else ''}">
            <LinearLayout android:layout_width="wrap_content" android:layout_height="wrap_content" android:orientation="horizontal" android:gravity="center_vertical">
                {'' if end else text(f"{who}Dot", 10, "widget_live", sample="●", extra='android:layout_marginEnd="6dp" ')}
                {text(f"{who}Name", 13, "widget_muted", sample=name, extra='android:ellipsize="end" android:maxWidth="110dp" ')}
                {text(f"{who}Dot", 10, "widget_live", sample="●", extra='android:layout_marginStart="6dp" ') if end else ''}
            </LinearLayout>
            {text(f"{who}Pts", 32, "widget_ink", weight="sans-serif-black", sample=pts, extra='android:layout_marginTop="5dp" android:letterSpacing="-0.03" ')}
        </LinearLayout>'''
    return f'''{side("hhMe", "You", "66", False)}
        <LinearLayout android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1.2" android:orientation="vertical" android:gravity="center">
            {text("hhGap", 13, "widget_live", weight="sans-serif-black", sample="19 behind", extra='android:background="@drawable/widget_pill_down" android:paddingStart="9dp" android:paddingEnd="9dp" android:paddingTop="3dp" android:paddingBottom="3dp" ')}
            <ProgressBar android:id="@+id/hhBar" style="?android:attr/progressBarStyleHorizontal" android:layout_width="match_parent" android:layout_height="7dp" android:layout_marginTop="8dp" android:layout_marginBottom="7dp" android:max="1000" android:progress="440" android:progressDrawable="@drawable/widget_duel" />
            {text("hhSub", 11, "widget_muted", sample="GW15 · Live")}
        </LinearLayout>
        {side("hhRival", "Ben", "85", True)}'''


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


def slim_widget():
    """The slim deadline's card: 60 dp from 5 dp down, where the launcher's icons are, and nothing over their labels' line."""
    (OUT / "widget_slim.xml").write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<!-- The deadline, no taller than the app icons beside it (Widgets.kt says when). Made by scripts/widget-layouts.py. -->
<FrameLayout {NS} xmlns:tools="http://schemas.android.com/tools"
    android:layout_width="match_parent"
    android:layout_height="match_parent">
    <LinearLayout
        android:id="@android:id/background"
        android:layout_width="match_parent"
        android:layout_height="60dp"
        android:layout_marginTop="5dp"
        android:background="@drawable/widget_slim_bg"
        android:baselineAligned="false"
        android:gravity="center_vertical"
        android:orientation="horizontal"
        android:paddingStart="10dp"
        android:paddingEnd="10dp"
        tools:ignore="SpUsage">
        {slim()}
    </LinearLayout>
</FrameLayout>
''')


OUT.mkdir(parents=True, exist_ok=True)
for old in ("countdown", "table", "wide"):
    (OUT / f"widget_{old}.xml").unlink(missing_ok=True)
widget("deadline", "The 2 by 1 deadline widget: the gameweek, when, the time left and the week's bar.", deadline(), pad="14dp")
slim_widget()
widget("week", "My week, 2 by 2: this gameweek's points and your place in the group.", week())
widget("race", "Group race, 2 by 2: the first five of your group.", race(), pad="14dp")
widget("duel", "Head to head, 4 by 1: you against the nearest rival.", duel(), pad="14dp")
print("wrote", ", ".join(sorted(p.name for p in OUT.glob("widget_*.xml"))))
