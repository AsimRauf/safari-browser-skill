#!/usr/bin/env python3
"""safari.sh - work in the person's own Safari, in a window of Claude's own, without taking over the screen.

Every command acts on Claude's current tab. Put `-t W:T` first to name another tab.

 Tabs
   open <url>                 new tab in Claude's window (made on first use); waits until it has loaded
   go <url> | back | reload   move the current tab
   tabs                       Claude's tabs (`tabs --all` also lists the person's, titles only)
   use <W:T>                  make one of Claude's tabs the current one
   adopt <W:T>                work in a tab the PERSON opened; only when they asked for it
   close                      close the current tab      done   remove the sign, close Claude's window
 Look
   read [filter] [--view] [--max N] [--in ref|css=..]   page outline with refs like [e12]
   ui [filter]                only buttons, links and fields, with refs
   text [--max N] [--from N]  plain visible text         info   title, address, warnings
   shot <file.png> [--ui]     picture of Claude's window. Fully covered windows are not drawn: --peek shows it for a second
 Act            (<what> is a ref e12, a visible name, or css=selector)
   click <what> [--force]     moves the pointer there, checks nothing covers it, clicks
   fill <what> <text> [--add] fields, menus and rich editors; a line break in the text is a new line
   press <key> [what]         Enter, Escape, Tab, ArrowDown, a ...
   scroll up|down|top|bottom [what]   scroll to <what>
   upload is not possible from here; ask the person
 Wait
   wait [idle|text|gone|css|url] [value] [--for S]      default: idle, 20 s
 Code
   js <code>                  one expression, value printed      js @file.js
   run <code>                 async body: may use await, give the value with return      run @file.js
   logs on | logs             record the page console, print it
 Show
   say <words>                headline on the sign: what this is about ("Reading my calendar")
   need <words>               sign turns blue: something only the person can do. Also say it in chat. `say` clears it
   batch                      commands from stdin, one per line; stops at the first problem
   resume                     after the person pressed Stop AND said to go on
 With the person       (both bring the window forward: the person has to use it)
   show <what> <words>        dims the page, points at one thing, waits until the person presses or fills it
   guide [--for S]            several of those from stdin, one per line: <what> | <words>
   pick [question]            the person clicks the thing they mean; returns its ref and the text around it
 Record and hide
   record on | off <file.mp4|.gif> | cancel    a video of the steps, without the thinking time (needs ffmpeg)
   blur on [name ...] | off   hides pictures, emails, phone numbers, linked names and the names you give, on screen and in
                              `shot` and `record`. Look at the result before anybody shares it
 Runs
   save <name>                a run from stdin, written like a batch; {1} {2} are values given to `play`
   keep <name> [N]            makes a run from the last N steps that worked (default: all)
   play <name> [value ...]    runs | forget <name>
 Collect
   table <file.csv> [what] [--more N]    the biggest table or list as a spreadsheet; --more scrolls N times for more rows
   watch [words] [--every 5m] [--for 1h] [--in css=..] [--still]    waits for something new, then a Mac notification
 Real mouse and keys (takes the screen for a moment; last resort)
   real-tap <x> <y>           pixel of the last shot     real-type <text>     real-key <return|tab|esc|arrow-down>
"""
import csv, glob, json, os, re, shlex, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.path.join(os.environ.get('TMPDIR', '/tmp'), 'safari-skill')
os.makedirs(DIR, exist_ok=True)
STATE = os.path.join(DIR, 'state.json')
REC = os.path.join(DIR, 'rec')
RUNS = os.path.expanduser('~/.claude/safari-runs')


def page_code():
    """The Claude icon belongs to Anthropic, so it is not in this repository. If Claude Code's editor extension is
    installed on this Mac, its icon is used; otherwise the bar shows a plain star."""
    c = open(os.path.join(HERE, 'core.js')).read()
    for f in sorted(glob.glob(os.path.expanduser('~/.*/extensions/anthropic.claude-code-*/resources/claude-logo.svg')), reverse=True):
        m = re.search(r'<path d="([\w\s.,+-]{100,5000})"', open(f).read())
        if m:
            return re.sub(r"const LOGO = '[^']+'", lambda _: "const LOGO = '%s'" % m.group(1), c)
    return c


CORE = page_code()
SETUP = ("Safari does not let scripts run JavaScript yet. The person turns it on: Safari > Settings > Advanced > "
         "'Show features for web developers', then Settings > Developer > 'Allow JavaScript from Apple Events'.")


class Problem(Exception):
    pass


def load():
    try:
        return json.load(open(STATE))
    except Exception:
        return {}


def save(**kw):
    s = load(); s.update(kw)
    json.dump(s, open(STATE, 'w'))


