"""Run the project's local ComfyUI / MiniMax H3 workflow for Rin's launcher."""
import sys, time, subprocess, urllib.request, json, shutil
from pathlib import Path

root = Path('D:/AI/VideoGen')
sys.path.insert(0, str(root / '_vx_work'))
import h3_batch_v2 as h3

def request(path, data=None):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    payload = json.dumps(data).encode() if data else None
    req = urllib.request.Request('http://127.0.0.1:8197' + path, payload, {'Content-Type':'application/json'})
    with opener.open(req,timeout=15) as response:
        return json.load(response)

prompt = """For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.
integrated_multimodal_description: [Shot 1] A single cute chibi silver-haired ice warrior with twin crystal daggers, exactly the design, short proportions, blue and white costume and size of <Picture 1>. Full body fighting game sprite animation in profile facing screen right. At first she bends her knees, winding both blades down by her left hip. At 0.55 seconds she pivots and swings the blades in a powerful sweeping upward slash to the right, rising from her crouch, right arm reaching high above her head, white hair and coat fluttering. A thin icy cyan crescent follows the blades briefly. Feet stay planted at the same point. By 1.6 seconds she has recovered to ready stance. Camera locked. No zoom or cuts. Uniform pure green #00ff00 chroma key background throughout. No floor shadow, no text, no other characters, no audio."""
folder = Path(__file__).resolve().parents[1] / 'tools' / '_h3'
folder.mkdir(exist_ok=True)
server = subprocess.Popen([sys.executable, 'ComfyUI/main.py','--listen','127.0.0.1','--port','8197','--disable-auto-launch'],cwd=root,stdout=open(folder/'server.log','w'),stderr=subprocess.STDOUT)
try:
    for _ in range(120):
        if server.poll() is not None: raise RuntimeError('ComfyUI stopped, see server.log')
        try:
            request('/system_stats')
            break
        except OSError:
            time.sleep(2)
    graph = h3.build_graph('rin','launcher',prompt,39,512,512,287415,'vx_rin_jump_ref.png')
    job = request('/prompt',{'prompt':graph})['prompt_id']
    print(job,flush=True)
    for _ in range(300):
        item = request('/history/'+job).get(job)
        if item:
            path = h3.find_mp4(item)
            if not path: raise RuntimeError(str(item.get('status'))[-1500:])
            shutil.copyfile(path,folder/'rin_launcher.mp4')
            print(path)
            break
        time.sleep(3)
    else: raise TimeoutError(job)
finally:
    server.terminate()
    server.wait()
