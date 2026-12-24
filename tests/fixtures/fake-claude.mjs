// Stands in for `claude -p --input-format stream-json --output-format stream-json`: one JSON line per
// question in, the events of a turn out. The text of the question picks the behaviour.
import readline from 'node:readline';

let turn = 0;
const send = event => process.stdout.write(`${JSON.stringify(event)}\n`);
send({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-6' });
readline.createInterface({ input: process.stdin }).on('line', line => {
  const { message } = JSON.parse(line);
  const text = message.content.find(block => block.type === 'text').text;
  const image = message.content.find(block => block.type === 'image');
  turn++;
  if (text === 'sair') { process.stderr.write('falha interna\n'); process.exit(3); }
  if (text === 'calar') return;
  send({ type: 'assistant', message: { content: [{ type: 'text', text: 'parcial' }] } });
  if (text === 'login') { send({ type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed' }); return; }
  if (text === 'limite') { send({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: 'Usage limit reached' }); return; }
  send({ type: 'result', subtype: 'success', is_error: false, result: `turno ${turn} (pid ${process.pid}): ${text}${image ? ` + ${image.source.media_type} ${image.source.data}` : ''}` });
});
