import { createInterface } from 'node:readline/promises';

const PASTE = /\x1b\[200~([\s\S]*?)\x1b\[201~/g;

function readHidden(input, output, question) {
  return new Promise((resolve, reject) => {
    let raw = '';
    const finish = (fn, value) => { input.off('data', onData); input.setRawMode(false); input.pause(); output.write('\x1b[?2004l\n'); fn(value); };
    function onData(chunk) {
      raw += chunk;
      if (/[\x03\x04]/.test(raw)) return finish(reject, new Error('You pressed Ctrl-C.'));
      const typed = raw.replace(PASTE, (_, text) => text.replace(/[\r\n]+/g, ' '));
      if (typed.includes('\x1b[200~')) return; // the paste is still arriving
      const end = typed.search(/[\r\n]/);
      if (end < 0) return;
      let answer = '';
      for (const c of typed.slice(0, end).replace(/\x1b\[[0-9;]*[~A-Za-z]/g, '')) { if (c === '\x7f' || c === '\b') answer = answer.slice(0, -1); else if (c >= ' ') answer += c; }
      finish(resolve, answer);
    }
    input.setRawMode(true); input.on('data', onData); input.resume(); // hide typing before the question appears, never after
    output.write(`\x1b[?2004h${question}`); // the code asks the terminal to mark pastes, so line breaks inside one don't count as Enter
  });
}

/** Asks questions in a terminal. With `hidden`, nothing that is typed or pasted shows on screen. */
export const makeAsk = (input, output) => async (question, { hidden = false } = {}) => {
  if (hidden) return readHidden(input, output, question);
  const lines = createInterface({ input, output });
  try { return await lines.question(question); } finally { lines.close(); }
};
