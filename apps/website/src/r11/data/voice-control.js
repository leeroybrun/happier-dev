// Voice control (/features/voice-control): say it and it happens on your screen, or be shown how, on the model you choose.
// Truth: .project/plans/2026-12-16-voice-visual-assistance-and-control (flows F1–F7, Design C, F, G) and
// 2026-10-02-voice-experience §2; reading and moving around the open Happier page: packages/protocol
// happierGuideInstructionsV1.ts. The pictures are frames of the lab voice-skydive-v2-1216. Talking itself, dictation and
// the engines in detail belong to /features/voice, one example from start to finish to /use-cases/voice-guides-you.
// No speed number (only lab measurements exist), and nobody behind Happier Voice is named.
// Two page-owned figures, both on the shared .aui kit; their rules live in /features/voice-control.css (.vc-, .vsa).
import { head as auiHead, icon as auiIcon, mark as auiMark } from '../engines/aui.js';
import { paintDotIcon, DOT_ICONS } from '../engines/doticon.js';
import { theme, reduced } from '../engines/runtime.ts';

const FULL = [2880, 1800];
/** The same moment on a phone, for the walk: a desktop frame cropped to 390 px loses either the page or the bar. */
const onPhone = (id, crop) => ({ r11: `voice-control/${id}-phone`, size: [780, 1688], crop, mcrop: crop });
const pic = (id, crop, mcrop, alt, size = FULL) => ({ r11: id.includes('/') ? id : `voice-control/${id}`, size, crop, mcrop, alt });

/* ── Hero: the Voice bar with your sentence and its steps, over your own mail app; Send waits for you ───────────────────────────────────── */
const ASKED = 'Tell Nora her order ships on Thursday. I’ll read it before it goes.';
const TO = 'Nora Weiss';
const SUBJECT = 'Your order ships Thursday';
const BODY = 'Hi Nora,\n\nGood news: your order leaves us this Thursday. I’ll send you the tracking link as soon as I have it.\n\nMaya';
/** How much of the message is written in the still (and before the script runs). */
const STILL_AT = BODY.indexOf(' this Thursday');
const STEPS = ['To', 'Subject', 'Message', 'Send'];
const POINTER = '<svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true"><path d="M2 1.6 15.6 9.3 9.4 10.9 6.3 16.6z" fill="var(--vc-me)" stroke="var(--aui-bg)" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const written = (n) => `<span data-vc-typed>${BODY.slice(0, n)}</span><i class="vc-caret" data-vc-caret></i><span class="vc-rest" data-vc-rest aria-hidden="true">${BODY.slice(n)}</span>`;

const heroHTML = () => `<div class="vc" data-vc data-state="work">
    <div class="aui vc-bar">
      <p class="vc-ask"><canvas data-dot-icon="voice" data-size="24" aria-hidden="true"></canvas><b>“${ASKED}”</b></p>
      <div class="vc-now">
        <div class="vc-pane" data-vc-pane="work">
          <ol class="vc-steps" aria-label="What Happier is doing">${STEPS.map((s, i) => `<li data-vc-step="${i}" data-s="${i < 2 ? 'done' : i === 2 ? 'on' : ''}"><i>${auiIcon('check', 12)}</i>${s}${i === 3 ? '<small>&nbsp;asks you</small>' : ''}</li>`).join('')}</ol>
          <button type="button" class="vc-b" data-vc-pause>Pause</button>
        </div>
        <div class="vc-pane" data-vc-pane="ask"><p><b>Ready to send</b><small>Say “send it”, or tap.</small></p><span class="vc-acts"><button type="button" class="vc-b" data-vc-do="keep">Not yet</button><button type="button" class="vc-b vc-b--on" data-vc-do="send">Send</button></span></div>
        <div class="vc-pane" data-vc-pane="end"><p tabindex="-1" data-vc-end><b>Sent to Nora</b><small>It waited for your yes.</small></p><button type="button" class="vc-b" data-vc-again>Play again</button></div>
      </div>
    </div>
    <div class="aui vc-win" data-vc-win role="group" aria-label="Your mail app, with Happier writing the message">
      <p class="vc-top"><span class="vc-dots" aria-hidden="true"><i></i><i></i><i></i></span><b>New message</b><span class="vc-send" data-vc-at="send">Send</span></p>
      <p class="vc-f"><small>To</small><span data-vc-at="to"><b class="vc-chip" data-vc-to>${TO}</b></span></p>
      <p class="vc-f"><small>Subject</small><span data-vc-at="subject" data-vc-subject>${SUBJECT}</span></p>
      <p class="vc-body" data-vc-at="body">${written(STILL_AT)}</p>
      <span class="vc-me" data-vc-me aria-hidden="true">${POINTER}<em><span>Happier</span><span>Waiting for you</span></em></span>
    </div>
  </div>`;

