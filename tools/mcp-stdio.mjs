// Exactly one bounded JSON-RPC message per line. No HTTP listener or log files.
import { once } from 'node:events';
import '../site/geometry.js';
import '../site/mcp.js';

const dispatch = CutMCP.createServer();
const frame = Buffer.alloc(CutMCP.maxBytes);
const decoder = new TextDecoder('utf-8', { fatal: true });
let length = 0, overflow = false;
async function finish() {
  let line;
  if (!overflow) {
    try { line = decoder.decode(frame.subarray(0, length)); }
    catch { line = ''; } // Use the same parse error as malformed JSON.
  }
  const reply = dispatch(line);
  frame.fill(0, 0, length);
  length = 0;
  overflow = false;
  if (reply !== null && !process.stdout.write(reply + '\n')) await once(process.stdout, 'drain');
}

for await (const chunk of process.stdin) {
  let start = 0;
  while (start < chunk.length) {
    const newline = chunk.indexOf(10, start);
    const end = newline < 0 ? chunk.length : newline;
    if (length + end - start > frame.length) overflow = true;
    if (!overflow) length += chunk.copy(frame, length, start, end);
    if (newline < 0) break;
    await finish();
    start = end + 1;
  }
}
if (length || overflow) await finish();
