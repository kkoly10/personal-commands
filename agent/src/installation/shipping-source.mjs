// Interpreter output is not part of a source-bound executable release. Tests
// and local inspection can leave bytecode beside otherwise clean Git source.
export function isShippingSource(relative){
 const name=relative.replaceAll('\\','/');
 return !/(^|\/)__pycache__(\/|$)/.test(name)&&!(/\.py[co]$/i.test(name));
}
