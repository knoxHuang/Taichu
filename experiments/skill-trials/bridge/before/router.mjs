export function attach(view, send) {
  const waiting = new Map();
  let counter = 0;
  return function adjust(value) {
    const id = ++counter;
    const result = new Promise(resolve => waiting.set(id,resolve));
    function done(response) {
      waiting.get(response.id)?.(response.red);
      waiting.delete(response.id);
    }
    send({view,id,value},done);
    return result;
  };
}