def osa(script, *args, timeout=45):
    try:
        p = subprocess.run(['osascript', '-', *args], input=script, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise Problem('Safari did not answer in %d s. A dialog may be open in it: take a shot and look.' % timeout)
    if p.returncode:
        e = p.stderr.strip()
        if 'JavaScript from Apple Events' in e:
            raise Problem(SETUP)
        if 'Not authorized' in e or '-1743' in e:
            raise Problem('macOS blocks control of Safari. The person allows it in System Settings > Privacy & Security > Automation.')
        if 'Invalid index' in e or "Can’t get" in e or "Can't get" in e:
            raise Problem('That tab is gone. Run `tabs`. (' + e[-120:] + ')')
        raise Problem(e)
    return p.stdout.rstrip('\n')


def js(tab, code, timeout=45):
    w, t = tab.split(':')
    return osa('on run a\ntell application "Safari" to set r to (do JavaScript (item 1 of a) in tab %d of (first window whose id is %d))\n'
               'try\nreturn r as text\non error\nreturn "(no value)"\nend try\nend run' % (int(t), int(w)), code, timeout=timeout)


def windows():
    out = osa('tell application "Safari"\nset o to ""\nset sep to character id 9\nrepeat with w in windows\ntry\nset c to index of current tab of w\nrepeat with t in tabs of w\n'
              'set m to "-"\nif index of t is c then set m to "*"\nset n to ""\nset u to ""\ntry\nset n to name of t\nend try\ntry\nset u to URL of t\nend try\n'
              'set o to o & (id of w) & ":" & (index of t) & sep & m & sep & n & sep & u & linefeed\nend repeat\nend try\nend repeat\nreturn o\nend tell')
    return [l.split('\t') for l in out.split('\n') if l.count('\t') >= 3]


def mine():
    w = load().get('window')
    return [r for r in windows() if r[0].split(':')[0] == str(w)]


def tab():
    s = load(); t = FORCED or s.get('tab')
    if not t:
        raise Problem('No tab yet: use `open <url>`.')
    if t.split(':')[0] != str(s.get('window')) and t not in s.get('adopted', []):
        raise Problem(t + " is the person's own tab. Use `adopt %s` only if they asked for work in it." % t)
    return t


RUN = {}  # n and total while a batch runs, note while watching
LAST = {}  # the visible name behind the last ref


def core(expr, label=None, timeout=45):
    """Run expr with C = the page side. Every call shows the sign and obeys Pause and Stop."""
    s = load()
    if s.get('stopped'):
        raise Problem('STOPPED by the person. Ask them; run `resume` only after they say so.')
    sign = {k: s.get(k) for k in ('task', 'need', 'steps', 'started', 'blur')}; sign.update(RUN)
    code = CORE + ('\n;(function(){const C=window.__claude;C.touch(%s);if(C.stopped)return "\\u0001STOP";if(C.paused)return "\\u0001PAUSE";'
                   'return String(%s)+C.said()})()' % (json.dumps(sign), expr))
    out = js(tab(), code, timeout)
    end = time.time() + 80
    while out.startswith('\x01PAUSE'):
        if time.time() > end:
            raise Problem('PAUSED by the person in the page. Nothing was done. Try again when they press Resume, or ask them.')
        time.sleep(1); out = js(tab(), code, timeout)
    if out.startswith('\x01STOP'):
        save(stopped=True)
        raise Problem('STOPPED by the person. Ask them; run `resume` only after they say so.')
    if re.match(r'(NOT FOUND|SEVERAL|COVERED|DISABLED|REFUSED|INCOMPLETE|CHECK|NO SUCH|NOT A FIELD)', out):
        raise Problem(out)
    return out


QUIET = ('tabs', 'use', 'adopt', 'info', 'say', 'need', 'resume', 'done', 'batch', 'close', 'record', 'blur', 'save', 'keep', 'play', 'runs', 'forget', 'guide', 'watch')
KEEPS = ('go', 'open', 'click', 'fill', 'press', 'scroll', 'wait', 'js', 'run', 'show')
VALUED = ('--for', '--max', '--from', '--in', '--more', '--every')


def short(t, n=160):
    """Whole words only; the bar and the list wrap, so only very long text is shortened."""
    t = ' '.join(str(t).split())
    return t if len(t) <= n else t[:n].rsplit(' ', 1)[0] + ' …'


def describe(cmd, a):
    a = [x for i, x in enumerate(a) if not x.startswith('--') and not (i and a[i - 1] in VALUED)]
    a = [short(x) for x in a]; w = short(' '.join(a))
    host = re.sub(r'^\w+://(www\.)?|[/?#].*$', '', a[0]) if a else ''
    return {'open': 'Open ' + host, 'go': 'Open ' + host, 'back': 'Go back', 'reload': 'Reload the page', 'read': 'Read the page', 'ui': 'Look for the controls',
            'text': 'Read the page', 'shot': 'Take a picture', 'click': 'Click "%s"' % w, 'fill': 'Type in "%s"' % (a[0] if a else ''), 'press': 'Press ' + (a[0] if a else ''),
            'scroll': 'Scroll ' + w, 'wait': 'Wait for ' + ('"%s"' % ' '.join(a[1:]) if len(a) > 1 else 'the page'), 'js': 'Check the page', 'run': 'Work on the page',
            'logs': 'Read the console', 'show': 'You: ' + short(' '.join(a[1:])), 'pick': 'You point at something', 'table': 'Collect the rows'}.get(cmd, cmd)


def step(cmd, a):
    """do(), noted in the list of steps that the sign shows."""
    if cmd in QUIET:
        return do(cmd, a)
    s = load(); t0 = time.time()
    if t0 - s.get('last', 0) > 1800:
        s['steps'], s['started'] = [], t0
    save(steps=(s.get('steps') or [])[-39:] + [[describe(cmd, a), '', 0]], started=s.get('started') or t0, last=t0)
    mark = ''
    given = list(a); LAST.clear()
    try:
        out = do(cmd, a); remember(cmd, given, out)
        return out
    except Problem as e:
        mark = 'x' if not re.match('STOPPED|PAUSED', str(e)) else ''
        raise
    finally:
        st = load().get('steps') or [['', '', 0]]
        st[-1][1:] = [mark, round(time.time() - t0, 1)]
        save(steps=st, last=time.time())
        if load().get('rec') and cmd not in ('shot', 'pick', 'show'):
            try:
                core('1')
            except Problem:
                pass
            frame(1.1)


def named(verb, aimed):
    """Put the element's real name in the step once it is known (refs like e12 mean nothing to the person)."""
    m = re.search(r'"(.*?)"', aimed); st = load().get('steps')
    if m:
        LAST['name'] = m.group(1)
    if m and m.group(1) and st:
        st[-1][0] = '%s "%s"' % (verb, short(m.group(1))); save(steps=st)


def flag(a, name, value=False):
    if name in a:
        i = a.index(name)
        if value:
            v = a[i + 1]; del a[i:i + 2]; return v
        del a[i]; return True
    return None


def wait(kind='idle', arg='', secs=20.0):
    end = time.time() + secs
    while time.time() < end:
        try:
            if core('C.check(%s,%s)' % (json.dumps(kind), json.dumps(arg)), 'waiting for the page').startswith('true'):
                return 'ready'
        except Problem as e:
            if 'STOPPED' in str(e) or 'JavaScript' in str(e) or 'gone' in str(e):
                raise
        time.sleep(0.35)
    raise Problem('still waiting after %g s for %s %s' % (secs, kind, arg))


def job(body, label, secs):
    n = core('C.start(async()=>{%s\n})' % body, label).split('\n')[0]
    end = time.time() + secs
    while time.time() < end:
        r = core('C.poll(%s)' % n, label)
        if r.startswith('DONE'):
            r = r[4:]
            if r.startswith('ERROR: '):
                raise Problem(r)
            return r
        if r.startswith('LOST'):
            raise Problem('the page changed while the code was running')
        time.sleep(0.2)
    raise Problem('the code is still running after %g s' % secs)


def code_arg(a):
    c = ' '.join(a)
    return open(os.path.expanduser(c[1:])).read() if c.startswith('@') else c


def open_tab(url):
    s = load(); w = s.get('window')
    alive = w and any(r[0].split(':')[0] == str(w) for r in windows())
    if alive:
        r = osa('on run a\ntell application "Safari" to tell (first window whose id is %d)\nset n to make new tab at end of tabs with properties {URL:item 1 of a}\n'
                'set current tab to n\nreturn index of n\nend tell\nend run' % int(w), url)
        t = '%s:%s' % (w, r)
    else:
        # The new window goes behind the person's own Safari window and never activates Safari.
        w = osa('on run a\ntell application "Safari"\nset oldIds to id of every window\nmake new document with properties {URL:item 1 of a}\nrepeat with w in windows\n'
                'if oldIds does not contain (id of w) then return id of w\nend repeat\nend tell\nend run', url)
        if not w:
            raise Problem('Safari did not open a window')
        t = w + ':1'
    save(window=int(w), tab=t)
    return t


def settle():
    try:
        return wait('idle', '', 20)
    except Problem as e:
        if 'STOPPED' in str(e) or 'JavaScript' in str(e):
            raise
        return 'loaded, still moving'


def front(cmd, then=None):
    if load().get('stopped'):
        raise Problem('STOPPED by the person.')
    tab()
    prev = osa('tell application "System Events" to get name of first process whose frontmost is true')
    w = load()['window']
    osa('tell application "Safari"\nset index of (first window whose id is %d) to 1\nactivate\nend tell\ndelay 0.25' % int(w))
    try:
        p = subprocess.run(cmd, capture_output=True, text=True)
        if p.returncode:
            raise Problem(p.stderr or 'cliclick failed')
        if then:
            then()
        time.sleep(0.2)
    finally:
        if prev != 'Safari':
            osa('on run a\ntell application "System Events" to set frontmost of process (item 1 of a) to true\nend run', prev)


# ---- video of the work ----------------------------------------------------------------------------
def snap(f):
    """Picture of Claude's window. '' = done, else why not. With `blur on` the browser's own bar (titles, address) is cut off."""
    w = tab().split(':')[0]
    seen, ih, oh = js(tab(), 'document.visibilityState+" "+innerHeight+" "+outerHeight').split()
    if seen == 'hidden':
        return 'covered'
    p = subprocess.run(['screencapture', '-x', '-o', '-l' + w, f], capture_output=True, text=True)
    if p.returncode or not os.path.exists(f):
        return p.stderr.strip() or 'is the window minimised?'
    top = 0
    if load().get('blur') is not None:
        W, H = size(f); top = round(H * (1 - float(ih) / float(oh)))
        # sips does nothing at all when the cut ends exactly at the bottom edge, so it stops 2 px before it.
        subprocess.run(['sips', '-c', str(H - top - 2), str(W), '--cropOffset', str(top), '0', f], capture_output=True)
        if size(f)[1] != H - top - 2:
            os.remove(f); return 'could not cut off the browser bar, so nothing was kept'
    save(top=top); return ''


def size(f):
    o = subprocess.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', f], capture_output=True, text=True).stdout.split()
    return int(o[-3]), int(o[-1])


def frame(hold):
    """One frame while recording; `hold` is how long the video stays on it, so thinking time is left out."""
    if not load().get('rec') or not (FORCED or load().get('tab')):
        return
    n = len(os.listdir(REC)); f = os.path.join(REC, '%05d_%g.png' % (n, hold))
    try:
        if snap(f):
            save(missed=load().get('missed', 0) + 1)
    except Problem:
        pass


def film(out):
    fr = sorted(glob.glob(os.path.join(REC, '*.png'))); missed = load().get('missed', 0)
    if not fr:
        raise Problem('no frames' + (': other windows covered this one the whole time. Leave a corner of it showing and record again.' if missed else ' yet'))
    exe = shutil.which('ffmpeg') or next((p for p in ('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg') if os.path.exists(p)), None)
    if not exe:
        raise Problem('a video needs ffmpeg (`brew install ffmpeg`, the person decides). The %d pictures are in %s' % (len(fr), REC))
    out = os.path.abspath(os.path.expanduser(out)); W, H = size(fr[0]); gif = out.endswith('.gif'); w = min(1000 if gif else 1600, W) // 2 * 2; h = round(H * w / W) // 2 * 2
    lst = os.path.join(DIR, 'frames.txt')
    with open(lst, 'w') as t:
        for f in fr:
            t.write("file '%s'\nduration %s\n" % (f, os.path.basename(f)[:-4].split('_')[1]))
        t.write("file '%s'\nduration 2\nfile '%s'\n" % (fr[-1], fr[-1]))
    fit = 'scale=%d:%d:force_original_aspect_ratio=decrease:flags=lanczos,pad=%d:%d:(ow-iw)/2:(oh-ih)/2,setsar=1' % (w, h, w, h)
    how = ['-vf', fit + ',fps=10,split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=none'] if gif else ['-vf', fit + ',fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-movflags', '+faststart']
    p = subprocess.run([exe, '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst] + how + [out], capture_output=True, text=True)
    if p.returncode:
        raise Problem('ffmpeg: ' + p.stderr[-400:])
    clear_frames(); save(rec=False, missed=0)
    return out + ' (%d frames%s)' % (len(fr), '; %d steps are missing because the window was covered' % missed if missed else '')


def clear_frames():
    os.makedirs(REC, exist_ok=True)
    for f in glob.glob(os.path.join(REC, '*.png')):
        os.remove(f)


# ---- asking the person in the page ------------------------------------------------------------------
def raise_window():
    osa('tell application "Safari"\nset index of (first window whose id is %d) to 1\nactivate\nend tell' % int(tab().split(':')[0]))


def answer(ask, need, secs):
    """Show something the person has to do in the page and wait for it. Their click is an answer to THIS question, not a yes to anything else."""
    r = core(ask); save(need=need); url = js(tab(), 'location.href'); end = time.time() + secs
    try:
        core('1'); frame(1.6)
        while time.time() < end:
            time.sleep(0.4)
            try:
                a = core('C.answer()').split('\n! ')[0]
            except Problem as e:
                if re.match('STOPPED|PAUSED', str(e)):
                    raise
                continue  # the page is changing
            if a.startswith('DONE '):
                return a[5:]
            if a == 'GONE':
                if js(tab(), 'location.href') != url:
                    return 'the page changed'
                core(ask)
        raise Problem('no answer after %d s; ask in the chat' % secs)
    finally:
        save(need='')
        try:
            js(tab(), 'window.__claude&&window.__claude.quit()')
        except Problem:
            pass


# ---- saved runs -----------------------------------------------------------------------------------
def run_file(name):
    if not re.match(r'^[\w-]{1,60}$', name):
        raise Problem('use letters, numbers and - in the name')
    os.makedirs(RUNS, exist_ok=True); return os.path.join(RUNS, name + '.txt')


def lines(text, values=()):
    todo = [(n, l) for n, l in enumerate(text.split('\n'), 1) if l.strip() and not l.strip().startswith('#')]
    need = max([int(x) for x in re.findall(r'\{(\d)\}', '\n'.join(l for _, l in todo if not re.match(r'\s*(js|run)\b', l)))] or [0])
    if need > len(values):
        raise Problem('this run needs %d value(s), got %d:\n%s' % (need, len(values), text.strip()))
    for k, (n, l) in enumerate(todo, 1):
        RUN.update(n=k, total=len(todo)); p = l.strip().split(None, 1)
        # Code keeps its own quotes; everything else is split like a shell line, then {1} {2} are filled in.
        if p[0] not in ('js', 'run'):
            p = [re.sub(r'\{(\d)\}', lambda m: values[int(m.group(1)) - 1] if values else m.group(0), x.replace('\\n', '\n')) for x in shlex.split(l)]
        if p[0] in ('batch', 'guide', 'play', 'watch'):
            raise Problem('`%s` does not work inside a batch or a run' % p[0])
        try:
            print('> ' + l.strip()[:120] + '\n' + step(p[0], p[1:]), flush=True)
        except Problem as e:
            raise Problem('line %d stopped it: %s' % (n, e))


def remember(cmd, a, out):
    """Notes a step that worked, so `keep` can turn what was just done into a run."""
    if cmd not in KEEPS:
        return
    a = list(a)
    for i, x in enumerate(a):
        if re.match(r'^e\d+$', x):
            a[i] = LAST.get('name') or x
        if '\n' in x and cmd in ('js', 'run'):
            return
    if cmd == 'fill' and '(private field)' in out:
        a = [a[0], '{1}']
    l = cmd + ' ' + (' '.join(a) if cmd in ('js', 'run') else ' '.join(shlex.quote(x).replace('\n', '\\n') for x in a))
    if re.search(r"(^| )'?e\d+'?( |$)", l) and cmd not in ('js', 'run'):
        l = '# this one has no visible name, write css=... yourself: ' + l
    save(raw=(load().get('raw') or [])[-59:] + [l.strip()])


# ---- watching a page ------------------------------------------------------------------------------
def seconds(t):
    m = re.match(r'^(\d+(?:\.\d+)?)\s*([smh]?)$', t)
    if not m:
        raise Problem('write a time like 45s, 5m or 2h, not ' + t)
    return float(m.group(1)) * {'s': 1, 'm': 60, 'h': 3600, '': 1}[m.group(2)]


def age_free(l):
    """Ages ("3h ago") and bare numbers change by themselves, so they do not count as news."""
    return re.sub(r'\b\d+\s*(s|m|h|d|w|mo|yr|sec|min|hour|day|week|month|year)s?\b( ago)?|[\d.,:]+', '', l.lower()).strip(' .•·')


def news(old, text, want):
    """(counts, new lines). With words to look for, the line after a match counts too: a name and its message are often two lines."""
    ls = [l.strip() for l in text.split('\n') if age_free(l)]
    ls = [l for i, l in enumerate(ls) if want in l.lower() or (i and want in ls[i - 1].lower())]
    now, new = {}, []
    for l in ls:
        k = age_free(l); now[k] = now.get(k, 0) + 1
        if now[k] > old.get(k, 0):
            new.append(l)
    return now, new


def watch(a):
    global FORCED
    every = max(30, seconds(flag(a, '--every', True) or '5m')); end = time.time() + seconds(flag(a, '--for', True) or '1h')
    still = flag(a, '--still'); root = flag(a, '--in', True) or ''; want = ' '.join(a).lower()
    FORCED = t = tab(); url = js(t, 'location.href'); s = load(); save(tab=None)  # the next `open` gets a tab of its own
    look = lambda old: news(old, core('C.words(%s)' % json.dumps(root)), want)
    RUN.update(note='Watching this page' + (' for "%s"' % want if want else '') + ', looking every ' + ('%d s' % every if every < 90 else '%d min' % round(every / 60)))
    try:
        seen = look({})[0]
        while time.time() < end:
            go = time.time() + every
            while time.time() < min(go, end):
                time.sleep(min(5, max(0.1, go - time.time()))); core('1')  # keeps the bar alive and obeys Stop
            if js(t, 'location.href').split('#')[0] != url.split('#')[0]:
                raise Problem('the watched tab shows another page now: ' + js(t, 'location.href'))
            if not still:
                js(t, 'location.reload()'); time.sleep(1); settle()
            now, new = look(seen)
            if new:
                host = re.sub(r'^\w+://(www\.)?|[/?#].*$', '', url)
                osa('on run a\ndisplay notification (item 1 of a) with title (item 2 of a) sound name "Glass"\nend run', short(new[0], 120), 'New on ' + host)
                return 'NEW on %s:\n- %s' % (host, '\n- '.join(short(l, 300) for l in new[:20]))
            seen = {k: max(v, seen.get(k, 0)) for k, v in {**seen, **now}.items()}
        return 'nothing new'
    finally:
        RUN.pop('note', None)
        if not load().get('tab'):
            save(tab=s.get('tab') or t)


# ---- list to spreadsheet ----------------------------------------------------------------------------
def table(a):
    more = int(flag(a, '--more', True) or 0); out = os.path.abspath(os.path.expanduser(a[0])); what = ' '.join(a[1:])
    r = job('return await window.__claude.table(%s,%d)' % (json.dumps(what), more), 'collecting rows', 30 + 3 * more)
    if not r.startswith('{'):
        raise Problem(r)
    d = json.loads(r); rows = [dict(x) for x in d['items']]
    if not rows:
        raise Problem('no table or list found here; name one with css=... or a ref')
    count = {}
    for x in rows:
        for k in x:
            count[k] = count.get(k, 0) + 1
    keys = [k for k in count if d['kind'] == 'table' or count[k] >= max(2, len(rows) * 0.25)]
    heads = []
    for k in keys:
        h = k.split('\x01')[0] or 'Text'; n = h; i = 2
        while n in heads:
            n = '%s %d' % (h, i); i += 1
        heads.append(n)
    # A cell that starts like a formula would run when the file is opened, so it gets a leading '.
    safe = lambda v: "'" + v if re.match(r'^[=@\t]|^[+-](?![\d.,\s]*%?$)', v) else v
    with open(out, 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f); w.writerow(heads)
        for x in rows:
            w.writerow([safe(x.get(k, '')) for k in keys])
    show = '\n'.join(' | '.join(short(x.get(k, ''), 40) for k in keys) for x in rows[:3])
    return '%s\n%d rows from a %s, columns: %s\n%s' % (out, len(rows), d['kind'], ', '.join(heads), show)


def moving():
    """Gives the pointer time to arrive; while recording, the way there is filmed."""
    if load().get('rec'):
        for _ in range(3):
            frame(0.12)
        frame(0.8)
    else:
        time.sleep(0.3)


def do(cmd, a):
    q = json.dumps
    if cmd == 'open':
        t = open_tab(a[0]); return t + ' ' + settle() + '\n' + do('info', [])
    if cmd == 'go':
        w, i = tab().split(':')
        osa('on run a\ntell application "Safari" to set URL of tab %s of (first window whose id is %s) to item 1 of a\nend run' % (i, w), a[0])
        time.sleep(0.8); return settle() + '\n' + do('info', [])
    if cmd in ('back', 'reload'):
        core('(setTimeout(()=>%s,50),1)' % ('history.back()' if cmd == 'back' else 'location.reload()'), 'going back' if cmd == 'back' else 'reloading')
        time.sleep(0.8); return settle() + '\n' + do('info', [])
    if cmd == 'tabs':
        rows = windows() if '--all' in a else mine(); cur = load().get('tab'); own = str(load().get('window'))
        return '\n'.join('%s%s\t%s\t%s' % (r[0], ' <- current' if r[0] == cur else '', r[2], r[3] if r[0].split(':')[0] == own else "(the person's tab)") for r in rows) or 'none'
    if cmd == 'use':
        if a[0] not in [r[0] for r in mine()] + load().get('adopted', []):
            raise Problem('not one of my tabs: ' + a[0])
        w, i = a[0].split(':')
        if w == str(load().get('window')):
            osa('tell application "Safari" to tell (first window whose id is %s) to set current tab to tab %s' % (w, i))
        save(tab=a[0]); return do('info', [])
    if cmd == 'adopt':
        save(adopted=load().get('adopted', []) + [a[0]], tab=a[0]); return do('info', [])
    if cmd == 'info':
        r = [x for x in windows() if x[0] == tab()]
        if not r:
            raise Problem('That tab is gone. Run `tabs`.')
        e = core('C.errors.length', None).split('\n')[0]
        if r[0][2] == 'Failed to open page':
            raise Problem('Safari could not open ' + r[0][3])
        return r[0][2] + '\n' + r[0][3] + ('\n(%s page errors since I looked in)' % e if e not in ('0', '') else '')
    if cmd in ('read', 'ui'):
        o = {'mode': 'all' if cmd == 'read' else 'ui', 'view': bool(flag(a, '--view')), 'max': int(flag(a, '--max', True) or 20000), 'root': flag(a, '--in', True) or ''}
        o['filter'] = ' '.join(a); return core('C.read(%s)' % q(o), 'reading the page')
    if cmd == 'text':
        m = int(flag(a, '--max', True) or 40000); f = int(flag(a, '--from', True) or 0)
        return core('document.body.innerText.slice(%d,%d)' % (f, f + m), 'reading the page')
    if cmd == 'shot':
        ui, peek = flag(a, '--ui'), flag(a, '--peek'); f = os.path.abspath(os.path.expanduser(a[0])); w, i = tab().split(':')
        osa('tell application "Safari" to tell (first window whose id is %s) to if index of current tab is not %s then set current tab to tab %s' % (w, i, i))
        if not ui:
            core('C.ui(false)'); time.sleep(0.15)
        why = snap(f)
        if why == 'covered' and peek:
            got = []; front(['sleep', '0.7'], lambda: got.append(snap(f))); why = got[0]
        if not ui:
            core('C.ui(true)')
        if why == 'covered':
            # Safari stops drawing a window that other windows cover completely; the picture would be blank.
            raise Problem('NO PICTURE: other windows cover this one completely, so Safari has stopped drawing it. `read`, `ui` and `text` still work. '
                          'Ask the person to leave a corner of the window showing, or use `shot --peek` (shows the window for about a second, then goes back).')
        if why:
            raise Problem('no picture: ' + why + ' The app running this needs Screen Recording permission, which the person grants.')
        b = osa('tell application "Safari" to get bounds of (first window whose id is %s)' % w).split(', ')
        save(shot=[int(x) for x in b] + [size(f)[0]]); return f
    if cmd == 'click':
        force = flag(a, '--force'); what = ' '.join(a)
        r = core('C.aim(%s,%s,"click")' % (q(what), 'true' if force else 'false')); named('Click', r); moving()
        return core('C.hit(%s)' % q(r.split()[1]), 'clicked')
    if cmd == 'fill':
        add = flag(a, '--add'); what, text = a[0], ' '.join(a[1:])
        r = core('C.aim(%s,true,"type")' % q(what)); named('Type in', r); moving()
        return core('C.fill(%s,%s,%s)' % (q(r.split()[1]), q(text), 'true' if add else 'false'), 'typing')
    if cmd == 'press':
        r = core('C.aim(%s,true,%s)' % (q(' '.join(a[1:])), q(a[0]))).split()[1] if len(a) > 1 else ''
        return core('C.press(%s,%s)' % (q(r), q(a[0])), 'pressing ' + a[0])
    if cmd == 'scroll':
        return core('C.scroll(%s,%s)' % (q(a[0]), q(' '.join(a[1:]))), 'scrolling')
    if cmd == 'wait':
        s = float(flag(a, '--for', True) or 20); return wait(a[0] if a else 'idle', ' '.join(a[1:]), s)
    if cmd == 'js':
        core('1', 'checking the page')
        out = js(tab(), '(()=>{try{const v=(%s\n);return v===undefined?"undefined":typeof v==="string"?v:JSON.stringify(v)}catch(e){return "ERROR: "+e.message}})()' % code_arg(a))
        if out.startswith('ERROR: '):
            raise Problem(out)
        if out == '(no value)':
            raise Problem('nothing came back: a syntax error, or more than one expression (use `run` for that)')
        return out
    if cmd == 'run':
        s = float(flag(a, '--for', True) or 50); return job(code_arg(a), 'working on the page', s)
    if cmd == 'logs':
        return core('C.logsOn()') if a[:1] == ['on'] else core('C.logs.concat(C.errors.map(e=>"page error: "+e)).join("\\n")||"nothing recorded"')
    if cmd in ('say', 'need'):
        w = ' '.join(a)
        if cmd == 'need':
            save(need=w)
        elif w == load().get('task'):
            save(need='')
        else:
            save(task=w, need='', steps=[], started=time.time(), last=time.time())  # a new task: the timer and the list start again
        if load().get('tab') or FORCED:
            core('1')
        return 'ok'
    if cmd == 'resume':
        save(stopped=False, need='')
        # Clear the page's own Stop flag before the next guarded call looks at it.
        return js(tab(), CORE + '\n;window.__claude.resume()')
    if cmd == 'close':
        t = tab(); w, i = t.split(':')
        osa('tell application "Safari" to close tab %s of (first window whose id is %s)' % (i, w))
        left = mine(); save(tab=left[-1][0] if left else None); return 'closed; left: ' + (', '.join(r[0] for r in left) or 'none')
    if cmd == 'done':
        s = load()
        for t in [r[0] for r in mine()] + s.get('adopted', []):
            try:
                js(t, 'window.__claude&&window.__claude.bye()')
            except Problem:
                pass
        if mine():
            osa('tell application "Safari" to close (first window whose id is %d)' % int(s['window']))
        save(window=None, tab=None, adopted=[], stopped=False, task='', need='', steps=[], started=None, blur=None, rec=False, raw=[]); return "done; the person's own tabs are untouched"
    if cmd == 'batch':
        lines(sys.stdin.read()); return 'batch finished'
    if cmd == 'save':
        text = sys.stdin.read(); f = run_file(a[0]); open(f, 'w').write(text); return 'saved: `play %s`' % a[0]
    if cmd == 'keep':
        raw = load().get('raw') or []; raw = raw[-int(a[1]):] if len(a) > 1 else raw
        if not raw:
            raise Problem('no steps to keep yet')
        text = '\n'.join(raw) + '\n'; open(run_file(a[0]), 'w').write(text); return 'saved: `play %s`\n%s' % (a[0], text)
    if cmd == 'play':
        f = run_file(a[0])
        if not os.path.exists(f):
            raise Problem('no run called %s; `runs` lists them' % a[0])
        lines(open(f).read(), a[1:]); return 'run finished'
    if cmd == 'runs':
        return '\n'.join('%s (%d steps)' % (os.path.basename(f)[:-4], sum(1 for l in open(f) if l.strip() and l[0] != '#')) for f in sorted(glob.glob(RUNS + '/*.txt'))) or 'no saved runs yet'
    if cmd == 'forget':
        os.remove(run_file(a[0])); return 'forgotten: ' + a[0]
    if cmd == 'record':
        if a[0] == 'on':
            clear_frames(); save(rec=True, missed=0)
            return 'recording' + ('. NOTE: the window is covered completely, so nothing can be filmed until a corner of it shows' if load().get('tab') and js(tab(), 'document.visibilityState') == 'hidden' else '')
        if a[0] == 'cancel':
            clear_frames(); save(rec=False, missed=0); return 'recording thrown away'
        if a[0] != 'off':
            raise Problem('record on, record off <file.mp4>, or record cancel')
        return film(a[1])
    if cmd == 'blur':
        if a[0] == 'on' and core('C.canHide()').split('\n')[0] != 'true':
            raise Problem('this Safari is too old to hide text (needs 17.2)')
        save(blur=a[1:] if a[0] == 'on' else None); core('1'); return 'private things are hidden; look at the picture before anybody shares it' if a[0] == 'on' else 'shown again'
    if cmd == 'show':
        s = float(flag(a, '--for', True) or 90); words = ' '.join(a[1:]); label = 'Step %d of %d' % (RUN['n'], RUN['total']) if RUN.get('total') else 'Your turn'
        r = core('C.find(%s)' % q(a[0])); named('You press', r); raise_window()
        return answer('C.show(%s,%s,%s)' % (q(a[0]), q(words), q(label)), words, s)
    if cmd == 'guide':
        s = flag(a, '--for', True) or '90'; todo = [[x.strip() for x in l.split('|', 1)] for l in sys.stdin.read().split('\n') if '|' in l]
        for k, (what, words) in enumerate(todo, 1):
            RUN.update(n=k, total=len(todo)); print(step('show', [what, words, '--for', s]), flush=True); time.sleep(0.4)
        return 'guide finished'
    if cmd == 'pick':
        s = float(flag(a, '--for', True) or 90); words = ' '.join(a) or 'Click the thing you mean'; raise_window()
        return answer('C.pick()', words + '. Press Esc to cancel', s)
    if cmd == 'table':
        return table(a)
    if cmd == 'watch':
        return watch(a)
    if cmd == 'real-tap':
        l, t, r, b, w = load().get('shot') or [0] * 5
        if not w:
            raise Problem('take a shot first')
        k = (r - l) / w; front(['cliclick', '-r', 'c:%d,%d' % (round(l + float(a[0]) * k), round(t + (float(a[1]) + load().get('top', 0)) * k))]); return 'tapped'
    if cmd == 'real-type':
        kind = core('(e=>e?e.type+" "+(e.autocomplete||""):"")(document.activeElement)')
        if re.search(r'password|cc-|one-time', kind):
            raise Problem('REFUSED: a password, card or code field. The person fills it in.')
        front(['cliclick', 't:' + ' '.join(a)]); return 'typed'
    if cmd == 'real-key':
        front(['cliclick', 'kp:' + a[0]]); return 'pressed ' + a[0]
    raise Problem('unknown command: %s; see `help`' % cmd)


FORCED = None
if __name__ == '__main__':
    av = sys.argv[1:]
    if av[:1] == ['-t']:
        FORCED = av[1]; av = av[2:]
    if not av or av[0] in ('help', '-h', '--help'):
        print(__doc__); sys.exit(0)
    try:
        print(step(av[0], av[1:]))
    except Problem as e:
        print(e, file=sys.stderr); sys.exit(1)
    except IndexError:
        print('missing something after `%s`; see `help`' % av[0], file=sys.stderr); sys.exit(2)
