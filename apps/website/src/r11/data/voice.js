// Round 11 · Voice. Copy: locked Neon Copy Sheet r11/copy/voice.md VERBATIM.
// Composition: hero (desktop with the Voice Island) → talk, show, let it do it (#talk-show-do) → the voice agent across
// sessions (#voice-agent) → Dictation vs a Voice conversation (#two-ways) → the engines wall and the three ways to run them
// (#ecosystem, #pipeline) → #across-sessions → 4 spotlights (#steering, #brief-me, #transcripts, #setup-recovery) → daily
// controls (#voice-tools) → #everything-else → #under-the-hood → FAQ → close.
// Seeing and using the screen belongs to /features/voice-control: this page opens the door and links.
import { paintDotIcon, DOT_ICONS } from '../engines/doticon.js';
import { theme, reduced } from '../engines/runtime.ts';
import { head as auiHead, icon as auiIcon, mark as auiMark, you as auiYou, say as auiSay, spin as auiSpin } from '../engines/aui.js';
import { paintMarks } from '../engines/marks-r11.js';
import { reserveHTML } from '../engines/reserve.js';

// Existing clean 2x lab & real assets (zero leeroy, zero purple new badges)
const ISLAND = { lab: 'voice/island', size: [2880, 1880] };
const BRIEF_ME = { lab: 'voice/brief-me', size: [2882, 1880] };
const TRANSCRIPT = { lab: 'voice/transcript', size: [2880, 1880] };
const NEEDS_YOU = { lab: 'voice/needs-you', size: [2882, 1880] };
const REAL_HERO = { real: 'voice.hero', crop: 'win' };

// Promoted 2x WebP dark & light visuals in r11/media/voice/
const SETUP_TRYIT = { r11: 'voice/setup-tryit', size: [1440, 940] };
const SETTINGS_DICTATION = { r11: 'voice/settings-dictation', size: [2880, 2360] };
const CONTINUE_PHONE = { r11: 'voice/continue-phone', size: [1440, 940] };
const SETTINGS_PIPELINE = { r11: 'voice/settings-pipeline', size: [2880, 4440] };
const SETTINGS_PRIVACY = { r11: 'voice/settings-privacy', size: [2880, 4360] };

// Clean crops keeping zero left-rail PII ("leero...") and zero purple "new" pills in frame
const CROP_HERO_ISLAND = [680, 96, 2172, 1744];
const CROP_HERO_ISLAND_NARROW = [2130, 180, 710, 690];
const CROP_SPOT_ISLAND = [2160, 210, 600, 620];
const CROP_RANGE_TALK = [1010, 130, 1240, 930];
const CROP_BRIEF_ME = [990, 110, 1560, 1340];
const CROP_TRANSCRIPT = [990, 180, 1460, 1110];
const CROP_NEEDS_YOU = [2110, 155, 690, 660];
const CROP_SETUP_TRYIT = [680, 214, 520, 600];
const CROP_DICTATION = [900, 130, 1740, 1720];
const CROP_CONTINUE_PHONE = [350, 0, 1060, 920];
const CROP_PIPELINE = [900, 130, 1740, 1460];
const CROP_PRIVACY = [900, 130, 1740, 1860];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const dotIcon = (name, size) => `<canvas data-dot-icon="${name}" data-size="${size}" aria-hidden="true"></canvas>`;
const dotMark = (id, size) => `<canvas data-mark="${id}" data-size="${size}" aria-hidden="true"></canvas>`;
const paintAll = (root) => {
  paintMarks(root, theme());
  root.querySelectorAll('canvas[data-dot-icon]').forEach((c) => {
    const size = +c.dataset.size;
    paintDotIcon(c, DOT_ICONS[c.dataset.dotIcon], { size, theme: theme(), pitch: size < 40 ? 1.8 : 2.4, depth: 0.9, accent: 0.5 });
  });
};

/* ── Voice engines (#pipeline): three equal ways to run the voice engine ──────────────────────────────────────────────
   Owner framing 12-02: the feature is talking to Happier; Happier Voice, your own Hear/Think/Speak pipeline and realtime
   providers you bring are three equal engines, and all three steer the same sessions and run the same Actions. One stage
   card per engine shows who runs Hear, Think and Speak (one merged stage when one service runs the whole loop); the Voice
   window beside it stays the same on every engine, which is the point. Happier Voice never names what runs it. */
const ENGINES = [
  {
    id: 'happier',
    tab: 'Happier Voice',
    idea: 'Happier runs it for you, with no setup and no keys.',
    icon: 'voice',
    title: 'Happier Voice',
    route: 'Run by Happier',
    stages: [
      {
        stage: 'Hear → Think → Speak',
        text: 'Happier Cloud runs the voice engine for you. There is nothing to install, no provider account to create, and no key to paste. Included with Pro and paid Team plans, with remaining minutes tracked in Plans and prepaid packs when you want extra time.',
        chips: [{ icon: 'check', label: 'Nothing to install' }, { icon: 'key', label: 'No keys' }, { icon: 'clock', label: 'Included in Pro & Team' }],
      },
    ],
    note: 'Happier Voice processes audio in transit rather than end-to-end encryption, and Happier does not log your transcripts or tool results. Metered features stop at your limit; you are never billed past your plan.',
  },
  {
    id: 'pipeline',
    tab: 'Your own pipeline',
    idea: 'Run on your own models, coding agents, and speech hardware, or bring your own keys.',
    icon: 'cube',
    title: 'Your own pipeline',
    route: 'Your device or your keys',
    stages: [
      {
        stage: 'Hear',
        text: 'On-device transcription, or a speech service with your key',
        chips: [{ icon: 'cube', label: 'On-device' }, { icon: 'key', label: 'Your key' }],
      },
      {
        stage: 'Think',
        text: 'A local model, your connected OpenAI or Anthropic account, or your coding session',
        chips: [{ icon: 'machines', label: 'Local model' }, { mark: 'openai', label: 'OpenAI' }, { mark: 'anthropic', label: 'Anthropic' }, { icon: 'sessions', label: 'Your session' }],
      },
      {
        stage: 'Speak',
        text: 'On-device neural voices, or a speech service with your key',
        chips: [{ icon: 'cube', label: 'On-device' }, { icon: 'key', label: 'Your key' }],
      },
    ],
    note: 'When Hear, Think, and Speak all run on your own hardware, audio and reasoning stay local; a remote coding session or cloud model still uses its own connection.',
  },
  {
    id: 'realtime',
    tab: 'Realtime providers',
    idea: 'OpenAI Realtime, ElevenLabs, xAI or Codex Live, with your key.',
    icon: 'rocket',
    title: 'Realtime providers you bring',
    route: 'Your account or key',
    stages: [
      {
        stage: 'Hear → Think → Speak',
        text: 'One realtime provider runs the whole speech-to-speech loop on your own account. Audio flows straight between your device and the provider you choose.',
        chips: [{ mark: 'openai', label: 'OpenAI Realtime' }, { icon: 'voice', label: 'ElevenLabs' }, { mark: 'grok', label: 'xAI' }, { mark: 'codex', label: 'Codex Live' }],
      },
    ],
    note: 'Your key stays an encrypted Saved Secret. Audio flows straight between your device and the provider you choose.',
  },
];
const ENGINE_START = 1;

/* Every engine's card is in the page from the first paint; the cards share one grid cell, so the stage keeps the height of
   the tallest and nothing below moves when you switch. The inactive ones are hidden and inert. */