const END = { send: ['Sent to Nora', 'It waited for your yes.'], keep: ['Not sent', 'The draft stays open in Mail.'] };

function mountHero(stage) {
  const root = stage.querySelector('[data-vc]');
  if (!root) return;
  const q = (s) => root.querySelector(s);
  const paint = () => root.querySelectorAll('canvas[data-dot-icon]').forEach((c) => paintDotIcon(c, DOT_ICONS[c.dataset.dotIcon], { size: +c.dataset.size, theme: theme(), pitch: 1.8, depth: 0.9, accent: 0.5 }));
  paint();
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const win = q('[data-vc-win]');
  const me = q('[data-vc-me]');
  const typed = q('[data-vc-typed]');
  const rest = q('[data-vc-rest]');
  const subject = q('[data-vc-subject]');
  const pause = q('[data-vc-pause]');
  const end = q('[data-vc-end]');
  let run = 0;
  let held = false;
  let at = null;

  const sleep = async (ms, my) => {
    await new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
    while (my === run && (held || document.hidden)) await new Promise((r) => setTimeout(r, 120));
    return my === run;
  };
  const state = (s) => {
    root.dataset.state = s;
    root.querySelectorAll('[data-vc-pane]').forEach((p) => { p.inert = p.dataset.vcPane !== s; });
  };
  const step = (n) => root.querySelectorAll('[data-vc-step]').forEach((li, i) => { li.dataset.s = i < n ? 'done' : i === n ? 'on' : ''; });
  const write = (n) => {
    typed.textContent = BODY.slice(0, n);
    rest.textContent = BODY.slice(n);
  };
  /** Where the pointer's tip goes for each stop: in the middle of a field's words, at the caret, on the Send button. */
  const place = (where, glide = true) => {
    at = where;
    const o = win.getBoundingClientRect();
    const b = (where === 'body' ? q('[data-vc-caret]') : q(`[data-vc-at="${where}"]`)).getBoundingClientRect();
    const x = where === 'body' ? b.left + 10 : where === 'send' ? b.left + b.width * 0.55 : b.left + Math.min(b.width * 0.5, 92);
    const y = where === 'body' ? b.bottom - 2 : b.top + b.height * 0.58;
    if (!glide) me.style.transition = 'none';
    me.style.left = '0';
    me.style.top = '0';
    me.style.transform = `translate(${x - o.left}px, ${y - o.top}px)`;
    if (!glide) { me.getBoundingClientRect(); me.style.transition = ''; }
  };
  const type = async (from, my) => {
    for (let n = from; n <= BODY.length; n += 2) {
      write(Math.min(n, BODY.length));
      place('body', false);
      if (!(await sleep(24, my))) return false;
    }
    write(BODY.length);
    return true;
  };
  const arrive = async (my) => {
    place('send');
    step(3);
    if (!(await sleep(620, my))) return;
    state('ask');
  };
  const finish = async (my) => {
    if (!(await type(typed.textContent.length, my))) return;
    if (await sleep(300, my)) await arrive(my);
  };
  const replay = async () => {
    const my = (run += 1);
    held = false;
    pause.textContent = 'Pause';
    if (reduced()) { settle(); return; }
    root.dataset.blank = 'to subject';
    subject.textContent = '';
    write(0);
    step(0);
    state('work');
    pause.focus({ preventScroll: true });
    if (!(await sleep(500, my))) return;
    place('to');
    if (!(await sleep(620, my))) return;
    root.dataset.blank = 'subject';
    step(1);
    if (!(await sleep(260, my))) return;
    place('subject');
    if (!(await sleep(480, my))) return;
    for (let n = 2; n <= SUBJECT.length + 1; n += 2) {
      subject.textContent = SUBJECT.slice(0, n);
      if (!(await sleep(24, my))) return;
    }
    root.dataset.blank = '';
    step(2);
    place('body');
    if (!(await sleep(480, my))) return;
    await finish(my);
  };
  const settle = () => {
    root.dataset.blank = '';
    subject.textContent = SUBJECT;
    write(BODY.length);
    step(3);
    place('send', false);
    state('ask');
  };

  pause.addEventListener('click', () => {
    held = !held;
    pause.textContent = held ? 'Go on' : 'Pause';
    root.toggleAttribute('data-held', held);
  });
  root.querySelectorAll('[data-vc-do]').forEach((b) => b.addEventListener('click', () => {
    const [t, s] = END[b.dataset.vcDo];
    end.innerHTML = `<b>${t}</b><small>${s}</small>`;
    root.dataset.end = b.dataset.vcDo;
    state('end');
    end.focus({ preventScroll: true });
  }));
  q('[data-vc-again]').addEventListener('click', replay);
  new ResizeObserver(() => { if (at) place(at, false); }).observe(win);
  state('work');
  if (reduced()) { settle(); return; }
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    const my = (run += 1);
    sleep(1400, my).then((ok) => ok && finish(my));
  }, { threshold: 0.35 });
  io.observe(root);
}

