export function attach(view, send) {
  let counter = 0;
  let pending;
  return function adjust(value) {
    const id = ++counter;
    const result = new Promise(resolve => {pending = resolve;});
    function done(response) {
      pending?.(response.red);
      pending = null;
    }
    send({view,id,value},done);
    return result;
  };
}