const engineCard = (e, i) => {
  const n = e.stages.length;
  const on = i === ENGINE_START;
  return `<div class="vpipe__card" id="vpipe-p-${e.id}" role="tabpanel" aria-labelledby="vpipe-t-${e.id}" data-vp-panel${on ? '' : ' data-off inert'}>
      <div class="vpipe__bar">
        <span class="vpipe__bar-l">${dotIcon(e.icon, 20)}<b>${esc(e.title)}</b></span>
        <span class="vpipe__route">${esc(e.route)}</span>
      </div>
      <div class="vpipe__flow${n === 1 ? ' vpipe__flow--one' : ''}">${e.stages.map((s, idx) => `
        <div class="vpipe__node">
          <div class="vpipe__node-h">
            <span class="vpipe__step">${esc(s.stage)}</span>
            ${idx < n - 1 ? '<span class="vpipe__arrow" aria-hidden="true">→</span>' : ''}
          </div>
          <p class="vpipe__node-t">${esc(s.text)}</p>
          <div class="vpipe__marks">${s.chips.map((c) => `<span class="vpipe__chip">${c.mark ? dotMark(c.mark, 14) : dotIcon(c.icon, 14)}${esc(c.label)}</span>`).join('')}</div>
        </div>`).join('')}
      </div>
      <div class="vpipe__privacy">
        <span class="vpipe__privacy-l">${dotIcon('lock', 18)}<p class="vpipe__privacy-t">${esc(e.note)}</p></span>
      </div>
    </div>`;
};

const pipelineHTML = () => `<div class="vpipe" data-vpipe>
  <div class="vpipe__rail" role="tablist" aria-label="Ways to run the voice engine">${ENGINES.map((e, i) => `
    <button type="button" class="vpipe__btn" role="tab" id="vpipe-t-${e.id}" aria-controls="vpipe-p-${e.id}" aria-selected="${i === ENGINE_START}" tabindex="${i === ENGINE_START ? 0 : -1}" data-vp="${i}">
      <span class="vpipe__btn-h">${dotIcon(e.icon, 20)}<b>${esc(e.tab)}</b><i class="vpipe__radio" aria-hidden="true"></i></span>
      <span class="vpipe__btn-i">${esc(e.idea)}</span>
    </button>`).join('')}
  </div>
  <div class="ed-plate vpipe__stage" data-palette="lagoon" data-disc="0.5,0.2,1.05"><canvas class="art" aria-hidden="true"></canvas>
    <div class="vpipe__grid">
      <div class="vpipe__cards">${ENGINES.map(engineCard).join('')}</div>
      <figure class="aui vpipe__win" aria-label="The same Voice conversation on every engine">
        ${auiHead({ mark: null, title: 'Voice', sub: `All your sessions · ${ENGINES[ENGINE_START].tab}`, pill: { tone: 'ok', text: 'Listening' } })}
        <div class="aui-feed vpipe__feed"><div class="aui-feed__in">
          ${auiYou('Brief me.', 'Spoken')}
          ${auiSay('Review #2481 wants to run the end-to-end tests on Studio. Should I allow it?')}
          ${auiYou('Yes, allow it.', 'Spoken')}
          <div class="aui-tools" data-state="done"><p class="aui-tools__h">${auiIcon('layers', 15)}<b>Actions</b><span>· 1</span></p><ol><li class="aui-tool"><span class="aui-tool__row">${auiIcon('check', 15)}<b>Allow yarn test:e2e</b><span class="aui-tool__d">Review #2481</span>${auiIcon('circleCheck', 15)}</span></li></ol></div>
          ${auiSay('Allowed. Review #2481 is running the end-to-end tests.')}
        </div></div>
      </figure>
    </div>
  </div>
  <p class="ed-cap vpipe__all">${dotIcon('sessions', 18)}<span>All three work with your coding sessions and Happier Actions; approval and history controls follow each engine’s capabilities.</span></p>
  <p class="vag__more vpipe__plans">${moreLink('/plans', 'See Happier Cloud plans')}<span>Export or self-host anytime.</span></p>
</div>`;

function mountPipeline(sec) {
  const root = sec.querySelector('[data-vpipe]');
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = [...root.querySelectorAll('[data-vp-panel]')];
  const sub = root.querySelector('.vpipe__win .aui-head__t small');
  const headMark = root.querySelector('.vpipe__win .aui-head__mark');
  if (headMark) headMark.innerHTML = vmark(18);
  let cur = ENGINE_START;

  const select = (i, focus = false) => {
    cur = (i + tabs.length) % tabs.length;
    tabs.forEach((t, k) => {
      t.setAttribute('aria-selected', String(k === cur));
      t.tabIndex = k === cur ? 0 : -1;
    });
    panels.forEach((p, k) => {
      p.toggleAttribute('data-off', k !== cur);
      p.inert = k !== cur;
    });
    if (sub) sub.textContent = `All your sessions · ${ENGINES[cur].tab}`;
    if (focus) tabs[cur].focus({ preventScroll: true });
  };

  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(i));
    t.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1, Home: -cur, End: tabs.length - 1 - cur }[e.key];
      if (d === undefined) return;
      e.preventDefault();
      select(cur + d, true);
    });
  });

  // Repaint dot icons & marks if the user toggles light/dark theme.
  paintAll(root);
  new MutationObserver(() => paintAll(root)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  select(cur);
}

/* ── Two ways to talk (#two-ways): Dictation in the composer vs a two-way Voice conversation ─────────────────────────────
   Drawn from the real composer (apps/ui composer: the Dictation mic sits in the input, the Voice mark beside Send) and the
   live Voice presence (Island: Voice mark, state word and time, a line of what is being said, Mute and End). Dictation puts
   editable text in the draft and never sends; a conversation answers out loud and writes its turns into the session. */
const MIC =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
const END =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 13.5c4.7-4 12.3-4 17 0l-1.8 2.6-3.6-1.3v-2.4a10 10 0 0 0-6.2 0v2.4l-3.6 1.3z"/></svg>';
const vmark = (size) => `<span class="vtw__mark" style="--vm:${size}px" aria-hidden="true">${dotIcon('voice', size)}</span>`;

const DICTATE_WORDS =
  'The settings modal still flickers on the narrow layout. Check the resize test at 390 pixels before you commit.'.split(' ');
// The conversation stays on this session's own work (the settings modal), so it does not repeat the Relay retry call
// that the hero and #voice-agent show.
const TALK_SESSION = 'Fix settings modal remount';
const TALK = [
  { k: 'you', state: 'Listening', line: 'Did the resize test pass on the narrow layout?' },
  { k: 'work', state: 'Working', line: `Checking ${TALK_SESSION}` },
  { k: 'say', state: 'Speaking', line: 'It passes at 390 and 1440 pixels. The modal is keyed by route now, so resizing keeps its state. Want a pull request?' },
  { k: 'you2', state: 'Listening', line: 'Yes, once the full suite passes.' },
  { k: 'sent', state: 'Speaking', line: 'Done. It opens a pull request when the full suite passes.' },
];
// Every line the note can show. The note keeps the height of the longest, so nothing below it moves on a mode switch,
// a replay or on arrival.
const NOTE = {
  dictate: 'Tap the microphone in the composer and speak. Your words appear in the draft as you talk.',
  dictated: 'The text is in your draft. Fix a word, add a file, then press Send when you are ready. Nothing was sent.',
  talk: 'Tap the Voice mark beside Send and just talk. Voice answers out loud and can act on your sessions.',
  listening: 'Voice is listening. The dot moves only when your microphone hears you.',
  asking: 'Voice asks the session for its status instead of guessing.',
  speaking: 'The answer is spoken aloud. Start talking any time to interrupt it.',
  kept: 'Spoken turns stay in the session or Voice History. Mute pauses your microphone; End finishes the call.',
  muted: 'Muted. Voice keeps the call open but stops listening until you unmute.',
  unmuted: 'Listening again.',
  ended: 'Call ended. Work Voice already started keeps running, and the transcript stays in the session.',
};
const VTW_BASE = () => `${auiYou('The settings modal flickers when the window resizes. Find out why and fix it.')}${auiSay('It remounts because the modal key includes the window width. I keyed it by route and added a resize test.')}`;
const vtwFacts = (m) => VTW_COPY[m].facts.map((f) => `<li>${auiIcon('check', 13)}<span>${f}</span></li>`).join('');