/* ── In Happier (#in-happier): the step you have open, changed because you said so ──────────────────────────────────────
   The Workflow editor with a step selected, drawn from the Flow editor capture (media/workflows/flow-F2-edit). */
const node = (g, title, sub, on) => `<li class="vsa__node"${on ? ' data-on' : ''}>${auiMark(g, 16)}<span><b>${title}</b><small>${sub}</small></span></li>`;
const editorHTML = () => `<figure class="aui aui--split vsa__win" role="img" aria-label="The Workflow editor: you said “Make this review stricter about security”, and Happier rewrote the prompt of the selected step, with Undo beside it.">
    <div class="aui__main vsa__main">
      ${auiHead({ mark: 'workflow', title: 'Prepare a release', sub: 'Checks, fixes, reviews' })}
      <ol class="vsa__flow">${node('claude', 'Check the build', 'Claude')}${node('claude', 'Fix the failures', 'Claude')}${node('codex', 'Review the changes', 'Codex', true)}</ol>
    </div>
    <div class="aui__side vsa__side">
      <p class="vsa__h">Review the changes</p>
      <p class="vsa__lbl">Prompt</p>
      <div class="vsa__prompt"><p><del>Review the changes and leave comments.</del> Review only the files this branch changed. Flag security issues, data loss and missing tests.</p></div>
      <p class="vsa__edit">${auiIcon('pencil', 14)}<span>Changed by Voice</span><b>Undo</b></p>
    </div>
    <p class="vsa__said"><canvas data-dot-icon="voice" data-size="22" aria-hidden="true"></canvas><span>“Make this review stricter about security.”</span></p>
  </figure>`;

const STEPS_ALT = 'Happier writes an email in Mail. Its pointer is in the message, with To and Subject done, Body in progress and Review before sending next.';
const PAUSED_ALT = 'Paused after filling the subject. Email not sent. Discard, Change recipient or Continue.';
const TAKEN_ALT = 'You have control of the Settings window on the Linux Desktop. Happier watches and waits, with Hand back at the top.';
const SEND_ALT = 'Ready to send to Nora Weiss, Payout of 15 December: Cancel, Edit or Send.';

