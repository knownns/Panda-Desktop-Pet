'use strict';

/**
 * Local, deterministic understanding of short commands in AZ / TR / RU / EN.
 * Works without any AI, so the panda always obeys basic commands.
 */

// Each action: list of regexes (lower-cased input). Order matters (specific first).
const ACTION_PATTERNS = [
  ['backflip', [/geri\s*(ya\s*)?mayallaq/, /geriy[ea]\s*takla/, /back\s*-?flip/, /сальто\s+назад/]],
  ['somersault', [/mayallaq/, /takla/, /somersault/, /\bflip\b/, /сальто/, /кувырок вперёд/]],
  ['jump', [/tullan/, /hopp?ana?/, /z[ıi]pla/, /\bjump\b/, /\bhop\b/, /прыг/]],
  ['sit', [/\botur\b/, /oturun/, /\bsit\b/, /\bсядь\b/, /садись/, /присядь/]],
  ['sleep', [/\byat\b/, /yatmaq/, /yuxula/, /\buyu\b/, /uyusana/, /\bsleep\b/, /\bnap\b/, /поспи/, /\bспи\b/, /ложись спать/]],
  ['dance', [/r[əe]qs/, /oyna[a-z]*\s*rəqs/, /\bdans\b/, /dans et/, /\bdance\b/, /танц/, /потанцуй/]],
  ['roll', [/yuvarlan/, /\broll\b/, /покатись/, /кувыр/]],
  ['celebrate', [/bayram et/, /sevin/, /kutla/, /celebrate/, /\byay+\b/, /празднуй/, /порадуйся/]],
  ['stretch', [/g[əe]rn[əe]ş/, /gerin/, /stretch/, /потянись/]],
  ['wave', [/[əe]l\s*(yell|salla)/, /el\s*salla/, /\bwave\b/, /помаши/]],
  ['lookAround', [/[əe]trafa\s*bax/, /etrafa\s*bak/, /look around/, /огляд/]],
  ['eat', [/bambuk\s*(ye|yemək)/, /\bye\b/, /yemək ye/, /bambu\s*ye/, /\beat\b/, /\bfeed\b/, /поешь/, /\bешь\b/, /съешь/]],
  ['come', [/buraya\s*g[əe]l/, /yanıma\s*g[əe]l/, /\bgel\b/, /buraya gel/, /come here/, /иди сюда/, /ко мне/]]
];

/** Returns an action id when the message is a short, direct command. */
function parseCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 60) return null;
  const words = raw.split(/\s+/).length;
  if (words > 7 || /\?\s*$/.test(raw)) return null;
  const t = raw.toLocaleLowerCase();
  for (const [action, res] of ACTION_PATTERNS) {
    if (res.some((re) => re.test(t))) return action;
  }
  return null;
}

const NAME_PATTERNS = [
  /(?:s[əe]nin\s+)?ad[ıi]n(?:ız)?\s+["«'“]?(.+?)["»'”]?\s+olsun/i,
  /s[əe]ni\s+["«'“]?(.+?)["»'”]?\s+(?:çağıraca[ğq]am|adlandır|deyəcəyəm)/i,
  /sana\s+["«'“]?(.+?)["»'”]?\s+(?:diyece[ğg]im|diyelim)/i,
  /(?:your name (?:is|will be|shall be)|i(?:'ll| will) call you|let'?s call you|call you|name you|you are called)\s+["“']?([^"”'.!?,]+)/i,
  /(?:тебя\s+(?:зовут|будут звать)|тво[её]\s+имя(?:\s+будет)?|назову\s+тебя|будешь)\s+[«"“]?([^»"”.!?,]+)/i,
  /(?:ad[ıi]n|ad[ıi]n[ıi]z|adını)\s*[:=]\s*(.+)/i
];

function tidyName(s) {
  const n = String(s || '').replace(/[«»"“”'.!?,;:()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return '';
  return n.charAt(0).toLocaleUpperCase() + n.slice(1);
}

/**
 * Extracts a proposed name from a sentence ("Sənin adın Miko olsun") or a bare name ("Miko").
 * Returns null when nothing name-like is found.
 */
function extractName(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  for (const re of NAME_PATTERNS) {
    const m = raw.match(re);
    if (m && m[1]) {
      const name = tidyName(m[1]);
      if (name && name.split(' ').length <= 3) return name;
    }
  }
  const words = raw.replace(/[.!?]+$/, '').split(/\s+/);
  if (words.length <= 2) return tidyName(raw);
  return null;
}

/** True when the user is trying to rename an already named panda. */
function isRenameRequest(text) {
  const raw = String(text || '').trim();
  return NAME_PATTERNS.slice(0, 5).some((re) => re.test(raw));
}

const REMEMBER_PATTERNS = [
  /^(?:yadda\s+saxla|yadında\s+saxla|unutma)\s*[:,-]?\s*(.+)$/i,
  /^(?:hatırla|unutma|aklında tut)\s*[:,-]?\s*(.+)$/i,
  /^(?:remember(?: that)?|don'?t forget(?: that)?)\s*[:,-]?\s*(.+)$/i,
  /^(?:запомни(?:,? что)?|не забудь(?:,? что)?)\s*[:,-]?\s*(.+)$/i
];

/** "Remember: my birthday is in May" → long-term memory fact. */
function extractRemember(text) {
  const raw = String(text || '').trim();
  for (const re of REMEMBER_PATTERNS) {
    const m = raw.match(re);
    if (m && m[1] && m[1].trim().length >= 3) return m[1].trim().slice(0, 200);
  }
  return null;
}

module.exports = { parseCommand, extractName, isRenameRequest, extractRemember, ACTION_PATTERNS };
