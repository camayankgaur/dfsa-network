// Loads the shared browser normalizer (public/js/dfsa-normalize.js) and the DIFC parser into Node.
import '../../public/js/difc-parse.js';
import '../../public/js/dfsa-normalize.js';
export default globalThis.DFSANormalize;
export const DIFC = globalThis.DIFCParse;