export default {
  docs: 'https://docs.happier.dev/voice',

  hero: {
    layout: 'center',
    title: 'Say it. Watch it&nbsp;happen.',
    lede: 'Happier works in your apps while you talk. It clicks, types and shows you where to look, on the model you choose, and asks before anything is sent.',
    stage: heroHTML(),
    mount: mountHero,
    cap: 'You said one sentence. Send still waits for you.',
    disc: '0.5,0.12,1.15',
  },

  sections: [
    {
      type: 'spotlights',
      id: 'show-me',
      label: 'Show me how',
      items: [
        {
          id: 'marks',
          flip: false,
          eyebrow: '“Show me how”',
          title: 'It points at the answer, right where you’re stuck',
          text: 'Ask how to do something and Happier draws on the app in front of you: a ring around the button, an arrow, a number for each step. Follow along yourself, or choose Do it for me.',
          points: [
            '<span><b>In whatever you have open</b>. A photo editor, an admin page, the settings on another computer.</span>',
            '<span><b>You can draw too</b>. Circle the part you mean and ask “why is this red?”</span>',
            '<span><b>Blur what’s private</b> before Happier sees the picture.</span>',
          ],
          link: { href: '/use-cases/voice-guides-you', label: 'Follow one from “why is this red?” to fixed →' },
          pic: pic('voice/see-answer', [1050, 320, 1790, 1120], [1680, 620, 1160, 820], 'A payouts page. You circled a failed payout and asked “Why is this part red?”. Happier ringed Verify account, numbered it, and explains the account isn’t verified yet, with Got it and Do it for me.'),
        },
        {
          id: 'anywhere',
          flip: true,
          eyebrow: 'From any app',
          title: 'Hold a key, say it, let&nbsp;go',
          text: 'A small bar opens over what you’re doing, so you never have to leave it. On your phone, hold the Voice button. You can also go hands-free, or type.',
          points: ['<span><b>Quiet when you want it</b>. Happier can show the result instead of reading it out.</span>'],
          pic: pic('listen', [620, 110, 2040, 1190], [660, 200, 1300, 900], 'Safari with the Voice bar over it, hearing “Why did last night’s payout fail” while it views the window.'),
        },
      ],
    },

    {
      type: 'spotlights',
      id: 'in-happier',
      label: 'Inside Happier',
      items: [
        {
          id: 'takes-you-there',
          flip: false,
          eyebrow: 'Inside Happier',
          title: 'It already knows what you’re looking at',
          text: 'Ask “where do I change this?” and Happier opens the right page and rings the setting. Ask about the failed run in front of you and it knows which one you mean. There’s nothing to share first.',
          points: [
            '<span><b><a href="/features/sessions#side-chat">Side Chat</a> sees the page too</b>. Keep it open beside your work and type instead of talking.</span>',
            '<span><b>You decide if it may look</b>. Set it to off, only when you ask, or automatic.</span>',
          ],
          pic: pic('highlight', [1020, 90, 1540, 1690], [1040, 240, 1460, 1000], 'You asked “Where do I change the default agent?”. Happier opened Settings, Agents, ringed Default agent with a short note, and offers Back to where I was.'),
        },
        {
          id: 'changes-it',
          flip: true,
          title: 'Say the change, and it’s made',
          text: 'Have it tighten a workflow step, reword a layer in Design, edit an Artifact or move a scheduled post. It changes what you have open, by the same approval rules as always, and Undo is right there.',
          points: ['<span><b>It stays on your task</b>. Start from a session and it keeps talking about that one while you look around.</span>'],
          pic: { html: editorHTML(), ar: 1.35, w: 640 },
        },
      ],
    },

    {
      type: 'walk',
      id: 'in-charge',
      eyebrow: 'You’re in charge',
      title: 'It sees what you show it, and stops when you say&nbsp;so',
      lede: 'Nothing is shared until you share it. While Happier works, one word or one move of the mouse is enough.',
      beats: [
        {
          station: 'Choose',
          icon: 'browser',
          title: 'One tab, one window or the whole screen',
          text: 'Pick what Happier gets. With See it can only look. With See and use it can click and type there, and nowhere else.',
          pic: pic('voice/see-picker', [820, 110, 1400, 1060], [1050, 240, 900, 880], 'Show Happier: a browser tab, a window or the whole display, with See or See and use, then Share this tab.'),
        },
        {
          station: 'Follow',
          icon: 'pointer',
          title: 'See every step as it happens',
          text: 'Happier’s pointer carries its name, and the steps tick off below. Go at a pace you can follow, or let it run.',
          pic: { ...pic('steps', [620, 90, 2240, 1690], undefined, STEPS_ALT), narrow: { ...onPhone('steps', [16, 410, 748, 910]), alt: STEPS_ALT } },
        },
        {
          station: 'Change it',
          icon: 'voice',
          title: '“Wait, not Nora. Send it to Anton.”',
          text: 'Start talking and it stops where it is. It tells you what’s done and what isn’t, and carries on with the change.',
          pic: { ...pic('paused', [620, 90, 2240, 1690], undefined, PAUSED_ALT), narrow: { ...onPhone('paused', [20, 960, 740, 684]), alt: PAUSED_ALT } },
        },
        {
          station: 'Take over',
          icon: 'machines',
          title: 'Move the mouse, and it’s yours',
          text: 'Happier lets go as soon as you step in. Do the part you’d rather do yourself, then choose Hand back.',
          pic: { ...pic('taken', [620, 90, 2240, 1690], undefined, TAKEN_ALT), narrow: { ...onPhone('taken', [16, 180, 748, 850]), alt: TAKEN_ALT } },
        },
        {
          station: 'Say yes',
          icon: 'lock',
          title: 'Sending, buying and deleting wait for you',
          text: 'Happier shows who it goes to and what it says. Say “send it”, edit it, or leave it as a draft.',
          pic: { ...pic('voice/use-send', [620, 90, 2240, 1690], undefined, SEND_ALT), narrow: { ...onPhone('send', [20, 1200, 740, 440]), alt: SEND_ALT } },
        },
      ],
    },

    {
      type: 'spotlights',
      id: 'away',
      label: 'From your phone, and while you look away',
      items: [
        {
          id: 'phone',
          flip: true,
          eyebrow: 'From your phone',
          title: 'You’re out. Your computer’s at&nbsp;home.',
          text: 'Talk to your phone, and Happier does it on your Mac, Windows or Linux computer. Watch the window live, draw on it with your finger, and give the last yes from wherever you are.',
          points: ['<span><b>No ports to open</b>. The live picture is encrypted between your computer and your phone.</span>'],
          link: { href: '/features/computer-use#phone-control', label: 'Take the controls from your phone →' },
          pic: pic('phone', [16, 172, 748, 1276], undefined, 'On a phone: Happier is controlling Settings on a Linux Desktop, choosing Import from file, with the steps Network, WireGuard and Remove old profile below.', [780, 1688]),
        },
        {
          id: 'watch',
          flip: false,
          eyebrow: 'While you look away',
          title: '“Tell me when this changes”',
          text: 'Draw a box around a release, a queue or a price, or name a session. Share a Browser tab and ask Happier to read out a new value when text on the page changes.',
          points: ['<span><b>Only when you ask</b>. Nothing starts watching by itself, and it ends with the call.</span>', '<span><b>Once, or until you stop it</b>. Happier reports once and stops watching by default. Say “keep telling me” to hear about every change.</span>'],
          pic: pic('watch', [780, 220, 1960, 1560], [1160, 340, 1540, 760], 'A deploys page with a red box around Production, step 3 of 4. Happier says: Watching this area. You’ll hear as soon as it changes.'),
        },
      ],
    },

    {
      type: 'tabs',
      id: 'your-model',
      eyebrow: 'Your model, your account',
      title: 'Ready to use, on your subscription, or fully&nbsp;local',
      lede: 'You choose who hears you, who thinks and who speaks, and you can switch any time. To see your screen, it needs a model that reads images.',
      railLabel: 'Who runs voice control',
      items: [
        {
          id: 'happier-voice',
          label: 'Happier Voice',
          icon: 'voice',
          title: 'Press the key and talk',
          text: 'Happier runs all of it for you, with no key to paste and no other account to make. It’s included in <a href="/plans">Pro and paid Team plans</a>.',
          points: ['It stops when your minutes are used up, so there’s no surprise bill.'],
          pic: pic('set-hosted', [1080, 540, 1420, 760], [1080, 640, 1000, 640], 'Voice settings with Happier Voice chosen: run by Happier, nothing to set up, with a voice and a language.', [2880, 2200]),
        },
        {
          id: 'your-account',
          label: 'What you already pay for',
          icon: 'key',
          title: 'Bring your own agent or key',
          text: 'Let Claude Code, Codex or another agent do the thinking on the subscription you have. Or connect OpenAI Realtime, ElevenLabs or xAI with your own key.',
          points: ['It uses no Happier Voice minutes, and works on every plan.', 'Your keys stay encrypted, in <a href="/features/secrets">Saved Secrets</a>.'],
          marks: [{ mark: 'claude', label: 'Claude Code' }, { mark: 'codex', label: 'Codex' }, { mark: 'openai', label: 'OpenAI' }, { mark: 'grok', label: 'xAI' }],
          pic: pic('set-account', [1080, 540, 1420, 920], [1080, 960, 1420, 640], 'Voice settings with your own provider account: OpenAI Realtime, the Work account, its model and its voice.', [2880, 2200]),
        },
        {
          id: 'local',
          label: 'Your own computer',
          icon: 'machines',
          title: 'Keep all of it at home',
          text: 'Speech runs on your computer, and so does the model, through Ollama or LM Studio. What you say, what’s on your screen and the answers never leave your machines.',
          points: ['Pick a local model that reads images, and one your computer can run.', '<a href="/features/providers">See the local models Happier finds for you</a>.'],
          pic: pic('set-local', [1080, 540, 1420, 1470], [1080, 760, 1420, 760], 'Local Voice in settings: Parakeet hears, Qwen3-VL thinks through Ollama on the MacBook Pro, Kokoro speaks. 100% on-device.', [2880, 2200]),
        },
      ],
    },

    {
      type: 'benefits',
      id: 'and-then',
      title: 'And when it takes more than a few clicks',
      items: [
        { icon: 'sessions', href: '/features/sessions', title: 'Hand it to a coding agent', text: 'Say “have Codex fix this”, and it goes to the session you name, with the picture if you want it there.' },
        { icon: 'capture', href: '/features/computer-use#recording', title: 'Record what goes wrong', text: 'Record the window you’re sharing and send the clip along with your question.' },
        { icon: 'bell', href: '/features/voice#brief-me', title: 'Ask what needs you', text: 'Hear which sessions are waiting, answer them out loud, and get back to what you were doing.' },
      ],
    },

    {
      type: 'faq',
      id: 'faq',
      title: 'Questions about voice control',
      items: [
        ['Which computers does it work on?', 'Mac, Windows and Linux, with the Happier desktop app. From an iPhone, iPad or Android device you can use it on any of those computers. On Linux with Wayland, what Happier may see and click depends on your desktop.'],
        ['Do I need a Pro plan?', 'No. With your own agents, your own keys or local models, voice control works on every plan. Pro and paid Team plans include <a href="/plans">Happier Voice</a>, so there’s nothing to set up.'],
        ['Can it run without the internet?', 'Yes. Put the speech models and a model that reads images on your own computer, and <a href="/features/self-hosting">host your Home</a> on your own network. Whatever you ask it to do online still needs a connection, of course.'],
        ['What does it see, and what is kept?', 'It sees the tab, window or screen you share, while you share it. Pictures and drawings are kept if you attach them. In a Local Voice call to a session that accepts pictures, the picture is a session attachment. What you said and what it did stay in your Voice history, which you can clear.\nWith Happier Voice, your words and the shared picture are processed outside end-to-end encryption to answer you. With your own key they go to that provider. For session attachments, the selected coding agent handles the picture. Standalone Local Voice can send the shared view with each question to the picture-capable model named when you share. When you have to enter a password, the microphone and the picture pause.'],
        ['Can it get something wrong?', 'Yes. It looks again after each step and tells you when it isn’t sure something worked, but keep an eye on it for things that matter. You can also leave it on See only, so it can show you but never click.'],
        ['How is this different from ChatGPT’s Skydive?', 'As of 25 December 2026, Skydive works in the ChatGPT desktop app on Mac and Windows, with your ChatGPT plan. Happier works with the agent, model and account you choose, local ones included, and from your phone too.'],
        ['Can it hand work to a coding agent?', 'Yes. Name the session, or let it start one, and the work carries on there after you hang up. <a href="/features/voice">Voice can also check on, message and answer for your sessions</a>.'],
        ['Is it open source?', 'Voice conversations are part of the MIT-licensed app. The part that sees and works on your screen has public source under the Functional Source License, and each version becomes MIT after two years.'],
      ],
    },
  ],

  close: {
    guide: 'https://docs.happier.dev/voice',
    title: 'What would you rather say than&nbsp;click?',
    text: 'Join the 0.3 Alpha, share one window and ask.',
  },
};
