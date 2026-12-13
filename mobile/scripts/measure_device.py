#!/usr/bin/env python3
"""Manual Android measurements. Requires an authorised device and installed app. No uploads or root."""
import argparse,csv,json,re,statistics,subprocess,sys
from pathlib import Path
from datetime import datetime,timezone

def activity_times(text):
 return {key:int(value) for key,value in re.findall(r'^(ThisTime|TotalTime|WaitTime):\s*(-?\d+)',text,re.M)}
def frame_durations(text):
 columns=None;values=[]
 for line in text.splitlines():
  cells=next(csv.reader([line]))
  if 'IntendedVsync' in cells and 'FrameCompleted' in cells:columns=cells;continue
  if columns and len(cells)>=len(columns):
   try:
    row=dict(zip(columns,cells));start=int(row['IntendedVsync']);end=int(row['FrameCompleted'])
    if int(row.get('Flags','0'))==0 and 0<start<end and end-start<10_000_000_000:values.append((end-start)/1e6)
   except (ValueError,KeyError):pass
 if not values:return {'samples':0,'median_ms':None,'p95_ms':None,'fps':None}
 values.sort();return {'samples':len(values),'median_ms':statistics.median(values),'p95_ms':values[min(len(values)-1,int(len(values)*.95))],'fps':None,'scope':'HWUI frame duration only; native map/GPU may be excluded, no FPS claim'}
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--package',default='city.transitgo.app');p.add_argument('--serial');p.add_argument('--output',default='device-results');p.add_argument('--runs',type=int,default=5);p.add_argument('--variant',choices=['debug','bundled'],default='bundled');p.add_argument('--installed-bytes',type=int);a=p.parse_args()
 if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_.]+',a.package) or not 1<=a.runs<=10:raise SystemExit('Invalid package or run count.')
 prefix=['adb']+(['-s',a.serial] if a.serial else [])
 def adb(*args):return subprocess.run(prefix+list(args),check=True,capture_output=True,text=True,timeout=30).stdout
 try:adb('get-state')
 except (OSError,subprocess.SubprocessError):raise SystemExit('No authorised Android device. No measurements were generated.')
 out=Path(a.output);out.mkdir(parents=True,exist_ok=True)
 report={'at_utc':datetime.now(timezone.utc).isoformat(),'package':a.package,'variant_tester_label':a.variant,'device':{k:adb('shell','getprop',prop).strip() for k,prop in [('model','ro.product.model'),('manufacturer','ro.product.manufacturer'),('android','ro.build.version.release'),('api','ro.build.version.sdk')]},'cold_activity':[],'warm_resume':[],'usable_screen_ms':None,'map_usable_ms':None,'initial_transport_ui_ms':None,'installed_bytes_manual':a.installed_bytes,'battery':None,'native_map_fps':None,'limitations':['ActivityManager timing is not time-to-interactive.','Native map/GPU frames may not appear in gfxinfo.','No passenger data or account credentials are logged; screenshot requires explicit confirmation.']}
 # force-stop is confined to this app. No package data, global battery stats or permissions are reset.
 for i in range(a.runs):
  adb('shell','am','force-stop',a.package);raw=adb('shell','am','start','-W','-n',a.package+'/.MainActivity');(out/f'cold-{i}.txt').write_text(raw);report['cold_activity'].append(activity_times(raw))
  if i==0:(out/'startup-memory.txt').write_text(adb('shell','dumpsys','meminfo',a.package))
  adb('shell','input','keyevent','KEYCODE_HOME');raw=adb('shell','am','start','-W','-n',a.package+'/.MainActivity');(out/f'warm-{i}.txt').write_text(raw);report['warm_resume'].append(activity_times(raw))
 adb('shell','dumpsys','gfxinfo',a.package,'reset')
 input('Exercise map, search, tabs and scrolling, then return to TransitGo and press Enter: ')
 (out/'steady-memory.txt').write_text(adb('shell','dumpsys','meminfo',a.package));frames=adb('shell','dumpsys','gfxinfo',a.package,'framestats');(out/'frames.txt').write_text(frames);report['hwui_frames']=frame_durations(frames)
 try:
  pid=adb('shell','pidof',a.package).strip().split()[0];log=adb('logcat','-d','--pid='+pid,'-v','monotonic');marks=[line for line in log.splitlines() if 'TransitGoPerf {' in line];(out/'js-milestones.txt').write_text('\n'.join(marks));report['js_milestone_lines']=len(marks)
 except (subprocess.SubprocessError,IndexError):report['js_milestone_lines']=0
 if input('Confirm TransitGo is foreground with no personal data. Type capture to save its screenshot: ').strip()=='capture':
  foreground=adb('shell','dumpsys','activity','activities')
  if not any(a.package in line and ('ResumedActivity' in line or 'topResumedActivity' in line) for line in foreground.splitlines()):raise SystemExit('Foreground app not confirmed; screenshot skipped.')
  image=subprocess.run(prefix+['exec-out','screencap','-p'],check=True,capture_output=True,timeout=15).stdout
  if not image.startswith(b'\x89PNG\r\n\x1a\n'):raise SystemExit('Invalid screenshot data.')
  (out/'native-screen.png').write_bytes(image)
 (out/'measurements.json').write_text(json.dumps(report,indent=2));print('Actual device outputs saved. Review measurement limitations before reporting.')
if __name__=='__main__':main()