const twoWaysHTML = () => `<div class="vtw" data-vtw data-mode="dictate">
  <div class="tm__top" data-quiet>
    <div class="seg" role="radiogroup" aria-label="Choose how to talk">
      <button type="button" role="radio" aria-checked="true" tabindex="0" data-vtw-mode="dictate">${MIC}<span>Dictation</span></button>
      <button type="button" role="radio" aria-checked="false" tabindex="-1" data-vtw-mode="talk">${vmark(16)}<span>Voice conversation</span></button>
    </div>
    <button type="button" class="ed-bars__replay" data-vtw-replay><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.6h4.6"/></svg><span>Replay</span></button>
  </div>
  <div class="ed-plate vtw__stage" data-palette="lagoon" data-disc="0.5,0.2,1.05"><canvas class="art" aria-hidden="true"></canvas>
    <figure class="aui vtw__win" aria-label="A Happier session with its composer and live Voice controls">
      ${auiHead({ mark: 'm:claude', title: 'Fix settings modal remount', sub: 'happier · MacBook Pro', pill: { tone: 'work', text: 'Working' } })}
      <div class="aui-feed vtw__feed"><div class="aui-feed__in" data-vtw-feed>${VTW_BASE()}</div></div>
      <div class="vtw__island" data-vtw-island hidden>
        ${vmark(26)}
        <span class="vtw__is-t"><b><span data-vtw-state>Listening</span><small data-vtw-time>0:04</small></b><span data-vtw-line></span></span>
        <button type="button" class="vtw__ib" data-vtw-mute aria-pressed="false" aria-label="Mute">${MIC}</button>
        <button type="button" class="vtw__ib vtw__ib--end" data-vtw-end aria-label="End">${END}</button>
      </div>
      <div class="aui-comp vtw__comp" data-vtw-comp>
        <span class="aui-comp__in is-final" data-vtw-draft>${DICTATE_WORDS.join(' ')}</span>
        <button type="button" class="vtw__mic" data-vtw-mic aria-label="Dictate">${MIC}</button>
        <span class="aui-comp__row"><span class="aui-comp__chip">${auiIcon('laptop', 14)}<span>MacBook Pro</span></span><span class="aui-comp__chip">${auiMark('claude', 14)}<span>Opus 5.5</span></span><span class="vtw__vm" data-vtw-vm>${vmark(20)}</span><span class="aui-comp__send aui-comp__send--send">${auiIcon('arrowUp', 15)}</span></span>
      </div>
    </figure>
    <aside class="vtw__note ed-glass" aria-live="polite">
      <p class="vtw__note-k" data-vtw-k>${VTW_COPY.dictate.k}</p>
      <p class="vtw__note-t ed-reserve"><span data-vtw-note>${NOTE.dictated}</span>${reserveHTML(Object.values(NOTE))}</p>
      <ul class="vtw__facts" data-vtw-facts>${vtwFacts('dictate')}</ul>
    </aside>
  </div>
</div>`;

const VTW_COPY = {
  dictate: {
    k: 'Dictation',
    facts: ['Works with Voice conversations off', 'Never presses Send for you', 'Its own speech engine and language', 'Retry if a recording fails'],
  },
  talk: {
    k: 'Voice conversation',
    facts: ['Answers out loud', 'Acts on real sessions', 'Mute and End are separate', 'Turns kept in the session or History'],
  },
};

