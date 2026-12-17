
// Appended to the temporary glow.js. Keep the real draw and reply path.
const connect = window.onmessage;
window.onmessage = event => {
  connect(event);
  const port = event.ports[0], drawMessage = port.onmessage;
  const slider = document.createElement('input');
  Object.assign(slider, {type:'range',min:1,max:4,step:1,value:n});
  document.body.append(slider);
  let revision = 0, owner = null, cancelled = 0, held = null;
  const status = () => ({revision, owner, cancelled, value:n, ticks, waiting:!!held});
  slider.oninput = () => {
    n = slider.valueAsNumber;
    owner = null;
    revision++;
    draw();
  };
  const reply = (q, extra={}) => port.postMessage({key:q.key,...status(),...extra});
  function apply(q) {
    const restore = q.op === 'restore';
    // No await between the check and the actual paint.
    if (q.policy === 'guard' && (q.revision !== revision ||
        (restore ? owner !== q.attempt || cancelled !== q.attempt : q.attempt <= cancelled)))
      return reply(q,{skipped:true});
    if (q.policy === 'value' && n !== q.expected) return reply(q,{skipped:true});
    revision++;
    owner = restore ? null : q.attempt;
    slider.value = q.value;
    drawMessage({data:q});
  }
  port.onmessage = ({data:q}) => {
    if (q.op === 'state') return reply(q);
    if (q.op === 'cancel') {
      cancelled = Math.max(cancelled,q.attempt);
      return reply(q);
    }
    if (q.op === 'release') {
      const pending = held;
      held = null;
      apply(pending);
      return reply(q);
    }
    if (q.hold) held = q;
    else apply(q);
  };
};