function mountTwoWays(sec) {
  const root = sec.querySelector('[data-vtw]');
  if (!root) return;
  const q = (s) => root.querySelector(s);
  const still = reduced();
  let mode = 'dictate';
  let timers = [];
  let muted = false;
  const clear = () => { timers.forEach(clearTimeout); timers = []; };
  const later = (ms, fn) => timers.push(setTimeout(fn, still ? 0 : ms));
  const feed = q('[data-vtw-feed]');
  const draft = q('[data-vtw-draft]');
  const island = q('[data-vtw-island]');
  const note = q('[data-vtw-note]');
  const base = VTW_BASE();

  const setNote = (t) => { note.textContent = t; };
  const setMode = (m) => {
    mode = m;
    root.dataset.mode = m;
    root.querySelectorAll('[data-vtw-mode]').forEach((b) => {
      const on = b.dataset.vtwMode === m;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    q('[data-vtw-k]').textContent = VTW_COPY[m].k;
    q('[data-vtw-facts]').innerHTML = vtwFacts(m);
    play();
  };

  const dictate = () => {
    island.hidden = true;
    feed.innerHTML = base;
    draft.classList.remove('is-final');
    draft.textContent = 'Message this session…';
    root.dataset.listen = '1';
    setNote(NOTE.dictate);
    if (still) {
      draft.textContent = DICTATE_WORDS.join(' ');
      draft.classList.add('is-final');
      root.dataset.listen = '';
      setNote(NOTE.dictated);
      return;
    }
    let i = 0;
    const step = () => {
      i += 1;
      draft.innerHTML = `<span class="vtw__live">${DICTATE_WORDS.slice(0, i).join(' ')}</span>`;
      if (i < DICTATE_WORDS.length) later(150, step);
      else later(600, () => {
        draft.textContent = DICTATE_WORDS.join(' ');
        draft.classList.add('is-final');
        root.dataset.listen = '';
        setNote(NOTE.dictated);
      });
    };
    later(700, step);
  };

  const talk = (instant = false) => {
    draft.textContent = 'Message this session…';
    draft.classList.remove('is-final');
    root.dataset.listen = '';
    island.hidden = false;
    muted = false;
    q('[data-vtw-mute]').setAttribute('aria-pressed', 'false');
    feed.innerHTML = base;
    setNote(NOTE.talk);
    const turns = [];
    const show = (n) => {
      const t = TALK[n];
      island.dataset.state = t.state.toLowerCase();
      q('[data-vtw-state]').textContent = t.state;
      q('[data-vtw-time]').textContent = `0:${String(4 + n * 6).padStart(2, '0')}`;
      q('[data-vtw-line]').textContent = t.k === 'work' ? t.line : `“${t.line}”`;
      if (t.k === 'you' || t.k === 'you2') turns.push(`<div class="aui-you"><small>${MIC.replace('width="16" height="16"', 'width="11" height="11"')} Spoken</small><p>${t.line}</p></div>`);
      if (t.k === 'work') turns.push(`<p class="vtw__tool">${auiIcon('chat', 14)}<span>Asked <b>${TALK_SESSION}</b> for its status</span></p>`);
      if (t.k === 'say' || t.k === 'sent') turns.push(`<p class="aui-say vtw__spoken">${t.line}<small>Spoken aloud</small></p>`);
      if (t.k === 'sent') turns.splice(turns.length - 1, 0, `<p class="vtw__tool">${auiIcon('send', 14)}<span>Sent to <b>${TALK_SESSION}</b></span></p>`);
      feed.innerHTML = turns.join('');
      if (n === 0) setNote(NOTE.listening);
      if (n === 1) setNote(NOTE.asking);
      if (n === 2) setNote(NOTE.speaking);
      if (n === 4) setNote(NOTE.kept);
    };
    if (still || instant) { [0, 1, 2, 3, 4].forEach(show); return; }
    TALK.forEach((_, n) => later(500 + n * 2300, () => show(n)));
  };

  const play = () => { clear(); if (mode === 'dictate') dictate(); else talk(); };

  root.querySelectorAll('[data-vtw-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.vtwMode)));
  q('.seg').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = mode === 'dictate' ? 'talk' : 'dictate';
    setMode(next);
    q(`[data-vtw-mode="${next}"]`).focus();
  });
  q('[data-vtw-replay]').addEventListener('click', play);
  q('[data-vtw-mic]').addEventListener('click', () => { if (mode !== 'dictate') setMode('dictate'); else play(); });
  q('[data-vtw-vm]').addEventListener('click', () => { if (mode !== 'talk') setMode('talk'); });
  q('[data-vtw-mute]').addEventListener('click', (e) => {
    muted = !muted;
    e.currentTarget.setAttribute('aria-pressed', String(muted));
    island.toggleAttribute('data-muted', muted);
    setNote(muted ? NOTE.muted : NOTE.unmuted);
  });
  q('[data-vtw-end]').addEventListener('click', () => {
    clear();
    island.hidden = true;
    setNote(NOTE.ended);
  });

  new MutationObserver(() => paintAll(root)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // Nothing plays on arrival: the server draws the finished dictation, and it plays only on Replay or a mode switch.
  paintAll(root);
}

/* ── Across sessions (#across-sessions): what a Voice conversation can do with your other sessions ─────────────────────
   Facts: apps/docs voice "What voice can do" and "Session messages": send a message to a session, ask and wait for the
   reply, answer a question, approve or deny a request when "Voice agent can approve requests" is on, change the target
   session, and Brief me from the Inbox. Each runs as an Action with the same approval rules as the app. */
const ACROSS = [
  {
    id: 'brief', ask: 'What needs me?', g: 'bell', tool: 'Read your Inbox', detail: '1 needs you · 1 failed · 2 ready',
    say: 'Review #2481 wants to run the end-to-end tests on Studio. Nightly release failed at Publish. Relay retry and Fix settings modal are ready for you.',
    s: 'Brief me reads what needs you first, then failed work, then what is ready, from every session you follow.',
  },
  {
    id: 'send', ask: 'Tell Release 0.3 to run the migration check.', g: 'send', tool: 'Send to Release 0.3', detail: 'Claude Code · MacBook Pro',
    say: 'Sent. Release 0.3 is running the migration check now.',
    s: 'Voice sends your words to the session you name, and checks the name matches exactly one session first.',
  },
  {
    id: 'ask', ask: 'Ask Relay retry if the tests pass, and wait for it.', g: 'clock', tool: 'Ask Relay retry and wait', detail: 'Codex · devbox',
    say: 'Codex says all 18 relay tests pass now.',
    s: 'Ask a session a question and Voice waits for its reply, then tells you the answer.',
  },
  {
    id: 'approve', ask: 'Yes, allow it.', g: 'check', tool: 'Allow yarn test:e2e', detail: 'Review #2481 · decided by Voice for you',
    say: 'Allowed. Review #2481 is running the end-to-end tests.',
    s: 'Voice reads the request aloud without the raw command, and decides only what you said. Turn this off to approve with a tap.',
  },
  {
    id: 'answer', ask: 'Use the second option.', g: 'chat', tool: 'Answer Claude’s question', detail: 'Fix settings modal · Key by route',
    say: 'Answered. Claude is keying the modal by route.',
    s: 'When an agent asks a question, answer it by voice from anywhere.',
  },
  {
    id: 'target', ask: 'Switch to the docs session.', g: 'steer', tool: 'Talk about Docs search index', detail: 'Session target changed',
    say: 'Now talking about Docs search index. What do you want to change?',
    s: 'Point the conversation at another session. Moving around the app yourself never changes it by accident.',
  },
];

const acrossHTML = () => `<div class="vas" data-vas>
  <div class="ed-plate vas__stage" data-palette="lagoon" data-disc="0.5,0.2,1.05"><canvas class="art" aria-hidden="true"></canvas>
    <div class="vas__pick ed-glass">
      <p class="vas__lbl">Say something like</p>
      <ul class="ed-rail vas__rail" role="tablist" aria-label="Things you can say to Voice">${ACROSS.map((a, i) => `
        <li role="presentation"><button type="button" role="tab" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-vas-i="${i}"${i === 0 ? ' data-on' : ''}>${auiIcon(a.g, 16)}<span>“${a.ask}”</span></button></li>`).join('')}
      </ul>
    </div>
    <figure class="aui vas__win" aria-live="polite" aria-label="A Voice conversation acting on your sessions">
      ${auiHead({ mark: null, title: 'Voice', sub: 'All your sessions · Local voice', pill: { tone: 'ok', text: 'Listening' } })}
      <div class="aui-feed vas__feed"><div class="aui-feed__in" data-vas-feed></div></div>
      <p class="vas__why" data-vas-why></p>
    </figure>
  </div>
</div>`;

function mountAcross(sec) {
  const root = sec.querySelector('[data-vas]');
  if (!root) return;
  const tabs = [...root.querySelectorAll('[data-vas-i]')];
  const feed = root.querySelector('[data-vas-feed]');
  const why = root.querySelector('[data-vas-why]');
  const head = root.querySelector('.aui-head__mark');
  if (head) head.innerHTML = vmark(18);
  let cur = 0;
  let t = 0;
  const render = (i) => {
    const a = ACROSS[i];
    clearTimeout(t);
    feed.innerHTML = `<div class="aui-you"><small>Spoken</small><p>${a.ask}</p></div>
      <div class="aui-tools vas__tools" data-state="run"><p class="aui-tools__h">${auiIcon('layers', 15)}<b>Actions</b><span>· 1</span></p><ol><li class="aui-tool"><span class="aui-tool__row">${auiIcon(a.g, 15)}<b>${a.tool}</b><span class="aui-tool__d">${a.detail}</span><span class="vas__st" data-vas-st>${auiSpin}</span></span></li></ol></div>
      <p class="aui-say vas__say" data-vas-say hidden>${a.say}<small>Spoken aloud</small></p>`;
    why.textContent = a.s;
    t = setTimeout(() => {
      const st = feed.querySelector('[data-vas-st]');
      if (st) st.innerHTML = auiIcon('circleCheck', 15);
      const sy = feed.querySelector('[data-vas-say]');
      if (sy) sy.hidden = false;
    }, reduced() ? 0 : 900);
    paintAll(root);
  };
  const select = (i, focus) => {
    cur = (i + tabs.length) % tabs.length;
    tabs.forEach((b, k) => {
      const on = k === cur;
      b.setAttribute('aria-selected', String(on));
      b.toggleAttribute('data-on', on);
      b.tabIndex = on ? 0 : -1;
    });
    if (focus) tabs[cur].focus({ preventScroll: true });
    render(cur);
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => select(i));
    b.addEventListener('keydown', (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (d === undefined) return;
      e.preventDefault();
      select(cur + d, true);
    });
  });
  new MutationObserver(() => paintAll(root)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  select(0);
}

/* ── The voice agent (#voice-agent): one call, a second followed session speaks up ─────────────────────────────────────
   Facts (atlas §3.2): during an active compatible conversation, waiting requests from sessions the person follows with
   Include in Voice on are spoken with the session name; the request card stays tappable beside the call. Voice reads the
   request without the raw command; the card shows it. Three scenes share one grid cell, so switching never moves the
   page, and nothing plays on arrival: the stage opens on the scene that carries the idea and changes only on a tap. */
const ARROW_SVG =
  '<svg class="arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const moreLink = (href, label) => `<a class="ed-quiet" href="${href}">${label} ${ARROW_SVG}</a>`;
const spoken = (t) => `<div class="aui-you"><small>Spoken</small><p>${t}</p></div>`;
const aloud = (t) => `<p class="aui-say vag__say">${t}<small>Spoken aloud</small></p>`;
const did = (g, html) => `<p class="vtw__tool">${auiIcon(g, 14)}<span>${html}</span></p>`;

const AGENT_SAY_ASK = 'Codex finished the backoff and two of five relay tests pass. A 30-second cap keeps retries under the gateway timeout. Should I tell Relay retry?';
const AGENT_SAY_NEEDS = 'Review #2481 needs you. It wants to run the end-to-end tests on Studio. Should I allow it?';
const AGENT_STEPS = [
  {
    k: 'Ask',
    title: 'Talk things through.',
    text: 'Ask how a branch is going, think out loud about the next step, and tell Voice which named session should receive the instruction. It checks the session instead of guessing and confirms when the message lands.',
    pill: { tone: 'ok', text: 'Listening' },
    card: 'none',
    feed: [
      spoken('How is the relay retry going? I’m thinking we cap the backoff at 30 seconds.'),
      did('chat', 'Asked <b>Relay retry</b> for its status'),
      aloud(AGENT_SAY_ASK),
    ],
  },
  {
    k: 'Speaks up',
    title: 'Watches followed sessions during a call.',
    text: 'Turn on Include in Voice for any session you follow. While you are in a supported Voice conversation, waiting requests and questions from that session surface aloud with the session name.',
    pill: { tone: 'needs', text: 'Needs you' },
    card: 'ask',
    feed: [
      spoken('Yes, tell it.'),
      did('send', 'Sent to <b>Relay retry</b>'),
      aloud('Sent. Relay retry is using a 30-second cap.'),
      `<p class="vag__from">${auiIcon('bell', 14)}<span><b>Review #2481</b> asked for permission</span></p>`,
      aloud(AGENT_SAY_NEEDS),
    ],
  },
  {
    k: 'Decided',
    title: 'Answer or tap without losing your place.',
    text: 'Respond by voice in supported modes, or tap the approval card that appears beside the call. Ending the call leaves running sessions untouched; mobile notifications handle alerts when no call is open.',
    pill: { tone: 'ok', text: 'Listening' },
    card: 'done',
    feed: [
      aloud(AGENT_SAY_NEEDS),
      spoken('Yes, allow it.'),
      `<div class="aui-tools" data-state="done"><p class="aui-tools__h">${auiIcon('layers', 15)}<b>Actions</b><span>· 1</span></p><ol><li class="aui-tool"><span class="aui-tool__row">${auiIcon('check', 15)}<b>Allow yarn test:e2e</b><span class="aui-tool__d">Review #2481</span><span class="vas__st">${auiIcon('circleCheck', 15)}</span></span></li></ol></div>`,
      aloud('Allowed. Review #2481 is running the end-to-end tests. Back to the relay retry.'),
    ],
  },
];
const AGENT_START = 1;

/* The request card as the app draws it beside the call: who asks, what, Deny / Allow once; after a decision, the outcome. */
const agentCard = (state) => {
  if (state === 'none') return '';
  const acts = state === 'ask'
    ? '<span class="vag__acts"><span class="aui-btn aui-btn--quiet">Deny</span><span class="aui-btn aui-btn--primary">Allow once</span></span>'
    : `<span class="vag__done">${auiIcon('circleCheck', 14)}Allowed by voice</span>`;
  return `<div class="vag__card"><p class="vag__card-h">${auiMark('claude', 14)}<b>Review #2481</b><span>Run a command</span></p><code>yarn test:e2e</code>${acts}</div>`;
};

const agentScene = (s, i) => `<div class="vag__scene" data-vag-scene${i === AGENT_START ? '' : ' data-off inert'}>
      ${auiHead({ mark: null, title: 'Voice', sub: 'Talking about Relay retry · Following Review #2481', pill: s.pill })}
      <div class="aui-feed vag__feed"><div class="aui-feed__in">${s.feed.join('')}</div></div>
      <div class="vag__slot">${agentCard(s.card)}</div>
    </div>`;

const agentWhy = (s) => `<b>${s.title}</b> ${s.text}`;

const voiceAgentHTML = () => `<div class="vag" data-vag>
  <div class="ed-plate vag__stage" data-palette="lagoon" data-disc="0.5,0.2,1.05"><canvas class="art" aria-hidden="true"></canvas>
    <div class="vag__pick ed-glass">
      <ol class="ed-rail vag__rail" role="tablist" aria-label="One Voice call, step by step">${AGENT_STEPS.map((s, i) => `
        <li role="presentation"><button type="button" role="tab" id="vag-t-${i}" aria-controls="vag-win" aria-selected="${i === AGENT_START}" tabindex="${i === AGENT_START ? 0 : -1}" data-vag-i="${i}"${i === AGENT_START ? ' data-on' : ''}>
          <span class="vag__k"><i>${i + 1}</i>${s.k}</span><b class="vag__h">${s.title}</b><span class="vag__t">${s.text}</span>
        </button></li>`).join('')}
      </ol>
    </div>
    <figure class="aui vag__win" id="vag-win" role="tabpanel" aria-label="A Voice call about Relay retry while Review #2481 waits">
      <div class="vag__scenes">${AGENT_STEPS.map(agentScene).join('')}</div>
    </figure>
    <p class="vag__why ed-reserve"><span aria-live="polite" data-vag-why>${agentWhy(AGENT_STEPS[AGENT_START])}</span>${reserveHTML(AGENT_STEPS.map(agentWhy))}</p>
  </div>
  <p class="vag__more">${moreLink('#brief-me', 'See how Brief me orders alerts')}</p>
</div>`;

function mountVoiceAgent(sec) {
  const root = sec.querySelector('[data-vag]');
  if (!root) return;
  const tabs = [...root.querySelectorAll('[data-vag-i]')];
  const scenes = [...root.querySelectorAll('[data-vag-scene]')];
  const why = root.querySelector('[data-vag-why]');
  root.querySelectorAll('.vag__win .aui-head__mark').forEach((m) => { m.innerHTML = vmark(18); });
  let cur = AGENT_START;
  const select = (i, focus) => {
    cur = (i + tabs.length) % tabs.length;
    tabs.forEach((b, k) => {
      const on = k === cur;
      b.setAttribute('aria-selected', String(on));
      b.toggleAttribute('data-on', on);
      b.tabIndex = on ? 0 : -1;
    });
    scenes.forEach((s, k) => {
      s.toggleAttribute('data-off', k !== cur);
      s.inert = k !== cur;
    });
    why.innerHTML = agentWhy(AGENT_STEPS[cur]);
    if (focus) tabs[cur].focus({ preventScroll: true });
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => select(i));
    b.addEventListener('keydown', (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (d === undefined) return;
      e.preventDefault();
      select(cur + d, true);
    });
  });
  paintAll(root);
  new MutationObserver(() => paintAll(root)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

/* ── Under the Hood code proof panels ─────────────────────────────────────────────────────────────────────────────────── */
const ACTIONS_CODE = {
  title: 'Start voice from the command line',
  copy: 'happier session voice-agent start',
  html: `<span class="c-dim"># Start the Voice agent on this machine</span>
<span class="c-sun">$</span> happier session voice-agent start

<span class="c-dim"># Local speech runs on your machine</span>
<span class="c-dim"># Every Voice control is an Action:</span>
start · end · mute toggle · Brief me · say this now · open history`,
};

const MATRIX_CODE = {
  title: 'Voice engines & verified neural packs',
  html: `<span class="c-sun">Three ways to run the voice engine</span>
  Happier Voice       · run by Happier, no setup, no keys
  Your own pipeline   · Hear, Think, Speak: each on-device or your key
  Realtime providers  · OpenAI Realtime · ElevenLabs · xAI · Codex Live

<span class="c-sun">Verified Local Neural Packs</span>
  Streaming STT · Sherpa Zipformer English (73 MB)
  Batch STT     · Parakeet v3 (25 languages)
  Neural TTS    · Kokoro TTS`,
};

const POLICY_CODE = {
  title: 'Team policy for voice',
  copy: '{\n  "features": {\n    "deny": ["voice"]\n  }\n}',
  html: `<span class="c-dim"># Disable Voice fleet-wide on managed desktops &amp; CLIs</span>
{
  <span class="c-sun">"features"</span>: {
    <span class="c-sun">"deny"</span>: [<span class="c-sun">"voice"</span>]
  }
}

<span class="c-dim"># Privacy defaults</span>
File paths     : <span class="c-sun">off until you turn them on</span>
Tool details   : <span class="c-sun">off until you turn them on</span>
Happier Voice audio : <span class="c-sun">hosted bridge</span>
External audio      : <span class="c-sun">provider connection</span>`,
};

const SDK_CODE = {
  title: 'Voice for plugins',
  html: `<span class="c-dim"># Add a custom speech provider</span>
register a speech-to-text, text-to-speech, or realtime engine

<span class="c-dim"># Reuse Happier's native Voice controls in plugin screens</span>
live voice status · animated voice mark · dictation button

<span class="c-dim"># Speak notifications aloud without opening the mic</span>
Say this now · stop playback`,
};

export default {

  hero: {
    layout: 'center',
    title: 'Talk to it. Show&nbsp;it. Let&nbsp;it&nbsp;do&nbsp;it.',
    lede: 'Voice knows your sessions and the page you have open. It tells you what needs you, answers out loud, shows you where to click, and does it for you when you say so.',
    desk: { ...ISLAND, crop: CROP_HERO_ISLAND, alt: 'Happier desktop session with the floating Voice Island active in the top right, showing live spoken status and the Daybreak dot mark.' },
    // Phones: the same moment, cut to the Companion's Voice section, so the call can be read.
    narrow: { ...ISLAND, crop: CROP_HERO_ISLAND_NARROW, alt: 'The Voice section of the Companion: Speaking, your question, the spoken answer, and Mute, Interrupt and End.' },
    cap: 'A live Voice conversation in the Companion and floating Island while coding sessions keep running.',
    disc: '0.5,0.12,1.15',
  },

  sections: [
    {
      type: 'extras',
      id: 'talk-show-do',
      title: 'Three ways it helps, one conversation',
      items: [
        { href: '#voice-agent', title: 'Talk to it', text: '“What needs me?” Hear what’s waiting, think out loud, and answer or steer any session without opening it.', pic: { ...BRIEF_ME, crop: CROP_RANGE_TALK, alt: '' } },
        { href: '/features/voice-control#show-me', title: 'Show it something', text: '“Why is this red?” Share a tab, a window or your screen. It explains, and rings the button you need.', pic: { r11: 'voice/see-answer', size: [2880, 1800], crop: [1780, 640, 1060, 795], alt: '' } },
        { href: '/features/voice-control', title: 'Let it do it', text: '“Write to Nora about the payout.” It clicks and types in your app while you watch, and asks before it sends.', pic: { r11: 'voice-control/steps', size: [2880, 1800], crop: [1230, 240, 1090, 817], alt: '' } },
      ],
    },

    {
      type: 'custom',
      id: 'voice-agent',
      eyebrow: 'The voice agent',
      title: 'A colleague across your sessions, not a dictation box',
      lede: 'Talk through a design or debugging decision while your other sessions keep running. When a followed session hits a question or permission prompt during the call, Voice names the session and brings it to you.',
      html: voiceAgentHTML(),
      mount: mountVoiceAgent,
    },

    {
      type: 'custom',
      id: 'two-ways',
      eyebrow: 'Two ways to talk',
      title: 'Dictate a prompt, or have a real conversation',
      lede: 'Dictation and Read aloud are separate tools from the voice agent. The composer microphone writes editable text into your draft and never sends on its own; Read aloud plays replies without opening the mic. The Voice mark beside Send starts a two-way conversation.',
      html: twoWaysHTML(),
      mount: mountTwoWays,
    },

    {
      type: 'ecosystem',
      style: 'wall',
      id: 'ecosystem',
      label: 'Mix cloud realtime voice, local neural speech packs, or your own speech server',
      items: [
        { icon: 'voice', label: 'ElevenLabs' },
        { mark: 'openai', label: 'OpenAI' },
        { mark: 'grok', label: 'xAI Grok' },
        { icon: 'pulse', label: 'Kokoro TTS' },
        { icon: 'cube', label: 'Sherpa ONNX' },
        { icon: 'cloud', label: 'Google Speech' },
        { mark: 'claude', label: 'Claude Code' },
        { mark: 'codex', label: 'Codex' },
        { mark: 'antigravity', label: 'Antigravity' },
        { mark: 'opencode', label: 'OpenCode' },
        { icon: 'server', label: 'Local Server' },
        { icon: 'phone', label: 'Device Speech' },
      ],
    },

    {
      type: 'custom',
      id: 'pipeline',
      eyebrow: 'Voice engines',
      title: 'Three ways to run the voice engine',
      lede: 'Run the voice agent on your own hardware, models, and coding agents with no Happier Voice fee, or turn on Happier Voice for a hosted setup included with Pro and paid Team plans. Switch engines any time.',
      html: pipelineHTML(),
      mount: mountPipeline,
    },

    {
      type: 'custom',
      id: 'across-sessions',
      eyebrow: 'Across your sessions',
      title: 'Ask Voice to check, message, approve or answer for any session',
      lede: 'A Voice conversation can work with every session you follow, not only the one on screen. It runs the same Actions as the app, with the same approval rules, and names the session it acted on.',
      html: acrossHTML(),
      mount: mountAcross,
    },

    {
      type: 'spotlights',
      id: 'spotlights',
      label: 'Voice highlights',
      items: [
        {
          id: 'steering',
          eyebrow: 'Presence & live controls',
          title: 'Keep talking while you work, from the top bar, an Island or the Companion',
          text: 'Show live Voice in the Top bar, a floating Island or the Orb, and open its section in the Companion, without dropping the call. The Voice mark moves only when your microphone hears you and stays still in silence. It notices when you stop talking and filters out background noise. Mute, Interrupt and End are separate buttons, and ⌥⌘V starts or ends Voice.',
          points: [
            '<strong>Decoupled language controls.</strong> Set I speak, Reply in, and output Voice independently, and choose Off, Right away, or After I speak greetings.',
            '<strong>Clean turn boundaries.</strong> Tap Send while muted to submit deliberately, or End to discard unsubmitted speech. Turn on Hold to talk to speak one turn while you hold the Voice mark (with OpenAI Realtime in Manual mode).',
            '<strong>Interrupt mid-sentence.</strong> Start talking mid-reply to interrupt playback immediately and redirect the agent.',
          ],
          pic: { ...ISLAND, crop: CROP_SPOT_ISLAND, alt: 'The Voice section of the Companion: Speaking, what you asked, the spoken answer, the Relay retry work it is watching, and Mute, Interrupt and End.' },
          cap: 'Voice in the Companion: what you asked, the spoken answer, the work it is watching, and Mute, Interrupt and End.',
        },
        {
          id: 'brief-me',
          flip: true,
          eyebrow: 'Home Brief me',
          title: 'Ask "Brief me" and hear what actually needs you first',
          text: 'Stepping back to your desk? Tap Brief me on Home—or ask “What needs me?” during a call—to hear waiting requests first, then failed runs, then ready sessions, using the names you see in the app. Live updates during a call, on-demand Brief me, and mobile notifications each play their own role.',
          points: [
            '<strong>Priority-ordered by design.</strong> Waiting approvals and broken runs always come before routine finished status.',
            '<strong>Include in Voice.</strong> Turn it on for a session you follow, and Voice keeps that session in context while you talk.',
            '<strong>Non-blocking awareness.</strong> Keep talking to Voice even while a coding Session is parked waiting on a permission prompt.',
          ],
          pic: { ...BRIEF_ME, crop: CROP_BRIEF_ME, alt: 'Home Brief me reading a prioritized spoken summary across running sessions: Needs you first, then Failed, then Ready.' },
          cap: 'Prioritized Home Brief me summary across active coding Sessions.',
        },
        {
          id: 'transcripts',
          eyebrow: 'Durable conversations & Actions',
          title: 'Every spoken turn is saved as a normal transcript',
          text: 'Choose Continue my last conversation to keep one running Voice assistant all week, or Start a new conversation each time. Reopen any past Voice conversation from Voice History as an ordinary Session, and if an input ever stalls, recovery keeps it from blocking your next call.',
          points: [
            '<strong>Real Actions, not guesswork.</strong> Voice sends, asks, answers and approves through the same Actions as the app and CLI, so the transcript shows exactly what it did.',
            '<strong>Search, export &amp; clear History.</strong> Search past Voice conversations, export transcripts as JSON, or clear owned Voice History cleanly.',
            '<strong>Stalled-turn recovery.</strong> A stalled turn surfaces clearly in History without blocking future calls.',
          ],
          pic: { ...TRANSCRIPT, crop: CROP_TRANSCRIPT, alt: 'Voice transcript preserved as an ordinary Session with spoken turns and delegated Actions.' },
          cap: 'Durable Voice transcript reopened in Voice History with the Actions it ran.',
        },
        {
          id: 'setup-recovery',
          flip: true,
          eyebrow: 'Guided setup & Try it',
          title: 'Set up voice step by step, then test a real call',
          text: 'Set up voice walks you through Hear, Think, and Speak with inline Kokoro and ElevenLabs voice previews, a built-in voice test, and an in-place Try it call. If a microphone permission drops, a machine locks, or a network blips, Voice tells you the exact fix.',
          points: [
            '<strong>Resumable neural model packs.</strong> Downloads show progress, verify file integrity, check free disk space, exclude iOS backups, and automatically unload idle models to save memory.',
            '<strong>Clear recovery.</strong> When microphone access is blocked, Voice opens the device settings where supported or shows where to allow access. A missing microphone offers Retry. After a short disconnect, Voice asks you to repeat what it missed.',
            '<strong>ElevenLabs auto-provisioning.</strong> Create or update a Happier-compatible ElevenLabs agent right from Settings, reconciling tools and config versions automatically.',
          ],
          pic: { ...SETUP_TRYIT, crop: CROP_SETUP_TRYIT, alt: 'Guided Voice setup and in-place Try it call verifying provider connection, microphone permission, and live spoken reply.' },
          cap: 'Set up voice: the service is connected, the microphone is allowed, and a real Try it call answered.',
        },
      ],
    },

    {
      type: 'tabs',
      id: 'voice-tools',
      eyebrow: 'Built for real workflows',
      title: 'Dictation, read aloud, phone handoff, and privacy controls',
      lede: 'Every setting you need to make Voice fast, private, and predictable across desktop and phone.',
      railLabel: 'Daily Voice controls and privacy',
      items: [
        {
          id: 'dictation',
          label: 'Dictation & Read aloud',
          icon: 'voice',
          title: 'Dictation & Read aloud',
          text: 'The composer mic works even with Voice conversations off. Dictation can follow the conversation’s speech engine or use its own, including Happier Voice. Your words land in the draft and never send on their own. You can opt into cleanup or retry a recoverable recording. Read aloud plays replies sentence by sentence without microphone permission.',
          pic: { ...SETTINGS_DICTATION, crop: CROP_DICTATION, alt: 'Voice Dictation settings showing Hear to Write composer draft flow, speech engine choices, and independent dictation language.' },
          cap: 'Dictation has its own settings and works even with voice conversations off.',
        },
        {
          id: 'approvals',
          label: 'Spoken approvals',
          icon: 'check',
          title: 'Spoken approvals & Needs you',
          text: 'Hear waiting approvals and questions aloud, answer by voice or tap the card, and turn spoken approvals off mid-call. In Local Voice, say “Allow once” or name an offered permission scope. Voice reads the beginning of a long command and points you to the full command on the card. Codex Live approvals stay tap-only.',
          pic: { ...NEEDS_YOU, crop: CROP_NEEDS_YOU, alt: 'Needs you approval card read aloud by Voice with spoken Yes/No or direct tap fallback.' },
          cap: 'Waiting approvals and questions read aloud with tap fallback and mid-call opt-out.',
        },
        {
          id: 'memory',
          label: 'Memory & Teleport',
          icon: 'machines',
          title: 'Local Voice agent memory & Teleport',
          text: 'Let Happier keep the Voice agent on one machine, or pin it to the machine you choose. Teleport it into a session’s project when you want it to work there, choose whether its transcripts are kept, and clear Voice History when you are done.',
          pic: { ...REAL_HERO, alt: 'Real Happier Voice app session anchored to your machine with durable conversation history.' },
          cap: 'The Voice agent runs on your machine and can move into a project when you ask.',
        },
        {
          id: 'handoff',
          label: 'Phone handoff',
          icon: 'devices',
          title: 'Desktop-to-phone continuation',
          text: 'Pick up a live Voice conversation on your phone and the desktop mic steps aside. A device that is offline at that moment catches up when it reconnects.',
          pic: { ...CONTINUE_PHONE, crop: CROP_CONTINUE_PHONE, alt: 'Desktop session showing Continued on iPhone banner and spoken turns continuing across MacBook Pro and iPhone.' },
          cap: 'Best-effort desktop-to-phone continuation retiring the previous microphone.',
        },
        {
          id: 'ui-context',
          label: 'UI context',
          icon: 'capture',
          title: 'Current UI context',
          text: 'Set Current UI context to Off, On demand, or Automatic. Voice reads the page you have open in Happier as text, such as a Workflow, a Design or an Artifact, <a href="/features/voice-control#in-happier">and can change it for you</a>. It never includes other apps; those you share one at a time.',
          pic: { ...SETTINGS_PIPELINE, crop: CROP_PIPELINE, alt: 'Voice conversations settings showing Hear, Think, and Speak pipeline and provider selection.' },
          cap: 'Choose whether voice can see the Happier window: off, on demand, or automatic.',
        },
        {
          id: 'privacy',
          label: 'Privacy',
          icon: 'lock',
          title: 'Privacy & hard exclusions',
          text: 'File paths and tool details are not sent to a voice provider unless you turn them on. Choose what else Voice may share, such as session summaries or recent messages, see where your voice goes for each provider, keep diagnostic audio off or delete it in one click, and keep your own keys as encrypted Saved Secrets.',
          pic: { ...SETTINGS_PRIVACY, crop: CROP_PRIVACY, alt: 'Voice Privacy & data settings showing Where your voice goes now, and context controls.' },
          cap: 'Where your voice goes for each provider, and what Voice may share.',
        },
      ],
    },

    {
      type: 'extras',
      id: 'everything-else',
      eyebrow: 'More built into Voice',
      title: 'Engineered details for daily hands-free work',
      items: [
        { icon: 'bell', title: 'Audible waiting cue &amp; a11y', text: 'Optional subtle waiting cue plus screen-reader phase announcements and reduced-motion poses.' },
        { icon: 'voice', title: 'Send while muted', text: 'Stay muted in noisy spaces and tap Send explicitly; End discards unsubmitted speech.' },
        { icon: 'check', title: 'Verified model downloads', text: 'Resumable speech-pack downloads verify file integrity and exclude iOS cloud backups.' },
        { icon: 'machines', title: 'Dynamic machine model catalogs', text: 'Model pickers probe your selected Machine live and respect Team credential guardrails.', href: '/features/teams' },
        { icon: 'gauge', title: 'Prewarm on connect', text: 'Keep local daemon speech models warm while you work and automatically unload them when idle.' },
        { icon: 'bot', title: 'A voice per session or Bot', text: 'Pick a voice for one session or Bot without changing your account choice.', href: '/features/bots' },
        { icon: 'phone', title: 'Android ongoing mic notification', text: 'Android shows a persistent microphone foreground notification that returns to Happier on tap.' },
        { icon: 'terminal', title: 'Command Palette controls', text: 'Start, End, Mute, Brief me, Dictate, Say this now, and open History straight from the palette.' },
        { icon: 'pulse', title: 'Diagnostic audio controls', text: 'Opt-in diagnostic capture with explicit consent, export, and one-click deletion.' },
        { icon: 'search', title: 'Fast, focused tool discovery', text: 'Realtime sessions load only the relevant Actions so replies stay fast.' },
        { icon: 'chat', title: 'Voice in Discussions &amp; Reviews', text: 'Ask Voice to read waiting Discussion drafts or kick off a multi-model code review.', href: '/features/discussions' },
        { icon: 'lock', title: 'Org Policy &amp; server gates', text: 'Disable Voice fleet-wide through organization policy, while your own keys work on every plan.', href: '/features/teams' },
      ],
    },

    {
      type: 'ledger',
      id: 'under-the-hood',
      eyebrow: 'Under the hood',
      title: 'How voice runs, what it can do, and what stays private',
      rows: [
        {
          title: 'Every voice control is an Action',
          claim: 'The same controls everywhere',
          body: 'Every voice control is an Action, so the app, the command palette, your agents and plugins all use the same ones.',
          specs: [
            ['Command palette', 'Start, mute, end, Brief me and more, from the keyboard'],
            ['CLI', '<code>happier session voice-agent start</code>'],
            ['Local speech', 'Runs on your Machine; turn it on in Voice settings'],
            ['Speed', 'Speech models stay warm on your machine and unload when idle'],
          ],
          code: ACTIONS_CODE,
          cap: 'Start a voice agent from the command line.',
        },
        {
          title: 'Which voice engines you can use',
          claim: 'Run by Happier, built by you, or brought by you',
          body: 'Three ways to run the voice engine, and the speech models that run entirely on your machine.',
          specs: [
            ['Happier Voice', 'Run by Happier, with no setup and no keys'],
            ['Your own pipeline', 'Each stage on-device, with your own key, or on your own speech server'],
            ['Realtime providers', 'OpenAI Realtime, ElevenLabs, xAI and Codex Live with your key'],
            ['Live transcription, local', 'English, a 73 MB download, plus 25 languages for dictation'],
          ],
          code: MATRIX_CODE,
          cap: 'Pick an engine, or keep everything on your machine.',
        },
        {
          title: 'Privacy and team controls',
          claim: 'Private by default, and admins can turn it off',
          body: 'File paths and tool details are not sent to a voice provider unless you turn them on. Happier Voice routes audio through its hosted bridge. Realtime providers you bring use their own connections.',
          specs: [
            ['Not shared by default', 'File paths and tool details'],
            ['Happier Voice audio', 'Through the hosted bridge to speech providers'],
            ['External realtime audio', 'Through the provider connection'],
            ['Teams', 'Admins can turn voice off on managed computers'],
            ['Your own key', 'Bring your own provider key on any plan'],
          ],
          code: POLICY_CODE,
          cap: 'What a team admin can turn off.',
        },
        {
          title: 'Build on voice with plugins',
          claim: 'Add a speech provider, or voice controls to a plugin',
          body: 'Plugins can add their own speech providers, or show Happier’s voice status and dictation button in their own screens.',
          specs: [
            ['Plugin SDK', 'Register custom speech providers'],
            ['Plugin UI', 'Voice status, the voice mark and a dictation button'],
            ['The voice mark', 'The same animated mark as the app, on every platform'],
            ['Say this now', 'Start and stop spoken notifications, no mic needed'],
          ],
          code: SDK_CODE,
          cap: 'Voice building blocks for plugins.',
        },
      ],
    },

    {
      type: 'faq',
      id: 'faq',
      eyebrow: 'FAQ',
      title: 'Common questions about Voice',
      items: [
        [
          'What is the difference between Dictation and Voice conversations?',
          'Dictation is the microphone inside the composer. It turns what you say into editable text in your draft and never sends it, and it works even when Voice conversations are off. A Voice conversation answers out loud, can brief you, and can message, ask, approve or answer for your sessions.',
        ],
        [
          'Do all three voice engines work with my coding sessions and Happier Actions?',
          'Yes. Happier Voice, your own Hear, Think, and Speak pipeline, and supported realtime providers (OpenAI Realtime, ElevenLabs, xAI, and Codex Live) all work with your sessions and Actions. Spoken approval and history support depend on the engine—for example, Codex Live reads requests aloud and keeps approvals tap-only.',
        ],
        [
          'Do I need an API key to talk to Happier?',
          'No. Happier Voice is included with Pro and paid Team plans with no keys to paste, and a self-run pipeline on your own hardware works on any plan. Bring a provider key only when you choose a cloud stage in your own pipeline or a realtime provider you bring.',
        ],
        [
          'Is Voice end-to-end encrypted?',
          'A fully local on-device pipeline keeps all audio on your hardware. Happier Voice and external providers require a server-side speech processor to hear you and speak back. Happier’s voice orchestrator does not log your transcripts or tool results, and file paths and tool details are filtered by your Voice privacy settings.',
        ],
        [
          'What happens if I switch voice engines?',
          'Nothing about your sessions or Actions changes. You can switch between Happier Voice, your own pipeline, and realtime providers you bring at any time in Voice settings.',
        ],
        [
          'Can I approve tool permissions by voice?',
          'Yes, in supported Voice modes you can say "Yes, allow it" or "No, deny it", tap the approval card instead, or turn spoken approvals off mid-call. Codex Live is excluded from spoken approval delegation (it reads requests aloud and directs you to tap or switch to Local Voice).',
        ],
        [
          'Does Happier support Whisper or my own self-hosted speech server?',
          'Yes. Point Local voice\'s OpenAI-compatible speech-to-text and text-to-speech endpoints at Whisper.cpp, Faster-Whisper, Piper, Speaches, or any compatible server. Google Gemini transcription and Google Cloud voices work with your own key. Built-in neural packs are Kokoro TTS, streaming Sherpa Zipformer STT, and 25-language batch Parakeet v3.',
        ],
        [
          'Can I show a coding agent what I’m talking about?',
          'Yes. In a Local Voice call to a session, share a Computer window or a Browser tab. If the session accepts pictures, the picture goes with your words in one message. Choose to draft first if you want to review the words and picture together before sending.',
        ],
        [
          'Can I summon Voice without opening a coding Session?',
          'Yes. Start Global Voice by shortcut, hold-to-talk, hands-free or text from anywhere in Happier. Ask for a brief, handle a named request, or reveal the right Session and return to it later. Where desktop global shortcuts are supported, assign a Voice shortcut to hold to talk in the background with a supported service or to start and end Voice on Wayland.',
        ],
        [
          'Can Voice see what is on my screen?',
          'Yes, when you share it. Pick a browser tab, a window or the whole display, and Voice can explain it, show you where to click, or do it for you while you watch. Nothing is shared by itself. <a href="/features/voice-control">More on voice control</a>.',
        ],
        [
          'How does Voice decide which machine runs my Voice agent?',
          'Happier picks a reachable machine and keeps the Voice agent there instead of moving it around. You can also pin a machine, keep it in its own Voice home folder, or Teleport it into a session\'s project.',
        ],
        [
          'Can Voice work on just one session?',
          'Yes. Start Voice from a session and the conversation stays bound to that session even while you look at other screens, until you ask it to switch. Depending on the mode, turns are recorded in that session’s transcript or in Voice History. Start from Home to talk across your sessions, or pick a distinct voice for one session.',
        ],
        [
          'Can I continue a previous Voice conversation or open it like a normal Session?',
          'Yes. Choose "Continue my last conversation" (default) or "Start a new conversation each time", and reopen any past Voice conversation from Voice History as an ordinary Session.',
        ],
        [
          'How does desktop-to-phone handoff work?',
          'Start a Voice conversation on your laptop and continue it on your phone. Continuation uses best-effort sync to retire the previous microphone (a disconnected device catches up as soon as it reconnects).',
        ],
        [
          'Does Voice show controls outside the app on my phone?',
          'On Android, Happier shows an ongoing microphone notification that opens Happier when tapped. On iOS, Voice has no Lock Screen controls or Live Activity.',
        ],
        [
          'What does Voice send to cloud speech providers?',
          'File paths and tool details stay out of Voice context unless you turn them on. You choose whether Voice may share session summaries, recent messages, tool names or permission requests. Happier Voice sends audio through the hosted bridge to its speech provider. Realtime providers you bring use their own connections. Voice settings show where each provider processes your audio. For no cloud audio at all, use fully local speech.',
        ],
        [
          'Can teams or admins turn Voice off, or use their own keys on any plan?',
          'Yes. Admins can disable Voice on managed desktops and CLIs through organization policy, and self-hosters have a server feature switch. Your own voice keys and local voice work on every plan.',
        ],
      ],
    },
  ],

  close: {
    guide: 'https://docs.happier.dev/voice',
    title: 'Say the next change out loud',
    text: 'Install Happier to talk through your work across sessions, on your own hardware or with Happier Voice.',
    gaTitle: 'Say the next change out loud',
    gaText: 'Install Happier to steer your coding agents hands-free from desktop or phone.',
  },
};
